import { CanalDesactivado, CanalFalso, crearCanalPush } from './canales';
import { CanalExpo } from './canal-expo';
import { leerConfiguracionPush } from './push.config';

describe('leerConfiguracionPush', () => {
  it.each([undefined, '', '  '])(
    'sin variable (%p) está apagado',
    (PUSH_PROVEEDOR) => {
      const canal = crearCanalPush(leerConfiguracionPush({ PUSH_PROVEEDOR }));
      expect(canal).toBeInstanceOf(CanalDesactivado);
      expect(canal.disponible()).toBe(false);
    },
  );

  it('crea el canal que se pide', () => {
    const crear = (PUSH_PROVEEDOR: string) =>
      crearCanalPush(leerConfiguracionPush({ PUSH_PROVEEDOR }));
    expect(crear('expo')).toBeInstanceOf(CanalExpo);
    expect(crear('falso')).toBeInstanceOf(CanalFalso);
  });

  it('un valor inválido, o «falso» en producción, impiden el arranque', () => {
    expect(() => leerConfiguracionPush({ PUSH_PROVEEDOR: 'otro' })).toThrow(
      /PUSH_PROVEEDOR/,
    );
    expect(() =>
      leerConfiguracionPush({
        PUSH_PROVEEDOR: 'falso',
        NODE_ENV: 'production',
      }),
    ).toThrow(/producción/);
  });
});
