import { ConflictException } from '@nestjs/common';
import { ayudaEnCurso } from '../ayudante/contexto';
import { formatearCentavosAPesos } from '../contrato/plantillas-contrato';
import { superaTope } from './calcular-tope-canon';
import type { RespuestaTopeCanon } from './resolver-tope-unidad';

export const AVISO_TOPE_A_QUIEN_AYUDA =
  'Una vivienda tiene un tope legal para el arriendo y tú no puedes ver cuál es. Confirma con quien arrienda que este valor está bien.';

/**
 * D-23 (RP06-A): si el canon supera el tope legal se ADVIERTE y se pide confirmación explícita; no se
 * bloquea. Lanza 409 `CANON_SUPERA_TOPE_LEGAL` (con `tope_centavos` y `canon_centavos` en `detalles`,
 * el único campo extra que el filtro global de errores conserva) salvo que `confirmar` sea EXACTAMENTE
 * `true`. Sin tope (sin avalúo, no aplica o parte del inmueble) no hace nada.
 *
 * Usa `superaTope` de `calcular-tope-canon.ts`, que compara con `>`: un canon igual al tope pasa.
 *
 * A quien ayuda (BK4 J3) se le pide confirmar SIEMPRE, supere o no: el tope es el 1 % del avalúo, que no puede ver, y con un
 * error que solo saliera al pasarse lo encontraría probando valores.
 */
export function exigirConfirmacionSiSuperaTope(
  canonCentavos: number,
  tope: RespuestaTopeCanon,
  confirmar: boolean | undefined,
): void {
  if (confirmar === true) return;
  if (ayudaEnCurso()) {
    throw new ConflictException({
      codigo: 'CONFIRMA_EL_TOPE_LEGAL',
      mensaje: AVISO_TOPE_A_QUIEN_AYUDA,
      detalles: { canon_centavos: canonCentavos },
    });
  }
  if (!supera(canonCentavos, tope)) return;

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
