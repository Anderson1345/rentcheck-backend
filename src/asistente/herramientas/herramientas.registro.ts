import {
  EstadoSolicitudMantenimiento,
  UrgenciaMantenimiento,
} from '@prisma/client';
import type { ConceptoPago } from '@prisma/client';
import { hoyEnBogota } from '../../common/hoy-bogota.util';
import { DefinicionHerramienta } from './herramientas.tipos';
import { reemplazarUrls } from '../filtrar-respuesta';
import { NOTA_DE_PRUEBA } from '../plata-de-verdad';
import { ocultarDatosPersonales, recortarEtiqueta } from './etiquetas';
import { formatearCop } from './formatear-cop';

const sinParametros = {
  type: 'object' as const,
  properties: {},
  required: [],
  additionalProperties: false as const,
};
const contratoId = {
  type: 'object' as const,
  properties: {
    contrato_id: {
      type: 'string' as const,
      description: 'Identificador del contrato.',
      format: 'uuid' as const,
    },
  },
  required: ['contrato_id'],
  additionalProperties: false as const,
};

export const DEFINICIONES_HERRAMIENTAS: readonly DefinicionHerramienta[] = [
  {
    nombre: 'resumen_panel',
    descripcion:
      'Consulta el resumen de mora, recaudo, ocupación y vencimientos del arrendador.',
    parametros: sinParametros,
    roles: ['ARRENDADOR'],
  },
  {
    nombre: 'pagos_por_validar',
    descripcion: 'Lista los pagos pendientes de validación del arrendador.',
    parametros: sinParametros,
    roles: ['ARRENDADOR'],
  },
  {
    nombre: 'listar_contratos',
    descripcion: 'Lista los contratos del arrendador.',
    parametros: sinParametros,
    roles: ['ARRENDADOR'],
  },
  {
    nombre: 'estado_cuenta_contrato',
    descripcion: 'Consulta el estado de cuenta de un contrato del arrendador.',
    parametros: contratoId,
    roles: ['ARRENDADOR'],
  },
  {
    nombre: 'documentos_contrato',
    descripcion:
      'Lista los documentos disponibles de un contrato del arrendador.',
    parametros: contratoId,
    roles: ['ARRENDADOR'],
  },
  {
    nombre: 'solicitudes_mantenimiento',
    descripcion:
      'Lista las solicitudes de mantenimiento (arreglos) de tus unidades: abiertas primero y las urgentes arriba.',
    parametros: {
      type: 'object',
      properties: {
        estado: {
          type: 'string',
          description: 'Solo las de este estado.',
          enum: Object.values(EstadoSolicitudMantenimiento),
        },
      },
      required: [],
      additionalProperties: false,
    },
    roles: ['ARRENDADOR'],
  },
  {
    nombre: 'inmuebles_y_unidades',
    descripcion:
      'Lista los inmuebles y sus unidades con tipo, canon base y estado (EN_MORA, AL_DIA, PROGRAMADA o LIBRE).',
    parametros: sinParametros,
    roles: ['ARRENDADOR'],
  },
  {
    nombre: 'ingresos_del_anio',
    descripcion:
      'Ingresos recibidos en el año: total, comparación con el año anterior, por mes y por inmueble.',
    parametros: sinParametros,
    roles: ['ARRENDADOR'],
  },
  {
    nombre: 'tope_legal_unidad',
    descripcion:
      'Tope legal del canon de una unidad de vivienda o, si no se puede calcular, el motivo y el dato que falta.',
    parametros: {
      type: 'object',
      properties: {
        unidad_id: {
          type: 'string',
          description: 'Identificador de la unidad.',
          format: 'uuid',
        },
      },
      required: ['unidad_id'],
      additionalProperties: false,
    },
    roles: ['ARRENDADOR'],
  },
  {
    nombre: 'preparar_contrato',
    descripcion:
      'Prepara el borrador de un contrato nuevo para que la persona lo revise en la app.',
    parametros: {
      type: 'object',
      properties: {
        unidad: { type: 'string', description: 'Como la llamó.' },
        inquilino: { type: 'string', description: 'Nombre.' },
        canon_pesos: { type: 'string', description: 'Solo dígitos.' },
        fecha_inicio: { type: 'string', description: 'AAAA-MM-DD.' },
        fecha_fin: { type: 'string', description: 'AAAA-MM-DD.' },
        duracion_meses: { type: 'string', description: 'Un año es 12.' },
        dia_pago: { type: 'string', description: 'Día del mes.' },
        forma_pago: { type: 'string', description: 'Como la dijo.' },
      },
      required: [],
      additionalProperties: false,
    },
    roles: ['ARRENDADOR'],
    borrador: true,
  },
  {
    nombre: 'preparar_cobros',
    descripcion:
      'Prepara el borrador del cobro a quien está en mora para que la persona lo revise y lo envíe en la app.',
    parametros: {
      type: 'object',
      properties: {
        persona: {
          type: 'string',
          description: 'A quién; omítelo si es a todos.',
        },
      },
      required: [],
      additionalProperties: false,
    },
    roles: ['ARRENDADOR'],
    borrador: true,
  },
  {
    nombre: 'preparar_arreglo',
    descripcion:
      'Prepara el borrador de una solicitud de arreglo para que la persona la revise en la app.',
    parametros: {
      type: 'object',
      properties: {
        descripcion: {
          type: 'string',
          description: 'El daño, con las palabras de la persona.',
        },
        urgencia: {
          type: 'string',
          description: 'Qué tan urgente es.',
          enum: Object.values(UrgenciaMantenimiento),
        },
        contrato_id: contratoId.properties.contrato_id,
      },
      required: [],
      additionalProperties: false,
    },
    roles: ['INQUILINO'],
    borrador: true,
  },
  {
    nombre: 'mis_contratos',
    descripcion: 'Lista los contratos vinculados del inquilino.',
    parametros: sinParametros,
    roles: ['INQUILINO'],
  },
  {
    nombre: 'mi_estado_de_cuenta',
    descripcion: 'Consulta el estado de cuenta de uno de tus contratos.',
    parametros: contratoId,
    roles: ['INQUILINO'],
  },
  {
    nombre: 'mis_pagos',
    descripcion: 'Lista tus pagos, opcionalmente filtrados por contrato.',
    parametros: { ...contratoId, required: [] },
    roles: ['INQUILINO'],
  },
  {
    nombre: 'mis_recibos',
    descripcion: 'Lista los recibos disponibles de uno de tus contratos.',
    parametros: contratoId,
    roles: ['INQUILINO'],
  },
  {
    nombre: 'mis_solicitudes',
    descripcion:
      'Lista tus solicitudes de mantenimiento (arreglos), opcionalmente de un contrato: abiertas primero.',
    parametros: { ...contratoId, required: [] },
    roles: ['INQUILINO'],
  },
  {
    nombre: 'consultar_base_legal',
    descripcion: 'Busca información legal verificada visible para tu rol.',
    parametros: {
      type: 'object',
      properties: {
        consulta: {
          type: 'string',
          description: 'Consulta de 2 a 300 caracteres.',
          minLength: 2,
          maxLength: 300,
        },
      },
      required: ['consulta'],
      additionalProperties: false,
    },
    roles: ['ARRENDADOR', 'INQUILINO'],
  },
];

export function comoRegistro(valor: unknown): Record<string, unknown> {
  return typeof valor === 'object' && valor !== null && !Array.isArray(valor)
    ? (valor as Record<string, unknown>)
    : {};
}
export function comoLista(valor: unknown): unknown[] {
  return Array.isArray(valor) ? valor : [];
}
export function texto(valor: unknown): string | null {
  return typeof valor === 'string' ? valor : null;
}
export function numero(valor: unknown): number | null {
  return typeof valor === 'number' && Number.isFinite(valor) ? valor : null;
}
/**
 * Un monto para el modelo: los centavos y, al lado, los pesos que puede copiar (el verificador de cifras solo
 * acepta campos *_cop). Lo que falta es null en los dos: nunca "$0".
 */
export function dinero<P extends string>(
  prefijo: P,
  valor: unknown,
): Record<`${P}_centavos`, number | null> & Record<`${P}_cop`, string | null> {
  const centavos = numero(valor);
  return {
    [`${prefijo}_centavos`]: centavos,
    [`${prefijo}_cop`]: centavos === null ? null : formatearCop(centavos),
  } as never;
}

const SOLO_DIA = /^\d{4}-\d{2}-\d{2}$/;

function comoFecha(valor: unknown): Date | null {
  if (!(valor instanceof Date) && typeof valor !== 'string') return null;
  if (typeof valor === 'string' && !/^\d{4}-\d{2}-\d{2}/.test(valor))
    return null;
  const f = new Date(valor);
  return Number.isNaN(f.getTime()) ? null : f;
}

/** Una columna `@db.Date` o un período (medianoche UTC): el día tal cual, "AAAA-MM-DD". */
export function fechaDeDia(valor: unknown): string | null {
  return comoFecha(valor)?.toISOString().slice(0, 10) ?? null;
}

/** Un instante (`generado_en`, `emitido_en`, `creado_en`…): el día de Bogotá en que ocurrió. */
export function fechaDeInstante(valor: unknown): string | null {
  const f = comoFecha(valor);
  if (f === null) return null;
  // Un texto que ya es un día no se convierte: correrlo daría el día anterior.
  if (typeof valor === 'string' && SOLO_DIA.test(valor)) return valor;
  return fechaDeDia(hoyEnBogota(f));
}

/** Un nombre escrito por una persona, sin el teléfono, la cédula o el correo que le hayan puesto. */
function nombreLimpio(valor: unknown): string | null {
  return ocultarDatosPersonales(texto(valor) ?? '') || null;
}

export function mapearMorosos(valor: unknown): Record<string, unknown>[] {
  return comoLista(valor).map((item) => {
    const r = comoRegistro(item);
    const unidad = comoRegistro(r.unidad);
    const inquilino = comoRegistro(r.inquilino);
    return {
      contratoId: texto(r.contrato_id),
      unidad: nombreLimpio(unidad.nombre),
      inquilino: nombreLimpio(inquilino.nombre),
      periodos: numero(r.periodos),
      ...dinero('saldo', r.monto_centavos),
      dias_mora: numero(r.dias_mora),
    };
  });
}
export function mapearContratosPorVencer(
  valor: unknown,
): Record<string, unknown>[] {
  return comoLista(valor).map((item) => {
    const r = comoRegistro(item);
    return {
      contratoId: texto(r.contrato_id),
      fecha_fin: fechaDeDia(r.fecha_fin),
      unidad: nombreLimpio(r.unidad),
    };
  });
}
/** Nada si no hay: los datos son los mismos de siempre. */
export const loDePrueba = (nombre: string, centavos: unknown) =>
  numero(centavos)
    ? { ...pesos(nombre, centavos), nota_de_prueba: NOTA_DE_PRUEBA }
    : {};
export function mapearPanel(valor: unknown): Record<string, unknown> {
  const r = comoRegistro(valor);
  const mora = comoRegistro(r.mora);
  const recaudo = comoRegistro(r.recaudo);
  const ocupacion = comoRegistro(r.ocupacion);
  const pendientes = comoRegistro(r.pendientes);
  const porVencer = comoRegistro(pendientes.contratos_por_vencer);
  const morosos = mapearMorosos(r.morosos);
  const vencimientos = mapearContratosPorVencer(porVencer.contratos);
  return {
    mes: texto(r.mes),
    calculado_para: texto(r.calculado_para),
    ...dinero('ingresos_mes', r.ingresos_mes_centavos),
    ...loDePrueba(
      'ingresos_mes_de_prueba',
      comoRegistro(r.de_prueba).ingresos_mes_centavos,
    ),
    mora: {
      contratos: mora.contratos,
      periodos: mora.periodos,
      ...dinero('total', mora.total_centavos),
    },
    morosos,
    contratos_por_vencer: {
      cantidad: porVencer.cantidad,
      contratos: vencimientos,
    },
    recaudo: {
      ...dinero('esperado', recaudo.esperado_centavos),
      ...dinero('aprobado', recaudo.aprobado_centavos),
      ...loDePrueba(
        'aprobado_de_prueba',
        comoRegistro(r.de_prueba).recaudo_aprobado_centavos,
      ),
      ...dinero('en_revision', recaudo.en_revision_centavos),
      ...dinero('sin_reportar', recaudo.sin_reportar_centavos),
    },
    ocupacion: {
      unidades: ocupacion.unidades,
      ocupadas: ocupacion.ocupadas,
      libres: ocupacion.libres,
      porcentaje: ocupacion.porcentaje,
    },
    pendientes: {
      comprobantes_por_validar: pendientes.comprobantes_por_validar,
      mantenimientos_pendientes: pendientes.mantenimientos_pendientes,
      solicitudes_abiertas: pendientes.solicitudes_abiertas,
    },
  };
}
/** Lo que falta del saldo de antes (BK1 F3): no es mora ni un mes. Sin saldo pendiente no se agrega nada. */
function saldoDeAntes(pendiente: unknown): Record<string, unknown> {
  const centavos = numero(pendiente);
  return centavos ? dinero('saldo_de_antes_por_pagar', centavos) : {};
}

/** Lo que no es de ningún mes. */
const SIN_MES: Partial<Record<string, string>> = {
  SALDO_ANTERIOR: 'SALDO_DE_ANTES',
  ARREGLO: 'ARREGLO',
  CUOTA_ACUERDO: 'CUOTA_DE_UN_ACUERDO',
} satisfies Record<Exclude<ConceptoPago, 'CANON'>, string>;

function periodoDePago(
  r: Record<string, unknown>,
): { periodo: string | null } | { periodo: null; concepto: string } {
  const concepto = SIN_MES[String(r.concepto)];
  return concepto
    ? { periodo: null, concepto }
    : { periodo: fechaDeDia(r.periodo) };
}

export function mapearPagos(valor: unknown): Record<string, unknown>[] {
  return comoLista(valor).map((item) => {
    const r = comoRegistro(item);
    const contrato = comoRegistro(r.contrato);
    // El nombre es la copia que guarda el contrato (`contrato.inquilino`).
    const inquilino = comoRegistro(contrato.inquilino ?? r.inquilino);
    const unidad = comoRegistro(contrato.unidad);
    return {
      pagoId: texto(r.id) ?? texto(r.pago_id),
      contratoId: texto(r.contrato_id) ?? texto(contrato.id),
      ...dinero('monto', r.monto_centavos),
      fecha: fechaDeDia(r.fecha_reportada),
      ...periodoDePago(r),
      ...(nombreLimpio(inquilino.nombre)
        ? { inquilino: nombreLimpio(inquilino.nombre) }
        : {}),
      ...(nombreLimpio(unidad.nombre)
        ? { unidad: nombreLimpio(unidad.nombre) }
        : {}),
      estado: texto(r.estado),
      ...(r.es_de_prueba === true
        ? { es_de_prueba: true, nota_de_prueba: NOTA_DE_PRUEBA }
        : {}),
    };
  });
}
export function mapearContratosArrendador(
  valor: unknown,
): Record<string, unknown>[] {
  return comoLista(valor).map((item) => {
    const r = comoRegistro(item);
    const unidad = comoRegistro(r.unidad);
    const inquilino = comoRegistro(r.inquilino);
    return {
      contratoId: texto(r.id),
      unidad: nombreLimpio(unidad.nombre),
      inquilino:
        nombreLimpio(inquilino.nombre) ?? nombreLimpio(r.inquilino_nombre),
      ...dinero('canon', r.canon_centavos),
      estado: texto(r.estado),
      fecha_fin: fechaDeDia(r.fecha_fin),
    };
  });
}
export function mapearContratosInquilino(
  valor: unknown,
): Record<string, unknown>[] {
  return comoLista(valor).map((item) => {
    const r = comoRegistro(item);
    const unidad = comoRegistro(r.unidad);
    return {
      contratoId: texto(r.id),
      unidad: nombreLimpio(unidad.nombre),
      tipo_unidad: texto(unidad.tipo),
      estado: texto(r.estado),
      fecha_inicio: fechaDeDia(r.fecha_inicio),
      fecha_fin: fechaDeDia(r.fecha_fin),
      estado_pago: texto(r.estado_pago),
    };
  });
}
export function mapearEstadoCuenta(valor: unknown): Record<string, unknown> {
  const r = comoRegistro(valor);
  const periodos = comoLista(r.periodos).map((item) => {
    const p = comoRegistro(item);
    const canon =
      numero(p.canonVigenteCentavos) ?? numero(p.canon_vigente_centavos);
    const pagado =
      numero(p.montoAprobadoCentavos) ?? numero(p.monto_aprobado_centavos);
    const descuento = numero(p.descuentoCentavos) ?? 0;
    const saldo =
      canon === null || pagado === null
        ? null
        : Math.max(0, canon - descuento - pagado);
    // Un mes que se paga en un acuerdo sin cuotas vencidas no es mora: para el modelo es otro estado.
    const sinMora = p.en_acuerdo === true && p.en_mora === false;
    const estado = texto(p.estado);
    return {
      periodo: fechaDeDia(p.periodo),
      fecha_limite: fechaDeDia(p.fechaLimite) ?? fechaDeDia(p.fecha_limite),
      estado:
        sinMora && (estado === 'VENCIDO' || estado === 'PARCIAL')
          ? 'EN_ACUERDO'
          : estado,
      ...dinero('canon', canon),
      ...(descuento > 0 ? dinero('descuento', descuento) : {}),
      ...dinero('pagado', pagado),
      ...dinero('saldo', saldo),
    };
  });
  const porPeriodoAscendente = [...periodos].sort((a, b) =>
    String(a.periodo).localeCompare(String(b.periodo)),
  );
  const periodoRelevante = porPeriodoAscendente.filter(
    (p) =>
      p.estado === 'VENCIDO' ||
      p.estado === 'PARCIAL' ||
      p.estado === 'EN_ACUERDO' ||
      p.estado === 'EN_REVISION',
  );
  const seleccion = periodoRelevante.slice(0, 12);
  const vencidos = periodos.filter((p) => p.estado === 'VENCIDO').length;
  const parciales = periodos.filter((p) => p.estado === 'PARCIAL').length;
  const pagados = periodos.filter((p) => p.estado === 'PAGADO').length;
  const enRevision = periodos.filter((p) => p.estado === 'EN_REVISION').length;
  // Un saldo que no se conoce deja el total sin dato: nunca se cuenta como cero.
  const saldoEnMora = periodos
    .filter((p) => p.estado === 'VENCIDO' || p.estado === 'PARCIAL')
    .reduce<number | null>(
      (s, p) =>
        s === null || p.saldo_centavos === null ? null : s + p.saldo_centavos,
      0,
    );
  const proximo =
    porPeriodoAscendente.find((p) => p.estado === 'PENDIENTE') ?? null;
  const pagadosOrdenados = porPeriodoAscendente.filter(
    (p) => p.estado === 'PAGADO',
  );
  const ultimoPagado = pagadosOrdenados[pagadosOrdenados.length - 1] ?? null;
  return {
    estado_pago: r.estadoPago ?? r.estado_pago,
    periodos_vencidos: vencidos,
    periodos_parciales: parciales,
    periodos_pagados: pagados,
    periodos_en_revision: enRevision,
    ...dinero('saldo_en_mora', saldoEnMora),
    ...saldoDeAntes(comoRegistro(r.saldo_anterior).pendiente),
    periodos: seleccion,
    proximo_periodo: proximo,
    ultimo_pagado: ultimoPagado,
    ...(periodoRelevante.length > seleccion.length ? { truncado: true } : {}),
  };
}
export function mapearDocumentos(valor: unknown): Record<string, unknown>[] {
  return comoLista(valor).map((item) => {
    const r = comoRegistro(item);
    return {
      documentoId: texto(r.id),
      tipo: texto(r.tipo),
      version: numero(r.version),
      generado_en: fechaDeInstante(r.generado_en),
    };
  });
}
export function mapearRecibos(valor: unknown): Record<string, unknown>[] {
  return comoLista(valor).map((item) => {
    const r = comoRegistro(item);
    const recibo = comoRegistro(r.recibo);
    return {
      pagoId: texto(r.pago_id),
      ...periodoDePago(r),
      ...dinero('monto', r.monto_centavos),
      ...(r.es_de_prueba === true
        ? { es_de_prueba: true, nota_de_prueba: NOTA_DE_PRUEBA }
        : {}),
      recibo: r.recibo
        ? {
            numero: texto(recibo.numero),
            etiqueta: texto(recibo.etiqueta),
            emitido_en: fechaDeInstante(recibo.emitido_en),
          }
        : null,
      // Emitido y con el archivo disponible (la URL firmada nunca sale de aquí).
      se_puede_abrir: Boolean(texto(recibo.url_firmada)),
    };
  });
}
export function mapearPazYSalvos(valor: unknown): Record<string, unknown>[] {
  return comoLista(valor).map((item) => {
    const r = comoRegistro(item);
    return {
      documentoId: texto(r.id),
      numero: numero(r.numero),
      etiqueta: texto(r.etiqueta),
      fecha_corte: fechaDeDia(r.fecha_corte),
      emitido_en: fechaDeInstante(r.emitido_en),
      anulado: typeof r.anulado === 'boolean' ? r.anulado : null,
    };
  });
}

/** Largo máximo de la descripción de una solicitud que se le entrega al modelo. */
export const MAXIMO_DESCRIPCION = 160;

/** Solo el *_cop de un monto: lo que el modelo puede copiar. Lo que falta es null. */
export function pesos<P extends string>(
  prefijo: P,
  valor: unknown,
): Record<`${P}_cop`, string | null> {
  const centavos = numero(valor);
  return {
    [`${prefijo}_cop`]: centavos === null ? null : formatearCop(centavos),
  } as never;
}

/** La descripción la escribió otra persona: sin enlaces ni datos personales ANTES de recortarla. */
export function mapearSolicitudes(valor: unknown): Record<string, unknown>[] {
  return comoLista(valor).map((item) => {
    const r = comoRegistro(item);
    const unidad = comoRegistro(r.unidad);
    const descripcion = texto(r.descripcion);
    return {
      unidad: nombreLimpio(unidad.nombre),
      inmueble: texto(comoRegistro(unidad.inmueble).direccion),
      urgencia: texto(r.urgencia),
      estado: texto(r.estado),
      fecha: fechaDeInstante(r.creado_en),
      descripcion:
        descripcion === null
          ? null
          : recortarEtiqueta(
              ocultarDatosPersonales(reemplazarUrls(descripcion)),
              MAXIMO_DESCRIPCION,
            ),
    };
  });
}

/** Inmuebles con sus unidades; `estado` es el del panel. */
export function mapearInmuebles(valor: unknown): Record<string, unknown>[] {
  return comoLista(valor).map((item) => {
    const r = comoRegistro(item);
    return {
      direccion: texto(r.direccion),
      ciudad: texto(r.ciudad),
      unidades: comoLista(r.unidades).map((u) => {
        const unidad = comoRegistro(u);
        return {
          unidad_id: texto(unidad.id),
          nombre: nombreLimpio(unidad.nombre),
          tipo: texto(unidad.tipo),
          ...pesos('canon_base', unidad.canon_base_centavos),
          estado: texto(unidad.estado),
        };
      }),
    };
  });
}

/** El año del panel tal cual (`anio` y `por_inmueble`): aquí no se calcula ninguna cifra. */
export function mapearIngresosDelAnio(valor: unknown): Record<string, unknown> {
  const r = comoRegistro(valor);
  const anio = comoRegistro(r.anio);
  return {
    anio: numero(anio.anio),
    ...pesos('total_anio', anio.total_actual_centavos),
    ...loDePrueba(
      'pagos_de_prueba',
      comoRegistro(r.de_prueba).total_anio_centavos,
    ),
    ...pesos('total_anio_anterior', anio.total_anterior_centavos),
    variacion_porcentual: numero(anio.variacion_porcentual),
    nota: 'Pagos aprobados, por la fecha en que se pagaron. total_anio_anterior va del 1 de enero al mismo día del año pasado.',
    por_mes: comoLista(anio.meses).map((item) => {
      const m = comoRegistro(item);
      return {
        mes: texto(m.mes),
        ...pesos('ingresos', m.actual_centavos),
        ...pesos('anio_anterior', m.anterior_centavos),
      };
    }),
    por_inmueble: comoLista(r.por_inmueble).map((item) => {
      const i = comoRegistro(item);
      return {
        direccion: texto(i.direccion),
        ...pesos('ingresos_anio', i.ingresos_anio_centavos),
      };
    }),
  };
}

const SIN_TOPE: Record<string, { explicacion: string; falta: string | null }> =
  {
    NO_APLICA: {
      explicacion:
        'El tope legal es solo para vivienda: esta unidad es un local, un parqueadero o de uso comercial.',
      falta: null,
    },
    SIN_AVALUO: {
      explicacion:
        'No se puede calcular porque el inmueble no tiene guardado su avalúo.',
      falta: 'El avalúo catastral del inmueble y su año.',
    },
    PARTE_DEL_INMUEBLE: {
      explicacion:
        'La unidad es solo una parte del inmueble y no existe una fórmula oficial para repartir el tope entre sus unidades.',
      falta: null,
    },
  };

/** Respuesta de `TopeCanonService` con el motivo explicado. Solo para el arrendador (D-24). */
export function mapearTope(valor: unknown): Record<string, unknown> {
  const r = comoRegistro(valor);
  const motivo = texto(r.motivo_sin_tope);
  return {
    aplica: typeof r.aplica === 'boolean' ? r.aplica : null,
    ...pesos('tope', r.tope_centavos),
    base: texto(r.base),
    avaluo_anio: numero(r.avaluo_anio),
    motivo,
    explicacion: motivo ? (SIN_TOPE[motivo]?.explicacion ?? null) : null,
    dato_que_falta: motivo ? (SIN_TOPE[motivo]?.falta ?? null) : null,
    advertencias: comoLista(r.advertencias).filter(
      (a) => typeof a === 'string',
    ),
  };
}
