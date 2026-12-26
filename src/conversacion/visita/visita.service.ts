import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  EstadoVisita,
  Prisma,
  RolSolicitante,
  TipoAlerta,
} from '@prisma/client';
import {
  deArrendador,
  deInquilino,
  type QuienMira,
} from '../../common/quien-mira';
import { elArrendador, registrarHecho } from '../../hecho/registrar-hecho';
import { PrismaService } from '../../prisma/prisma.service';
import { avisarSiempre } from '../avisar';
import {
  laOtraParte,
  tomarConversacion,
  tomarParaEscribir,
} from '../conversacion-propia';
import type { ProponerVisitaDto } from '../dto/entrada.dto';
import { cerrarVisita, registrarCambio, VISITAS_EN_PIE } from './cerrar-visita';
import { cuandoEs } from './hora-de-visita';

const { ARRENDADOR, INQUILINO } = RolSolicitante;

const MINUTO_MS = 60_000;
const DESDE_MS = 60 * MINUTO_MS;
const DIAS_HACIA_ADELANTE = 30;
const HASTA_MS = DIAS_HACIA_ADELANTE * 24 * 60 * MINUTO_MS;

const yaCambio = () =>
  new ConflictException({
    codigo: 'VISITA_YA_CAMBIO',
    mensaje:
      'Esta visita ya cambió. Abre la conversación otra vez para ver cómo quedó.',
  });

/** Sin segundos, en orden y sin repetir. Se comprueban antes de abrir la transacción. */
function horariosEnOrden(pedidos: Date[]): Date[] {
  const alMinuto = (ms: number) => Math.floor(ms / MINUTO_MS) * MINUTO_MS;
  const ahora = alMinuto(Date.now());
  const horarios = pedidos.map((horario) => alMinuto(horario.getTime()));
  const detalles = [
    ...(new Set(horarios).size < horarios.length
      ? ['Los horarios deben ser distintos.']
      : []),
    ...(horarios.some((horario) => horario < ahora + DESDE_MS)
      ? ['Cada horario debe ser al menos dentro de una hora.']
      : []),
    ...(horarios.some((horario) => horario > ahora + HASTA_MS)
      ? [`Cada horario debe ser en los próximos ${DIAS_HACIA_ADELANTE} días.`]
      : []),
  ];
  if (detalles.length > 0) {
    throw new BadRequestException({
      codigo: 'HORARIOS_INVALIDOS',
      mensaje: detalles[0],
      detalles,
    });
  }
  return horarios.sort((a, b) => a - b).map((horario) => new Date(horario));
}

/** La visita a un lugar (BK3 H5). Todo va con la conversación bloqueada y condicionado al estado del que sale. */
@Injectable()
export class VisitaService {
  constructor(private readonly prisma: PrismaService) {}

  /** Proponer otra vez reemplaza la que estaba en pie, aunque ya estuviera confirmada. */
  async proponer(
    conversacionId: string,
    arrendadorId: string,
    { horarios: pedidos, recibe }: ProponerVisitaDto,
  ): Promise<void> {
    const horarios = horariosEnOrden(pedidos);
    const yo = deArrendador(arrendadorId);
    await this.prisma.$transaction(async (tx) => {
      const conversacion = await tomarParaEscribir(tx, conversacionId, yo);
      const ahora = new Date();
      const anterior = await cerrarVisita(tx, conversacion, yo, {
        de: VISITAS_EN_PIE,
        a: EstadoVisita.REEMPLAZADA,
        ahora,
      });
      await tx.visita.create({
        data: {
          conversacion_id: conversacionId,
          horarios,
          recibe,
          propuesta_en: ahora,
        },
        select: { id: true },
      });
      await registrarHecho(tx, {
        tipo: 'VISITA_PROPUESTA',
        contrato_id: null,
        arrendador_id: arrendadorId,
        unidad_id: null,
        quien: elArrendador(arrendadorId),
        antes: null,
        despues: { conversacion: conversacionId, horarios: horarios.length },
      });
      const seCae = anterior?.escogido && anterior.escogido > ahora;
      await avisarSiempre(tx, INQUILINO, conversacion, {
        tipo: TipoAlerta.VISITA_PROPUESTA,
        mensaje: seCae
          ? `Cambió la visita que tenías ${cuandoEs(anterior.escogido!)}: esa hora ya no vale. Escoge una nueva.`
          : 'Te propusieron cuándo visitar un lugar que te interesa. Escoge un horario o di que ninguno te sirve.',
      });
    });
  }

  /** Repetir el mismo horario no hace nada: un doble toque no es un error. */
  async escoger(
    conversacionId: string,
    visitaId: string,
    inquilinoId: string,
    horario: Date,
  ): Promise<void> {
    const yo = deInquilino(inquilinoId);
    await this.prisma.$transaction(async (tx) => {
      const conversacion = await tomarParaEscribir(tx, conversacionId, yo);
      const visita = await this.leer(tx, conversacionId, visitaId);
      if (
        visita.estado === EstadoVisita.CONFIRMADA &&
        visita.escogido?.getTime() === horario.getTime()
      ) {
        return;
      }
      if (visita.estado !== EstadoVisita.PROPUESTA) throw yaCambio();
      if (!visita.horarios.some((h) => h.getTime() === horario.getTime())) {
        throw new ConflictException({
          codigo: 'HORARIO_NO_PROPUESTO',
          mensaje: 'Ese horario no es de los que te propusieron. Escoge otro.',
        });
      }
      const ahora = new Date();
      if (horario <= ahora) {
        throw new ConflictException({
          codigo: 'HORARIO_YA_PASO',
          mensaje:
            'Ese horario ya pasó. Escoge otro o di que ninguno te sirve.',
        });
      }
      await this.responder(tx, conversacion, yo, visitaId, {
        estado: EstadoVisita.CONFIRMADA,
        escogido: horario,
        respondida_en: ahora,
      });
      const aLaMismaHora = await tx.visita.count({
        where: {
          id: { not: visitaId },
          estado: EstadoVisita.CONFIRMADA,
          escogido: horario,
          conversacion: {
            anuncio: { arrendador_id: conversacion.arrendador_id },
          },
        },
      });
      await avisarSiempre(tx, ARRENDADOR, conversacion, {
        tipo: TipoAlerta.VISITA_RESPONDIDA,
        mensaje: `Confirmaron la visita a «${conversacion.unidad_nombre}» ${cuandoEs(horario)}.${
          aLaMismaHora > 0 ? ' Ya tenías otra visita a esa misma hora.' : ''
        }`,
      });
    });
  }

  async ningunoSirve(
    conversacionId: string,
    visitaId: string,
    inquilinoId: string,
  ): Promise<void> {
    const yo = deInquilino(inquilinoId);
    await this.prisma.$transaction(async (tx) => {
      const conversacion = await tomarParaEscribir(tx, conversacionId, yo);
      const { estado } = await this.leer(tx, conversacionId, visitaId);
      if (estado === EstadoVisita.NINGUNO_SIRVE) return;
      if (estado !== EstadoVisita.PROPUESTA) throw yaCambio();
      await this.responder(tx, conversacion, yo, visitaId, {
        estado: EstadoVisita.NINGUNO_SIRVE,
        respondida_en: new Date(),
      });
      await avisarSiempre(tx, ARRENDADOR, conversacion, {
        tipo: TipoAlerta.VISITA_RESPONDIDA,
        mensaje: `Ningún horario sirvió para visitar «${conversacion.unidad_nombre}». Propón otros.`,
      });
    });
  }

  /** Cualquiera de los dos, también con un bloqueo: nadie debe llegar a una visita que ya no es. */
  async cancelar(
    conversacionId: string,
    visitaId: string,
    quien: QuienMira,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const conversacion = await tomarConversacion(tx, conversacionId, quien);
      const visita = await this.leer(tx, conversacionId, visitaId);
      if (visita.estado === EstadoVisita.CANCELADA) return;
      const ahora = new Date();
      if (
        visita.estado === EstadoVisita.CONFIRMADA &&
        visita.escogido &&
        visita.escogido <= ahora
      ) {
        throw new ConflictException({
          codigo: 'VISITA_YA_PASO',
          mensaje: 'La hora de esta visita ya pasó: no se puede cancelar.',
        });
      }
      const cancelada = await cerrarVisita(tx, conversacion, quien, {
        id: visitaId,
        de: VISITAS_EN_PIE,
        a: EstadoVisita.CANCELADA,
        ahora,
      });
      if (!cancelada) throw yaCambio();
      const cual = cancelada.escogido ? ` ${cuandoEs(cancelada.escogido)}` : '';
      const para = laOtraParte(quien.rol);
      await avisarSiempre(tx, para, conversacion, {
        tipo: TipoAlerta.VISITA_CANCELADA,
        mensaje:
          para === ARRENDADOR
            ? `Cancelaron la visita a «${conversacion.unidad_nombre}»${cual && `: era${cual}`}.`
            : `Cancelaron la visita a un lugar que te interesa${cual && `: era${cual}`}. No vayas.`,
      });
    });
  }

  /** Solo quien arrienda, y después de la hora. No avisa a nadie. */
  async noVino(
    conversacionId: string,
    visitaId: string,
    arrendadorId: string,
  ): Promise<void> {
    const yo = deArrendador(arrendadorId);
    await this.prisma.$transaction(async (tx) => {
      const conversacion = await tomarConversacion(tx, conversacionId, yo);
      const visita = await this.leer(tx, conversacionId, visitaId);
      if (visita.estado === EstadoVisita.NO_VINO) return;
      if (visita.estado !== EstadoVisita.CONFIRMADA) throw yaCambio();
      const ahora = new Date();
      if (!visita.escogido || visita.escogido > ahora) {
        throw new ConflictException({
          codigo: 'VISITA_SIN_PASAR',
          mensaje: 'Todavía no es la hora de la visita.',
        });
      }
      const cambiada = await cerrarVisita(tx, conversacion, yo, {
        id: visitaId,
        de: [EstadoVisita.CONFIRMADA],
        a: EstadoVisita.NO_VINO,
        ahora,
      });
      if (!cambiada) throw yaCambio();
    });
  }

  /** La de otra conversación y la que no existe dan el mismo 404. */
  private async leer(
    tx: Prisma.TransactionClient,
    conversacion_id: string,
    id: string,
  ) {
    const visita = await tx.visita.findFirst({
      where: { id, conversacion_id },
      select: { estado: true, horarios: true, escogido: true },
    });
    if (!visita) throw new NotFoundException('Visita no encontrada');
    return visita;
  }

  /** Lo que responde quien busca: solo a una PROPUESTA. */
  private async responder(
    tx: Prisma.TransactionClient,
    conversacion: Parameters<typeof registrarCambio>[1],
    yo: QuienMira,
    id: string,
    data: Prisma.VisitaUpdateManyMutationInput & { estado: EstadoVisita },
  ): Promise<void> {
    const { count } = await tx.visita.updateMany({
      where: { id, estado: EstadoVisita.PROPUESTA },
      data,
    });
    // Quien cierra el anuncio cancela visitas sin esperar esta conversación si ya estaba cerrada.
    if (count === 0) throw yaCambio();
    await registrarCambio(
      tx,
      conversacion,
      yo,
      EstadoVisita.PROPUESTA,
      data.estado,
    );
  }
}
