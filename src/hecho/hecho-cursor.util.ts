export interface PosicionHecho {
  ocurrido_en: Date;
  secuencia: bigint;
}

/** Cursor opaco de la lista de hechos: base64url de `<instante ISO>|<secuencia>` del último entregado. */
export function codificarCursorHecho(posicion: PosicionHecho): string {
  return Buffer.from(
    `${posicion.ocurrido_en.toISOString()}|${posicion.secuencia}`,
    'utf8',
  ).toString('base64url');
}

/** La posición de un cursor, o null si no es válido. */
export function decodificarCursorHecho(cursor: string): PosicionHecho | null {
  const partes = /^(\d{4}-\d{2}-\d{2}T[\d:.]{12}Z)\|(\d{1,18})$/.exec(
    Buffer.from(cursor, 'base64url').toString('utf8'),
  );
  if (!partes) {
    return null;
  }
  const ocurrido_en = new Date(partes[1]);
  return Number.isNaN(ocurrido_en.getTime())
    ? null
    : { ocurrido_en, secuencia: BigInt(partes[2]) };
}
