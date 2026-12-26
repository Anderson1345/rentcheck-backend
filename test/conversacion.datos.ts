import { randomUUID } from 'crypto';
import { inicioDelDiaBogota } from '../src/common/hoy-bogota.util';
import {
  type AnuncioDePrueba,
  anuncioPublicado,
  type QuienBusca,
  quienBusca,
} from './helpers/anuncio.helper';
import type { AppDePrueba } from './helpers/app-de-prueba';
import { Escenario, idDe } from './helpers/escenario';
import { enDias } from './helpers/fechas.helper';

export const HORA_MS = 3_600_000;
export const RECIBE = 'Eustaquio, el de la portería';
/** Los celulares que ponen los helpers a cada cuenta. */
export const CELULAR_DE_QUIEN_BUSCA = '3167778899';
export const CELULAR_DE_QUIEN_ARRIENDA = '3001234567';

export const pregunta = (mensaje = 'Hola, ¿todavía está libre?') => ({
  personas: 2,
  mascota: 'GATO',
  codeudor: 'LO_BUSCO',
  mudanza_desde: enDias(20),
  mensaje,
});

/** Dentro de tantas horas, sin segundos: así vuelve igual a como se mandó. */
export const enHoras = (horas: number): string => {
  const instante = new Date(Date.now() + horas * HORA_MS);
  instante.setUTCSeconds(0, 0);
  return instante.toISOString();
};

export interface VisitaDeRespuesta {
  id: string;
  estado: string;
  horarios: string[];
  escogido: string | null;
  cancelada_por_ti: boolean | null;
  lugar?: Record<string, unknown> | null;
  recibe?: string;
  con_otra_visita?: string[];
}
export interface Conversacion {
  id: string;
  estado: string;
  motivo_cierre: string | null;
  sin_leer: number;
  toca: string;
  la_bloqueaste: boolean;
  compartiste_whatsapp: boolean;
  whatsapp: string | null;
  ultimo_mensaje: Mensaje;
  visita: VisitaDeRespuesta | null;
  anuncio: Record<string, unknown>;
  quien_busca: Record<string, unknown>;
}
export interface Mensaje {
  id: string;
  mio: boolean;
  texto: string;
  borrado: boolean;
  creado_en: string;
}
export interface Detalle extends Conversacion {
  mensajes: Mensaje[];
  siguiente_cursor: string | null;
  hay_mas_nuevos: boolean;
  aviso_no_pagues: boolean;
}

type Lado = 'arrienda' | 'busca';

/** Quien arrienda, quien busca, un anuncio y su conversación, para hablarle a la API como cada uno. */
export class Conversando {
  private constructor(
    readonly prueba: AppDePrueba,
    readonly e: Escenario,
    readonly anuncio: AnuncioDePrueba,
    readonly persona: QuienBusca,
    readonly id: string,
  ) {}

  static async crear(
    prueba: AppDePrueba,
    e: Escenario,
    {
      anuncio,
      persona,
      mensaje,
    }: {
      anuncio?: AnuncioDePrueba;
      persona?: QuienBusca;
      mensaje?: string;
    } = {},
  ): Promise<Conversando> {
    const cual = anuncio ?? (await anuncioPublicado(e));
    const quien = persona ?? (await quienBusca(e));
    const r = await e
      .post(
        `/portal/anuncios/${cual.codigo}/preguntar`,
        pregunta(mensaje),
        quien.token,
      )
      .expect(201);
    return new Conversando(prueba, e, cual, quien, idDe(r));
  }

  token = (lado: Lado) =>
    lado === 'arrienda' ? this.e.token : this.persona.token;
  ruta = (lado: Lado, resto = '') =>
    `${lado === 'arrienda' ? '' : '/inquilino'}/conversaciones/${this.id}${resto}`;

  post = (lado: Lado, resto: string, cuerpo: object = {}) =>
    this.e.post(this.ruta(lado, resto), cuerpo, this.token(lado));
  escribir = (lado: Lado, texto: string, clave: string = randomUUID()) =>
    this.post(lado, '/mensajes', { texto }).set('Idempotency-Key', clave);
  ver = async (lado: Lado, query = ''): Promise<Detalle> =>
    (await this.e.get(this.ruta(lado, query), this.token(lado)).expect(200))
      .body as Detalle;

  proponer = (horarios: string[] = [enHoras(24), enHoras(48)]) =>
    this.post('arrienda', '/visitas', { horarios, recibe: RECIBE });
  /** La visita en pie, recién propuesta. */
  propuesta = async (horarios?: string[]): Promise<VisitaDeRespuesta> =>
    ((await this.proponer(horarios).expect(201)).body as Conversacion).visita!;
  escoger = (visita: VisitaDeRespuesta, horario = visita.horarios[0]) =>
    this.post('busca', `/visitas/${visita.id}/escoger`, { horario });
  confirmada = async (horarios?: string[]): Promise<VisitaDeRespuesta> =>
    (
      (await this.escoger(await this.propuesta(horarios)).expect(200))
        .body as Conversacion
    ).visita!;
  cancelar = (lado: Lado, visita: VisitaDeRespuesta) =>
    this.post(lado, `/visitas/${visita.id}/cancelar`);

  avisos = (lado: Lado, soloSinLeer = false) =>
    this.prueba.prisma.alerta.findMany({
      where: {
        conversacion_id: this.id,
        ...(lado === 'arrienda'
          ? { arrendador_id: this.e.arrendadorId }
          : { inquilino_id: this.persona.id }),
        ...(soloSinLeer ? { leida: false } : {}),
      },
      orderBy: { creado_en: 'asc' },
      select: { tipo: true, mensaje: true, leida: true },
    });
  hechos = async (): Promise<string[]> =>
    (
      await this.prueba.prisma.hecho.findMany({
        where: { despues: { path: ['conversacion'], equals: this.id } },
        orderBy: { secuencia: 'asc' },
        select: { tipo: true, despues: true },
      })
    ).map(({ tipo, despues }) => {
      const { estado } = despues as { estado?: string };
      return estado ? `${tipo}:${estado}` : tipo;
    });
}

/** Mueve la hora de una visita ya confirmada al pasado, sin tocar el reloj. */
export const yaPaso = (prueba: AppDePrueba, visitaId: string) =>
  prueba.prisma.visita.update({
    where: { id: visitaId },
    data: { escogido: new Date(Date.now() - HORA_MS) },
  });

/** A tal hora de Bogotá, dentro de tantos días: mañana o después siempre falta más de una hora. */
export const elDia = (dias: number, hora = 10): Date =>
  new Date(
    inicioDelDiaBogota(new Date(`${enDias(dias)}T00:00:00Z`)).getTime() +
      hora * HORA_MS,
  );
