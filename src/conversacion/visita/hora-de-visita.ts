import { fechaDeAlerta } from '../../alerta/textos-alerta';
import { hoyEnBogota } from '../../common/hoy-bogota.util';

const HORA = new Intl.DateTimeFormat('es-CO', {
  timeZone: 'America/Bogota',
  hour: 'numeric',
  minute: '2-digit',
});

/** «10:00 a. m.», en hora de Bogotá. */
export const horaDeVisita = (horario: Date): string =>
  HORA.format(horario).replace(/\s/g, ' ');

/** «el 06/03/2027 a las 10:00 a. m.» */
export const cuandoEs = (horario: Date): string =>
  `el ${fechaDeAlerta(hoyEnBogota(horario))} a las ${horaDeVisita(horario)}`;
