import type { EstadoAcuerdoPago } from '@prisma/client';
import { fechaLargaBogota, montoEnPesos } from '../recibo/formato-recibo';
import { documento, escaparHtml } from '../recibo/verificacion-html';

/** Lo único que la página pública muestra de un acuerdo: ni nombres ni el lugar ni el valor de cada mes. */
export interface AcuerdoVerificado {
  etiqueta: string;
  aceptado_en: Date;
  estado: EstadoAcuerdoPago;
  total_centavos: number;
  cuotas: number;
  hash_sha256: string;
}

const ESTADO: Partial<Record<EstadoAcuerdoPago, [string, string]>> = {
  VIGENTE: ['ok', 'Vigente'],
  CUMPLIDO: ['ok', 'Cumplido'],
  REEMPLAZADO: ['sin', 'Cambiado por otro acuerdo'],
  TERMINADO: ['sin', 'Terminado antes de completarse'],
};

/** `null`: código inválido, inexistente o de otro documento. Se ven igual. */
export function paginaVerificacionAcuerdo(a: AcuerdoVerificado | null): string {
  if (!a) {
    return documento(
      'No encontrado',
      `<h1>No encontrado</h1>
<p class="estado sin">No encontrado</p>
<p>No encontramos un acuerdo de pago con ese código. Revisa que el enlace o el código QR estén completos.</p>`,
    );
  }
  const [clase, estado] = ESTADO[a.estado] ?? ['sin', 'No está vigente'];
  return documento(
    'Acuerdo de pago auténtico',
    `<h1>Acuerdo de pago auténtico</h1>
<p class="estado ${clase}">${estado}</p>
<p>Las dos partes lo aceptaron desde su cuenta de RentCheck.</p>
<dl>
<dt>Número de documento</dt><dd>${escaparHtml(a.etiqueta)}</dd>
<dt>Fecha en que se aceptó</dt><dd>${escaparHtml(fechaLargaBogota(a.aceptado_en))}</dd>
<dt>Total</dt><dd>${escaparHtml(montoEnPesos(a.total_centavos))} en ${a.cuotas} cuotas, sin intereses</dd>
<dt>Huella SHA-256 del PDF</dt><dd>${escaparHtml(a.hash_sha256)}</dd>
</dl>
<p class="nota">Este código prueba que RentCheck emitió el documento y que no se ha cambiado. No dice quién debe ni qué pasó con el contrato.</p>
<p class="nota">Para comprobar tu archivo, calcula su huella SHA-256 y compárala con la de arriba: deben ser idénticas.</p>`,
  );
}
