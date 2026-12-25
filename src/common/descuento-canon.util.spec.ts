import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  calcularCuenta,
  derivarEstadoPagoContrato,
} from './estado-cuenta.util';
import { repartirDescuento, saldoAFavorDe } from './descuento-canon.util';
import { resumirDeuda } from './deuda-contrato.util';

const mes = (anio: number, m: number) => new Date(Date.UTC(anio, m, 1));
const CANON = 1_000_000;
const contrato = {
  fecha_inicio: mes(2031, 0),
  fecha_fin: new Date(Date.UTC(2031, 11, 31)),
  dia_pago: 5,
  canon_centavos: CANON,
  cuentas_desde: null,
};
const pago = (m: number, monto = CANON) => ({
  periodo: mes(2031, m),
  estado: 'APROBADO' as const,
  monto_centavos: monto,
  medio: null,
  concepto: 'CANON' as const,
});
const sumar = (filas: { valor_centavos: number }[]) =>
  filas.reduce((s, f) => s + f.valor_centavos, 0);

/** Generador determinista: los mismos casos en cada corrida. */
function azar(semilla: number) {
  let s = semilla;
  return (max: number) => {
    s = (s * 1_103_515_245 + 12_345) % 2_147_483_648;
    return s % max;
  };
}

describe('repartirDescuento (BK2 G3)', () => {
  const HOY = new Date(Date.UTC(2031, 2, 10));

  it('empieza en el primer mes sin pagar y no pasa del 30 % del canon de cada mes', () => {
    const periodos = calcularCuenta(
      contrato,
      [],
      [pago(0)],
      { descuentos_canon: [], acuerdos_pago: [] },
      HOY,
    );
    expect(
      repartirDescuento({
        valor_centavos: 700_000,
        periodos,
        canon_centavos: CANON,
        desde: contrato.fecha_inicio,
        por_revisar: [],
        descuentos: [],
      }),
    ).toEqual([
      { periodo: mes(2031, 1), valor_centavos: 300_000 },
      { periodo: mes(2031, 2), valor_centavos: 300_000 },
      { periodo: mes(2031, 3), valor_centavos: 100_000 },
    ]);
  });

  it('salta un mes con un pago por revisar, aunque sea en efectivo', () => {
    const periodos = calcularCuenta(
      contrato,
      [],
      [pago(0)],
      { descuentos_canon: [], acuerdos_pago: [] },
      HOY,
    );
    const [primero] = repartirDescuento({
      valor_centavos: 100_000,
      periodos,
      canon_centavos: CANON,
      desde: contrato.fecha_inicio,
      por_revisar: [mes(2031, 1)],
      descuentos: [],
    })!;
    expect(primero.periodo).toEqual(mes(2031, 2));
  });

  it('lo que no cabe en un tiempo razonable no se reparte', () => {
    expect(
      repartirDescuento({
        valor_centavos: 100_000_000,
        periodos: [],
        canon_centavos: 1_000,
        desde: mes(2031, 0),
        por_revisar: [],
        descuentos: [],
      }),
    ).toBeNull();
  });

  it('casos generados: la suma es exacta y ningún mes pasa del 30 % ni de lo que falta', () => {
    const n = azar(7);
    for (let caso = 0; caso < 400; caso += 1) {
      const canon = 500_000 + n(300_000_000);
      const pagos = [0, 1, 2]
        .filter(() => n(2) === 0)
        .map((m) => pago(m, n(3) === 0 ? canon : n(canon)));
      const previos = [0, 1, 2, 3, 4]
        .filter(() => n(3) === 0)
        .map((m) => ({
          periodo: mes(2031, m),
          valor_centavos: n(Math.floor(canon * 0.3)),
        }));
      const cuenta = { ...contrato, canon_centavos: canon };
      const periodos = calcularCuenta(
        cuenta,
        [],
        pagos,
        { descuentos_canon: previos, acuerdos_pago: [] },
        HOY,
      );
      const valor = 1 + n(canon * 4);
      const reparto = repartirDescuento({
        valor_centavos: valor,
        periodos,
        canon_centavos: canon,
        desde: contrato.fecha_inicio,
        por_revisar: [],
        descuentos: previos,
      })!;
      expect(sumar(reparto)).toBe(valor);
      const claves = reparto.map((r) => r.periodo.getTime());
      expect(new Set(claves).size).toBe(claves.length);
      const todos = [...previos, ...reparto];
      for (const { periodo } of reparto) {
        const delMes = sumar(
          todos.filter((d) => d.periodo.getTime() === periodo.getTime()),
        );
        expect(delMes).toBeLessThanOrEqual(canon * 0.3);
        const antes = periodos.find(
          (p) => p.periodo.getTime() === periodo.getTime(),
        );
        if (antes) {
          expect(antes.estado).not.toBe('PAGADO');
          expect(delMes + antes.monto_aprobado_centavos).toBeLessThanOrEqual(
            canon,
          );
        }
      }
    }
  });
});

it('nadie calcula la cuenta de un contrato sin sus descuentos (BK2 G3)', () => {
  const raiz = join(__dirname, '..');
  const sinExtras = readdirSync(raiz, { recursive: true, encoding: 'utf8' })
    .filter((f) => f.endsWith('.ts') && !f.endsWith('.spec.ts'))
    .filter((f) =>
      /\bcalcularEstadoCuenta\(/.test(
        readFileSync(join(raiz, f), 'utf8').replace(/^\s*(\*|\/\/).*$/gm, ''),
      ),
    )
    .map((f) => f.replace(/\\/g, '/'));
  // La segunda es la vista previa del primer cobro: el contrato todavía no existe.
  expect(sinExtras.sort()).toEqual([
    'common/estado-cuenta.util.ts',
    'contrato/contrato.service.ts',
  ]);
});

describe('la cuenta con descuentos (BK2 G3)', () => {
  const HOY = new Date(Date.UTC(2031, 1, 20));
  const descuentos_canon = [
    { periodo: mes(2031, 0), valor_centavos: 300_000 },
    { periodo: mes(2031, 1), valor_centavos: 50_000 },
    { periodo: mes(2031, 2), valor_centavos: 20_000 },
  ];

  it('el mes queda pagado al recibir canon menos descuento, y la deuda cuenta lo mismo', () => {
    const con = (monto: number) =>
      calcularCuenta(
        contrato,
        [],
        [pago(0, monto)],
        { descuentos_canon, acuerdos_pago: [] },
        HOY,
      );
    expect(con(700_000)[0]).toMatchObject({
      estado: 'PAGADO',
      canon_vigente_centavos: CANON,
      descuento_centavos: 300_000,
      monto_aprobado_centavos: 700_000,
    });
    expect(con(699_999)[0].estado).toBe('PARCIAL');
    expect(resumirDeuda(con(600_000)).total_pendiente_centavos).toBe(
      100_000 + 950_000,
    );
    expect(derivarEstadoPagoContrato(con(700_000))).toBe('EN_MORA');
  });

  it('un aumento a mitad de los descuentos no cambia los meses pasados', () => {
    const antes = calcularCuenta(
      contrato,
      [],
      [pago(0, 700_000)],
      { descuentos_canon, acuerdos_pago: [] },
      HOY,
    );
    const despues = calcularCuenta(
      { ...contrato, canon_centavos: 1_100_000 },
      [
        {
          fecha_aplicacion: mes(2031, 1),
          canon_anterior_centavos: CANON,
          canon_nuevo_centavos: 1_100_000,
        },
      ],
      [pago(0, 700_000)],
      { descuentos_canon, acuerdos_pago: [] },
      HOY,
    );
    expect(despues[0]).toEqual(antes[0]);
    expect(despues[1]).toMatchObject({
      canon_vigente_centavos: 1_100_000,
      descuento_centavos: 50_000,
    });
  });

  it('un mes sin descuento no lleva el campo: la cuenta de siempre es idéntica', () => {
    const [primero] = calcularCuenta(
      contrato,
      [],
      [],
      { descuentos_canon: [], acuerdos_pago: [] },
      HOY,
    );
    expect(primero).not.toHaveProperty('descuento_centavos');
  });

  it('al terminar, lo que quedó para meses que no llegaron es saldo a favor', () => {
    const terminado = {
      ...contrato,
      fecha_fin: new Date(Date.UTC(2031, 1, 28)),
    };
    const periodos = calcularCuenta(
      terminado,
      [],
      [],
      { descuentos_canon, acuerdos_pago: [] },
      HOY,
    );
    expect(
      saldoAFavorDe('TERMINADO_ANTICIPADAMENTE', periodos, descuentos_canon),
    ).toBe(20_000);
    expect(saldoAFavorDe('ACTIVO', periodos, descuentos_canon)).toBe(0);
  });
});
