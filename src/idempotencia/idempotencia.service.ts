import {
  ConflictException,
  Injectable,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ayudaEnCurso } from '../ayudante/contexto';
import { PrismaService } from '../prisma/prisma.service';

export type EndpointIdempotente =
  | 'POST /pagos'
  | 'POST /solicitudes-mantenimiento'
  | 'POST /contratos/:id/pagos'
  | 'POST /contratos/existente'
  | 'POST /contratos/:id/facturas-servicio'
  | 'POST /inmuebles/:id/facturas-servicio'
  | 'POST /contratos/:id/arreglos'
  | 'POST /solicitudes-mantenimiento/:id/seguimientos'
  | 'POST /pagos/:id/enlaces'
  | 'POST /inmuebles/:id/unidades/:id/fotos'
  | 'POST /inquilino/contratos/:id/entrega/actas/:id/fotos'
  | 'POST /contratos/:id/soportes'
  | 'POST /inquilino/mi-arriendo'
  | 'POST /inquilino/mi-arriendo/:id/pagos'
  | 'POST /inquilino/mi-arriendo/:id/danos'
  | 'POST /inquilino/mi-arriendo/:id/fotos'
  | 'POST /inmuebles/:id/unidades/:id/anuncio'
  | 'POST /portal/anuncios/:codigo/preguntar'
  | 'POST /conversaciones/:id/mensajes'
  | 'POST /inquilino/conversaciones/:id/mensajes'
  | 'POST /inmuebles'
  | 'POST /inmuebles/:id/unidades'
  | 'POST /contratos/:id/fotos-inventario'
  | 'POST /contratos/:id/acuerdos'
  | 'POST /inquilino/contratos/:id/acuerdos'
  | 'POST /gastos'
  | 'POST /inquilino/contratos/:id/pago-en-linea';

/** Dueño de la clave: el inquilino o el arrendador, exactamente uno. */
type DuenoDeClave =
  | { inquilinoId: string; arrendadorId?: never }
  | { arrendadorId: string; inquilinoId?: never };

export type ParametrosClave = DuenoDeClave & {
  endpoint: EndpointIdempotente;
  clave: string;
  huella: string;
};

/** Deja el recurso recién creado asociado a la clave, dentro de la transacción que lo crea. */
export type AlCrear = (
  tx: Prisma.TransactionClient,
  recursoId: string,
) => Promise<void>;

/**
 * Quien ayuda actúa con el id del dueño: su clave lleva además por cuál acceso, para que la de una persona no le sirva a
 * otra ni choque con la del dueño (BK4 J3).
 */
function endpointDeQuienPide({ endpoint }: ParametrosClave): string {
  const ayuda = ayudaEnCurso();
  return ayuda ? `${endpoint} (ayuda ${ayuda.acceso_id})` : endpoint;
}

const MILISEGUNDOS_RECLAMO_ABANDONADO = 2 * 60 * 1000;

@Injectable()
export class IdempotenciaService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Paso (a): busca la clave. Devuelve el `recurso_id` a reproducir, o `null`
   * si no existe (o si era un reclamo abandonado, que se borra). Lanza 422
   * si la clave se reutilizó con otro contenido y 409 si sigue en curso.
   */
  async buscarRecursoExistente(
    parametros: ParametrosClave,
  ): Promise<string | null> {
    const { clave } = parametros;
    const endpoint = endpointDeQuienPide(parametros);
    const existente = await this.prisma.claveIdempotencia.findUnique({
      where:
        parametros.arrendadorId !== undefined
          ? {
              arrendador_id_endpoint_clave: {
                arrendador_id: parametros.arrendadorId,
                endpoint,
                clave,
              },
            }
          : {
              inquilino_id_endpoint_clave: {
                inquilino_id: parametros.inquilinoId,
                endpoint,
                clave,
              },
            },
    });

    if (!existente) {
      return null;
    }

    if (existente.recurso_id) {
      if (existente.huella !== parametros.huella) {
        throw new UnprocessableEntityException({
          codigo: 'IDEMPOTENCY_KEY_REUTILIZADA',
          mensaje:
            'La clave de idempotencia ya se usó con un contenido distinto.',
        });
      }
      return existente.recurso_id;
    }

    const antiguedad = Date.now() - existente.creado_en.getTime();
    if (antiguedad < MILISEGUNDOS_RECLAMO_ABANDONADO) {
      throw this.solicitudEnProceso();
    }

    await this.liberarReclamo(existente.id);
    return null;
  }

  /**
   * Paso (c): reclama la clave con `recurso_id` nulo. Si otra petición ganó
   * la carrera, repite el paso (a) una sola vez: devuelve el recurso a
   * reproducir, o lanza 409 si sigue en curso.
   */
  async reclamar(
    parametros: ParametrosClave,
  ): Promise<{ reclamoId: string } | { recursoId: string }> {
    const reclamoId = await this.intentarCrearReclamo(parametros);
    if (reclamoId) {
      return { reclamoId };
    }

    const recursoId = await this.buscarRecursoExistente(parametros);
    if (recursoId) {
      return { recursoId };
    }

    const segundoIntento = await this.intentarCrearReclamo(parametros);
    if (segundoIntento) {
      return { reclamoId: segundoIntento };
    }
    throw this.solicitudEnProceso();
  }

  /**
   * Los pasos (a) a (e) juntos. Sin clave solo crea. `crear` llama `alCrear` en la transacción que guarda el recurso;
   * si falla, la clave queda libre para otro intento.
   */
  async unaVez<T>(
    parametros: ParametrosClave | undefined,
    {
      repetir,
      crear,
    }: {
      repetir: (recursoId: string) => Promise<T>;
      crear: (alCrear: AlCrear) => Promise<T>;
    },
  ): Promise<{ valor: T; repetido: boolean }> {
    if (!parametros) {
      return { valor: await crear(() => Promise.resolve()), repetido: false };
    }
    const existente = await this.buscarRecursoExistente(parametros);
    if (existente) return { valor: await repetir(existente), repetido: true };
    const reclamo = await this.reclamar(parametros);
    if ('recursoId' in reclamo) {
      return { valor: await repetir(reclamo.recursoId), repetido: true };
    }
    try {
      const valor = await crear((tx, recursoId) =>
        this.asociarRecurso(tx, reclamo.reclamoId, recursoId),
      );
      return { valor, repetido: false };
    } catch (error) {
      await this.liberarReclamo(reclamo.reclamoId);
      throw error;
    }
  }

  /** Paso (d): asocia el recurso creado al reclamo, dentro de su transacción. */
  async asociarRecurso(
    tx: Prisma.TransactionClient,
    reclamoId: string,
    recursoId: string,
  ): Promise<void> {
    await tx.claveIdempotencia.update({
      where: { id: reclamoId },
      data: { recurso_id: recursoId },
    });
  }

  /** Paso (e): borra el reclamo solo si todavía no tiene recurso. */
  async liberarReclamo(reclamoId: string): Promise<void> {
    await this.prisma.claveIdempotencia.deleteMany({
      where: { id: reclamoId, recurso_id: null },
    });
  }

  private async intentarCrearReclamo(
    parametros: ParametrosClave,
  ): Promise<string | null> {
    try {
      const creado = await this.prisma.claveIdempotencia.create({
        data: {
          inquilino_id: parametros.inquilinoId,
          arrendador_id: parametros.arrendadorId,
          endpoint: endpointDeQuienPide(parametros),
          clave: parametros.clave,
          huella: parametros.huella,
        },
      });
      return creado.id;
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        return null;
      }
      throw error;
    }
  }

  private solicitudEnProceso(): ConflictException {
    return new ConflictException({
      codigo: 'SOLICITUD_EN_PROCESO',
      mensaje:
        'Una petición con esta clave de idempotencia sigue en proceso. Reintenta en unos segundos.',
    });
  }
}
