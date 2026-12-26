import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import {
  EstadoConversacion,
  EstadoVisita,
  MotivoCierreConversacion,
  Prisma,
  RolSolicitante,
  TipoAlerta,
} from '@prisma/client';
import type { QuienMira } from '../common/quien-mira';
import { calcularHuellaDeCuerpo } from '../common/huella-idempotencia.util';
import { quienEs, registrarHecho } from '../hecho/registrar-hecho';
import {
  type AlCrear,
  IdempotenciaService,
} from '../idempotencia/idempotencia.service';
import { PrismaService } from '../prisma/prisma.service';
import { avisarSiempre, avisarSiHaceFalta, leerAvisos } from './avisar';
import {
  type ConversacionTomada,
  laOtraParte,
  tomarConversacion,
  tomarParaEscribir,
} from './conversacion-propia';
import type { MensajeDto } from './dto/conversacion.dto';
import type { MarcarLeidaDto } from './dto/entrada.dto';
import { aMensaje, SELECT_MENSAJE } from './leer-conversaciones.service';
import { cerrarVisita, VISITAS_EN_PIE } from './visita/cerrar-visita';

const { ARRENDADOR } = RolSolicitante;

const LEIDA = {
  ARRENDADOR: 'leida_arrendador_en',
  INQUILINO: 'leida_inquilino_en',
} as const;
const WHATSAPP = {
  ARRENDADOR: 'whatsapp_arrendador_en',
  INQUILINO: 'whatsapp_inquilino_en',
} as const;

/** El de quien arrienda dice de cuál unidad; el de quien busca, nada del lugar. */
const segunQuien = (
  para: RolSolicitante,
  { unidad_nombre }: ConversacionTomada,
  deQuienArrienda: (unidad: string) => string,
  deQuienBusca: string,
) =>
  para === ARRENDADOR ? deQuienArrienda(`«${unidad_nombre}»`) : deQuienBusca;

/** Escribir, marcar leída, compartir el WhatsApp y cerrar (BK3 H5): lo mismo para las dos partes. */
@Injectable()
export class ConversacionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotencia: IdempotenciaService,
  ) {}

  escribir(
    id: string,
    quien: QuienMira,
    texto: string,
    clave?: string,
  ): Promise<{ valor: MensajeDto; repetido: boolean }> {
    const datos = {
      clave: clave ?? '',
      huella: calcularHuellaDeCuerpo({ conversacion: id, texto }),
    };
    return this.idempotencia.unaVez(
      !clave
        ? undefined
        : quien.rol === ARRENDADOR
          ? {
              ...datos,
              arrendadorId: quien.id,
              endpoint: 'POST /conversaciones/:id/mensajes',
            }
          : {
              ...datos,
              inquilinoId: quien.id,
              endpoint: 'POST /inquilino/conversaciones/:id/mensajes',
            },
      {
        repetir: async (mensajeId) =>
          aMensaje(
            await this.prisma.mensajeConversacion.findUniqueOrThrow({
              where: { id: mensajeId },
              select: SELECT_MENSAJE,
            }),
            quien.rol,
          ),
        crear: (alCrear) => this.agregarMensaje(id, quien, texto, alCrear),
      },
    );
  }

  private agregarMensaje(
    id: string,
    quien: QuienMira,
    texto: string,
    alCrear: AlCrear,
  ): Promise<MensajeDto> {
    return this.prisma.$transaction(async (tx) => {
      const conversacion = await tomarParaEscribir(tx, id, quien);
      const mensaje = await tx.mensajeConversacion.create({
        data: {
          conversacion_id: id,
          autor: quien.rol,
          texto,
          // La hora de cuando entra, no la de cuando empezó a esperar: si no, uno que nadie vio quedaría leído.
          creado_en: new Date(),
        },
        select: SELECT_MENSAJE,
      });
      await alCrear(tx, mensaje.id);
      const para = laOtraParte(quien.rol);
      await avisarSiHaceFalta(tx, para, conversacion, {
        tipo: TipoAlerta.MENSAJE_NUEVO,
        mensaje: segunQuien(
          para,
          conversacion,
          (unidad) => `Te escribieron por ${unidad}.`,
          'Te respondieron por un lugar que te interesa.',
        ),
      });
      return aMensaje(mensaje, quien.rol);
    });
  }

  /** Leída hasta un mensaje, o toda. Nunca va hacia atrás. Si no queda nada por leer, sus avisos también quedan leídos. */
  async marcarLeida(
    id: string,
    quien: QuienMira,
    { hasta }: MarcarLeidaDto,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const conversacion = await tomarConversacion(tx, id, quien);
      let leida = new Date();
      if (hasta !== undefined) {
        const mensaje = await tx.mensajeConversacion.findFirst({
          where: { id: hasta, conversacion_id: id },
          select: { creado_en: true },
        });
        if (!mensaje) {
          throw new BadRequestException({
            codigo: 'VALIDACION',
            mensaje: 'Los datos enviados no son válidos.',
            detalles: ['hasta no es un mensaje de esta conversación'],
          });
        }
        leida = mensaje.creado_en;
      }
      const columna = LEIDA[quien.rol];
      const antes = conversacion[columna];
      if (antes === null || antes < leida) {
        await tx.conversacion.updateMany({
          where: { id },
          data: { [columna]: leida },
        });
      } else {
        leida = antes;
      }
      const faltan = await tx.mensajeConversacion.count({
        where: {
          conversacion_id: id,
          autor: laOtraParte(quien.rol),
          creado_en: { gt: leida },
        },
      });
      if (faltan === 0) await leerAvisos(tx, quien.rol, conversacion);
    });
  }

  /** Cada quien el suyo y solo aquí. Se ve el celular que la cuenta tenga hoy, no una copia. Repetirlo no hace nada. */
  async compartirWhatsapp(id: string, quien: QuienMira): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const conversacion = await tomarParaEscribir(tx, id, quien);
      const columna = WHATSAPP[quien.rol];
      if (conversacion[columna] !== null) return;
      const cuenta = await this.telefono(tx, quien);
      if (!cuenta) {
        throw new ConflictException({
          codigo: 'SIN_CELULAR',
          mensaje:
            'Todavía no tienes un celular en tu cuenta. Agrégalo en tu perfil y vuelve a intentarlo.',
        });
      }
      await tx.conversacion.updateMany({
        where: { id, [columna]: null },
        data: { [columna]: new Date() },
      });
      await registrarHecho(tx, {
        tipo: 'WHATSAPP_COMPARTIDO',
        contrato_id: null,
        arrendador_id: conversacion.arrendador_id,
        unidad_id: null,
        quien: quienEs(quien.rol, quien.id),
        antes: null,
        despues: { conversacion: id },
      });
      const para = laOtraParte(quien.rol);
      await avisarSiHaceFalta(tx, para, conversacion, {
        tipo: TipoAlerta.WHATSAPP_COMPARTIDO,
        mensaje: segunQuien(
          para,
          conversacion,
          (unidad) =>
            `Quien preguntó por ${unidad} compartió su WhatsApp contigo.`,
          'Compartieron contigo el WhatsApp de un lugar que te interesa.',
        ),
      });
    });
  }

  private async telefono(
    tx: Prisma.TransactionClient,
    { rol, id }: QuienMira,
  ): Promise<string | undefined> {
    const donde = { where: { id }, select: { telefono: true } } as const;
    const cuenta =
      rol === ARRENDADOR
        ? await tx.arrendador.findUnique(donde)
        : await tx.inquilino.findUnique(donde);
    return cuenta?.telefono?.trim();
  }

  /**
   * Cualquiera de los dos, también con un bloqueo o con la otra cuenta cerrada. Después se puede leer, no escribir. La visita
   * que estaba en pie se cancela. Repetirlo no hace nada.
   */
  async cerrar(id: string, quien: QuienMira): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const conversacion = await tomarConversacion(tx, id, quien);
      const motivo_cierre =
        quien.rol === ARRENDADOR
          ? MotivoCierreConversacion.LA_CERRO_QUIEN_ARRIENDA
          : MotivoCierreConversacion.LA_CERRO_QUIEN_BUSCA;
      const ahora = new Date();
      const { count } = await tx.conversacion.updateMany({
        where: { id, estado: EstadoConversacion.ABIERTA },
        data: {
          estado: EstadoConversacion.CERRADA,
          motivo_cierre,
          cerrada_en: ahora,
        },
      });
      if (count === 0) return;
      await registrarHecho(tx, {
        tipo: 'CONVERSACION_CERRADA',
        contrato_id: null,
        arrendador_id: conversacion.arrendador_id,
        unidad_id: null,
        quien: quienEs(quien.rol, quien.id),
        antes: null,
        despues: { conversacion: id, motivo: motivo_cierre },
      });
      const cancelada = await cerrarVisita(tx, conversacion, quien, {
        de: VISITAS_EN_PIE,
        a: EstadoVisita.CANCELADA,
        ahora,
      });
      const conVisita =
        cancelada !== null &&
        [cancelada.escogido ?? cancelada.horarios]
          .flat()
          .some((horario) => horario > ahora);
      const para = laOtraParte(quien.rol);
      await avisarSiempre(tx, para, conversacion, {
        tipo: TipoAlerta.CONVERSACION_CERRADA,
        mensaje: `${segunQuien(
          para,
          conversacion,
          (unidad) => `Cerraron la conversación por ${unidad}`,
          'Cerraron la conversación de un lugar por el que preguntaste',
        )}${conVisita ? ' y la visita quedó cancelada' : ''}. Todavía puedes leerla.`,
      });
    });
  }
}
