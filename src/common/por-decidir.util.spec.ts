import { TipoPlantillaContrato as P } from '@prisma/client';
import { ordenarPorDecidir, resumenPorDecidir } from './por-decidir.util';

const d = (texto: string) => new Date(`${texto}T00:00:00Z`);
const contrato = (
  id: string,
  fin: string,
  tipo_plantilla: P = P.VIVIENDA_URBANA_LEY_820,
) => ({ id, fecha_fin: d(fin), tipo_plantilla });

describe('contratos por decidir (BK1 F12)', () => {
  const contratos = [
    contrato('local', '2030-04-01', P.LOCAL_COMERCIAL),
    contrato('b', '2030-06-30'),
    contrato('a', '2030-05-31'),
  ];

  it('ordena por fecha límite; lo que no la tiene, por su fin', () => {
    expect(ordenarPorDecidir(contratos).map((c) => c.id)).toEqual([
      'a', // 28 de febrero
      'b', // 30 de marzo
      'local', // 1 de abril
    ]);
  });

  it('la fecha más cercana es la próxima que no ha pasado', () => {
    const el = (dia: string) => resumenPorDecidir(contratos, d(dia));
    expect(el('2030-02-01').fecha_limite_mas_cercana).toBe('2030-02-28');
    expect(el('2030-02-28').fecha_limite_mas_cercana).toBe('2030-02-28');
    expect(el('2030-03-01').fecha_limite_mas_cercana).toBe('2030-03-30');
    expect(el('2030-03-31')).toEqual({
      cantidad: 3,
      fecha_limite_mas_cercana: null,
    });
    expect(resumenPorDecidir([], d('2030-01-01'))).toEqual({
      cantidad: 0,
      fecha_limite_mas_cercana: null,
    });
  });
});
