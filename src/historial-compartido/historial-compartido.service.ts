import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { type Prisma, TipoAlerta } from '@prisma/client';
import { crearAlerta } from '../alerta/crear-alerta';
import { hoyEnBogota } from '../common/hoy-bogota.util';
import { deInquilino } from '../common/quien-mira';
import {
  conversacionPropia,
  tomarConversacion,
  tomarParaEscribir,
} from '../conversacion/conversacion-propia';
import { elInquilino, registrarHecho } from '../hecho/registrar-hecho';
import { PrismaService } from '../prisma/prisma.service';
import { hayBloqueo } from '../reporte/bloqueo';
import { leerHistorial, loQueSeVe, type Permiso } from './armar-historial';
import { TEXTO_AUTORIZACION, VERSION_AUTORIZACION } from './autorizacion';
import type {
  CompartidoEnConversacionDto,
  CompartirDto,
  EscogerDto,
  HistorialQueSeVeDto,
  MiHistorialDto,
} from './dto';
import { finDelPermiso, olvidarAvisos, permisoVivo } from './permiso';

const SELECT_PERMISO = {
  inquilino_id: true,
  contratos: true,
  con_opinion: true,
  hasta: true,
} as const satisfies Prisma.HistorialCompartidoSelect;

/**
 * Para quien arrienda, la ÚNICA respuesta cuando no hay nada que ver: conversación ajena o inexistente, permiso vencido,
 * quitado, con la conversación cerrada, con un bloqueo o que nunca existió.
 */
const nadaQueVer = () => new NotFoundException('No hay nada para mostrar.');

const losMismos = (a: string[], b: string[]) =>
  a.length === b.length && a.every((id) => b.includes(id));

/** La historia de quien arrienda un lugar es suya: solo la ve quien escoja, por unos días (BK4 J4, R24). */
@Injectable()
export class HistorialCompartidoService {
  constructor(private readonly prisma: PrismaService) {}

  async mio(inquilinoId: string): Promise<MiHistorialDto> {
    return {
      arriendos: await leerHistorial(this.prisma, inquilinoId, new Date()),
      autorizacion: {
        version: VERSION_AUTORIZACION,
        texto: TEXTO_AUTORIZACION,
      },
    };
  }

  async vistaPrevia(
    inquilinoId: string,
    dto: EscogerDto,
  ): Promise<HistorialQueSeVeDto> {
    const ahora = new Date();
    const permiso = await this.escoger(this.prisma, inquilinoId, dto, ahora);
    return loQueSeVe(this.prisma, permiso, ahora);
  }

  async enConversacion(
    conversacionId: string,
    inquilinoId: string,
  ): Promise<CompartidoEnConversacionDto> {
    await conversacionPropia(
      this.prisma,
      conversacionId,
      deInquilino(inquilinoId),
    );
    const ahora = new Date();
    const permiso = await this.vivo(this.prisma, conversacionId, ahora);
    return {
      compartido: permiso && {
        contratos: permiso.contratos,
        con_opinion: permiso.con_opinion,
        se_ve: await loQueSeVe(this.prisma, permiso, ahora),
      },
    };
  }

  /** Reemplaza el que hubiera: con la conversación bloqueada, dos a la vez dejan uno solo. Repetir lo mismo no hace nada. */
  async compartir(
    conversacionId: string,
    inquilinoId: string,
    dto: CompartirDto,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const conversacion = await tomarParaEscribir(
        tx,
        conversacionId,
        deInquilino(inquilinoId),
      );
      if (dto.version_texto !== VERSION_AUTORIZACION) {
        throw new ConflictException({
          codigo: 'AUTORIZACION_CAMBIO',
          mensaje:
            'El texto que leíste cambió. Léelo otra vez antes de compartir tu historial.',
        });
      }
      const ahora = new Date();
      const nuevo = await this.escoger(tx, inquilinoId, dto, ahora);
      const anterior = await this.vivo(tx, conversacionId, ahora);
      if (
        anterior?.hasta.getTime() === nuevo.hasta.getTime() &&
        losMismos(anterior.contratos, nuevo.contratos) &&
        losMismos(anterior.con_opinion, nuevo.con_opinion)
      ) {
        return;
      }
      await this.quitarLosQueHaya(tx, conversacionId, ahora);
      await tx.historialCompartido.create({
        data: {
          ...nuevo,
          conversacion_id: conversacionId,
          desde: ahora,
          version_texto: VERSION_AUTORIZACION,
        },
      });
      await registrarHecho(tx, {
        tipo: 'HISTORIAL_COMPARTIDO',
        contrato_id: null,
        arrendador_id: conversacion.arrendador_id,
        unidad_id: null,
        quien: elInquilino(inquilinoId),
        antes: null,
        despues: {
          conversacion: conversacionId,
          hasta: hoyEnBogota(nuevo.hasta).toISOString().slice(0, 10),
          arriendos: nuevo.contratos.length,
        },
      });
      // El anterior se olvida: queda uno solo por conversación, sin tocar los de mensajes sin leer.
      await olvidarAvisos(tx, { id: conversacionId });
      await crearAlerta(tx, {
        arrendador_id: conversacion.arrendador_id,
        conversacion_id: conversacionId,
        tipo: TipoAlerta.HISTORIAL_COMPARTIDO,
        mensaje: `Quien preguntó por «${conversacion.unidad_nombre}» te deja ver su historial de arriendos por unos días.`,
      });
    });
  }

  /** Siempre se puede, también con la conversación cerrada o con un bloqueo. Repetirlo no hace nada. */
  async quitar(conversacionId: string, inquilinoId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const { arrendador_id } = await tomarConversacion(
        tx,
        conversacionId,
        deInquilino(inquilinoId),
      );
      const ahora = new Date();
      if (!(await this.quitarLosQueHaya(tx, conversacionId, ahora))) return;
      await olvidarAvisos(tx, { id: conversacionId });
      await registrarHecho(tx, {
        tipo: 'HISTORIAL_QUITADO',
        contrato_id: null,
        arrendador_id,
        unidad_id: null,
        quien: elInquilino(inquilinoId),
        antes: null,
        despues: { conversacion: conversacionId },
      });
    });
  }

  /** ÚNICO lugar donde quien arrienda ve el historial de alguien. Entra por su conversación: nunca por una persona. */
  async recibido(
    conversacionId: string,
    arrendadorId: string,
  ): Promise<HistorialQueSeVeDto> {
    const ahora = new Date();
    const permiso = await this.vivo(this.prisma, conversacionId, ahora, {
      anuncio: { arrendador_id: arrendadorId },
    });
    if (
      !permiso ||
      (await hayBloqueo(this.prisma, arrendadorId, permiso.inquilino_id))
    ) {
      throw nadaQueVer();
    }
    return loQueSeVe(this.prisma, permiso, ahora);
  }

  private vivo(
    db: Pick<Prisma.TransactionClient, 'historialCompartido'>,
    conversacionId: string,
    ahora: Date,
    suya: Prisma.ConversacionWhereInput = {},
  ): Promise<Permiso | null> {
    const { conversacion, ...vivo } = permisoVivo(ahora);
    return db.historialCompartido.findFirst({
      where: {
        ...vivo,
        conversacion: { ...conversacion, ...suya, id: conversacionId },
      },
      orderBy: { desde: 'desc' },
      select: SELECT_PERMISO,
    });
  }

  private async quitarLosQueHaya(
    tx: Prisma.TransactionClient,
    conversacionId: string,
    ahora: Date,
  ): Promise<boolean> {
    const { count } = await tx.historialCompartido.updateMany({
      where: {
        conversacion_id: conversacionId,
        quitado_en: null,
        hasta: { gte: ahora },
      },
      data: { quitado_en: ahora },
    });
    return count > 0;
  }

  /** Solo arriendos suyos, y solo opiniones que ya puede ver. */
  private async escoger(
    db: Pick<Prisma.TransactionClient, 'contrato'>,
    inquilinoId: string,
    { contratos, con_opinion = [], dias }: EscogerDto,
    ahora: Date,
  ): Promise<Permiso> {
    if (con_opinion.some((id) => !contratos.includes(id))) {
      throw new BadRequestException({
        codigo: 'VALIDACION',
        mensaje: 'Los datos enviados no son válidos.',
        detalles: ['con_opinion solo puede traer arriendos de contratos'],
      });
    }
    const encontrados = await leerHistorial(db, inquilinoId, ahora, {
      contratos,
      con_opinion,
    });
    if (encontrados.length < contratos.length) {
      throw new NotFoundException('Contrato no encontrado.');
    }
    const sinOpinion = encontrados.some(
      ({ contrato_id, opinion }) =>
        con_opinion.includes(contrato_id) && opinion === null,
    );
    if (sinOpinion) {
      throw new ConflictException({
        codigo: 'SIN_OPINION',
        mensaje:
          'Uno de los arriendos que escogiste no tiene una opinión para mostrar.',
      });
    }
    return {
      inquilino_id: inquilinoId,
      contratos,
      con_opinion,
      hasta: finDelPermiso(dias, ahora),
    };
  }
}
