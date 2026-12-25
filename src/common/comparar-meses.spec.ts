import { compararMeses, type MesDeLaVentana } from './panel-arrendador.util';

type Contratos = Parameters<typeof compararMeses>[1];
const mes = (texto: string, actual: number, anterior: number) =>
  ({
    mes: texto,
    actual_centavos: actual,
    anterior_centavos: anterior,
    por_inmueble: [],
  }) satisfies MesDeLaVentana;
const conPagos = (...dias: string[]) =>
  [
    {
      pagos: dias.map((d) => ({
        estado: 'APROBADO',
        fecha_reportada: new Date(`${d}T00:00:00Z`),
      })),
    },
  ] as unknown as Contratos;

describe('compararMeses (BK2 G1)', () => {
  const ventana = [
    mes('2030-01', 5, 3),
    mes('2030-02', 7, 4),
    mes('2030-03', 9, 8),
  ];

  it('deja por fuera el mes en curso', () => {
    expect(compararMeses(ventana, conPagos('2028-01-05'))).toEqual({
      desde: '2030-01',
      hasta: '2030-02',
      meses: 2,
      actual_centavos: 12,
      anterior_centavos: 7,
    });
  });

  it('deja por fuera, en los dos años, los meses de antes del primer ingreso', () => {
    expect(compararMeses(ventana, conPagos('2029-02-20'))).toMatchObject({
      desde: '2030-02',
      meses: 1,
      actual_centavos: 7,
      anterior_centavos: 4,
    });
  });

  it('es null si no hay con qué comparar', () => {
    expect(compararMeses(ventana, conPagos('2029-03-01'))).toBeNull();
    expect(compararMeses(ventana, [])).toBeNull();
  });
});
