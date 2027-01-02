/** Cambiar cualquier palabra obliga a cambiar la versión (hay prueba): cada permiso guarda cuál se aceptó. */
export const VERSION_AUTORIZACION = '2027-01';

/** Lo que se lee antes de dejar ver el historial (R24). */
export const TEXTO_AUTORIZACION = [
  'Vas a dejar que quien arrienda este lugar vea cómo te ha ido en los arriendos que escojas.',
  'Ve el tipo de lugar y la zona, cuántos meses llevas o llevaste ahí y cuántos meses pagaste a tiempo, tarde, debes o están en un acuerdo de pago. Si tú quieres, también lo que opinó quien te arrendaba.',
  'No ve direcciones, nombres de quienes te han arrendado, valores ni desacuerdos.',
  'Solo lo ve esa persona, dentro de esta conversación y hasta el final del día que escojas. No lo puede descargar desde la app, pero sí lo puede leer y recordar.',
  'Lo puedes quitar cuando quieras. También se cierra si la conversación se cierra.',
  'Nadie te puede obligar a compartirlo.',
].join('\n\n');
