import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Cada `PrismaService` es un cliente de base de datos completo: su motor en memoria y su grupo de
 * conexiones. Con uno por módulo (28), el servidor arrancaba en 520 MB y abría hasta 111 conexiones;
 * Render da 512 MB y la base, 15 conexiones: el proceso moría a los pocos segundos de uso (25/12/2026).
 */
function modulos(carpeta: string): string[] {
  return readdirSync(carpeta, { withFileTypes: true }).flatMap((entrada) => {
    const ruta = join(carpeta, entrada.name);
    if (entrada.isDirectory()) return modulos(ruta);
    return entrada.name.endsWith('.module.ts') ? [ruta] : [];
  });
}

describe('Un solo cliente de base de datos', () => {
  const raiz = join(__dirname, '..');

  it('solo PrismaModule declara PrismaService; los demás módulos lo reciben de él', () => {
    const otros = modulos(raiz)
      .filter((ruta) => !ruta.endsWith('prisma.module.ts'))
      .filter((ruta) => readFileSync(ruta, 'utf8').includes('PrismaService'));

    expect(otros).toEqual([]);
  });

  it('nadie más crea un PrismaClient dentro de src', () => {
    const archivos = (carpeta: string): string[] =>
      readdirSync(carpeta, { withFileTypes: true }).flatMap((entrada) => {
        const ruta = join(carpeta, entrada.name);
        if (entrada.isDirectory()) return archivos(ruta);
        return /(?<!\.spec)\.ts$/.test(entrada.name) ? [ruta] : [];
      });
    const conCliente = archivos(raiz).filter((ruta) =>
      /new PrismaClient\(|new PrismaPg\(/.test(readFileSync(ruta, 'utf8')),
    );

    expect(conCliente.map((ruta) => ruta.slice(raiz.length + 1))).toEqual([
      join('prisma', 'prisma.service.ts'),
    ]);
  });
});
