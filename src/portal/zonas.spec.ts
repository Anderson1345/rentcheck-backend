import { LOCALIDADES_DE_BOGOTA } from './lugares';
import { armarZonas, type LugarConAnuncios } from './zonas';

const lugares: LugarConAnuncios[] = [
  { ciudad: 'Bogotá', localidad: 'Suba', barrio: 'Niza', anuncios: 2 },
  { ciudad: 'bogota d.c.', localidad: 'SUBA', barrio: 'niza', anuncios: 1 },
  { ciudad: 'Bogotá', localidad: 'usaquen', barrio: 'Cedritos', anuncios: 5 },
  {
    ciudad: 'Bogotá',
    localidad: 'Suba',
    barrio: 'Calle 5 # 3-21',
    anuncios: 1,
  },
  { ciudad: 'Rionegro', localidad: null, barrio: 'Centro', anuncios: 1 },
  { ciudad: 'Tunja', localidad: 'Norte', barrio: 'Centro', anuncios: 9 },
  { ciudad: 'Tunja', localidad: null, barrio: null, anuncios: 1 },
  {
    ciudad: 'Llama al 300 123 4567',
    localidad: null,
    barrio: 'X',
    anuncios: 1,
  },
];
const conAnuncios = <T extends { anuncios: number }>(lista: T[]) =>
  lista.filter(({ anuncios }) => anuncios > 0);

describe('Las zonas con anuncios (BK3 H4)', () => {
  it('junta las formas de escribir un lugar, cuenta y ordena', () => {
    const zonas = armarZonas(lugares);
    expect(zonas.ciudades).toEqual([
      { nombre: 'Tunja', anuncios: 10 },
      { nombre: 'Bogotá', anuncios: 9 },
      { nombre: 'Rionegro', anuncios: 1 },
    ]);
    expect(conAnuncios(zonas.localidades)).toEqual([
      { nombre: 'Norte', ciudad: 'Tunja', anuncios: 9 },
      { nombre: 'Usaquén', ciudad: 'Bogotá', anuncios: 5 },
      { nombre: 'Suba', ciudad: 'Bogotá', anuncios: 4 },
    ]);
    // Dos barrios con el mismo nombre en ciudades distintas son dos.
    expect(zonas.barrios).toEqual([
      { nombre: 'Centro', ciudad: 'Tunja', anuncios: 9 },
      { nombre: 'Cedritos', ciudad: 'Bogotá', anuncios: 5 },
      { nombre: 'Niza', ciudad: 'Bogotá', anuncios: 3 },
      { nombre: 'Centro', ciudad: 'Rionegro', anuncios: 1 },
    ]);
  });

  it('lo que alguien escribió con un celular o una dirección no sale', () => {
    expect(JSON.stringify(armarZonas(lugares))).not.toMatch(/# 3-21|4567/);
  });

  it('en Bogotá van siempre las 20 localidades; en otra ciudad, solo las suyas', () => {
    for (const ciudad of ['Bogotá', 'bogota', 'BOGOTÁ, D.C.']) {
      const { localidades } = armarZonas([], ciudad);
      expect(localidades.map(({ nombre }) => nombre).sort()).toEqual(
        [...LOCALIDADES_DE_BOGOTA].sort(),
      );
    }
    const deTunja = armarZonas(lugares, 'tunja');
    expect(deTunja.localidades).toEqual([
      { nombre: 'Norte', ciudad: 'Tunja', anuncios: 9 },
    ]);
    expect(deTunja.barrios).toEqual([
      { nombre: 'Centro', ciudad: 'Tunja', anuncios: 9 },
    ]);
    expect(deTunja.ciudades).toHaveLength(3);
    expect(armarZonas(lugares, 'Pasto').barrios).toEqual([]);
  });
});
