import { createHash } from 'crypto';
import { TEXTO_AUTORIZACION, VERSION_AUTORIZACION } from './autorizacion';
import { finDelPermiso } from './permiso';

describe('El permiso para ver un historial (BK4 J4)', () => {
  it('dura hasta el último instante del día de Bogotá que se escogió', () => {
    // 9 p. m. del 1 de marzo en Bogotá.
    const ahora = new Date('2026-03-02T02:00:00Z');
    expect(finDelPermiso(7, ahora)).toEqual(
      new Date('2026-03-09T04:59:59.999Z'),
    );
  });

  it('el texto de la autorización no cambia sin cambiar su versión', () => {
    const huella = createHash('sha256')
      .update(TEXTO_AUTORIZACION)
      .digest('hex')
      .slice(0, 16);
    expect([VERSION_AUTORIZACION, huella]).toEqual([
      '2027-01',
      '0f90aed1100555dd',
    ]);
  });
});
