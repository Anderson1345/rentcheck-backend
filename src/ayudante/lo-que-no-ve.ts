import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
  StreamableFile,
} from '@nestjs/common';
import type { PermisoAyudante } from '@prisma/client';
import { map } from 'rxjs';
import { ayudaEnCurso } from './contexto';

/**
 * Nunca le salen a quien ayuda, con ningún permiso: documentos de identidad, correos, los papeles que los llevan, la
 * matrícula, el avalúo y lo que lo revela (el tope legal es el 1 %), y los datos para recibir pagos. Por palabra y no por
 * lista: una columna nueva con uno de estos nombres queda tapada sin tocar nada. Tampoco el id de quien vive ahí: es el mismo
 * en todos sus contratos, y al hacer otro con un número diría si es el de esa persona (BK4 J7). Ni el código del contrato, tampoco
 * al crearlo: con él se entra como quien vive ahí a los papeles y a los datos para pagarle al dueño, que es quien lo entrega.
 */
const NUNCA =
  /cedula|documento|correo|contrasena|matricula|avaluo|valor_comercial|tope_(canon_)?centavos|recaudo|llave|fiador|pdf_contrato|codigo_acceso|^inquilino_id$/i;

/** Para el `omit` de un contrato: a dónde se paga y quién lo respalda ni se leen si pide quien ayuda. */
export const sinRecaudoNiFiador = () => {
  const ayudando = ayudaEnCurso() !== null;
  return { datos_recaudo: ayudando, datos_fiador_o_poliza: ayudando };
};

/** Solo con el permiso que lo necesita. */
const CON_PERMISO: Record<string, PermisoAyudante> = {
  // Para el mensaje de cobro.
  telefono: 'PAGOS',
  inquilino_telefono: 'PAGOS',
  estado_pago: 'PAGOS',
  saldo_anterior: 'PAGOS',
  saldo_anterior_centavos: 'PAGOS',
  // De `GET /contratos/por-decidir`.
  pagos: 'PAGOS',
  ultimos_12_meses: 'PAGOS',
  desacuerdos_abiertos: 'PAGOS',
  arreglos_abiertos: 'ARREGLOS',
  condicionesParticularesTexto: 'CONTRATOS',
};

export function seLeOculta(
  campo: string,
  permisos: readonly PermisoAyudante[],
): boolean {
  const permiso = Object.hasOwn(CON_PERMISO, campo) ? CON_PERMISO[campo] : null;
  return NUNCA.test(campo) || (permiso !== null && !permisos.includes(permiso));
}

const esObjeto = (valor: unknown): valor is object =>
  typeof valor === 'object' && valor !== null;

/** La respuesta tal como saldría en JSON, con null en lo que esa persona no puede ver. */
export function taparLoQueNoVe(
  respuesta: unknown,
  permisos: readonly PermisoAyudante[],
): unknown {
  if (respuesta === undefined || respuesta instanceof StreamableFile) {
    return respuesta;
  }
  return JSON.parse(JSON.stringify(respuesta), (campo, valor: unknown) => {
    if (seLeOculta(campo, permisos)) return null;
    return campo === 'inquilino' && esObjeto(valor) && 'id' in valor
      ? { ...valor, id: null }
      : valor;
  }) as unknown;
}

/**
 * La red de seguridad de todas las rutas que aceptan a quien ayuda (BK4 J3). Los servicios además no lo leen. Sin una
 * ayuda en curso la respuesta pasa intacta.
 */
@Injectable()
export class TaparLoQueNoVeInterceptor implements NestInterceptor {
  intercept(_: ExecutionContext, siguiente: CallHandler) {
    const ayuda = ayudaEnCurso();
    if (!ayuda) return siguiente.handle();
    return siguiente
      .handle()
      .pipe(map((valor) => taparLoQueNoVe(valor, ayuda.permisos)));
  }
}
