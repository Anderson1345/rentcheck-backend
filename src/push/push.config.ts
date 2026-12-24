export type ProveedorPush = 'desactivado' | 'falso' | 'expo';

export interface ConfiguracionPush {
  proveedor: ProveedorPush;
  /** Solo si el proyecto de Expo exige token para enviar. */
  tokenExpo?: string;
}

const PROVEEDORES: readonly ProveedorPush[] = ['desactivado', 'falso', 'expo'];

/**
 * Sin `PUSH_PROVEEDOR` (o vacía) los avisos al celular están apagados y no sale ninguna petición. Un valor inválido
 * impide el arranque; los mensajes nunca imprimen los valores.
 */
export function leerConfiguracionPush(
  env: Record<string, string | undefined>,
): ConfiguracionPush {
  const proveedor = (env.PUSH_PROVEEDOR?.trim() ||
    'desactivado') as ProveedorPush;
  if (!PROVEEDORES.includes(proveedor)) {
    throw new Error(
      `PUSH_PROVEEDOR no es válido: usa ${PROVEEDORES.join(', ')} (o deja la variable sin definir).`,
    );
  }
  if (proveedor === 'falso' && env.NODE_ENV === 'production') {
    throw new Error(
      'PUSH_PROVEEDOR=falso no se permite en producción: nadie recibiría los avisos.',
    );
  }
  const tokenExpo = env.EXPO_ACCESS_TOKEN?.trim();
  return proveedor === 'expo' && tokenExpo
    ? { proveedor, tokenExpo }
    : { proveedor };
}
