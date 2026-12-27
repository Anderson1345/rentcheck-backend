import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const SRC = join(__dirname, '..');

const archivos = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .filter((ruta) => ruta.endsWith('.ts') && !ruta.endsWith('.spec.ts'))
  .map((ruta) => join(SRC, ruta));

/** Cada `contrato.create...` con el código que le sigue hasta el próximo. */
function creaciones(codigo: string): string[] {
  return codigo
    .split(/\bcontrato\s*\.\s*(?=(?:create\w*|upsert)\s*\()/)
    .slice(1);
}

describe('Todo lugar que crea un contrato cierra el anuncio de la unidad (BK3 H7)', () => {
  const conCreacion = archivos
    .map((ruta) => ({
      ruta: relative(SRC, ruta),
      creadas: creaciones(readFileSync(ruta, 'utf8')),
    }))
    .filter(({ creadas }) => creadas.length > 0);

  it('son estos dos; si aparece otro, llama a alCrearContrato y agrégalo aquí y en test/anuncio-contrato', () => {
    expect(
      conCreacion.map(({ ruta, creadas }) => [ruta, creadas.length]).sort(),
    ).toEqual([
      ['contrato/arriendo-existente.service.ts', 1],
      ['contrato/contrato.service.ts', 1],
    ]);
  });

  it('cada uno llama a alCrearContrato después de crearlo', () => {
    for (const { ruta, creadas } of conCreacion) {
      for (const creada of creadas) {
        expect([ruta, /await alCrearContrato\(/.test(creada)]).toEqual([
          ruta,
          true,
        ]);
      }
    }
  });

  it('ni con SQL ni desde otra tabla', () => {
    for (const ruta of archivos) {
      const codigo = readFileSync(ruta, 'utf8');
      expect([relative(SRC, ruta), /INTO\s+"Contrato"/i.test(codigo)]).toEqual([
        relative(SRC, ruta),
        false,
      ]);
      expect([
        relative(SRC, ruta),
        /\bcontratos?:\s*\{\s*(?:create|connectOrCreate|upsert)/.test(codigo),
      ]).toEqual([relative(SRC, ruta), false]);
    }
  });
});
