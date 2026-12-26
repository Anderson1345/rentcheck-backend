import { NotFoundException } from '@nestjs/common';
import { portalActivo, PortalActivoGuard } from './portal-activo';

describe('PORTAL_ACTIVO', () => {
  it.each([[undefined], [''], ['si'], ['true'], ['cualquier cosa']])(
    'con %p está activo',
    (valor) => {
      expect(portalActivo({ PORTAL_ACTIVO: valor })).toBe(true);
    },
  );

  it.each([['no'], ['NO'], ['  no ']])('con %p está apagado', (valor) => {
    expect(portalActivo({ PORTAL_ACTIVO: valor })).toBe(false);
  });

  it('apagado, el guard responde 404', () => {
    const antes = process.env.PORTAL_ACTIVO;
    try {
      process.env.PORTAL_ACTIVO = 'no';
      expect(() => new PortalActivoGuard().canActivate()).toThrow(
        NotFoundException,
      );
    } finally {
      if (antes === undefined) delete process.env.PORTAL_ACTIVO;
      else process.env.PORTAL_ACTIVO = antes;
    }
  });
});
