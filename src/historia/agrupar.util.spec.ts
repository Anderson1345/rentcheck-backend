import { agruparPagosATiempo, type MesPagado } from './agrupar.util';
import { type Entrada, PAGOS_A_TIEMPO, reconstruida } from './entrada';

const mes = (n: number) => new Date(Date.UTC(2030, n - 1, 1));
const pago = (n: number, estado: 'APROBADO' | 'RECHAZADO' = 'APROBADO') =>
  reconstruida(
    'PAGO_REPORTADO',
    `p${n}`,
    new Date(Date.UTC(2030, n - 1, 3, 15)),
    {
      antes: null,
      despues: {
        estado,
        monto_centavos: 100,
        periodo: `2030-0${n}-01`,
        fecha_reportada: `2030-0${n}-03`,
        medio: null,
      },
    },
    { pago_id: `p${n}` },
  );
const pagado = (n: number, a_tiempo = true): MesPagado => ({
  periodo: mes(n),
  a_tiempo,
  total_centavos: 100,
  pagos: [`p${n}`],
});
const ids = (entradas: Entrada[]) => entradas.map((e) => e.id).sort();

describe('agrupar pagos a tiempo (BK1 F11)', () => {
  it('junta los meses seguidos y deja aparte lo demás', () => {
    const otra = reconstruida('CONTRATO_VINCULADO', 'c', mes(2), {
      antes: null,
      despues: null,
    });
    const todas = [pago(1), pago(2), pago(3), otra];
    const [suelta, grupo, ...mas] = agruparPagosATiempo(
      todas,
      [3, 1, 2].map((n) => pagado(n)),
    );
    expect(mas).toEqual([]);
    expect(suelta).toBe(otra);
    expect(grupo).toMatchObject({
      tipo: PAGOS_A_TIEMPO,
      reconstruido: true,
      ocurrido_en: null,
      actor: null,
      orden: todas[2].orden,
      agrupados: {
        cantidad: 3,
        desde: mes(1),
        hasta: mes(3),
        total_centavos: 300,
      },
    });
  });

  it('un mes tarde o con novedad corta el grupo y sale completo', () => {
    const anulado = reconstruida(
      'PAGO_ANULADO',
      'x',
      mes(4),
      {
        antes: { estado: 'APROBADO' },
        despues: {
          estado: 'ANULADO',
          monto_centavos: 100,
          periodo: '2030-04-01',
          fecha_reportada: '2030-04-03',
          medio: null,
          motivo: 'OTRO',
        },
      },
      { pago_id: 'p4' },
    );
    const todas = [1, 2, 3, 4, 5, 6].map((n) => pago(n)).concat(anulado);
    const resultado = agruparPagosATiempo(todas, [
      pagado(1),
      pagado(2),
      pagado(3, false),
      pagado(4),
      pagado(5),
      pagado(6),
    ]);
    expect(ids(resultado)).toEqual(
      [
        'PAGOS_A_TIEMPO:2030-02',
        'PAGOS_A_TIEMPO:2030-06',
        'PAGO_ANULADO:x',
        'PAGO_REPORTADO:p3',
        'PAGO_REPORTADO:p4',
      ].sort(),
    );
  });

  it('un solo mes a tiempo no se agrupa', () => {
    const todas = [pago(1), pago(2)];
    expect(agruparPagosATiempo(todas, [pagado(1), pagado(2, false)])).toEqual(
      todas,
    );
  });
});
