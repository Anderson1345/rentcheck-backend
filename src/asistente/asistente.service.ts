import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { hoyEnBogota } from '../common/hoy-bogota.util';
import { crearPresupuestoEspera, IaService } from '../ia/ia.service';
import type { Borrador } from './borradores/borradores.tipos';
import {
  type Conversacion,
  ocultarContacto,
  ocultarDatosDelMensaje,
} from './borradores/conversacion';
import { AVISO_EMERGENCIA, esEmergencia } from './borradores/preparar-arreglo';
import { describirHoy, type Reloj, RELOJ_ASISTENTE } from './fecha-de-hoy';
import {
  filtrarRespuesta,
  recortar,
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
import { leerFuentes, type Precarga } from './precarga';
import {
  construirPrompt,
  herramientasUtiles,
  type ResultadoParaModelo,
  type TurnoHistorial,
} from './prompt-asistente';
import {
  preguntaExacta,
  responderDirecto,
  type RespuestaDirecta,
} from './respuestas-directas';
import { type IdsDelToken, resolverRol } from './resolver-rol';
import { MAXIMO_TARJETAS, type TarjetaAsistente } from './tarjetas';
import { comoLista, comoRegistro } from './herramientas/herramientas.registro';

/** Máximo de herramientas que se ejecutan por mensaje. */
export const MAXIMO_EJECUCIONES = 3;
/** Máximo de llamadas al modelo por mensaje (la última siempre fuerza responder). */
export const MAXIMO_LLAMADAS = 4;
export const MAXIMO_ACCIONES = 5;
export const MAXIMO_FUENTES_LEGALES = 3;

export const MENSAJE_NO_COMPLETADO =
  'No pude completar la consulta. Intenta de nuevo o abre la pantalla correspondiente en la app.';

const AVISO_FORZAR =
  'Ya no puedes usar más herramientas: responde ahora con lo que tienes, sin inventar nada.';

export interface CuerpoMensaje {
  mensaje: string;
  historial?: readonly TurnoHistorial[];
  rol?: RolAsistente;
}

export interface FuenteLegal {
  norma: string;
  articulo: string;
  titulo: string;
  url: string;
  fecha_verificacion: string;
}

export interface RespuestaAsistente {
  respuesta: string;
  acciones: AccionAsistente[];
  herramientas_usadas: string[];
  /** Instante (ISO) en que se leyeron los datos. */
  calculado_en: string;
  tarjetas: TarjetaAsistente[];
  fuentes_legales: FuenteLegal[];
  /** Una propuesta sin guardar: la persona la confirma en la app. */
  borrador: Borrador | null;
  /** El inquilino describe un peligro en este mensaje: `respuesta` empieza con el aviso de emergencia. */
  emergencia: boolean;
}

/** El aviso va primero y una sola vez, diga lo que diga el resto; si hay que recortar, se recorta el resto. */
function conAvisoDeEmergencia(respuesta: string): string {
  const resto = respuesta
    .split(AVISO_EMERGENCIA)
    .map((parte) => parte.trim())
    .filter(Boolean);
  return recortar([AVISO_EMERGENCIA, ...resto].join('\n'));
}

/** Lo que devolvió la base legal en este mensaje: primero la última consulta (la que se afinó), sin repetir. */
function leerFuentesLegales(
  resultados: readonly ResultadoParaModelo[],
): FuenteLegal[] {
  const porId = new Map<unknown, FuenteLegal>();
  for (const r of [...resultados].reverse()) {
    if (r.herramienta !== 'consultar_base_legal') continue;
    for (const e of comoLista(r.resultado.datos?.entradas).map(comoRegistro)) {
      if (porId.has(e.id)) continue;
      porId.set(e.id, {
        norma: String(e.norma),
        articulo: String(e.articulo),
        titulo: String(e.titulo),
        url: String(e.fuenteUrl),
        fecha_verificacion: String(e.fechaVerificacion),
      });
    }
  }
  return [...porId.values()].slice(0, MAXIMO_FUENTES_LEGALES);
}

/** Sin repetir contenido (mismo título) y máximo dos. */
function elegirTarjetas(
  tarjetas: readonly (TarjetaAsistente | null | undefined)[],
): TarjetaAsistente[] {
  const porTitulo = new Map<string, TarjetaAsistente>();
  for (const t of tarjetas) {
    if (t && !porTitulo.has(t.titulo)) porTitulo.set(t.titulo, t);
  }
  return [...porTitulo.values()].slice(0, MAXIMO_TARJETAS);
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
 * contexto de las herramientas y el resumen inicial SIEMPRE con los ids del token, le entrega al modelo solo `{ ok, datos, error,
 * mensaje }` (las acciones las acumula él), y filtra la respuesta (URLs, cifras no respaldadas, largo).
 * No guarda estado ni registra el contenido de la conversación.
 */
@Injectable()
export class AsistenteService {
  private readonly logger = new Logger(AsistenteService.name);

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
    // Lo decide el servidor con el mensaje actual, tal como llegó; nunca el modelo ni el historial.
    const emergencia = rol === 'INQUILINO' && esEmergencia(cuerpo.mensaje);
    const usuarioId =
      (rol === 'ARRENDADOR' ? usuario.arrendadorId : usuario.inquilinoId) ?? '';

    const definiciones = this.herramientas.definicionesPara(rol);
    const permitidas = new Set(definiciones.map((d) => d.nombre));
    const deBorrador = new Set(
      definiciones.filter((d) => d.borrador).map((d) => d.nombre),
    );
    // La cédula, el teléfono y el correo se quitan aquí: ni el modelo ni las herramientas los ven.
    const mensaje = ocultarDatosDelMensaje(cuerpo.mensaje);
    const historial = (cuerpo.historial ?? []).map(({ autor, texto }) => ({
      autor,
      texto: ocultarDatosDelMensaje(texto),
    }));
    // Un solo presupuesto de espera por 429 del proveedor para TODOS los pasos de este mensaje (máx. 2
    // esperas y 12 s): un mensaje de 4 llamadas no puede quedarse esperando minutos.
    const presupuestoEspera = crearPresupuestoEspera();

    const resultados: ResultadoParaModelo[] = [];
    const acciones: AccionConVariantes[] = [];
    const ahora = this.reloj();
    const hoy = describirHoy(ahora);
    const llavesDeAcciones = new Set<string>();
    const usadas = new Set<string>();
    const tarjetasDe = new Map<string, TarjetaAsistente | null | undefined>();
    let ejecuciones = 0;
    let noDisponibleEntregado = false;
    let regeneradoPorCifras = false;
    let avisosPendientes: string[] = [];

    const salida = (
      respuesta: string,
      tarjetas: TarjetaAsistente[] = [],
      borrador: Borrador | null = null,
    ): RespuestaAsistente => ({
      respuesta: emergencia ? conAvisoDeEmergencia(respuesta) : respuesta,
      acciones: conEtiquetasDistintas(acciones.slice(0, MAXIMO_ACCIONES)).map(
        ({ tipo, etiqueta, destino }) => ({ tipo, etiqueta, destino }),
      ),
      herramientas_usadas: [...usadas],
      calculado_en: ahora.toISOString(),
      tarjetas,
      fuentes_legales: leerFuentesLegales(resultados),
      borrador,
      emergencia,
    });
    const acumular = (nuevas: readonly AccionConVariantes[] | undefined) => {
      for (const accion of nuevas ?? []) {
        const llave = llaveDeAccion(accion);
        if (llavesDeAcciones.has(llave)) continue;
        llavesDeAcciones.add(llave);
        acciones.push(accion);
      }
    };

    // Una sugerencia de la pantalla se responde con los datos del servidor: ni espera ni gasta modelo.
    const directa = await this.sinModelo(
      { mensaje, historial, hoy: hoyEnBogota(ahora) },
      contexto,
      ahora,
    );
    if (directa) {
      acumular(directa.acciones);
      resultados.push(...directa.resultados);
      directa.resultados.forEach((r) => usadas.add(r.herramienta));
      return salida(
        directa.texto,
        elegirTarjetas([directa.tarjeta]),
        directa.borrador,
      );
    }
    const precarga = await this.precargar(contexto, ahora);
    const descritas = herramientasUtiles(definiciones, precarga?.datos);

    for (let llamada = 1; llamada <= MAXIMO_LLAMADAS; llamada++) {
      // La última llamada (o la que sigue a 3 herramientas) fuerza responder con lo recogido.
      const forzar =
        ejecuciones >= MAXIMO_EJECUCIONES || llamada === MAXIMO_LLAMADAS;
      const avisos = [...avisosPendientes, ...(forzar ? [AVISO_FORZAR] : [])];
      avisosPendientes = [];

      const { instruccionSistema, texto } = construirPrompt({
        rol,
        definiciones: descritas,
        hoy,
        precarga: precarga?.datos,
        historial,
        mensaje,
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
        cachePorUsuario: true,
      });

      if (paso.tipo === 'RESPONDER') {
        const filtrada = filtrarRespuesta({
          texto: paso.texto ?? '',
          resultados: resultados.map((r) => r.resultado),
          mensajeUsuario: mensaje,
          precarga: precarga?.datos,
        });
        // El modelo solo nombra secciones; los botones los armó el servidor.
        const fuentes = leerFuentes(paso.fuentes, rol);
        const deLaPrecarga = fuentes.flatMap(
          (fuente) => precarga?.acciones[fuente] ?? [],
        );
        // La última herramienta es la más cercana a la pregunta. Las unidades que solo se leyeron para llegar a un
        // tope no son la respuesta.
        if (usadas.has('tope_legal_unidad')) {
          tarjetasDe.delete('inmuebles_y_unidades');
        }
        const tarjetas = elegirTarjetas([
          ...[...tarjetasDe.values()].reverse(),
          ...fuentes.map((fuente) => precarga?.tarjetas?.[fuente]),
        ]);
        if (filtrada.cifrasInvalidas.length === 0) {
          acumular(deLaPrecarga);
          return salida(ocultarContacto(filtrada.texto), tarjetas);
        }
        // UNA regeneración con aviso, solo si queda alguna llamada.
        if (!regeneradoPorCifras && llamada < MAXIMO_LLAMADAS) {
          regeneradoPorCifras = true;
          avisosPendientes.push(
            `Tu respuesta anterior traía cifras que no vienen de los campos *_cop de los datos (${filtrada.cifrasInvalidas.join(', ')}). Responde de nuevo usando SOLO cifras copiadas de esos campos, o sin cifras.`,
          );
          continue;
        }
        acumular(deLaPrecarga);
        return salida(TEXTO_CIFRAS_NO_VERIFICADAS, tarjetas);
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
        ...(deBorrador.has(nombre)
          ? [{ mensaje, historial, hoy: hoyEnBogota(ahora) }]
          : []),
      );
      usadas.add(nombre);
      // Un borrador cierra el mensaje con el texto del servidor: no hay otra llamada al modelo.
      if (resultado.texto_final) {
        return salida(resultado.texto_final, [], resultado.borrador);
      }
      acumular(resultado.acciones);
      // Una por herramienta, en el orden en que se usaron por última vez.
      tarjetasDe.delete(nombre);
      tarjetasDe.set(nombre, resultado.tarjeta);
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

  /** null si no es una pregunta exacta o si no se pudo responder: sigue el camino de siempre. */
  private async sinModelo(
    conversacion: Conversacion,
    contexto: ContextoHerramienta,
    ahora: Date,
  ): Promise<RespuestaDirecta | null> {
    const pregunta = preguntaExacta(contexto.rol, conversacion.mensaje);
    // Con la IA apagada la respuesta sigue siendo 503.
    if (!pregunta || !this.ia.disponible()) return null;
    try {
      return await responderDirecto(pregunta, this.herramientas, {
        conversacion,
        contexto,
        ahora,
      });
    } catch {
      this.logger.warn(
        `No se pudo responder sin modelo una pregunta exacta (${contexto.rol}).`,
      );
      return null;
    }
  }

  /** El resumen inicial es una ayuda: si no se puede armar, el mensaje sigue sin él. */
  private async precargar(
    contexto: ContextoHerramienta,
    ahora: Date,
  ): Promise<Precarga | null> {
    try {
      // Con la IA apagada el mensaje termina en 503: no se lee la base para nada.
      if (!this.ia.disponible()) return null;
      return await this.herramientas.precargar(contexto, ahora);
    } catch {
      this.logger.warn(
        `No se pudo armar el resumen inicial del asistente (${contexto.rol}).`,
      );
      return null;
    }
  }
}
