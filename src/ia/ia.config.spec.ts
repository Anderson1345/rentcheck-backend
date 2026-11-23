import { leerConfiguracionIa } from './ia.config';

describe('leerConfiguracionIa', () => {
  it('sin IA_PROVEEDOR (o vacía) la IA queda apagada, también en producción', () => {
    expect(leerConfiguracionIa({}).proveedor).toBeNull();
    expect(leerConfiguracionIa({ IA_PROVEEDOR: '   ' }).proveedor).toBeNull();
    expect(
      leerConfiguracionIa({ NODE_ENV: 'production' }).proveedor,
    ).toBeNull();
  });

  it('valores por defecto de tiempo y cuotas', () => {
    expect(leerConfiguracionIa({})).toMatchObject({
      tiempoMaximoMs: 10000,
      cuotaUsuarioDia: 120,
      cuotaGlobalDia: 800,
    });
  });

  it('falso no necesita clave y está permitido fuera de producción', () => {
    for (const NODE_ENV of [undefined, 'development', 'test']) {
      expect(
        leerConfiguracionIa({ IA_PROVEEDOR: 'falso', NODE_ENV }).proveedor,
      ).toBe('falso');
    }
  });

  it('falso en producción impide el arranque (devolvería datos inventados)', () => {
    expect(() =>
      leerConfiguracionIa({ IA_PROVEEDOR: 'falso', NODE_ENV: 'production' }),
    ).toThrow(/falso.*producci[oó]n/i);
  });

  it('un proveedor desconocido se rechaza nombrando la variable y las opciones', () => {
    expect(() => leerConfiguracionIa({ IA_PROVEEDOR: 'openai' })).toThrow(
      /IA_PROVEEDOR.*falso.*groq.*gemini/,
    );
  });

  it('groq exige GROQ_API_KEY y gemini exige GEMINI_API_KEY (solo la del proveedor elegido)', () => {
    expect(() => leerConfiguracionIa({ IA_PROVEEDOR: 'groq' })).toThrow(
      /GROQ_API_KEY/,
    );
    expect(() =>
      leerConfiguracionIa({ IA_PROVEEDOR: 'groq', GEMINI_API_KEY: 'g' }),
    ).toThrow(/GROQ_API_KEY/);
    expect(() => leerConfiguracionIa({ IA_PROVEEDOR: 'gemini' })).toThrow(
      /GEMINI_API_KEY/,
    );
    expect(
      leerConfiguracionIa({ IA_PROVEEDOR: 'groq', GROQ_API_KEY: 'gsk_x' }),
    ).toMatchObject({ proveedor: 'groq', apiKey: 'gsk_x' });
    expect(
      leerConfiguracionIa({ IA_PROVEEDOR: 'gemini', GEMINI_API_KEY: 'AIza_x' }),
    ).toMatchObject({ proveedor: 'gemini', apiKey: 'AIza_x' });
  });

  it('los errores nombran las variables pero nunca imprimen una clave', () => {
    const clave = 'gsk_clave_secreta_de_prueba';
    for (const env of [
      { IA_PROVEEDOR: 'openai', GROQ_API_KEY: clave },
      { IA_PROVEEDOR: 'gemini', GROQ_API_KEY: clave },
      { IA_PROVEEDOR: 'groq', GROQ_API_KEY: clave, IA_TIEMPO_MAXIMO_MS: 'x' },
    ]) {
      try {
        leerConfiguracionIa(env);
        throw new Error('debía fallar');
      } catch (error) {
        expect(String(error)).not.toContain(clave);
        expect(String(error)).not.toContain('debía fallar');
      }
    }
  });

  it('los modelos tienen valor por defecto y se cambian por variable', () => {
    const base = { IA_PROVEEDOR: 'groq', GROQ_API_KEY: 'gsk_x' };
    const porDefecto = leerConfiguracionIa(base);
    expect(porDefecto.modeloTexto).toBe('qwen/qwen3.8-27b');
    expect(porDefecto.modeloVision).toBe('qwen/qwen3.8-27b');
    const cambiado = leerConfiguracionIa({
      ...base,
      IA_MODELO_TEXTO: 'otro/texto',
      IA_MODELO_VISION: 'otro/vision',
    });
    expect(cambiado.modeloTexto).toBe('otro/texto');
    expect(cambiado.modeloVision).toBe('otro/vision');
    expect(
      leerConfiguracionIa({ IA_PROVEEDOR: 'gemini', GEMINI_API_KEY: 'k' })
        .modeloVision,
    ).toMatch(/^gemini-/);
  });

  it('tiempo y cuotas se leen de las variables y deben ser enteros positivos', () => {
    expect(
      leerConfiguracionIa({
        IA_TIEMPO_MAXIMO_MS: '5000',
        IA_CUOTA_USUARIO_DIA: '3',
        IA_CUOTA_GLOBAL_DIA: '10',
      }),
    ).toMatchObject({
      tiempoMaximoMs: 5000,
      cuotaUsuarioDia: 3,
      cuotaGlobalDia: 10,
    });
    for (const variable of [
      'IA_TIEMPO_MAXIMO_MS',
      'IA_CUOTA_USUARIO_DIA',
      'IA_CUOTA_GLOBAL_DIA',
    ]) {
      for (const malo of ['abc', '0', '-5', '2.5']) {
        expect(() => leerConfiguracionIa({ [variable]: malo })).toThrow(
          new RegExp(variable),
        );
      }
    }
  });
});
