import {
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  type CanalIa,
  ErrorProveedorIa,
  type RespuestaCanal,
  type SolicitudCanal,
  type TipoFalloIa,
} from './canal-ia.interface';
import { CacheIa, huellaDeSolicitud } from './ia-cache';
import {
  type AlmacenUsoIa,
  type RegistroUso,
  type ResultadoUsoIa,
  UsoIaService,
} from './ia-uso.service';
import type { ConfiguracionIa, ProveedorIa } from './ia.config';
import {
  CANAL_IA,
  CONFIG_IA,
  ESPERA_429_SIN_CABECERA_MS,
  ESPERA_MAXIMA_429_MS,
} from './ia.constants';
import { hoyEnBogota, inicioDelDiaBogota } from '../common/hoy-bogota.util';

const DIA_MS = 24 * 60 * 60 * 1000;

const AVISO_REPARACION =
  'Tu respuesta anterior no cumplió el formato pedido. Responde SOLO con un objeto JSON válido que cumpla exactamente lo indicado.';

export interface PeticionJson<T extends object> {
  /** Identifica la tarea (p. ej. `leer-comprobante`): separa cuotas, caché y el canal falso. */
  tarea: string;
  /** Quien la pide (su cuota diaria); nunca se mezcla con el contenido. */
  usuarioId: string;
  instruccionSistema: string;
  texto?: string;
  imagen?: { datos: Buffer; tipoMime: string };
  /** Clase con decoradores de class-validator (como los DTO del repo): lo que el modelo devuelva debe validar. */
  esquema: new () => T;
}

export interface ResultadoJson<T> {
  datos: T;
  desdeCache: boolean;
  proveedor: ProveedorIa;
  modelo: string;
}

/** Texto del modelo → objeto JSON (quita `<think>`, bloques de código y texto alrededor); undefined si no hay. */
function extraerJson(texto: string): unknown {
  let limpio = texto.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const cerca = /```(?:json)?\s*([\s\S]*?)```/i.exec(limpio);
  if (cerca) limpio = cerca[1].trim();
  const intentar = (candidato: string): unknown => {
    try {
      return JSON.parse(candidato) as unknown;
    } catch {
      return undefined;
    }
  };
  const directo = intentar(limpio);
  if (directo !== undefined) return directo;
  const inicio = limpio.indexOf('{');
  const fin = limpio.lastIndexOf('}');
  return inicio >= 0 && fin > inicio
    ? intentar(limpio.slice(inicio, fin + 1))
    : undefined;
}

/**
 * Llamada segura a un modelo de IA para otros módulos (no hay endpoint público). Apagada por defecto
 * (`IA_PROVEEDOR`); con proveedor ofrece `generarJson` con cuotas por día de Bogotá (por usuario y
 * global), caché en memoria, tiempo máximo y degradación limpia (503 `IA_NO_DISPONIBLE`, 429
 * `IA_CUOTA_AGOTADA`). Ni las claves ni el contenido del usuario llegan a logs, errores o UsoIa.
 */
@Injectable()
export class IaService {
  private readonly logger = new Logger(IaService.name);
  private readonly cache = new CacheIa();

  constructor(
    @Inject(CONFIG_IA) private readonly config: ConfiguracionIa,
    @Inject(CANAL_IA) private readonly canal: CanalIa | null,
    @Inject(UsoIaService) private readonly uso: AlmacenUsoIa,
  ) {}

  /** true solo con un proveedor configurado. */
  disponible(): boolean {
    return this.config.proveedor !== null && this.canal !== null;
  }

  async generarJson<T extends object>(
    peticion: PeticionJson<T>,
  ): Promise<ResultadoJson<T>> {
    if (!peticion.texto && !peticion.imagen) {
      throw new Error('generarJson requiere texto o imagen.');
    }
    const canal = this.canal;
    if (!this.disponible() || canal === null) throw this.noDisponible();

    const proveedor = canal.proveedor;
    const modelo = peticion.imagen
      ? this.config.modeloVision
      : this.config.modeloTexto;
    const base = {
      usuarioId: peticion.usuarioId,
      tarea: peticion.tarea,
      proveedor,
      modelo,
    };
    const clave = huellaDeSolicitud({
      tarea: peticion.tarea,
      proveedor,
      modelo,
      instruccionSistema: peticion.instruccionSistema,
      texto: peticion.texto,
      imagen: peticion.imagen,
    });

    const guardado = this.cache.obtener(clave, Date.now());
    if (guardado !== undefined) {
      const datos = await this.validar(peticion.esquema, guardado);
      if (datos) {
        await this.anotar({ ...base, resultado: 'CACHE', duracionMs: 0 });
        return { datos, desdeCache: true, proveedor, modelo };
      }
    }

    // Una llamada y, solo si el JSON no valida, UNA reparación.
    for (let intento = 0; intento < 2; intento++) {
      await this.exigirCupo(base);
      const solicitud: SolicitudCanal = {
        tarea: peticion.tarea,
        modelo,
        instruccionSistema:
          intento === 0
            ? peticion.instruccionSistema
            : `${peticion.instruccionSistema}\n\n${AVISO_REPARACION}`,
        texto: peticion.texto,
        imagen: peticion.imagen,
        tiempoMaximoMs: this.config.tiempoMaximoMs,
      };
      const { respuesta, duracionMs } = await this.llamarCanal(
        canal,
        solicitud,
        base,
      );

      const objeto = extraerJson(respuesta.texto);
      const datos =
        objeto === undefined
          ? null
          : await this.validar(peticion.esquema, objeto);
      const tokens = {
        tokensEntrada: respuesta.tokensEntrada,
        tokensSalida: respuesta.tokensSalida,
      };
      if (datos) {
        this.cache.guardar(clave, objeto, Date.now());
        await this.anotar({ ...base, resultado: 'OK', duracionMs, ...tokens });
        return { datos, desdeCache: false, proveedor, modelo };
      }
      await this.anotar({ ...base, resultado: 'ERROR', duracionMs, ...tokens });
      this.logger.warn(
        `La IA devolvió un JSON que no valida (tarea "${peticion.tarea}", intento ${intento + 1}).`,
      );
    }
    throw this.noDisponible();
  }

  /** Una llamada al canal; un 429 con espera corta se reintenta UNA vez. Anota cada intento que llegó al proveedor. */
  private async llamarCanal(
    canal: CanalIa,
    solicitud: SolicitudCanal,
    base: Omit<RegistroUso, 'resultado' | 'duracionMs'>,
  ): Promise<{ respuesta: RespuestaCanal; duracionMs: number }> {
    let reintentado = false;
    for (;;) {
      const inicio = Date.now();
      try {
        const respuesta = await canal.llamar(solicitud);
        return { respuesta, duracionMs: Date.now() - inicio };
      } catch (error) {
        const duracionMs = Date.now() - inicio;
        const tipo: TipoFalloIa =
          error instanceof ErrorProveedorIa ? error.tipo : 'SERVIDOR';
        await this.anotar({
          ...base,
          resultado: tipo === 'TIEMPO' ? 'TIEMPO' : 'ERROR',
          duracionMs,
        });
        // Solo el tipo: el mensaje del error nunca se registra.
        this.logger.warn(
          `Falló el proveedor de IA (${tipo}) en la tarea "${solicitud.tarea}".`,
        );
        if (tipo !== 'CUOTA') throw this.noDisponible();

        const espera =
          (error as ErrorProveedorIa).retryAfterMs ??
          ESPERA_429_SIN_CABECERA_MS;
        if (reintentado || espera > ESPERA_MAXIMA_429_MS) {
          throw this.cuotaAgotada();
        }
        reintentado = true;
        await new Promise<void>((resolver) => setTimeout(resolver, espera));
        await this.exigirCupo(base);
      }
    }
  }

  /** Cuotas del día de Bogotá, por usuario y global; si se agotan, no se llama al proveedor. */
  private async exigirCupo(
    base: Omit<RegistroUso, 'resultado' | 'duracionMs'>,
  ): Promise<void> {
    const desde = inicioDelDiaBogota(hoyEnBogota(new Date()));
    const hasta = new Date(desde.getTime() + DIA_MS);
    let delUsuario: number;
    let global: number;
    try {
      [delUsuario, global] = await Promise.all([
        this.uso.contarIntentos({ usuarioId: base.usuarioId, desde, hasta }),
        this.uso.contarIntentos({ desde, hasta }),
      ]);
    } catch {
      // Sin poder medir la cuota no se arriesga el gasto: se degrada como "no disponible".
      this.logger.warn('No se pudo comprobar la cuota de IA.');
      throw this.noDisponible();
    }
    if (
      delUsuario >= this.config.cuotaUsuarioDia ||
      global >= this.config.cuotaGlobalDia
    ) {
      await this.anotar({ ...base, resultado: 'CUOTA', duracionMs: 0 });
      throw this.cuotaAgotada();
    }
  }

  /** Instancia validada del esquema, o null si el objeto no cumple (campos de más o de menos, tipos…). */
  private async validar<T extends object>(
    esquema: new () => T,
    objeto: unknown,
  ): Promise<T | null> {
    if (
      typeof objeto !== 'object' ||
      objeto === null ||
      Array.isArray(objeto)
    ) {
      return null;
    }
    const instancia = plainToInstance(esquema, objeto);
    const errores = await validate(instancia, {
      whitelist: true,
      forbidNonWhitelisted: true,
    });
    return errores.length === 0 ? instancia : null;
  }

  /** Guarda el registro de uso; si falla no rompe la llamada y no se registra nada del contenido. */
  private async anotar(registro: {
    usuarioId?: string;
    tarea: string;
    proveedor: string;
    modelo: string;
    resultado: ResultadoUsoIa;
    duracionMs: number;
    tokensEntrada?: number;
    tokensSalida?: number;
  }): Promise<void> {
    const limpio: RegistroUso = {
      usuarioId: registro.usuarioId,
      tarea: registro.tarea,
      proveedor: registro.proveedor,
      modelo: registro.modelo,
      resultado: registro.resultado,
      duracionMs: registro.duracionMs,
      ...(registro.tokensEntrada !== undefined
        ? { tokensEntrada: registro.tokensEntrada }
        : {}),
      ...(registro.tokensSalida !== undefined
        ? { tokensSalida: registro.tokensSalida }
        : {}),
    };
    try {
      await this.uso.registrar(limpio);
    } catch {
      this.logger.warn('No se pudo guardar el registro de uso de IA.');
    }
  }

  private noDisponible(): ServiceUnavailableException {
    return new ServiceUnavailableException({
      codigo: 'IA_NO_DISPONIBLE',
      mensaje:
        'La función de inteligencia artificial no está disponible por ahora.',
    });
  }

  private cuotaAgotada(): HttpException {
    return new HttpException(
      {
        codigo: 'IA_CUOTA_AGOTADA',
        mensaje:
          'Se alcanzó el límite de uso de la inteligencia artificial por hoy. Inténtalo más tarde.',
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
