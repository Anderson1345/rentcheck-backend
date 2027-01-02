import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  EstadoConversacion,
  Prisma,
  RolSolicitante,
  TipoAlerta,
} from '@prisma/client';
import { validateSync } from 'class-validator';
import { esVivienda, SELECT_ANUNCIO_PUBLICO } from '../anuncio/anuncio-publico';
import { bloquearAnuncio } from '../anuncio/bloquear-anuncio';
import { visibilidadDe } from '../anuncio/visibilidad';
import { sumarDiasUTC } from '../common/fechas-contrato.util';
import { hoyEnBogota, inicioDelDiaBogota } from '../common/hoy-bogota.util';
import { calcularHuellaDeCuerpo } from '../common/huella-idempotencia.util';
import { elInquilino, registrarHecho } from '../hecho/registrar-hecho';
import {
  type AlCrear,
  IdempotenciaService,
} from '../idempotencia/idempotencia.service';
import { anuncioNoDisponible } from '../portal/codigo-anuncio.pipe';
import { PrismaService } from '../prisma/prisma.service';
import { bloqueoPropio, hayBloqueo } from '../reporte/bloqueo';
import { avisarSiempre } from './avisar';
import type { ConversacionDeQuienBuscaDto } from './dto/conversacion.dto';
import { type PreguntarDto, QuienVaAVivirDto } from './dto/entrada.dto';
import { LeerConversacionesService } from './leer-conversaciones.service';

export const MAXIMO_ABIERTAS = 10;
export const MAXIMO_NUEVAS_AL_DIA = 5;
const DIAS_PARA_MUDARSE = 366;

const demasiadas = (codigo: string, mensaje: string, maximo: number) =>
  new HttpException(
    { codigo, mensaje, detalles: { maximo } },
    HttpStatus.TOO_MANY_REQUESTS,
  );

const noEsValido = (detalles: string[]) =>
  new BadRequestException({
    codigo: 'VALIDACION',
    mensaje: 'Los datos enviados no son válidos.',
    detalles,
  });

/** El mismo 400 que da el cuerpo cuando le falta un campo obligatorio. */
function exigirQuienVaAVivir({ personas, mascota }: PreguntarDto) {
  const quien = Object.assign(new QuienVaAVivirDto(), { personas, mascota });
  const errores = validateSync(quien);
  if (errores.length > 0) {
    throw noEsValido(
      errores.flatMap(({ constraints }) => Object.values(constraints ?? {})),
    );
  }
  return quien;
}

/** Preguntar por un anuncio (BK3 H5): de ahí nace la conversación. */
@Injectable()
export class PreguntarService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotencia: IdempotenciaService,
    private readonly lector: LeerConversacionesService,
  ) {}

  async preguntar(
    codigo: string,
    inquilinoId: string,
    dto: PreguntarDto,
    clave?: string,
  ): Promise<{ valor: ConversacionDeQuienBuscaDto; repetido: boolean }> {
    const hoy = hoyEnBogota();
    if (
      dto.mudanza_desde < hoy ||
      dto.mudanza_desde >= sumarDiasUTC(hoy, DIAS_PARA_MUDARSE)
    ) {
      throw noEsValido([
        'mudanza_desde debe estar entre hoy y dentro de un año',
      ]);
    }
    const { valor: id, repetido } = await this.idempotencia.unaVez(
      clave
        ? {
            inquilinoId,
            endpoint: 'POST /portal/anuncios/:codigo/preguntar',
            clave,
            huella: calcularHuellaDeCuerpo({
              codigo,
              personas: dto.personas,
              mascota: dto.mascota,
              codeudor: dto.codeudor,
              mudanza_desde: dto.mudanza_desde,
              mensaje: dto.mensaje,
            }),
          }
        : undefined,
      {
        repetir: (conversacionId) => Promise.resolve(conversacionId),
        crear: (alCrear) => this.abrir(codigo, inquilinoId, dto, alCrear),
      },
    );
    return {
      valor: await this.lector.unaDeQuienBusca(id, inquilinoId),
      repetido,
    };
  }

  private async abrir(
    codigo: string,
    inquilinoId: string,
    dto: PreguntarDto,
    alCrear: AlCrear,
  ): Promise<string> {
    const anuncio = await this.prisma.anuncio.findUnique({
      where: { codigo },
      select: { id: true, arrendador_id: true },
    });
    if (!anuncio) throw anuncioNoDisponible();
    return this.prisma.$transaction(async (tx) => {
      // De a una pregunta por persona: así los dos máximos son de verdad.
      const [yo] = await tx.$queryRaw<{ baja_en: Date | null }[]>`
        SELECT baja_en FROM "Inquilino" WHERE id = ${inquilinoId}::uuid FOR NO KEY UPDATE`;
      if (yo?.baja_en !== null) throw new NotFoundException();
      const [quienArrienda] = await tx.$queryRaw<{ baja_en: Date | null }[]>`
        SELECT baja_en FROM "Arrendador" WHERE id = ${anuncio.arrendador_id}::uuid FOR SHARE`;
      if (quienArrienda?.baja_en !== null) throw anuncioNoDisponible();
      await this.exigirQueSeaLaPrimera(tx, anuncio.id, inquilinoId);
      // Quien lo cierra espera aquí, y después encuentra esta conversación para cerrarla.
      await bloquearAnuncio(tx, anuncio.id);
      const fila = await tx.anuncio.findUnique({
        where: { id: anuncio.id },
        select: {
          ...SELECT_ANUNCIO_PUBLICO,
          unidad: {
            select: { ...SELECT_ANUNCIO_PUBLICO.unidad.select, nombre: true },
          },
        },
      });
      const ahora = new Date();
      if (!fila || !visibilidadDe(fila, ahora).se_ve) {
        throw anuncioNoDisponible();
      }
      const quienVaAVivir = esVivienda(fila.unidad)
        ? exigirQuienVaAVivir(dto)
        : null;
      await this.exigirSinBloqueo(tx, anuncio.arrendador_id, inquilinoId);
      await this.exigirQueQuepa(tx, inquilinoId, ahora);

      const { id } = await tx.conversacion.create({
        data: {
          ...quienVaAVivir,
          codeudor: dto.codeudor,
          mudanza_desde: dto.mudanza_desde,
          anuncio_id: anuncio.id,
          inquilino_id: inquilinoId,
          leida_inquilino_en: ahora,
          creado_en: ahora,
          mensajes: {
            create: {
              autor: RolSolicitante.INQUILINO,
              texto: dto.mensaje,
              creado_en: ahora,
            },
          },
        },
        select: { id: true },
      });
      await alCrear(tx, id);
      await registrarHecho(tx, {
        tipo: 'CONVERSACION_ABIERTA',
        contrato_id: null,
        arrendador_id: anuncio.arrendador_id,
        unidad_id: null,
        quien: elInquilino(inquilinoId),
        antes: null,
        despues: { conversacion: id },
      });
      await avisarSiempre(
        tx,
        RolSolicitante.ARRENDADOR,
        {
          id,
          arrendador_id: anuncio.arrendador_id,
          inquilino_id: inquilinoId,
          cuentas_abiertas: { ARRENDADOR: true, INQUILINO: true },
        },
        {
          tipo: TipoAlerta.CONVERSACION_NUEVA,
          mensaje: `Preguntaron por «${fila.unidad.nombre}». Responde cuando puedas.`,
        },
      );
      return id;
    });
  }

  /** Una por persona y anuncio, para siempre: la segunda pregunta sigue en la primera conversación. */
  private async exigirQueSeaLaPrimera(
    tx: Prisma.TransactionClient,
    anuncio_id: string,
    inquilino_id: string,
  ): Promise<void> {
    const conversacion = await tx.conversacion.findUnique({
      where: { anuncio_id_inquilino_id: { anuncio_id, inquilino_id } },
      select: { id: true, estado: true },
    });
    if (!conversacion) return;
    const { id, estado } = conversacion;
    throw new ConflictException({
      codigo: 'YA_PREGUNTASTE',
      mensaje:
        estado === EstadoConversacion.ABIERTA
          ? 'Ya preguntaste por este lugar. Sigue en la misma conversación.'
          : 'Ya preguntaste por este lugar y esa conversación está cerrada. Todavía puedes leerla.',
      detalles: { conversacion_id: id, estado },
    });
  }

  /** El propio se dice, para que lo pueda quitar. El de la otra persona da lo mismo que un anuncio que no está. */
  private async exigirSinBloqueo(
    tx: Prisma.TransactionClient,
    arrendadorId: string,
    inquilinoId: string,
  ): Promise<void> {
    if (!(await hayBloqueo(tx, arrendadorId, inquilinoId))) return;
    const mio = await bloqueoPropio(tx, RolSolicitante.INQUILINO, {
      arrendadorId,
      inquilinoId,
    });
    if (!mio) throw anuncioNoDisponible();
    throw new ConflictException({
      codigo: 'LA_BLOQUEASTE',
      mensaje:
        'Bloqueaste a quien arrienda este lugar. Quita el bloqueo para preguntar.',
    });
  }

  private async exigirQueQuepa(
    tx: Prisma.TransactionClient,
    inquilino_id: string,
    ahora: Date,
  ): Promise<void> {
    const abiertas = await tx.conversacion.count({
      where: { inquilino_id, estado: EstadoConversacion.ABIERTA },
    });
    if (abiertas >= MAXIMO_ABIERTAS) {
      throw demasiadas(
        'MAXIMO_DE_CONVERSACIONES',
        `Puedes tener hasta ${MAXIMO_ABIERTAS} conversaciones abiertas. Cierra alguna que ya no te interese para preguntar por este lugar.`,
        MAXIMO_ABIERTAS,
      );
    }
    const deHoy = await tx.conversacion.count({
      where: {
        inquilino_id,
        creado_en: { gte: inicioDelDiaBogota(hoyEnBogota(ahora)) },
      },
    });
    if (deHoy >= MAXIMO_NUEVAS_AL_DIA) {
      throw demasiadas(
        'MAXIMO_DE_PREGUNTAS_HOY',
        `Puedes preguntar por ${MAXIMO_NUEVAS_AL_DIA} lugares nuevos al día. Mañana puedes preguntar por más.`,
        MAXIMO_NUEVAS_AL_DIA,
      );
    }
  }
}
