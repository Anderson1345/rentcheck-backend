import { Prisma } from '@prisma/client';
import {
  type Modelo,
  MODELOS,
  tablasConPersonas,
} from '../../test/cuenta-portal.datos';
import {
  TABLAS_DE_LA_PERSONA,
  type TablaDeLaPersona,
} from './tablas-de-la-persona';

const DECIDIDAS: Record<string, TablaDeLaPersona | null> = TABLAS_DE_LA_PERSONA;
const sinDecidir = (modelos: readonly Modelo[]) =>
  tablasConPersonas(modelos).filter((tabla) => !DECIDIDAS[tabla]);
const id = { name: 'id', type: 'String', apunta: false };

describe('Lo que pasa con cada tabla en «mis datos» y en la baja (BK3 H8)', () => {
  it('toda tabla con algo de una persona está decidida, y no sobra ninguna', () => {
    expect(sinDecidir(MODELOS)).toEqual([]);
    expect(Object.keys(DECIDIDAS).sort()).toEqual(
      MODELOS.map(({ name }) => name).sort(),
    );
  });

  it('lee la base completa', () => {
    expect(MODELOS.map(({ name }) => name).sort()).toEqual(
      Object.keys(Prisma.ModelName).sort(),
    );
    for (const { fields } of MODELOS) expect(fields.length).toBeGreaterThan(1);
  });

  it.each([
    ['de una cuenta', { name: 'quien', type: 'Inquilino', apunta: true }],
    [
      'de algo que es de una cuenta',
      { name: 'mensaje', type: 'MensajeConversacion', apunta: true },
    ],
    [
      'con un dato suelto, sin relación',
      { name: 'correo', type: 'String', apunta: false },
    ],
  ])('una tabla nueva %s se nota', (_caso, campo) => {
    const nueva: Modelo = { name: 'TablaNueva', fields: [id, campo] };
    expect(sinDecidir([...MODELOS, nueva])).toEqual(['TablaNueva']);
  });

  it('lo que no sale o no se borra dice por qué, y lo que se vacía nombra columnas que existen', () => {
    for (const { name, fields } of MODELOS) {
      const tabla = DECIDIDAS[name];
      if (!tabla) continue;
      if ('no_sale' in tabla.mis_datos) {
        expect(tabla.mis_datos.no_sale.length).toBeGreaterThan(20);
      }
      for (const baja of Object.values(tabla.baja)) {
        if ('porque' in baja) {
          expect(baja.porque.length).toBeGreaterThan(20);
        }
        if (baja.hace === 'VACIA') {
          const columnas = new Set(fields.map((campo) => campo.name));
          expect(baja.columnas.filter((c) => !columnas.has(c))).toEqual([]);
          expect(baja.columnas.length).toBeGreaterThan(0);
        }
      }
    }
  });
});
