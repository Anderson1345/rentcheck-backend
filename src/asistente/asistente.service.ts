import { Inject, Injectable, Optional } from '@nestjs/common';
import { crearPresupuestoEspera, IaService } from '../ia/ia.service';
import { describirHoy, type Reloj, RELOJ_ASISTENTE } from './fecha-de-hoy';
import {
  filtrarRespuesta,
  TEXTO_CIFRAS_NO_VERIFICADAS,
} from './filtrar-respuesta';
import { conEtiquetasDistintas } from './herramientas/acciones';
import { HerramientasAsistenteService } from './herramientas/herramientas-asistente.service';
import type {
  AccionAsistente,
  AccionConVariantes,
  ContextoHerramienta,
  RolAsistente,
} from './herramientas/herramientas.tipos';
import { PasoAsistente } from './paso-asistente';
import {
  construirPrompt,
  type ResultadoParaModelo,
  type TurnoHistorial,
} from './prompt-asistente';
import { type IdsDelToken, resolverRol } from './resolver-rol';

/** Máximo de herramientas que se ejecutan por mensaje. */
export const MAXIMO_EJECUCIONES = 3;
/** Máximo de llamadas al modelo por mensaje (la última siempre fuerza responder). */
export const MAXIMO_LLAMADAS = 4;
export const MAXIMO_ACCIONES = 5;

export const MENSAJE_NO_COMPLETADO =
  'No pude completar la consulta. Intenta de nuevo o abre la pantalla correspondiente en la app.';

const AVISO_FORZAR =
  'Ya no puedes usar más herramientas: responde ahora con lo que tienes, sin inventar nada.';

export interface CuerpoMensaje {
  mensaje: string;
  historial?: readonly TurnoHistorial[];
  rol?: RolAsistente;
}

export interface RespuestaAsistente {
  respuesta: string;
  acciones: AccionAsistente[];
  herramientas_usadas: string[];
}

/** A dónde lleva el botón: dos etiquetas para el mismo destino son el mismo botón. */
function llaveDeAccion(a: AccionAsistente): string {
  return JSON.stringify([
    a.tipo,
    a.destino.objeto,
    a.destino.contratoId ?? null,
    a.destino.pagoId ?? null,
    a.destino.documentoId ?? null,
  ]);
}

/**
 * Orquestador del asistente (D-35). Cada paso es una llamada a `IaService.generarJson` (tarea
 * `asistente-paso`): el modelo decide si usar una herramienta del servidor o responder. El servidor arma el
 * contexto de las herramientas SIEMPRE con los ids del token, le entrega al modelo solo `{ ok, datos, error,
 * mensaje }` (las acciones las acumula él), y filtra la respuesta (URLs, cifras no respaldadas, largo).
 * No guarda estado ni registra el contenido de la conversación.
 */
@Injectable()
export class AsistenteService {
  constructor(
    @Inject(IaService) private readonly ia: IaService,
    @Inject(HerramientasAsistenteService)
    private readonly herramientas: HerramientasAsistenteService,
    @Optional()
    @Inject(RELOJ_ASISTENTE)
    private readonly reloj: Reloj = () => new Date(),
  ) {}

  async responder(
    cuerpo: CuerpoMensaje,
    usuario: IdsDelToken,
  ): Promise<RespuestaAsistente> {
    const rol = resolverRol(usuario, cuerpo.rol);
    // Solo los ids del token (y solo el del rol elegido): nunca algo del cuerpo ni del modelo.
    const contexto: ContextoHerramienta =
      rol === 'ARRENDADOR'
        ? { rol, arrendadorId: usuario.arrendadorId }
        : { rol, inquilinoId: usuario.inquilinoId };
    const usuarioId =
      (rol === 'ARRENDADOR' ? usuario.arrendadorId : usuario.inquilinoId) ?? '';

    const definiciones = this.herramientas.definicionesPara(rol);
    const permitidas = new Set(definiciones.map((d) => d.nombre));
    const historial = cuerpo.historial ?? [];
    // Un solo presupuesto de espera por 429 del proveedor para TODOS los pasos de este mensaje (máx. 2
    // esperas y 12 s): un mensaje de 4 llamadas no puede quedarse esperando minutos.
    const presupuestoEspera = crearPresupuestoEspera();

    const resultados: ResultadoParaModelo[] = [];
    const acciones: AccionConVariantes[] = [];
    const hoy = describirHoy(this.reloj());
    const llavesDeAcciones = new Set<string>();
    const usadas = new Set<string>();
    let ejecuciones = 0;
    let noDisponibleEntregado = false;
    let regeneradoPorCifras = false;
    let avisosPendientes: string[] = [];

    const salida = (respuesta: string): RespuestaAsistente => ({
      respuesta,
      acciones: conEtiquetasDistintas(acciones.slice(0, MAXIMO_ACCIONES)).map(
        ({ tipo, etiqueta, destino }) => ({ tipo, etiqueta, destino }),
      ),
      herramientas_usadas: [...usadas],
    });
    const acumular = (nuevas: readonly AccionConVariantes[] | undefined) => {
      for (const accion of nuevas ?? []) {
        const llave = llaveDeAccion(accion);
        if (llavesDeAcciones.has(llave)) continue;
        llavesDeAcciones.add(llave);
        acciones.push(accion);
      }
    };

    for (let llamada = 1; llamada <= MAXIMO_LLAMADAS; llamada++) {
      // La última llamada (o la que sigue a 3 herramientas) fuerza responder con lo recogido.
      const forzar =
        ejecuciones >= MAXIMO_EJECUCIONES || llamada === MAXIMO_LLAMADAS;
      const avisos = [...avisosPendientes, ...(forzar ? [AVISO_FORZAR] : [])];
      avisosPendientes = [];

      const { instruccionSistema, texto } = construirPrompt({
        rol,
        definiciones,
        hoy,
        historial,
        mensaje: cuerpo.mensaje,
        resultados,
        avisos,
      });
      const { datos: paso } = await this.ia.generarJson({
        tarea: 'asistente-paso',
        usuarioId,
        instruccionSistema,
        texto,
        esquema: PasoAsistente,
        presupuestoEspera,
      });

      if (paso.tipo === 'RESPONDER') {
        const filtrada = filtrarRespuesta({
          texto: paso.texto ?? '',
          resultados: resultados.map((r) => r.resultado),
          mensajeUsuario: cuerpo.mensaje,
        });
        if (filtrada.cifrasInvalidas.length === 0)
          return salida(filtrada.texto);
        // UNA regeneración con aviso, solo si queda alguna llamada.
        if (!regeneradoPorCifras && llamada < MAXIMO_LLAMADAS) {
          regeneradoPorCifras = true;
          avisosPendientes.push(
            `Tu respuesta anterior traía cifras que no vienen de los campos *_cop de las herramientas (${filtrada.cifrasInvalidas.join(', ')}). Responde de nuevo usando SOLO cifras copiadas de esos campos, o sin cifras.`,
          );
          continue;
        }
        return salida(TEXTO_CIFRAS_NO_VERIFICADAS);
      }

      // USAR_HERRAMIENTA
      if (forzar) return salida(MENSAJE_NO_COMPLETADO);
      const nombre = paso.herramienta ?? '';
      if (!permitidas.has(nombre)) {
        // Fuera del rol (o inexistente): no se ejecuta; el modelo lo sabe UNA vez y, si insiste, mensaje fijo.
        if (noDisponibleEntregado) return salida(MENSAJE_NO_COMPLETADO);
        noDisponibleEntregado = true;
        resultados.push({
          herramienta: nombre,
          resultado: { ok: false, error: 'HERRAMIENTA_NO_DISPONIBLE' },
        });
        continue;
      }

      ejecuciones += 1;
      const resultado = await this.herramientas.ejecutar(
        nombre,
        paso.parametros ?? {},
        contexto,
      );
      usadas.add(nombre);
      acumular(resultado.acciones);
      resultados.push({
        herramienta: nombre,
        resultado: {
          ok: resultado.ok,
          datos: resultado.datos,
          error: resultado.error,
          mensaje: resultado.mensaje,
        },
      });
    }
    return salida(MENSAJE_NO_COMPLETADO);
  }
}
