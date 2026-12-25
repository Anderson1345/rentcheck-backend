import { loQueCubrio } from '../common/acuerdo-cuenta.util';
import { resumirDeuda, sinPagar } from '../common/deuda-contrato.util';
import {
  calcularCuenta,
  derivarEstadoPagoContrato,
  type ExtrasDeCuenta,
} from '../common/estado-cuenta.util';
import { sumar } from '../common/sumar';
import { faltaDelMes } from '../common/valor-del-mes.util';
import {
  armarCuotas,
  type Deuda,
  escogerDeudas,
  huellaDeDeuda,
  ordenarDeudas,
  pagoPorMes,
} from './plan-acuerdo';

const dia = (mes: number, d = 1) => new Date(Date.UTC(2031, mes, d));
const HOY = dia(5, 10);
const CANON = 1_000_000;
const CONTRATO = {
  fecha_inicio: dia(0),
  fecha_fin: dia(23, 31),
  dia_pago: 5,
  canon_centavos: CANON,
  cuentas_desde: null,
};

/** Generador determinista: los mismos casos en cada corrida. */
function azar(semilla: number) {
  let s = semilla;
  return (max: number) => {
    s = (s * 1_103_515_245 + 12_345) % 2_147_483_648;
    return s % max;
  };
}

const codigoDe = (accion: () => unknown): string | undefined => {
  try {
    accion();
    return undefined;
  } catch (error) {
    return (error as { getResponse(): { codigo: string } }).getResponse()
      .codigo;
  }
};

type Acuerdo = ExtrasDeCuenta['acuerdos_pago'][number];
type PagoDirecto = Parameters<typeof calcularCuenta>[2][number];

const cuenta = (
  acuerdos_pago: Acuerdo[],
  pagos: PagoDirecto[] = [],
  hoy = HOY,
) =>
  calcularCuenta(
    CONTRATO,
    [],
    pagos,
    { descuentos_canon: [], acuerdos_pago },
    hoy,
  );
const deudasDe = (periodos: ReturnType<typeof cuenta>): Deuda[] =>
  sinPagar(periodos).map((p) => ({
    concepto: 'CANON',
    periodo: p.periodo,
    cobro_arreglo_id: null,
    valor_centavos: faltaDelMes(p),
    desde: p.fecha_limite,
    en_acuerdo: p.acuerdo !== undefined,
  }));
const acordar = (deudas: Deuda[], cantidad: number, id = 'a'): Acuerdo => ({
  id,
  estado: 'VIGENTE',
  cubiertos: deudas,
  cuotas: armarCuotas(
    sumar(deudas.map((d) => d.valor_centavos)),
    { iguales: { cantidad, primera: HOY } },
    HOY,
  ).map((c) => ({ ...c, id: `${id}-${c.numero}`, pagos: [] })),
});
const pagoDe = (
  monto_centavos: number,
  estado: 'APROBADO' | 'PENDIENTE' = 'APROBADO',
) => ({ estado, monto_centavos, medio: null });

describe('Acuerdo de pago: las cuotas (BK2 G5)', () => {
  it('lo cubierto, el total y la suma de las cuotas dan siempre lo mismo', () => {
    const al = azar(7);
    for (let i = 0; i < 400; i += 1) {
      const deudas = Array.from({ length: 1 + al(8) }, (_, n) => ({
        concepto: 'CANON' as const,
        periodo: dia(n),
        cobro_arreglo_id: null,
        valor_centavos: 100_000 + al(200_000_000),
        desde: dia(n, 5),
        en_acuerdo: false,
      }));
      const total = sumar(deudas.map((d) => d.valor_centavos));
      const cantidad = 2 + al(23);
      const cuotas = armarCuotas(
        total,
        { iguales: { cantidad, primera: dia(5, 10 + al(20)) } },
        HOY,
      );
      expect(cuotas).toHaveLength(cantidad);
      expect(sumar(cuotas.map((c) => c.valor_centavos))).toBe(total);
      const valores = cuotas.map((c) => c.valor_centavos);
      // Iguales: la diferencia es a lo sumo un peso, más los centavos sueltos del total.
      expect(Math.max(...valores) - Math.min(...valores)).toBeLessThan(200);
      // Lo que saldría cada mes suma las mismas cuotas.
      const meses = pagoPorMes(cuotas, CANON);
      expect(sumar(meses.map((m) => m.cuotas_centavos))).toBe(total);
    }
  });

  it('las escritas a mano suman exacto, van en orden y empiezan desde hoy', () => {
    const a = (valor_centavos: number, vence: Date) => ({
      valor_centavos,
      vence,
    });
    const armar = (cuotas: ReturnType<typeof a>[]) =>
      codigoDe(() => armarCuotas(300_000, { cuotas }, HOY));
    expect(armar([a(100_000, HOY), a(200_000, dia(6))])).toBeUndefined();
    expect(armar([a(100_000, HOY), a(200_100, dia(6))])).toBe(
      'CUOTAS_INVALIDAS',
    );
    expect(armar([a(100_000, dia(5, 9)), a(200_000, dia(6))])).toBe(
      'CUOTAS_INVALIDAS',
    );
    expect(armar([a(100_000, dia(6)), a(200_000, dia(6))])).toBe(
      'CUOTAS_INVALIDAS',
    );
    expect(armar([a(100_000, HOY), a(200_000, dia(90))])).toBe(
      'CUOTAS_INVALIDAS',
    );
    expect(codigoDe(() => armarCuotas(300_000, {}, HOY))).toBe(
      'CUOTAS_INVALIDAS',
    );
  });

  it('un mes sin cuotas también sale, con solo el arriendo', () => {
    expect(
      pagoPorMes(
        [
          { numero: 1, valor_centavos: 100, vence: dia(5, 20) },
          { numero: 2, valor_centavos: 200, vence: dia(7, 20) },
        ],
        CANON,
      ),
    ).toEqual(
      [
        ['2031-06', 100],
        ['2031-07', 0],
        ['2031-08', 200],
      ].map(([mes, cuotas]) => ({
        mes,
        arriendo_centavos: CANON,
        cuotas_centavos: cuotas,
        total_centavos: CANON + Number(cuotas),
      })),
    );
  });

  it('va de lo más viejo a lo más nuevo, y la huella cambia si cambia un valor', () => {
    const [saldo, enero, cobro, febrero] = (
      [
        ['SALDO_ANTERIOR', dia(11), null],
        ['CANON', dia(0, 5), null],
        ['ARREGLO', dia(0, 20), 'x'],
        ['CANON', dia(1, 5), null],
      ] as const
    ).map(([concepto, desde, cobro_arreglo_id]): Deuda => ({
      concepto,
      desde,
      cobro_arreglo_id,
      periodo: concepto === 'CANON' ? desde : null,
      valor_centavos: 100_000,
      en_acuerdo: false,
    }));
    expect(ordenarDeudas([febrero, cobro, enero, saldo])).toEqual([
      saldo,
      enero,
      cobro,
      febrero,
    ]);
    expect(huellaDeDeuda([saldo, enero])).toBe(huellaDeDeuda([saldo, enero]));
    expect(huellaDeDeuda([saldo, { ...enero, valor_centavos: 1 }])).not.toBe(
      huellaDeDeuda([saldo, enero]),
    );
    expect(
      escogerDeudas([saldo, { ...enero, en_acuerdo: true }], [saldo]).cubre,
    ).toHaveLength(2);
    expect(escogerDeudas([saldo], [febrero]).no_se_debe).toEqual([febrero]);
  });
});

describe('Acuerdo de pago: la cuenta (BK2 G5)', () => {
  it('sin acuerdos la cuenta es la de siempre', () => {
    expect(cuenta([])).toEqual(
      calcularCuenta(
        CONTRATO,
        [],
        [],
        { descuentos_canon: [], acuerdos_pago: [] },
        HOY,
      ),
    );
    expect(cuenta([])[0]).not.toHaveProperty('acuerdo');
  });

  it('lo cubierto no es mora mientras ninguna cuota esté vencida; con una, vuelve a serlo', () => {
    const deudas = deudasDe(cuenta([]));
    expect(deudas).toHaveLength(6);
    const acuerdo = acordar(deudas, 3);
    expect(derivarEstadoPagoContrato(cuenta([acuerdo]))).toBe('AL_DIA');
    expect(resumirDeuda(cuenta([acuerdo])).cantidad).toBe(0);
    // Un día después vence la primera (y el mes siguiente todavía no).
    const manana = dia(5, 11);
    const vencida = cuenta([acuerdo], [], manana);
    expect(derivarEstadoPagoContrato(vencida)).toBe('EN_MORA');
    expect(resumirDeuda(vencida).total_pendiente_centavos).toBe(6 * CANON);
    // Con un comprobante por revisar no está vencida; con un efectivo por confirmar, sí.
    const con = (medio: 'EFECTIVO' | null) => ({
      ...acuerdo,
      cuotas: acuerdo.cuotas.map((c, i) =>
        i === 0
          ? { ...c, pagos: [{ ...pagoDe(2 * CANON, 'PENDIENTE'), medio }] }
          : c,
      ),
    });
    expect(derivarEstadoPagoContrato(cuenta([con(null)], [], manana))).toBe(
      'AL_DIA',
    );
    expect(
      derivarEstadoPagoContrato(cuenta([con('EFECTIVO')], [], manana)),
    ).toBe('EN_MORA');
  });

  it('lo que falta por fuera del acuerdo sí es mora', () => {
    const [enero, ...otros] = deudasDe(cuenta([]));
    expect(derivarEstadoPagoContrato(cuenta([acordar(otros, 2)]))).toBe(
      'EN_MORA',
    );
    // Se acordó lo que faltaba tras un pago directo, y ese pago se anuló.
    const parcial = acordar(
      [{ ...enero, valor_centavos: 400_000 }, ...otros],
      2,
    );
    expect(derivarEstadoPagoContrato(cuenta([parcial]))).toBe('EN_MORA');
  });

  it('tras cualquier serie de pagos, anulaciones, cambios y terminaciones, lo pagado más lo que falta da el total', () => {
    const al = azar(99);
    const TOTAL = 6 * CANON;
    for (let caso = 0; caso < 200; caso += 1) {
      const acuerdos: Acuerdo[] = [acordar(deudasDe(cuenta([])), 2 + al(6))];
      for (let paso = 0; paso < 12; paso += 1) {
        const vigente = acuerdos.find((a) => a.estado === 'VIGENTE');
        const accion = al(10);
        const pagos = acuerdos.flatMap((a) => a.cuotas).flatMap((c) => c.pagos);
        if (accion < 6 && vigente) {
          const cuota = vigente.cuotas.find(
            (c) =>
              sumar(c.pagos.map((p) => p.monto_centavos)) < c.valor_centavos,
          );
          const falta = cuota
            ? cuota.valor_centavos -
              sumar(cuota.pagos.map((p) => p.monto_centavos))
            : 0;
          if (cuota) cuota.pagos.push(pagoDe(1 + al(falta)));
        } else if (accion < 8 && pagos.length > 0) {
          const anulado = pagos[al(pagos.length)];
          for (const c of acuerdos.flatMap((a) => a.cuotas)) {
            c.pagos = c.pagos.filter((p) => p !== anulado);
          }
        } else if (vigente) {
          vigente.estado = 'TERMINADO';
          const deudas = deudasDe(cuenta(acuerdos));
          const falta = sumar(deudas.map((d) => d.valor_centavos));
          if (al(2) === 1 && falta >= 100_000) {
            vigente.estado = 'REEMPLAZADO';
            acuerdos.push(acordar(deudas, 2 + al(6), `a${paso}`));
          }
        }
        const pagado = sumar(
          acuerdos
            .flatMap((a) => a.cuotas)
            .flatMap((c) => c.pagos)
            .map((p) => p.monto_centavos),
        );
        const periodos = cuenta(acuerdos);
        expect(sumar(periodos.map((p) => p.monto_aprobado_centavos))).toBe(
          pagado,
        );
        // El séptimo mes todavía no vence: no entra en ningún acuerdo.
        expect(pagado + sumar(periodos.slice(0, 6).map(faltaDelMes))).toBe(
          TOTAL,
        );
        for (const a of acuerdos) {
          const cubierto = loQueCubrio(a);
          // De lo más viejo a lo más nuevo: tras uno a medias, nada.
          const aMedias = cubierto.findIndex(
            (c) => c.abonado_centavos < c.valor_centavos,
          );
          if (aMedias >= 0) {
            expect(
              sumar(cubierto.slice(aMedias + 1).map((c) => c.abonado_centavos)),
            ).toBe(0);
          }
        }
      }
    }
  });
});
