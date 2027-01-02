import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  StreamableFile,
} from '@nestjs/common';
import { Prisma, RolSolicitante, TipoHecho } from '@prisma/client';
import { AlmacenamientoService } from '../almacenamiento/almacenamiento.service';
import {
  documentoCompleto,
  documentoDeQuienArrienda,
} from '../common/documento-identidad.util';
import { sumarDiasUTC, sumarMesesUTC } from '../common/fechas-contrato.util';
import type { QuienMira } from '../common/quien-mira';
import { quienEs, registrarHecho } from '../hecho/registrar-hecho';
import { HistoriaService } from '../historia/historia.service';
import { PrismaService } from '../prisma/prisma.service';
import type {
  ExpedienteQueryDto,
  VistaPreviaExpedienteDto,
} from './dto/expediente.dto';
import {
  contar,
  type DatosDelExpediente,
  paginasAproximadas,
  pdfDelExpediente,
} from './expediente-pdf';
import { zipDelExpediente } from './expediente-zip';
import { leerExpediente, QUIEN, type Rango } from './leer-expediente';
import { SECCIONES_EXPEDIENTE, TITULO_DE_SECCION } from './secciones';

export const EXPEDIENTES_POR_HORA = 5;
const HORA_MS = 60 * 60 * 1000;

/**
 * Todo lo guardado de un arriendo, ordenado (BK2 G6). Se hace al pedirlo, sale por flujo y no se guarda. Cada parte recibe
 * solo lo que ya puede ver en la app.
 */
@Injectable()
export class ExpedienteService {
  private readonly logger = new Logger(ExpedienteService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly almacenamiento: AlmacenamientoService,
    private readonly historias: HistoriaService,
  ) {}

  async vistaPrevia(
    contratoId: string,
    quien: QuienMira,
    query: ExpedienteQueryDto,
  ): Promise<VistaPreviaExpedienteDto> {
    const { secciones } = await this.leer(contratoId, quien, query);
    return {
      secciones: secciones.map((s) => ({
        seccion: s.seccion,
        titulo: TITULO_DE_SECCION[s.seccion],
        ...contar(s),
      })),
      paginas: paginasAproximadas(secciones),
      quedan_por_pedir: Math.max(
        0,
        EXPEDIENTES_POR_HORA - (await this.pedidos(this.prisma, quien)),
      ),
    };
  }

  async pdf(contratoId: string, quien: QuienMira, query: ExpedienteQueryDto) {
    const datos = await this.pedir(contratoId, quien, query, 'PDF');
    return new StreamableFile(pdfDelExpediente(datos, this.descargar), {
      type: 'application/pdf',
      disposition: 'attachment; filename="expediente.pdf"',
    });
  }

  async zip(contratoId: string, quien: QuienMira, query: ExpedienteQueryDto) {
    const datos = await this.pedir(contratoId, quien, query, 'ZIP');
    return new StreamableFile(
      zipDelExpediente(datos, this.descargar, this.logger),
      {
        type: 'application/zip',
        disposition: 'attachment; filename="expediente.zip"',
      },
    );
  }

  private readonly descargar = (ruta: string) =>
    this.almacenamiento.descargarArchivo(ruta);

  /** Lee primero, que es lo que puede fallar, y solo entonces cuenta el pedido. */
  private async pedir(
    contratoId: string,
    quien: QuienMira,
    query: ExpedienteQueryDto,
    formato: 'PDF' | 'ZIP',
  ): Promise<DatosDelExpediente> {
    const datos = await this.leer(contratoId, quien, query);
    await this.prisma.$transaction(
      async (tx) => {
        // Con la cuenta bloqueada, dos pedidos a la vez no pasan los dos por el último cupo.
        await (quien.rol === RolSolicitante.ARRENDADOR
          ? tx.$queryRaw`SELECT id FROM "Arrendador" WHERE id = ${quien.id}::uuid FOR UPDATE`
          : tx.$queryRaw`SELECT id FROM "Inquilino" WHERE id = ${quien.id}::uuid FOR UPDATE`);
        if ((await this.pedidos(tx, quien)) >= EXPEDIENTES_POR_HORA) {
          throw new HttpException(
            {
              codigo: 'DEMASIADOS_EXPEDIENTES',
              mensaje: `Puedes pedir hasta ${EXPEDIENTES_POR_HORA} expedientes por hora. Intenta más tarde.`,
            },
            HttpStatus.TOO_MANY_REQUESTS,
          );
        }
        await registrarHecho(tx, {
          tipo: 'EXPEDIENTE_PEDIDO',
          contrato_id: contratoId,
          quien: quienEs(quien.rol, quien.id),
          antes: null,
          despues: { formato },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
    return datos;
  }

  /** Los de la última hora, de todos sus arriendos. */
  private pedidos(
    db: Prisma.TransactionClient,
    { rol, id }: QuienMira,
  ): Promise<number> {
    return db.hecho.count({
      where: {
        tipo: TipoHecho.EXPEDIENTE_PEDIDO,
        actor: rol,
        actor_id: id,
        ocurrido_en: { gt: new Date(Date.now() - HORA_MS) },
      },
    });
  }

  private async leer(
    contratoId: string,
    quien: QuienMira,
    { secciones = [...SECCIONES_EXPEDIENTE], desde, hasta }: ExpedienteQueryDto,
  ): Promise<DatosDelExpediente> {
    const rango = rangoDe(desde, hasta);
    // Aquí se comprueba que el contrato sea de quien pregunta.
    const entradas = await this.historias.sinAgrupar(quien, contratoId);
    const { unidad, arrendador, inquilino_nombre, ...copia } =
      await this.prisma.contrato.findUniqueOrThrow({
        where: { id: contratoId },
        select: {
          inquilino_nombre: true,
          inquilino_cedula: true,
          inquilino_tipo_documento: true,
          arrendador: {
            select: { nombre: true, cedula: true, tipo_documento: true },
          },
          unidad: {
            select: { nombre: true, inmueble: { select: { direccion: true } } },
          },
        },
      });
    return {
      unidad: unidad.nombre,
      direccion: unidad.inmueble.direccion,
      arrendador_nombre: arrendador.nombre,
      inquilino_nombre,
      // Quien vive ahí lo ve, si acaso, en su contrato: aquí solo sale en el de quien arrienda.
      arrendador_documento:
        quien.rol === RolSolicitante.ARRENDADOR && arrendador.cedula?.trim()
          ? documentoDeQuienArrienda(
              arrendador.tipo_documento,
              arrendador.cedula,
            )
          : null,
      inquilino_documento:
        copia.inquilino_cedula &&
        documentoCompleto(
          copia.inquilino_tipo_documento,
          copia.inquilino_cedula,
        ),
      lo_pidio: QUIEN[quien.rol],
      hecho_en: new Date(),
      rango,
      secciones: await leerExpediente(
        this.prisma,
        contratoId,
        quien,
        entradas,
        secciones,
        rango,
      ),
    };
  }
}

function rangoDe(desde?: string, hasta?: string): Rango {
  const primerDia = (mes: string) => new Date(`${mes}-01T00:00:00Z`);
  if (desde && hasta && desde > hasta) {
    throw new BadRequestException({
      codigo: 'VALIDACION',
      mensaje: 'Los datos enviados no son válidos.',
      detalles: ['desde no puede ser después de hasta'],
    });
  }
  return {
    desde: desde ? primerDia(desde) : null,
    hasta: hasta ? sumarDiasUTC(sumarMesesUTC(primerDia(hasta), 1), -1) : null,
  };
}
