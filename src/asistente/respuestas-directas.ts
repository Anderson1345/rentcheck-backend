import { limiteDeAviso } from '../common/limite-aviso.util';
import { fechaLarga } from '../recibo/formato-recibo';
import type { Borrador } from './borradores/borradores.tipos';
import { type Conversacion, palabras } from './borradores/conversacion';
import { crearAccion } from './herramientas/acciones';
import type { HerramientasAsistenteService } from './herramientas/herramientas-asistente.service';
import {
  comoLista,
  comoRegistro,
  numero,
  texto,
} from './herramientas/herramientas.registro';
import type {
  AccionConVariantes,
  ContextoHerramienta,
  RolAsistente,
} from './herramientas/herramientas.tipos';
import type { ResultadoParaModelo } from './prompt-asistente';
import { contar, type TarjetaAsistente, textoVisible } from './tarjetas';

// Las sugerencias de un toque de la pantalla del asistente (BK1 F8). Se responden con lo que calcula el servidor, sin
// modelo: por eso solo valen escritas tal cual. Cualquier otra forma de preguntar sigue el camino de siempre.

type Pregunta =
  'COBROS' | 'ANIO' | 'UNIDADES_LIBRES' | 'PROXIMO_PAGO' | 'AVISO_DE_SALIDA';

const clave = (mensaje: string) =>
  palabras(mensaje)
    .filter((p) => /[\p{L}\d]/u.test(p))
    .join(' ');

/** Iguales a las de la app (`src/asistente/sugerencias.ts`). Las que traen un ejemplo para editar van al modelo. */
const PREGUNTAS: Record<RolAsistente, ReadonlyMap<string, Pregunta>> = {
  ARRENDADOR: new Map([
    [clave('Prepara los cobros'), 'COBROS'],
    [clave('¿Cómo me fue este año?'), 'ANIO'],
    [clave('¿Qué unidades tengo libres?'), 'UNIDADES_LIBRES'],
  ]),
  INQUILINO: new Map([
    [clave('¿Cuándo es mi próximo pago?'), 'PROXIMO_PAGO'],
    [clave('¿Con cuánto tiempo aviso que me voy?'), 'AVISO_DE_SALIDA'],
  ]),
};

export function preguntaExacta(
  rol: RolAsistente,
  mensaje: string,
): Pregunta | null {
  return PREGUNTAS[rol].get(clave(mensaje)) ?? null;
}

export interface RespuestaDirecta {
  texto: string;
  tarjeta: TarjetaAsistente | null;
  borrador: Borrador | null;
  acciones: AccionConVariantes[];
  /** Lo que se consultó, como si lo hubiera pedido el modelo. */
  resultados: ResultadoParaModelo[];
}

interface Entorno {
  conversacion: Conversacion;
  contexto: ContextoHerramienta;
  ahora: Date;
}

type Herramientas = Pick<
  HerramientasAsistenteService,
  'ejecutar' | 'precargar' | 'plazosDelInquilino'
>;

const dia = (fecha: unknown) =>
  fechaLarga(new Date(`${texto(fecha)}T00:00:00Z`));

function textoDelAnio(datos: Record<string, unknown>): string {
  const anio = numero(datos.anio) ?? 0;
  const recibido = texto(datos.total_anio_cop);
  const anterior = texto(datos.total_anio_anterior_cop);
  const cero = (cop: string | null) => cop === null || cop === '$0';
  const comparacion = cero(anterior)
    ? ''
    : ` A esta altura de ${anio - 1} ibas en ${anterior}.`;
  const dePrueba = texto(datos.pagos_de_prueba_cop);
  const aparte = dePrueba
    ? ` Aparte hay ${dePrueba} en pagos de prueba en línea, que no son plata de verdad.`
    : '';
  return cero(recibido)
    ? `En ${anio} todavía no hay pagos aprobados${dePrueba ? ' de plata de verdad' : ''}.${aparte}${comparacion}`
    : `En lo que va de ${anio} has recibido ${recibido}.${aparte}${comparacion}`;
}

const NOMBRADAS = 5;

function textoDeLibres(datos: Record<string, unknown>): string {
  if (!numero(datos.total_unidades)) {
    return 'Todavía no tienes unidades registradas.';
  }
  const libres = numero(datos.unidades_libres) ?? 0;
  if (libres === 0) return 'Hoy no tienes unidades libres.';
  const nombres = comoLista(datos.inmuebles)
    .map(comoRegistro)
    .flatMap((i) =>
      comoLista(i.unidades)
        .map(comoRegistro)
        .filter((u) => u.estado === 'LIBRE')
        .map(
          (u) =>
            `${textoVisible(u.nombre) || 'Unidad'} (${textoVisible(i.direccion)})`,
        ),
    )
    .slice(0, NOMBRADAS);
  const resto = libres - nombres.length;
  return `Tienes ${contar(libres, 'unidad libre', 'unidades libres')}: ${nombres.join('; ')}${resto > 0 ? `; y ${resto} más` : ''}.`;
}

/** null si el resumen no los trae todos: que lo explique el modelo. */
function textoDelProximoPago(datos: Record<string, unknown>): string | null {
  const contratos = comoLista(datos.contratos).map(comoRegistro);
  if (contratos.length === 0) {
    return numero(datos.total) === 0
      ? 'Todavía no tienes un contrato en tu cuenta. Agrégalo con el código que te dio quien te arrienda.'
      : null;
  }
  if (contratos.length !== numero(datos.total)) return null;
  const varios = contratos.length > 1;
  const lineas = contratos.flatMap((c) => {
    const proximo = comoRegistro(c.proximo_periodo);
    const cuota = comoRegistro(comoRegistro(c.acuerdo_de_pago).cuota_que_sigue);
    const de = varios ? ` de ${texto(c.unidad) ?? 'tu unidad'}` : '';
    const meses = numero(c.periodos_en_mora) ?? 0;
    return [
      ...(c.proximo_periodo
        ? [
            `Tu próximo pago${de} es de ${texto(proximo.monto_cop)}, a más tardar el ${dia(proximo.fecha_limite)}.${
              proximo.estado === 'EN_REVISION'
                ? ' Ya lo reportaste y está en revisión.'
                : ''
            }`,
          ]
        : []),
      ...(meses > 0
        ? [
            `${c.proximo_periodo ? 'Además, tienes' : 'Tienes'} ${contar(meses, 'mes vencido', 'meses vencidos')}${de} por ${texto(c.saldo_en_mora_cop)}.`,
          ]
        : []),
      ...(c.acuerdo_de_pago
        ? [
            `De tu acuerdo de pago${de}, la cuota que sigue es de ${texto(cuota.valor_cop)}: ${cuota.vencida === true ? 'venció' : 'vence'} el ${dia(cuota.fecha_limite)}.`,
          ]
        : []),
    ];
  });
  return lineas.length ? lineas.join('\n') : 'No tienes pagos por venir.';
}

/** Ley 820 de 2003: irse al terminar el plazo, e irse antes. */
const ENTRADAS_DE_SALIDA = [
  'ley820-art24-num5-terminacion-vencimiento-inquilino',
  'ley820-art24-num4-terminacion-anticipada-inquilino',
];

async function avisoDeSalida(
  herramientas: Herramientas,
  { contexto, conversacion }: Entorno,
): Promise<RespuestaDirecta | null> {
  const plazos = await herramientas.plazosDelInquilino(contexto.inquilinoId!);
  const limites = plazos.map((c) => ({ ...c, limite: limiteDeAviso(c) }));
  // La Ley 820 solo cubre vivienda: otro inmueble lo explica el modelo con sus reglas.
  if (limites.some(({ limite }) => limite === null)) return null;
  const herramienta = 'consultar_base_legal';
  const { datos } = await herramientas.ejecutar(
    herramienta,
    { consulta: 'terminación vencimiento anticipada arrendatario irme aviso' },
    contexto,
  );
  const encontradas = comoLista(datos?.entradas).map(comoRegistro);
  const entradas = ENTRADAS_DE_SALIDA.flatMap(
    (id) => encontradas.find((e) => e.id === id) ?? [],
  );
  if (entradas.length !== ENTRADAS_DE_SALIDA.length) return null;

  const varios = limites.length > 1;
  return {
    texto: [
      'Si te vas cuando termine el plazo, avisa por escrito al menos 3 meses antes y guarda la constancia: así no pagas indemnización.',
      'Si te vas antes de que termine, también son 3 meses de aviso, por correo autorizado, y pagas una indemnización de 3 meses de arriendo.',
      ...limites.map(({ fecha_fin, limite, unidad }) => {
        const cual = varios
          ? `El contrato de ${textoVisible(unidad.nombre) || 'tu unidad'}`
          : 'Tu contrato';
        return limite! >= conversacion.hoy
          ? `${cual} va hasta el ${fechaLarga(fecha_fin)}: para irte ese día, avisa a más tardar el ${fechaLarga(limite!)}.`
          : `${cual} va hasta el ${fechaLarga(fecha_fin)}: los 3 meses para avisar que te vas ese día se cumplieron el ${fechaLarga(limite!)}.`;
      }),
    ].join('\n'),
    tarjeta: null,
    borrador: null,
    acciones: limites.map(({ id, unidad }) =>
      crearAccion(
        'ABRIR_PANTALLA',
        [
          `Contrato de ${unidad.nombre}`,
          `Contrato de ${unidad.nombre} · ${unidad.inmueble.direccion}`,
        ],
        { objeto: 'CONTRATO', contratoId: id },
      ),
    ),
    resultados: [{ herramienta, resultado: { ok: true, datos: { entradas } } }],
  };
}

export async function responderDirecto(
  pregunta: Pregunta,
  herramientas: Herramientas,
  entorno: Entorno,
): Promise<RespuestaDirecta | null> {
  const { contexto, conversacion, ahora } = entorno;
  const con = async (
    herramienta: string,
    escribir: (datos: Record<string, unknown>) => string,
  ): Promise<RespuestaDirecta | null> => {
    const r = await herramientas.ejecutar(
      herramienta,
      {},
      contexto,
      conversacion,
    );
    if (!r.ok) return null;
    return {
      texto: r.texto_final ?? escribir(comoRegistro(r.datos)),
      tarjeta: r.tarjeta ?? null,
      borrador: r.borrador ?? null,
      acciones: r.acciones ?? [],
      resultados: [{ herramienta, resultado: { ok: true, datos: r.datos } }],
    };
  };
  switch (pregunta) {
    case 'COBROS':
      return con('preparar_cobros', () => '');
    case 'ANIO':
      return con('ingresos_del_anio', textoDelAnio);
    case 'UNIDADES_LIBRES':
      return con('inmuebles_y_unidades', textoDeLibres);
    case 'AVISO_DE_SALIDA':
      return avisoDeSalida(herramientas, entorno);
    case 'PROXIMO_PAGO': {
      const { datos, acciones, tarjetas } = await herramientas.precargar(
        contexto,
        ahora,
      );
      const respuesta = textoDelProximoPago(datos);
      return respuesta === null
        ? null
        : {
            texto: respuesta,
            tarjeta: tarjetas.contratos ?? null,
            borrador: null,
            acciones: acciones.contratos ?? [],
            resultados: [],
          };
    }
  }
}
