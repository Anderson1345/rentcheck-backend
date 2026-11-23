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
function texto(valor: unknown): string | null {
  return typeof valor === 'string' ? valor : null;
}
function numero(valor: unknown): number | null {
  return typeof valor === 'number' && Number.isFinite(valor) ? valor : null;
}
function fecha(valor: unknown): string | null {
  return valor instanceof Date
    ? valor.toISOString().slice(0, 10)
    : texto(valor);
}

export function mapearMorosos(valor: unknown): Record<string, unknown>[] {
  return comoLista(valor).map((item) => {
    const r = comoRegistro(item);
    const unidad = comoRegistro(r.unidad);
    const inquilino = comoRegistro(r.inquilino);
    const saldo = numero(r.monto_centavos) ?? 0;
    return {
      contratoId: texto(r.contrato_id),
      unidad: texto(unidad.nombre),
      inquilino: texto(inquilino.nombre),
      periodos: numero(r.periodos),
      saldo_centavos: saldo,
      saldo_cop: formatearCop(saldo),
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
      fecha_fin: texto(r.fecha_fin),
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
  const m = numero(mora.total_centavos) ?? 0;
  const ingresos = numero(r.ingresos_mes_centavos) ?? 0;
  return {
    mes: texto(r.mes),
    calculado_para: texto(r.calculado_para),
    ingresos_mes_centavos: ingresos,
    ingresos_mes_cop: formatearCop(ingresos),
    mora: {
      contratos: mora.contratos,
      periodos: mora.periodos,
      total_centavos: m,
      total_cop: formatearCop(m),
    },
    morosos,
    contratos_por_vencer: {
      cantidad: porVencer.cantidad,
      contratos: vencimientos,
    },
    recaudo: {
      esperado_centavos: recaudo.esperado_centavos,
      aprobado_centavos: recaudo.aprobado_centavos,
      en_revision_centavos: recaudo.en_revision_centavos,
      sin_reportar_centavos: recaudo.sin_reportar_centavos,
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
    const inquilino = comoRegistro(r.inquilino);
    const centavos = numero(r.monto_centavos) ?? 0;
    return {
      pagoId: texto(r.id) ?? texto(r.pago_id),
      contratoId: texto(r.contrato_id) ?? texto(contrato.id),
      monto_centavos: centavos,
      monto_cop: formatearCop(centavos),
      fecha: fecha(r.fecha_reportada),
      periodo: fecha(r.periodo),
      ...(texto(inquilino.nombre)
        ? { inquilino: texto(inquilino.nombre) }
        : {}),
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
    const centavos = numero(r.canon_centavos) ?? 0;
    return {
      contratoId: texto(r.id),
      unidad: texto(unidad.nombre),
      inquilino: texto(inquilino.nombre) ?? texto(r.inquilino_nombre),
      canon_centavos: centavos,
      canon_cop: formatearCop(centavos),
      estado: texto(r.estado),
      fecha_fin: fecha(r.fecha_fin),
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
      fecha_inicio: fecha(r.fecha_inicio),
      fecha_fin: fecha(r.fecha_fin),
      estado_pago: texto(r.estado_pago),
    };
  });
}
export function mapearEstadoCuenta(valor: unknown): Record<string, unknown> {
  const r = comoRegistro(valor);
  const periodos = comoLista(r.periodos).map((item) => {
    const p = comoRegistro(item);
    const canon =
      numero(p.canonVigenteCentavos) ?? numero(p.canon_vigente_centavos) ?? 0;
    const pagado =
      numero(p.montoAprobadoCentavos) ?? numero(p.monto_aprobado_centavos) ?? 0;
    const saldo = Math.max(0, canon - pagado);
    return {
      periodo: fecha(p.periodo),
      fecha_limite: fecha(p.fechaLimite) ?? fecha(p.fecha_limite),
      estado: texto(p.estado),
      canon_centavos: canon,
      canon_cop: formatearCop(canon),
      pagado_centavos: pagado,
      pagado_cop: formatearCop(pagado),
      saldo_centavos: saldo,
      saldo_cop: formatearCop(saldo),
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
  const saldoEnMora = periodos.reduce((s, p) => {
    if (p.estado !== 'VENCIDO' && p.estado !== 'PARCIAL') return s;
    return s + (typeof p.saldo_centavos === 'number' ? p.saldo_centavos : 0);
  }, 0);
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
    saldo_en_mora_centavos: saldoEnMora,
    saldo_en_mora_cop: formatearCop(saldoEnMora),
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
      generado_en: fecha(r.generado_en),
    };
  });
}
export function mapearRecibos(valor: unknown): Record<string, unknown>[] {
  return comoLista(valor).map((item) => {
    const r = comoRegistro(item);
    const recibo = comoRegistro(r.recibo);
    const monto = numero(r.monto_centavos) ?? 0;
    return {
      pagoId: texto(r.pago_id),
      periodo: fecha(r.periodo),
      monto_centavos: monto,
      monto_cop: formatearCop(monto),
      recibo: r.recibo
        ? {
            numero: texto(recibo.numero),
            etiqueta: texto(recibo.etiqueta),
            emitido_en: fecha(recibo.emitido_en),
          }
        : null,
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
      fecha_corte: fecha(r.fecha_corte),
      emitido_en: fecha(r.emitido_en),
      anulado: typeof r.anulado === 'boolean' ? r.anulado : null,
    };
  });
}
