import { EstadoPago, Prisma, TipoHecho } from '@prisma/client';
import { terminosOriginales } from '../contrato/terminos-originales';
import { diaDeHecho, pagoEnHecho } from '../hecho/hecho.tipos';
import { type Entrada, reconstruida } from './entrada';

/** Lo que hay en las tablas para contar lo que pasó antes de que existiera el registro de hechos. */
export const SELECT_PARA_RECONSTRUIR = {
  id: true,
  creado_en: true,
  estado: true,
  canon_centavos: true,
  dia_pago: true,
  deposito_centavos: true,
  fecha_inicio: true,
  fecha_fin: true,
  vinculado_en: true,
  cancelado_en: true,
  terminacionAnticipadaSolicitada: true,
  terminacionAnticipadaSolicitadaEn: true,
  terminacionAnticipadaConfirmadaEn: true,
  terminacion_fecha_efectiva: true,
  aviso_no_renovacion: { select: { dado_en: true, cancelado_en: true } },
  incrementos_ipc: {
    select: {
      id: true,
      creado_en: true,
      fecha_aplicacion: true,
      canon_anterior_centavos: true,
      canon_nuevo_centavos: true,
      porcentaje_ipc_aplicado: true,
    },
  },
  prorrogas: {
    select: {
      id: true,
      creado_en: true,
      fecha_aplicacion: true,
      fecha_fin_anterior: true,
      fecha_fin_nueva: true,
      meses: true,
      tipo: true,
    },
  },
  pagos: {
    select: {
      id: true,
      creado_en: true,
      estado: true,
      monto_centavos: true,
      periodo: true,
      fecha_reportada: true,
      medio: true,
      concepto: true,
    },
  },
  documentos_emitidos: {
    select: {
      id: true,
      tipo: true,
      numero: true,
      emitido_en: true,
      fecha_corte: true,
      pago_id: true,
    },
  },
  fotos_inventario: { select: { id: true, momento: true, creado_en: true } },
} as const satisfies Prisma.ContratoSelect;

export type ContratoParaReconstruir = Prisma.ContratoGetPayload<{
  select: typeof SELECT_PARA_RECONSTRUIR;
}>;

export interface ArregloParaReconstruir {
  id: string;
  creado_en: Date;
  estado: 'PENDIENTE' | 'EN_PROCESO' | 'RESUELTO';
  urgencia: 'BAJO' | 'MEDIO' | 'ALTO';
}

export interface HechoDeAntes {
  tipo: TipoHecho;
  antes: unknown;
  pago_id: string | null;
  solicitud_id: string | null;
  documento_emitido_id: string | null;
  incremento_id: string | null;
  prorroga_id: string | null;
}

/**
 * Lo que está en las tablas y no tiene su hecho. Cada fila se busca por su propio vínculo: así un hecho y la fila de la
 * que sale nunca aparecen los dos.
 */
export function reconstruir(
  c: ContratoParaReconstruir,
  arreglos: ArregloParaReconstruir[],
  hechos: HechoDeAntes[],
): Entrada[] {
  const entradas: Entrada[] = [];
  const hay = (tipo: TipoHecho) => hechos.some((h) => h.tipo === tipo);

  if (!hay('CONTRATO_CREADO')) {
    const originales = terminosOriginales(c, c.incrementos_ipc, c.prorrogas);
    entradas.push(
      reconstruida('CONTRATO_CREADO', c.id, c.creado_en, {
        antes: null,
        despues: {
          estado: c.fecha_inicio > c.creado_en ? 'PROGRAMADO' : 'ACTIVO',
          canon_centavos: originales.canon_centavos,
          dia_pago: c.dia_pago,
          deposito_centavos: c.deposito_centavos,
          fecha_inicio: diaDeHecho(c.fecha_inicio),
          fecha_fin: diaDeHecho(originales.fecha_fin),
        },
      }),
    );
  }
  if (c.vinculado_en && !hay('CONTRATO_VINCULADO')) {
    entradas.push(
      reconstruida('CONTRATO_VINCULADO', c.id, c.vinculado_en, {
        antes: null,
        despues: null,
      }),
    );
  }
  if (c.cancelado_en && !hay('CONTRATO_CANCELADO')) {
    entradas.push(
      reconstruida('CONTRATO_CANCELADO', c.id, c.cancelado_en, {
        antes: { estado: 'PROGRAMADO' },
        despues: { estado: 'CANCELADO' },
      }),
    );
  }
  if (c.estado === 'VENCIDO' && !hay('CONTRATO_VENCIDO')) {
    entradas.push(
      reconstruida(
        'CONTRATO_VENCIDO',
        c.id,
        c.fecha_fin,
        { antes: { estado: 'ACTIVO' }, despues: { estado: 'VENCIDO' } },
        { esDia: true },
      ),
    );
  }
  const efectiva = c.terminacion_fecha_efectiva;
  if (
    c.terminacionAnticipadaSolicitada &&
    c.terminacionAnticipadaSolicitadaEn &&
    efectiva &&
    !hay('TERMINACION_SOLICITADA')
  ) {
    entradas.push(
      reconstruida(
        'TERMINACION_SOLICITADA',
        c.id,
        c.terminacionAnticipadaSolicitadaEn,
        { antes: null, despues: { fecha_efectiva: diaDeHecho(efectiva) } },
      ),
    );
  }
  if (c.terminacionAnticipadaConfirmadaEn && !hay('TERMINACION_CONFIRMADA')) {
    entradas.push(
      reconstruida(
        'TERMINACION_CONFIRMADA',
        c.id,
        c.terminacionAnticipadaConfirmadaEn,
        {
          antes: null,
          despues: { fecha_efectiva: efectiva && diaDeHecho(efectiva) },
        },
      ),
    );
  }
  if (c.estado === 'TERMINADO_ANTICIPADAMENTE' && !hay('CONTRATO_TERMINADO')) {
    entradas.push(
      reconstruida(
        'CONTRATO_TERMINADO',
        c.id,
        efectiva ?? c.terminacionAnticipadaConfirmadaEn ?? c.fecha_fin,
        {
          antes: { estado: 'ACTIVO' },
          despues: { estado: 'TERMINADO_ANTICIPADAMENTE' },
        },
        { esDia: efectiva !== null },
      ),
    );
  }

  const aviso = c.aviso_no_renovacion;
  // La fila guarda solo el último aviso: si hay algún hecho del aviso, esa historia ya está contada.
  if (aviso && !hay('AVISO_NO_RENOVACION_DADO')) {
    const datos = {
      antes: null,
      despues: { fecha_fin: diaDeHecho(c.fecha_fin) },
    };
    entradas.push(
      reconstruida('AVISO_NO_RENOVACION_DADO', c.id, aviso.dado_en, datos),
    );
    if (aviso.cancelado_en && !hay('AVISO_NO_RENOVACION_CANCELADO')) {
      entradas.push(
        reconstruida(
          'AVISO_NO_RENOVACION_CANCELADO',
          c.id,
          aviso.cancelado_en,
          datos,
        ),
      );
    }
  }

  const con = (campo: keyof HechoDeAntes, tipo: TipoHecho) =>
    new Set(hechos.filter((h) => h.tipo === tipo).map((h) => h[campo]));
  const conIncremento = con('incremento_id', 'INCREMENTO_APLICADO');
  for (const i of c.incrementos_ipc) {
    if (conIncremento.has(i.id)) continue;
    entradas.push(
      reconstruida('INCREMENTO_APLICADO', i.id, i.creado_en, {
        antes: { canon_centavos: i.canon_anterior_centavos },
        despues: {
          canon_centavos: i.canon_nuevo_centavos,
          porcentaje: Number(i.porcentaje_ipc_aplicado),
          desde: diaDeHecho(i.fecha_aplicacion),
        },
      }),
    );
  }
  const conProrroga = con('prorroga_id', 'PRORROGA_APLICADA');
  for (const p of c.prorrogas) {
    if (conProrroga.has(p.id)) continue;
    entradas.push(
      reconstruida('PRORROGA_APLICADA', p.id, p.creado_en, {
        antes: { fecha_fin: diaDeHecho(p.fecha_fin_anterior) },
        despues: {
          fecha_fin: diaDeHecho(p.fecha_fin_nueva),
          meses: p.meses,
          tipo: p.tipo,
        },
      }),
    );
  }

  for (const pago of c.pagos) {
    const suyos = hechos.filter((h) => h.pago_id === pago.id);
    if (
      suyos.some(
        (h) => h.tipo === 'PAGO_REPORTADO' || h.tipo === 'PAGO_ANOTADO',
      )
    ) {
      continue;
    }
    // Si algo le pasó después con registro, aquí va como estaba antes de eso.
    const siguiente = suyos.find((h) => estadoAntes(h.antes));
    entradas.push(
      reconstruida(
        'PAGO_REPORTADO',
        pago.id,
        pago.creado_en,
        {
          antes: null,
          despues: pagoEnHecho({
            ...pago,
            estado: estadoAntes(siguiente?.antes) ?? pago.estado,
          }),
        },
        { pago_id: pago.id },
      ),
    );
  }
  const conRecibo = con('documento_emitido_id', 'RECIBO_EMITIDO');
  const conPazYSalvo = con('documento_emitido_id', 'PAZ_Y_SALVO_EMITIDO');
  for (const d of c.documentos_emitidos) {
    if (conRecibo.has(d.id) || conPazYSalvo.has(d.id)) continue;
    // Un acuerdo ya se cuenta con sus propios hechos.
    if (d.tipo === 'ACUERDO_PAGO') continue;
    entradas.push(
      d.tipo === 'RECIBO'
        ? reconstruida(
            'RECIBO_EMITIDO',
            d.id,
            d.emitido_en,
            { antes: null, despues: { numero: d.numero } },
            { pago_id: d.pago_id ?? undefined },
          )
        : reconstruida('PAZ_Y_SALVO_EMITIDO', d.id, d.emitido_en, {
            antes: null,
            despues: {
              numero: d.numero,
              fecha_corte: d.fecha_corte && diaDeHecho(d.fecha_corte),
            },
          }),
    );
  }

  const conArreglo = con('solicitud_id', 'ARREGLO_PEDIDO');
  for (const a of arreglos) {
    if (conArreglo.has(a.id)) continue;
    const siguiente = hechos.find(
      (h) => h.solicitud_id === a.id && h.tipo === 'ARREGLO_CAMBIO_ESTADO',
    );
    entradas.push(
      reconstruida(
        'ARREGLO_PEDIDO',
        a.id,
        a.creado_en,
        {
          antes: null,
          despues: {
            estado:
              (siguiente?.antes as { estado?: typeof a.estado } | undefined)
                ?.estado ?? a.estado,
            urgencia: a.urgencia,
          },
        },
        { solicitud_id: a.id },
      ),
    );
  }

  // El hecho de una foto no dice cuál es: las que sobran son las más viejas.
  const fotos = [...c.fotos_inventario].sort(
    (a, b) => a.creado_en.getTime() - b.creado_en.getTime(),
  );
  const conHecho = hechos.filter(
    (h) => h.tipo === 'FOTO_INVENTARIO_AGREGADA',
  ).length;
  for (const foto of fotos.slice(0, Math.max(0, fotos.length - conHecho))) {
    entradas.push(
      reconstruida('FOTO_INVENTARIO_AGREGADA', foto.id, foto.creado_en, {
        antes: null,
        despues: { momento: foto.momento },
      }),
    );
  }
  return entradas;
}

function estadoAntes(antes: unknown): EstadoPago | null {
  const estado = (antes as { estado?: string } | null | undefined)?.estado;
  return estado && estado in EstadoPago ? (estado as EstadoPago) : null;
}
