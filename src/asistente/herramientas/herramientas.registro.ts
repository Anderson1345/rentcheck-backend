import { hoyEnBogota } from '../../common/hoy-bogota.util';
import { DefinicionHerramienta } from './herramientas.tipos';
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
    nombre: 'consultar_base_legal',
    descripcion: 'Busca información legal verificada visible para tu rol.',
    parametros: {
      type: 'object',
      properties: {
        consulta: {
          type: 'string',
          description: 'Consulta de 2 a 300 caracteres.',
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

export function mapearMorosos(valor: unknown): Record<string, unknown>[] {
  return comoLista(valor).map((item) => {
    const r = comoRegistro(item);
    const unidad = comoRegistro(r.unidad);
    const inquilino = comoRegistro(r.inquilino);
    return {
      contratoId: texto(r.contrato_id),
      unidad: texto(unidad.nombre),
      inquilino: texto(inquilino.nombre),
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
      unidad: texto(r.unidad),
    };
  });
}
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
      periodo: fechaDeDia(r.periodo),
      ...(texto(inquilino.nombre)
        ? { inquilino: texto(inquilino.nombre) }
        : {}),
      ...(texto(unidad.nombre) ? { unidad: texto(unidad.nombre) } : {}),
      estado: texto(r.estado),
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
      unidad: texto(unidad.nombre),
      inquilino: texto(inquilino.nombre) ?? texto(r.inquilino_nombre),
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
      unidad: texto(unidad.nombre),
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
    const saldo =
      canon === null || pagado === null ? null : Math.max(0, canon - pagado);
    return {
      periodo: fechaDeDia(p.periodo),
      fecha_limite: fechaDeDia(p.fechaLimite) ?? fechaDeDia(p.fecha_limite),
      estado: texto(p.estado),
      ...dinero('canon', canon),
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
      periodo: fechaDeDia(r.periodo),
      ...dinero('monto', r.monto_centavos),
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
