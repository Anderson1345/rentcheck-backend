import { ConflictException } from '@nestjs/common';
import { formatearCentavosAPesos } from '../contrato/plantillas-contrato';
import { superaTope } from './calcular-tope-canon';
import type { RespuestaTopeCanon } from './resolver-tope-unidad';

/**
 * D-23 (RP06-A): si el canon supera el tope legal se ADVIERTE y se pide confirmación explícita; no se
 * bloquea. Lanza 409 `CANON_SUPERA_TOPE_LEGAL` (con `tope_centavos` y `canon_centavos` en `detalles`,
 * el único campo extra que el filtro global de errores conserva) salvo que `confirmar` sea EXACTAMENTE
 * `true`. Sin tope (sin avalúo, no aplica o parte del inmueble) no hace nada.
 *
 * Usa `superaTope` de `calcular-tope-canon.ts`, que compara con `>`: un canon igual al tope pasa.
 */
export function exigirConfirmacionSiSuperaTope(
  canonCentavos: number,
  tope: RespuestaTopeCanon,
  confirmar: boolean | undefined,
): void {
  if (!supera(canonCentavos, tope) || confirmar === true) return;

  throw new ConflictException({
    codigo: 'CANON_SUPERA_TOPE_LEGAL',
    mensaje:
      `El canon de ${formatearCentavosAPesos(canonCentavos)} supera el tope legal de ` +
      `${formatearCentavosAPesos(tope.tope_centavos ?? 0)} para esta vivienda. ` +
      'Si quieres continuar de todos modos, envía confirmar_supera_tope: true.',
    detalles: {
      tope_centavos: tope.tope_centavos,
      canon_centavos: canonCentavos,
    },
  });
}

/** ¿El canon supera el tope? (mismo criterio que la vista previa del incremento). */
export function supera(
  canonCentavos: number,
  tope: Pick<RespuestaTopeCanon, 'aplica' | 'tope_centavos'>,
): boolean {
  return superaTope(canonCentavos, {
    aplica: tope.aplica,
    topeCentavos: tope.tope_centavos,
    base: null,
    motivoSinTope: null,
    advertencias: [],
  });
}
