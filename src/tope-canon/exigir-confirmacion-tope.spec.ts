import { ConflictException } from '@nestjs/common';
import { exigirConfirmacionSiSuperaTope } from './exigir-confirmacion-tope';
import type { RespuestaTopeCanon } from './resolver-tope-unidad';

function tope(topeCentavos: number | null): RespuestaTopeCanon {
  return {
    aplica: true,
    tope_centavos: topeCentavos,
    base: topeCentavos === null ? null : 'DOS_VECES_AVALUO',
    motivo_sin_tope: topeCentavos === null ? 'SIN_AVALUO' : null,
    avaluo_anio: null,
    advertencias: [],
  };
}

function capturar(fn: () => void): ConflictException {
  try {
    fn();
  } catch (e) {
    return e as ConflictException;
  }
  throw new Error('Se esperaba un ConflictException');
}

describe('exigirConfirmacionSiSuperaTope', () => {
  it('sin tope (sin avalúo) no hace nada: los contratos de hoy se crean igual', () => {
    expect(() =>
      exigirConfirmacionSiSuperaTope(999_999_999, tope(null), undefined),
    ).not.toThrow();
  });

  it('un canon igual o menor que el tope pasa sin confirmación', () => {
    expect(() =>
      exigirConfirmacionSiSuperaTope(80_000_000, tope(80_000_000), undefined),
    ).not.toThrow();
    expect(() =>
      exigirConfirmacionSiSuperaTope(79_999_900, tope(80_000_000), undefined),
    ).not.toThrow();
  });

  it('un canon por encima del tope lanza 409 CANON_SUPERA_TOPE_LEGAL con tope y canon en detalles', () => {
    const error = capturar(() =>
      exigirConfirmacionSiSuperaTope(80_000_100, tope(80_000_000), undefined),
    );
    expect(error).toBeInstanceOf(ConflictException);
    expect(error.getStatus()).toBe(409);
    expect(error.getResponse()).toMatchObject({
      codigo: 'CANON_SUPERA_TOPE_LEGAL',
      detalles: { tope_centavos: 80_000_000, canon_centavos: 80_000_100 },
    });
  });

  it('solo confirmar_supera_tope === true deja pasar (false o ausente no)', () => {
    expect(() =>
      exigirConfirmacionSiSuperaTope(90_000_000, tope(80_000_000), true),
    ).not.toThrow();
    expect(() =>
      exigirConfirmacionSiSuperaTope(90_000_000, tope(80_000_000), false),
    ).toThrow(ConflictException);
    expect(() =>
      exigirConfirmacionSiSuperaTope(90_000_000, tope(80_000_000), undefined),
    ).toThrow(ConflictException);
  });

  it('el mensaje advierte y no habla de bloqueo', () => {
    const error = capturar(() =>
      exigirConfirmacionSiSuperaTope(90_000_000, tope(80_000_000), undefined),
    );
    const cuerpo = error.getResponse() as { mensaje: string };
    expect(cuerpo.mensaje).toContain('confirmar_supera_tope');
    expect(cuerpo.mensaje).toContain('$800.000');
    expect(cuerpo.mensaje).toContain('$900.000');
  });
});
