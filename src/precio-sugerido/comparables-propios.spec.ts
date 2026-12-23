import { EstadoContrato, Prisma } from '@prisma/client';
import {
  type ContratoComparable,
  elegirComparablesPropios,
} from './comparables-propios';

// Función pura: el día de hoy se inyecta, así que estas fechas no se vuelven pasadas.
const HOY = new Date('2030-06-15T00:00:00.000Z');
const dia = (texto: string) => new Date(`${texto}T00:00:00.000Z`);
const CONSULTADA = { id: 'consultada', ciudad: 'Bogotá' };

function contrato(
  datos: Partial<Omit<ContratoComparable, 'unidad'>> & {
    ciudad?: string;
    metros?: number | null;
  } = {},
): ContratoComparable {
  const { ciudad = 'Bogotá', metros = 50, ...resto } = datos;
  return {
    unidad_id: 'otra',
    canon_centavos: 100_000_000,
    estado: EstadoContrato.ACTIVO,
    fecha_inicio: dia('2030-01-01'),
    fecha_fin: dia('2030-12-31'),
    terminacionAnticipadaConfirmadaEn: null,
    terminacion_fecha_efectiva: null,
    ...resto,
    unidad: {
      metros_cuadrados: metros === null ? null : new Prisma.Decimal(metros),
      inmueble: { ciudad },
    },
  };
}

const elegir = (...contratos: ContratoComparable[]) =>
  elegirComparablesPropios(contratos, CONSULTADA, HOY);

describe('elegirComparablesPropios', () => {
  it('un ACTIVO de otra unidad cuenta, con canon y área', () => {
    expect(elegir(contrato({ metros: 45.5 }))).toEqual([
      { origen: 'PROPIO', canon_centavos: 100_000_000, area_m2: 45.5 },
    ]);
  });

  it.each([null, 0])('área %s: se usa el canon, sin área', (metros) => {
    expect(elegir(contrato({ metros }))[0].area_m2).toBeNull();
  });

  it.each(['bogota', ' BOGOTÁ ', 'Bogota\u0301'])(
    'la misma ciudad escrita como "%s"',
    (ciudad) => expect(elegir(contrato({ ciudad }))).toHaveLength(1),
  );

  it('otra ciudad no cuenta', () => {
    expect(elegir(contrato({ ciudad: 'Medellín' }))).toEqual([]);
  });

  it.each([
    ['2029-06-15', 1],
    ['2029-06-14', 0],
  ])('vencido el %s: %i comparables (12 meses inclusive)', (fin, cuantos) => {
    const c = contrato({
      estado: EstadoContrato.VENCIDO,
      fecha_inicio: dia('2028-01-01'),
      fecha_fin: dia(fin),
    });
    expect(elegir(c)).toHaveLength(cuantos);
  });

  it('en una terminación anticipada manda la fecha efectiva, no la fecha de fin', () => {
    const terminado = (efectiva: string) =>
      contrato({
        estado: EstadoContrato.TERMINADO_ANTICIPADAMENTE,
        fecha_inicio: dia('2028-01-01'),
        fecha_fin: dia('2030-01-31'),
        terminacion_fecha_efectiva: dia(efectiva),
      });
    expect(elegir(terminado('2029-06-01'))).toEqual([]);
    expect(elegir(terminado('2029-07-01'))).toHaveLength(1);
  });

  it.each([EstadoContrato.CANCELADO, EstadoContrato.PROGRAMADO])(
    '%s nunca cuenta',
    (estado) => expect(elegir(contrato({ estado }))).toEqual([]),
  );

  it('uno por unidad: el más reciente, sin importar el orden de llegada', () => {
    const viejo = contrato({
      estado: EstadoContrato.VENCIDO,
      canon_centavos: 1,
      fecha_inicio: dia('2029-01-01'),
      fecha_fin: dia('2029-12-31'),
    });
    const nuevo = contrato({ canon_centavos: 2 });
    for (const orden of [
      [viejo, nuevo],
      [nuevo, viejo],
    ]) {
      expect(elegir(...orden).map((c) => c.canon_centavos)).toEqual([2]);
    }
  });

  it('la unidad consultada: ocupada no cuenta (tampoco su contrato anterior); desocupada sí', () => {
    const anterior = contrato({
      unidad_id: CONSULTADA.id,
      estado: EstadoContrato.VENCIDO,
      fecha_inicio: dia('2029-01-01'),
      fecha_fin: dia('2029-12-31'),
    });
    const actual = contrato({ unidad_id: CONSULTADA.id });
    expect(elegir(actual, anterior)).toEqual([]);
    expect(elegir(anterior)).toHaveLength(1);
  });

  it('un canon que no es positivo se ignora en vez de romper el cálculo', () => {
    expect(elegir(contrato({ canon_centavos: 0 }))).toEqual([]);
  });
});
