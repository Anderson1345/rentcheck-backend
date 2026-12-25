import { Prisma } from '@prisma/client';
import { DATOS_POR_TABLA, VERSION_POLITICA } from './politica';
import { paginaPolitica } from './politica-html';

const SIN_RESPONSABLE = { nombre: null, correo: null };

describe('Política de datos personales', () => {
  it('cada tabla de la base está decidida: o se explica o no guarda datos de personas', () => {
    expect(Object.keys(DATOS_POR_TABLA).sort()).toEqual(
      Object.keys(Prisma.ModelName).sort(),
    );
    const pagina = paginaPolitica(SIN_RESPONSABLE);
    for (const fila of Object.values(DATOS_POR_TABLA)) {
      if (fila) expect(pagina).toContain(fila.que);
    }
  });

  it('sin responsable configurado lo dice y no inventa; con él, lo muestra escapado', () => {
    const sin = paginaPolitica(SIN_RESPONSABLE);
    expect(sin).toContain('El nombre del responsable todavía no está');
    expect(sin).toContain('El correo para consultas y reclamos todavía no');

    const con = paginaPolitica({
      nombre: 'Casa <Ríos>',
      correo: 'datos@ejemplo.invalid',
    });
    expect(con).toContain('Responsable: Casa &lt;Ríos&gt;.');
    expect(con).toContain('datos@ejemplo.invalid');
    expect(con).not.toContain('todavía no está publicado');
  });

  it('dice la versión, que es un borrador, los plazos de ley, la foto de la cédula y la inteligencia artificial', () => {
    const pagina = paginaPolitica(SIN_RESPONSABLE);
    for (const texto of [
      `Versión ${VERSION_POLITICA}`,
      'Borrador para revisión',
      'Ley 1581 de 2012',
      'máximo 10 días hábiles',
      'máximo 15 días hábiles',
      'foto de la cédula',
      'inteligencia artificial',
      'Superintendencia de Industria y Comercio',
    ]) {
      expect(pagina).toContain(texto);
    }
  });
});
