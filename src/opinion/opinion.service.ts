import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  EstadoContrato,
  type Opinion,
  Prisma,
  RolSolicitante,
  TipoAlerta,
} from '@prisma/client';
import { alertarAlInquilinoDelContrato } from '../alerta/crear-alerta';
import { datosEnTexto } from '../anuncio/texto-con-datos';
import { SELECT_LUGAR } from '../anuncio/visibilidad';
import { hoyEnBogota } from '../common/hoy-bogota.util';
import {
  deArrendador,
  deInquilino,
  exigirContratoDe,
  type QuienMira,
} from '../common/quien-mira';
import { quienEs, registrarHecho } from '../hecho/registrar-hecho';
import { exigirQueSeVea } from '../portal/exigir-que-se-vea';
import { PrismaService } from '../prisma/prisma.service';
import type {
  OpinionDelArriendoDto,
  OpinionDelLugarDto,
  OpinionesDelLugarDto,
  OpinionesDeQuienArriendaDto,
  OpinionesDeQuienViveDto,
  OpinionRespondidaDto,
  TuOpinionDelArriendoDto,
  TuOpinionDelLugarDto,
} from './dto';
import { type Pregunta, preguntasDe } from './preguntas';
import {
  avisarQueSalieron,
  marcarQueSalieron,
  tomarArriendo,
} from './publicar-opiniones';
import {
  DIAS_PARA_OPINAR,
  MESES_MINIMOS,
  type PorQueNo,
  porQueNoSePuede,
  saleEl,
  seVe,
  ultimoDiaParaOpinar,
  yaSalio,
} from './reglas-opinion';

const { ARRENDADOR, INQUILINO } = RolSolicitante;

const SELECT_ARRIENDO = {
  estado: true,
  fecha_inicio: true,
  fecha_fin: true,
  terminacionAnticipadaConfirmadaEn: true,
  terminacion_fecha_efectiva: true,
  vinculado_en: true,
  inquilino_id: true,
  unidad_id: true,
  inquilino: { select: { baja_en: true } },
  opiniones: true,
} as const satisfies Prisma.ContratoSelect;
type Arriendo = Prisma.ContratoGetPayload<{ select: typeof SELECT_ARRIENDO }>;

const POR_QUE_NO_EN_PALABRAS: Record<PorQueNo, string> = {
  YA_OPINASTE: 'Ya opinaste de este arriendo.',
  SIGUE_EN_CURSO: 'Se opina cuando el arriendo termina.',
  SIN_CUENTA:
    'Quien vivió ahí no tiene una cuenta en este arriendo, así que no se puede opinar.',
  MUY_CORTO: `Se opina de los arriendos que duraron ${MESES_MINIMOS} meses o más.`,
  PASO_EL_PLAZO: `Se podía opinar hasta ${DIAS_PARA_OPINAR} días después de que terminó el arriendo.`,
};

const QUIEN_LA_VE: Record<RolSolicitante, string> = {
  INQUILINO:
    'Sale en los anuncios de este lugar, sin tu nombre ni la fecha. Quien te arrendó sí sabe que es tuya.',
  ARRENDADOR:
    'Solo la ve quien vivió ahí, que puede mostrarla si comparte su historial.',
};

const dia = (fecha: Date | null) => fecha && fecha.toISOString().slice(0, 10);

/** Solo lo que pregunta cada quien, en el mismo orden siempre. */
export function respuestasDe<R extends object>(
  opinion: Pick<Opinion, 'autor' | Pregunta>,
): R {
  return Object.fromEntries(
    preguntasDe(opinion.autor).map((pregunta) => [pregunta, opinion[pregunta]]),
  ) as R;
}

const de = (arriendo: Arriendo, rol: RolSolicitante) =>
  arriendo.opiniones.find(({ autor }) => autor === rol);
const laOtra = (rol: RolSolicitante) =>
  rol === ARRENDADOR ? INQUILINO : ARRENDADOR;

const noSePuede = (codigo: string, mensaje: string) =>
  new ConflictException({ codigo, mensaje });

/** Lo que cada parte opina de un arriendo que terminó (BK4 J4). No cambia ninguna cuenta (R21). */
@Injectable()
export class OpinionService {
  constructor(private readonly prisma: PrismaService) {}

  // ---- Leer ----

  async deQuienVive(
    contratoId: string,
    inquilinoId: string,
  ): Promise<OpinionesDeQuienViveDto> {
    await exigirContratoDe(this.prisma, contratoId, deInquilino(inquilinoId));
    const ahora = new Date();
    const arriendo = await this.leer(this.prisma, contratoId);
    const mia = de(arriendo, INQUILINO);
    const deMi = de(arriendo, ARRENDADOR);
    return {
      ...this.siPuede(arriendo, INQUILINO, ahora),
      te_pueden_reconocer: await this.esLaUnica(arriendo, ahora),
      tuya: this.tuya<TuOpinionDelLugarDto>(mia, ahora),
      te_respondieron: seVe(mia, ahora) ? mia.respuesta : null,
      la_de_la_otra_parte: seVe(deMi, ahora)
        ? { respuestas: respuestasDe<OpinionDelArriendoDto>(deMi) }
        : null,
    };
  }

  async deQuienArrienda(
    contratoId: string,
    arrendadorId: string,
  ): Promise<OpinionesDeQuienArriendaDto> {
    await exigirContratoDe(this.prisma, contratoId, deArrendador(arrendadorId));
    const ahora = new Date();
    const arriendo = await this.leer(this.prisma, contratoId);
    const delLugar = de(arriendo, INQUILINO);
    return {
      ...this.siPuede(arriendo, ARRENDADOR, ahora),
      tuya: this.tuya<TuOpinionDelArriendoDto>(de(arriendo, ARRENDADOR), ahora),
      la_de_la_otra_parte: seVe(delLugar, ahora)
        ? {
            respuestas: respuestasDe<OpinionDelLugarDto>(delLugar),
            respuesta: delLugar.respuesta,
            puedes_responder: delLugar.respondida_en === null,
          }
        : null,
    };
  }

  /**
   * Las del LUGAR, no las de este anuncio. Ordenadas por lo que dicen: así el orden no cuenta cuándo llegó ninguna. No se lee
   * de quién son, y por eso no se puede escapar.
   */
  async delAnuncio(codigo: string): Promise<OpinionesDelLugarDto> {
    const ahora = new Date();
    const { unidad } = exigirQueSeVea(
      await this.prisma.anuncio.findUnique({
        where: { codigo },
        select: {
          estado: true,
          confirmado_en: true,
          oculto_en: true,
          motivo_cierre: true,
          unidad: { select: SELECT_LUGAR },
        },
      }),
      ahora,
    );
    const opiniones = await this.prisma.opinion.findMany({
      where: { autor: INQUILINO, contrato: { unidad_id: unidad.id } },
      omit: { id: true, contrato_id: true },
    });
    return {
      opiniones: opiniones
        .filter((opinion) => seVe(opinion, ahora))
        .map((opinion): OpinionRespondidaDto => ({
          respuestas: respuestasDe<OpinionDelLugarDto>(opinion),
          respuesta: opinion.respuesta,
        }))
        .map((opinion) => ({ opinion, clave: JSON.stringify(opinion) }))
        .sort((a, b) => (a.clave < b.clave ? -1 : a.clave > b.clave ? 1 : 0))
        .map(({ opinion }) => opinion),
    };
  }

  private async leer(
    db: Pick<Prisma.TransactionClient, 'contrato'>,
    id: string,
  ): Promise<Arriendo> {
    return db.contrato.findUniqueOrThrow({
      where: { id },
      select: SELECT_ARRIENDO,
    });
  }

  private siPuede(arriendo: Arriendo, rol: RolSolicitante, ahora: Date) {
    const por_que_no: PorQueNo | null = de(arriendo, rol)
      ? 'YA_OPINASTE'
      : porQueNoSePuede(arriendo, hoyEnBogota(ahora));
    return {
      puedes_opinar: por_que_no === null,
      por_que_no,
      hasta: dia(ultimoDiaParaOpinar(arriendo)),
      quien_la_ve: QUIEN_LA_VE[rol],
    };
  }

  private tuya<T extends TuOpinionDelLugarDto | TuOpinionDelArriendoDto>(
    opinion: Opinion | undefined,
    ahora: Date,
  ): T | null {
    if (!opinion) return null;
    const retirada = opinion.retirada_en !== null;
    const esperando = !retirada && !yaSalio(opinion, ahora);
    return {
      estado: retirada ? 'RETIRADA' : esperando ? 'ESPERANDO' : 'PUBLICADA',
      sale_el: esperando ? dia(saleEl(opinion)) : null,
      la_puedes_cambiar: esperando,
      la_puedes_retirar: !retirada,
      respuestas: respuestasDe(opinion),
    } as T;
  }

  /** ¿Nadie más ha vivido ahí? No dice nada más: ni cuántas personas, ni cuándo, ni si opinaron. */
  private async esLaUnica(
    { unidad_id, inquilino_id }: Arriendo,
    ahora: Date,
  ): Promise<boolean> {
    const otra = await this.prisma.contrato.findFirst({
      where: {
        unidad_id,
        inquilino_id: { not: inquilino_id },
        estado: {
          notIn: [EstadoContrato.CANCELADO, EstadoContrato.PROGRAMADO],
        },
        fecha_inicio: { lte: hoyEnBogota(ahora) },
      },
      select: { id: true },
    });
    return otra === null;
  }

  // ---- Escribir ----

  /** La envía o, mientras no haya salido, la cambia completa. Con las mismas respuestas no hace nada. */
  async guardar(
    contratoId: string,
    quien: QuienMira,
    dto: OpinionDelLugarDto | OpinionDelArriendoDto,
  ): Promise<void> {
    const respuestas = Object.fromEntries(
      preguntasDe(quien.rol).map((pregunta) => [
        pregunta,
        (dto as Partial<Opinion>)[pregunta] ?? null,
      ]),
    ) as Partial<Pick<Opinion, Pregunta>>;
    if (Object.values(respuestas).every((r) => r === null)) {
      throw new BadRequestException({
        codigo: 'SIN_RESPUESTAS',
        mensaje: 'Responde al menos una pregunta.',
      });
    }
    await this.conElArriendo(contratoId, quien, async (tx, abiertas) => {
      const ahora = new Date();
      const arriendo = await this.leer(tx, contratoId);
      const mia = de(arriendo, quien.rol);
      const hecho = {
        contrato_id: contratoId,
        quien: quienEs(quien.rol, quien.id),
        antes: null,
        despues: null,
      } as const;
      if (mia) {
        if (mia.retirada_en !== null) {
          throw noSePuede(
            'OPINION_RETIRADA',
            'Retiraste tu opinión de este arriendo y no se puede volver a enviar.',
          );
        }
        const iguales = preguntasDe(quien.rol).every(
          (pregunta) => mia[pregunta] === respuestas[pregunta],
        );
        if (iguales) return;
        if (yaSalio(mia, ahora)) {
          throw noSePuede(
            'OPINION_YA_SALIO',
            'Tu opinión ya salió. No se puede cambiar, pero sí retirar.',
          );
        }
        await tx.opinion.updateMany({
          where: { id: mia.id },
          data: respuestas,
        });
        await registrarHecho(tx, { ...hecho, tipo: 'OPINION_CAMBIADA' });
        return;
      }

      const motivo = porQueNoSePuede(arriendo, hoyEnBogota(ahora));
      if (motivo) throw noSePuede(motivo, POR_QUE_NO_EN_PALABRAS[motivo]);
      await tx.opinion.create({
        data: {
          ...respuestas,
          contrato_id: contratoId,
          autor: quien.rol,
          enviada_en: ahora,
        },
      });
      await registrarHecho(tx, { ...hecho, tipo: 'OPINION_ENVIADA' });

      const otra = de(arriendo, laOtra(quien.rol));
      // Una que se retiró es como si no existiera: con ella no sale nada, ni se nota.
      if (!otra || otra.retirada_en !== null) return;
      await marcarQueSalieron(tx, contratoId, ahora);
      await avisarQueSalieron(tx, contratoId, {
        ...abiertas,
        // Si la otra ya había salido, a quien escribe ya se le avisó.
        ...(otra.publicada_en !== null ? { [quien.rol]: false } : {}),
      });
    });
  }

  /** Antes de salir, nadie se entera. Después, deja de verse en todas partes. Repetirlo no hace nada. */
  async retirar(contratoId: string, quien: QuienMira): Promise<void> {
    await this.conElArriendo(contratoId, quien, async (tx) => {
      const mia = de(await this.leer(tx, contratoId), quien.rol);
      if (!mia) {
        throw new NotFoundException({
          codigo: 'SIN_OPINION',
          mensaje: 'No has opinado de este arriendo.',
        });
      }
      const { count } = await tx.opinion.updateMany({
        where: { id: mia.id, retirada_en: null },
        data: { retirada_en: new Date() },
      });
      if (count === 0) return;
      await registrarHecho(tx, {
        tipo: 'OPINION_RETIRADA',
        contrato_id: contratoId,
        quien: quienEs(quien.rol, quien.id),
        antes: null,
        despues: null,
      });
    });
  }

  /** Quien arrienda, a la del lugar y una sola vez. El mismo texto otra vez no hace nada. */
  async responder(
    contratoId: string,
    arrendadorId: string,
    texto: string,
  ): Promise<void> {
    const trae = datosEnTexto(texto);
    if (trae.length > 0) {
      throw new BadRequestException({
        codigo: 'TEXTO_CON_DATOS',
        mensaje:
          'Quita del texto el celular, el correo, la página web o la dirección: esta respuesta es pública.',
        detalles: { campos: [{ campo: 'texto', trae }] },
      });
    }
    const quien = deArrendador(arrendadorId);
    await this.conElArriendo(contratoId, quien, async (tx, abiertas) => {
      const ahora = new Date();
      const delLugar = de(await this.leer(tx, contratoId), INQUILINO);
      if (!seVe(delLugar, ahora)) {
        throw new NotFoundException({
          codigo: 'SIN_OPINION',
          mensaje: 'Todavía no hay una opinión para responder.',
        });
      }
      if (delLugar.respuesta === texto) return;
      const { count } = await tx.opinion.updateMany({
        where: { id: delLugar.id, respondida_en: null },
        data: { respuesta: texto, respondida_en: ahora },
      });
      if (count === 0) {
        throw noSePuede(
          'YA_RESPONDISTE',
          'Ya respondiste esta opinión. Se responde una sola vez.',
        );
      }
      await registrarHecho(tx, {
        tipo: 'OPINION_RESPONDIDA',
        contrato_id: contratoId,
        quien: quienEs(quien.rol, quien.id),
        antes: null,
        despues: null,
      });
      if (!abiertas.INQUILINO) return;
      await alertarAlInquilinoDelContrato(tx, contratoId, {
        tipo: TipoAlerta.OPINION_RESPONDIDA,
        mensaje: 'Respondieron lo que opinaste de {unidad}.',
      });
    });
  }

  private async conElArriendo(
    contratoId: string,
    quien: QuienMira,
    hacer: (
      tx: Prisma.TransactionClient,
      abiertas: Record<RolSolicitante, boolean>,
    ) => Promise<void>,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await exigirContratoDe(tx, contratoId, quien);
      const abiertas = await tomarArriendo(tx, contratoId);
      if (!abiertas[quien.rol]) throw new NotFoundException();
      await hacer(tx, abiertas);
    });
  }
}
