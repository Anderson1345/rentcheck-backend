import { type Entrada, PAGOS_A_TIEMPO } from './entrada';
import { textoPagosATiempo } from './textos-historia';

/** Un mes del estado de cuenta con los pagos que tuvo. */
export interface MesPagado {
  periodo: Date;
  a_tiempo: boolean;
  total_centavos: number;
  pagos: string[];
}

/** Lo que tiene un pago sin contratiempos. Cualquier otra cosa se cuenta completa. */
const SIN_NOVEDAD = new Set([
  'PAGO_REPORTADO',
  'PAGO_ANOTADO',
  'PAGO_APROBADO',
  'RECIBO_EMITIDO',
]);

/**
 * Junta en una sola entrada los meses seguidos (dos o más) que se pagaron a tiempo y sin novedad. Va donde quedó el
 * último. Un pago tarde, sin aprobar, anulado o en desacuerdo corta el grupo y sale con todo lo suyo.
 */
export function agruparPagosATiempo(
  entradas: Entrada[],
  meses: MesPagado[],
): Entrada[] {
  const dePago = new Map<string, Entrada[]>();
  for (const entrada of entradas) {
    if (!entrada.pago_id) continue;
    const suyas = dePago.get(entrada.pago_id) ?? [];
    dePago.set(entrada.pago_id, [...suyas, entrada]);
  }
  const suyas = (mes: MesPagado) =>
    mes.pagos.flatMap((id) => dePago.get(id) ?? []);
  const limpio = (mes: MesPagado) =>
    mes.a_tiempo &&
    suyas(mes).length > 0 &&
    suyas(mes).every((e) => SIN_NOVEDAD.has(e.tipo));

  const tramos: MesPagado[][] = [[]];
  for (const mes of [...meses].sort(
    (a, b) => a.periodo.getTime() - b.periodo.getTime(),
  )) {
    if (limpio(mes)) tramos.at(-1)!.push(mes);
    else tramos.push([]);
  }

  let resultado = entradas;
  for (const tramo of tramos) {
    if (tramo.length < 2) continue;
    const juntas = tramo.flatMap(suyas);
    const ultima = juntas.reduce((a, b) => (b.orden > a.orden ? b : a));
    const desde = tramo[0].periodo;
    const hasta = tramo.at(-1)!.periodo;
    const reconstruido = juntas.some((e) => e.reconstruido);
    const quitar = new Set(juntas);
    resultado = [
      ...resultado.filter((e) => !quitar.has(e)),
      {
        id: `${PAGOS_A_TIEMPO}:${hasta.toISOString().slice(0, 7)}`,
        tipo: PAGOS_A_TIEMPO,
        grupo: 'PAGOS',
        reconstruido,
        dia: ultima.dia,
        ocurrido_en: reconstruido ? null : ultima.ocurrido_en,
        actor: null,
        medio: null,
        texto: textoPagosATiempo(tramo.length, desde, hasta),
        lo_hizo: null,
        pago_id: null,
        solicitud_id: null,
        antes: null,
        despues: null,
        agrupados: {
          cantidad: tramo.length,
          desde,
          hasta,
          total_centavos: tramo.reduce((s, m) => s + m.total_centavos, 0),
        },
        orden: ultima.orden,
        secuencia: ultima.secuencia,
      },
    ];
  }
  return resultado;
}
