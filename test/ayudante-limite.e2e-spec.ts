import request from 'supertest';
import { AppDePrueba, levantarApp } from './helpers/app-de-prueba';

// BK4 J3: el límite por minuto va antes que el guardia de quien ayuda. Si fuera al revés, mandar el encabezado lo saltaría.
describe('El encabezado de ayuda no salta el límite de peticiones (e2e)', () => {
  let prueba: AppDePrueba;
  beforeAll(async () => {
    prueba = await levantarApp({ conLimite: true });
  });
  afterAll(() => prueba.cerrar());

  it.each(['/auth/capacidades', '/contratos'])('%s', async (ruta) => {
    const estados: number[] = [];
    for (let i = 0; i < 103; i += 1) {
      const r = await request(prueba.app.getHttpServer())
        .get(ruta)
        .set('X-Ayudo-A', 'inventado');
      estados.push(r.status);
    }
    expect(estados.slice(0, 100)).not.toContain(429);
    expect(estados.slice(100)).toEqual([429, 429, 429]);
  });
});
