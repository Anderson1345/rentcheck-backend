import { Logger } from '@nestjs/common';
import { NovedadesDeAnuncio } from './novedades-anuncio';

describe('NovedadesDeAnuncio', () => {
  it('le cuenta a cada uno, y si uno falla los demás se enteran igual', async () => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const novedades = new NovedadesDeAnuncio();
    const vistos: string[] = [];
    novedades.alHaber(() => Promise.reject(new Error('se cayó')));
    novedades.alHaber((id) => {
      vistos.push(id);
      return Promise.resolve();
    });
    await expect(novedades.hubo('a1')).resolves.toBeUndefined();
    expect(vistos).toEqual(['a1']);
  });
});
