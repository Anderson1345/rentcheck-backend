import { sumar } from '../common/sumar';
import { armarResumen, type DatosDelAnio } from './armar-resumen';
import { rangoDelAnio } from './rango-del-anio';

const dia = (texto: string) => new Date(`${texto}T00:00:00Z`);
const arreglo = (datos: object) => ({
  id: 'a',
  titulo: null,
  inmueble_id: 'casa',
  unidad: 'Principal',
  dia: dia('2030-02-10'),
  costo_centavos: 300,
  descontado_centavos: 0,
  pagado_por_inquilino_centavos: 0,
  gastado_centavos: 300,
  ...datos,
});
const DATOS: DatosDelAnio = {
  rango: rangoDelAnio(2030, dia('2030-03-15')),
  inmuebles: [
    { id: 'casa', direccion: 'Calle 1' },
    { id: 'local', direccion: 'Calle 2' },
    { id: 'lote', direccion: 'Calle 3' },
  ],
  recibido: new Map([
    ['casa', [1000, 1100, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
    ['local', [0, 0, 500, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
  ]),
  gastos: [
    {
      inmueble_id: 'local',
      unidad: null,
      categoria: 'PREDIAL',
      en_que: 'Predial',
      valor_centavos: 900,
      dia: dia('2030-03-01'),
    },
    {
      inmueble_id: 'casa',
      unidad: 'Principal',
      categoria: 'ARREGLO',
      en_que: 'Chapa',
      valor_centavos: 50,
      dia: dia('2030-02-28'),
    },
  ],
  arreglos: [
    arreglo({}),
    arreglo({ costo_centavos: null, gastado_centavos: 0 }),
    arreglo({ costo_centavos: 0, gastado_centavos: 0 }),
  ],
  arreglos_sin_fecha: 1,
};

describe('El resumen del año (BK4 J2)', () => {
  const resumen = armarResumen(DATOS);

  it('recibido − gastado = lo que quedó, que puede ser negativo', () => {
    expect(resumen).toMatchObject({
      anio: 2030,
      hasta: '2030-03-15',
      recibido_centavos: 2600,
      gastado_centavos: 1250,
      quedo_centavos: 1350,
    });
    expect(resumen.por_inmueble).toMatchObject([
      { quedo_centavos: 1750 },
      { quedo_centavos: -400 },
      { recibido_centavos: 0, gastado_centavos: 0, quedo_centavos: 0 },
    ]);
  });

  it('las tres particiones suman el total', () => {
    const { por_inmueble, por_mes } = resumen;
    const particiones: Omit<(typeof por_mes)[number], 'mes'>[][] = [
      por_inmueble,
      por_mes,
    ];
    for (const partes of particiones) {
      for (const campo of [
        'recibido_centavos',
        'gastado_centavos',
        'quedo_centavos',
      ] as const) {
        expect(sumar(partes.map((p) => p[campo]))).toBe(resumen[campo]);
      }
    }
    expect(sumar(resumen.por_categoria.map((c) => c.gastado_centavos))).toBe(
      resumen.gastado_centavos,
    );
    expect(resumen.por_categoria).toContainEqual({
      categoria: 'ARREGLO',
      gastado_centavos: 350,
    });
  });

  it('solo sin costo anotado se cuenta aparte; uno que no costó nada sí tiene costo', () => {
    expect(resumen.arreglos).toMatchObject({
      sin_costo: 1,
      sin_fecha: 1,
      gastado_centavos: 300,
    });
    expect(resumen.arreglos.con_costo).toHaveLength(2);
  });

  it('el año en curso llega hasta este mes; uno pasado, hasta diciembre, y uno futuro no existe', () => {
    expect(resumen.por_mes.map((m) => m.mes)).toEqual([
      '2030-01',
      '2030-02',
      '2030-03',
    ]);
    const pasado = armarResumen({
      ...DATOS,
      rango: rangoDelAnio(2029, dia('2030-03-15')),
    });
    expect(pasado.por_mes).toHaveLength(12);
    expect(pasado.hasta).toBe('2029-12-31');
    expect(() => rangoDelAnio(2031, dia('2030-12-31'))).toThrow();
  });
});
