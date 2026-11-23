import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { PasoAsistente } from './paso-asistente';

async function valido(objeto: unknown): Promise<boolean> {
  const errores = await validate(plainToInstance(PasoAsistente, objeto), {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return errores.length === 0;
}

describe('PasoAsistente (esquema de cada paso del modelo)', () => {
  it('RESPONDER exige texto no vacío de hasta 1500 caracteres', async () => {
    expect(await valido({ tipo: 'RESPONDER', texto: 'Hola' })).toBe(true);
    expect(await valido({ tipo: 'RESPONDER' })).toBe(false);
    expect(await valido({ tipo: 'RESPONDER', texto: '' })).toBe(false);
    expect(await valido({ tipo: 'RESPONDER', texto: 'a'.repeat(1500) })).toBe(
      true,
    );
    expect(await valido({ tipo: 'RESPONDER', texto: 'a'.repeat(1501) })).toBe(
      false,
    );
    expect(await valido({ tipo: 'RESPONDER', texto: 42 })).toBe(false);
  });

  it('USAR_HERRAMIENTA exige el nombre de la herramienta; los parámetros son un objeto opcional', async () => {
    expect(
      await valido({ tipo: 'USAR_HERRAMIENTA', herramienta: 'resumen_panel' }),
    ).toBe(true);
    expect(
      await valido({
        tipo: 'USAR_HERRAMIENTA',
        herramienta: 'estado_cuenta_contrato',
        parametros: { contrato_id: 'abc' },
      }),
    ).toBe(true);
    expect(await valido({ tipo: 'USAR_HERRAMIENTA' })).toBe(false);
    expect(await valido({ tipo: 'USAR_HERRAMIENTA', herramienta: '' })).toBe(
      false,
    );
    expect(
      await valido({
        tipo: 'USAR_HERRAMIENTA',
        herramienta: 'x',
        parametros: 'texto',
      }),
    ).toBe(false);
    expect(
      await valido({
        tipo: 'USAR_HERRAMIENTA',
        herramienta: 'x',
        parametros: [1, 2],
      }),
    ).toBe(false);
  });

  it('el tipo solo puede ser RESPONDER o USAR_HERRAMIENTA', async () => {
    expect(await valido({ tipo: 'OTRA_COSA', texto: 'x' })).toBe(false);
    expect(await valido({ texto: 'x' })).toBe(false);
  });

  it('rechaza campos que no son del contrato', async () => {
    expect(
      await valido({ tipo: 'RESPONDER', texto: 'x', rol: 'ARRENDADOR' }),
    ).toBe(false);
  });
});
