import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  StreamableFile,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AlmacenamientoService } from '../almacenamiento/almacenamiento.service';
import { conArchivoSubido } from '../common/con-archivo-subido';
import { sumarMesesUTC } from '../common/fechas-contrato.util';
import { firmarTolerante } from '../common/firma-tolerante';
import { borrarFotoPropia } from '../common/foto-perfil';
import { hoyEnBogota } from '../common/hoy-bogota.util';
import {
  calcularHuellaDeCuerpo,
  huellaDeArchivo,
} from '../common/huella-idempotencia.util';
import {
  type AlCrear,
  type EndpointIdempotente,
  IdempotenciaService,
} from '../idempotencia/idempotencia.service';
import { PrismaService } from '../prisma/prisma.service';
import { mesDeTexto, primerDiaDe } from '../servicio/al-dia.util';
import {
  exigirMiArriendoActivo,
  noEstaMiArriendo,
} from './bloquear-arriendo-propio';
import type {
  AnotarDanoPropioDto,
  AnotarPagoPropioDto,
  CrearMiArriendoDto,
  DanoPropioDto,
  EditarDanoPropioDto,
  EditarMiArriendoDto,
  FotoDePagoPropioDto,
  FotoPropiaDto,
  MiArriendoDto,
  MiArriendoResumenDto,
  PagoPropioDto,
} from './dto/mi-arriendo.dto';
import { pdfDeMiArriendo } from './mi-arriendo-pdf';
import {
  enDia,
  mesesDe,
  ORDEN_DE_PAGOS,
  resumenDe,
  SELECT_INVITACION,
  SELECT_RESPUESTAS,
  vistaDePago,
} from './vista-mi-arriendo';

export const MAXIMO_ACTIVOS = 5;
export const MAXIMO_PAGOS = 400;
export const MAXIMO_DANOS = 100;
export const MAXIMO_FOTOS = 60;
export const MAXIMO_FOTOS_POR_DANO = 5;
/** Veinte años atrás. */
const MAXIMO_MESES = 240;

const SELECT_FOTO = {
  id: true,
  espacio: true,
  subida_en: true,
  ruta: true,
} satisfies Prisma.FotoPropiaSelect;
const ORDEN_DE_FOTOS = [
  { subida_en: 'asc' },
  { id: 'asc' },
] satisfies Prisma.FotoPropiaOrderByWithRelationInput[];
const SELECT_DANO = {
  id: true,
  que_paso: true,
  avisado_el: true,
  avisado_como: true,
  arreglado_el: true,
  creado_en: true,
  fotos: { orderBy: ORDEN_DE_FOTOS, select: SELECT_FOTO },
} satisfies Prisma.DanoPropioSelect;

type FotoLeida = Prisma.FotoPropiaGetPayload<{ select: typeof SELECT_FOTO }>;
type DanoLeido = Prisma.DanoPropioGetPayload<{ select: typeof SELECT_DANO }>;

const demasiados = (codigo: string, mensaje: string) =>
  new ConflictException({ codigo, mensaje });

/**
 * «Mi arriendo» (BK2 G7, D-52): lo que anota quien vive en arriendo aunque quien le arrienda no use la app. Vive en sus
 * propias tablas: no suma en ningún contrato, no emite recibos y nunca dice que alguien debe ni que alguien confirmó.
 */
@Injectable()
export class MiArriendoService {
  private readonly logger = new Logger(MiArriendoService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly almacenamiento: AlmacenamientoService,
    private readonly idempotencia: IdempotenciaService,
  ) {}

  // ---- El arriendo ----

  async listar(inquilinoId: string): Promise<MiArriendoResumenDto[]> {
    const arriendos = await this.prisma.arriendoPropio.findMany({
      where: { inquilino_id: inquilinoId },
      orderBy: [{ estado: 'asc' }, { creado_en: 'desc' }, { id: 'asc' }],
      include: {
        invitaciones: {
          orderBy: { creado_en: 'desc' },
          take: 1,
          select: SELECT_INVITACION,
        },
      },
    });
    return arriendos.map((a) => resumenDe(a, a.invitaciones[0] ?? null));
  }

  async ver(id: string, inquilinoId: string): Promise<MiArriendoDto> {
    const a = await this.prisma.arriendoPropio.findFirst({
      where: { id, inquilino_id: inquilinoId },
      include: {
        pagos: { orderBy: ORDEN_DE_PAGOS },
        invitaciones: {
          orderBy: { creado_en: 'desc' },
          select: SELECT_INVITACION,
        },
      },
    });
    if (!a) throw noEstaMiArriendo();
    const respuestas = a.invitaciones
      .filter((i) => i.respondida_en !== null)
      .sort((x, y) => x.respondida_en!.getTime() - y.respondida_en!.getTime());
    return {
      ...resumenDe(a, a.invitaciones[0] ?? null),
      meses: mesesDe(a, a.pagos),
      pagos: a.pagos.map((p) => vistaDePago(p, respuestas)),
    };
  }

  async crear(
    inquilinoId: string,
    { desde, ...dto }: CrearMiArriendoDto,
    clave?: string,
  ): Promise<{ valor: MiArriendoDto; repetido: boolean }> {
    const mes = this.mesPosible(desde);
    const { valor, repetido } = await this.unaVez(
      inquilinoId,
      'POST /inquilino/mi-arriendo',
      clave,
      { ...dto, desde },
      (alCrear) =>
        this.enTransaccion(async (tx) => {
          // Con la cuenta bloqueada, dos toques a la vez no pasan los dos por el último cupo.
          await tx.$queryRaw`SELECT id FROM "Inquilino" WHERE id = ${inquilinoId}::uuid FOR UPDATE`;
          const activos = await tx.arriendoPropio.count({
            where: { inquilino_id: inquilinoId, estado: 'ACTIVO' },
          });
          if (activos >= MAXIMO_ACTIVOS) {
            throw demasiados(
              'DEMASIADOS_ARRIENDOS',
              `Puedes llevar hasta ${MAXIMO_ACTIVOS} arriendos a la vez. Termina uno para agregar otro.`,
            );
          }
          const { id } = await tx.arriendoPropio.create({
            data: { ...dto, inquilino_id: inquilinoId, desde: mes },
            select: { id: true },
          });
          await alCrear(tx, id);
          return id;
        }),
    );
    return { valor: await this.ver(valor, inquilinoId), repetido };
  }

  async editar(
    id: string,
    inquilinoId: string,
    { desde, nombre_arrendador, ...dto }: EditarMiArriendoDto,
  ): Promise<MiArriendoDto> {
    const mes = desde ? this.mesPosible(desde) : undefined;
    await this.enTransaccion(async (tx) => {
      await exigirMiArriendoActivo(tx, id, inquilinoId);
      if (mes) {
        const antes = await tx.pagoPropio.findFirst({
          where: { arriendo_id: id, anulado_en: null, mes: { lt: mes } },
          select: { id: true },
        });
        if (antes) {
          throw new ConflictException({
            codigo: 'HAY_PAGOS_ANTES',
            mensaje:
              'Tienes pagos anotados antes de ese mes. Anúlalos o escoge un mes anterior.',
          });
        }
      }
      await tx.arriendoPropio.update({
        where: { id },
        data: {
          // En un PATCH, null pasa la validación como «no enviado».
          lugar: dto.lugar ?? undefined,
          valor_centavos: dto.valor_centavos ?? undefined,
          dia_pago: dto.dia_pago ?? undefined,
          ...(mes && { desde: mes }),
          ...(nombre_arrendador !== undefined && {
            nombre_arrendador: nombre_arrendador || null,
          }),
        },
        select: { id: true },
      });
    });
    return this.ver(id, inquilinoId);
  }

  /** La invitación que siga abierta deja de servir. */
  async terminar(id: string, inquilinoId: string): Promise<MiArriendoDto> {
    await this.enTransaccion(async (tx) => {
      await exigirMiArriendoActivo(tx, id, inquilinoId);
      const ahora = new Date();
      await tx.arriendoPropio.update({
        where: { id },
        data: { estado: 'TERMINADO', terminado_en: ahora },
        select: { id: true },
      });
      await tx.invitacionArriendo.updateMany({
        where: { arriendo_id: id, estado: { in: ['ABIERTA', 'TOMADA'] } },
        data: {
          estado: 'ANULADA',
          resuelta_en: ahora,
          propuesta: Prisma.DbNull,
        },
      });
    });
    return this.ver(id, inquilinoId);
  }

  // ---- Pagos ----

  async anotarPago(
    id: string,
    inquilinoId: string,
    { mes, ...dto }: AnotarPagoPropioDto,
    foto: Express.Multer.File | undefined,
    clave?: string,
  ): Promise<{ valor: PagoPropioDto; repetido: boolean }> {
    const delMes = mesDeTexto(mes)!;
    const { valor, repetido } = await this.unaVez(
      inquilinoId,
      'POST /inquilino/mi-arriendo/:id/pagos',
      clave,
      { id, mes, ...dto, foto: foto ? huellaDeArchivo(foto.buffer) : null },
      (alCrear) =>
        this.conFoto(id, inquilinoId, foto, async (tx, ruta, arriendo) => {
          const hasta = sumarMesesUTC(primerDiaDe(hoyEnBogota()), 1);
          if (delMes < arriendo.desde || delMes > hasta) {
            throw new BadRequestException({
              codigo: 'MES_FUERA_DEL_ARRIENDO',
              mensaje:
                'Escoge un mes entre el que empezaste a anotar y el mes entrante.',
            });
          }
          const cuantos = await tx.pagoPropio.count({
            where: { arriendo_id: id },
          });
          if (cuantos >= MAXIMO_PAGOS) {
            throw demasiados(
              'DEMASIADOS_PAGOS',
              `Aquí caben ${MAXIMO_PAGOS} pagos.`,
            );
          }
          const pago = await tx.pagoPropio.create({
            data: { ...dto, arriendo_id: id, mes: delMes, foto_ruta: ruta },
            select: { id: true },
          });
          await alCrear(tx, pago.id);
          return pago.id;
        }),
    );
    return { valor: await this.unPago(valor), repetido };
  }

  /** No se corrige: se anula y se anota otro. */
  async anularPago(
    id: string,
    pagoId: string,
    inquilinoId: string,
  ): Promise<PagoPropioDto> {
    await this.enTransaccion(async (tx) => {
      await exigirMiArriendoActivo(tx, id, inquilinoId);
      const pago = await tx.pagoPropio.findFirst({
        where: { id: pagoId, arriendo_id: id },
        select: { id: true },
      });
      if (!pago) throw new NotFoundException('Ese pago no existe.');
      const { count } = await tx.pagoPropio.updateMany({
        where: { id: pagoId, anulado_en: null },
        data: { anulado_en: new Date() },
      });
      if (count === 0) {
        throw new ConflictException({
          codigo: 'PAGO_YA_ANULADO',
          mensaje: 'Ese pago ya estaba anulado.',
        });
      }
    });
    return this.unPago(pagoId);
  }

  async fotoDePago(
    id: string,
    pagoId: string,
    inquilinoId: string,
  ): Promise<FotoDePagoPropioDto> {
    const pago = await this.prisma.pagoPropio.findFirst({
      where: {
        id: pagoId,
        arriendo_id: id,
        arriendo: { inquilino_id: inquilinoId },
      },
      select: { foto_ruta: true },
    });
    if (!pago) throw new NotFoundException('Ese pago no existe.');
    return {
      foto_url:
        pago.foto_ruta &&
        (await this.firmar(pago.foto_ruta, `el pago propio ${pagoId}`)),
    };
  }

  private async unPago(pagoId: string): Promise<PagoPropioDto> {
    const { arriendo, ...pago } =
      await this.prisma.pagoPropio.findUniqueOrThrow({
        where: { id: pagoId },
        include: {
          arriendo: { select: { invitaciones: SELECT_RESPUESTAS } },
        },
      });
    return vistaDePago(pago, arriendo.invitaciones);
  }

  // ---- Daños ----

  async listarDanos(id: string, inquilinoId: string): Promise<DanoPropioDto[]> {
    await this.exigirMio(id, inquilinoId);
    return this.danosDe(id);
  }

  /** También los ve quien arrienda si se le comparten. */
  async danosDe(arriendoId: string): Promise<DanoPropioDto[]> {
    const danos = await this.prisma.danoPropio.findMany({
      where: { arriendo_id: arriendoId },
      orderBy: [{ creado_en: 'desc' }, { id: 'asc' }],
      select: SELECT_DANO,
    });
    return Promise.all(danos.map((d) => this.vistaDeDano(d)));
  }

  async anotarDano(
    id: string,
    inquilinoId: string,
    dto: AnotarDanoPropioDto,
    clave?: string,
  ): Promise<{ valor: DanoPropioDto; repetido: boolean }> {
    const { valor, repetido } = await this.unaVez(
      inquilinoId,
      'POST /inquilino/mi-arriendo/:id/danos',
      clave,
      { id, ...dto },
      (alCrear) =>
        this.enTransaccion(async (tx) => {
          await exigirMiArriendoActivo(tx, id, inquilinoId);
          const cuantos = await tx.danoPropio.count({
            where: { arriendo_id: id },
          });
          if (cuantos >= MAXIMO_DANOS) {
            throw demasiados(
              'DEMASIADOS_DANOS',
              `Aquí caben ${MAXIMO_DANOS} daños.`,
            );
          }
          const dano = await tx.danoPropio.create({
            data: { ...dto, arriendo_id: id },
            select: { id: true },
          });
          await alCrear(tx, dano.id);
          return dano.id;
        }),
    );
    return { valor: await this.unDano(valor), repetido };
  }

  async editarDano(
    id: string,
    danoId: string,
    inquilinoId: string,
    dto: EditarDanoPropioDto,
  ): Promise<DanoPropioDto> {
    await this.enTransaccion(async (tx) => {
      await exigirMiArriendoActivo(tx, id, inquilinoId);
      const { count } = await tx.danoPropio.updateMany({
        where: { id: danoId, arriendo_id: id },
        data: { ...dto, que_paso: dto.que_paso ?? undefined },
      });
      if (count === 0) throw new NotFoundException('Ese daño no existe.');
    });
    return this.unDano(danoId);
  }

  private async unDano(id: string): Promise<DanoPropioDto> {
    return this.vistaDeDano(
      await this.prisma.danoPropio.findUniqueOrThrow({
        where: { id },
        select: SELECT_DANO,
      }),
    );
  }

  private async vistaDeDano({
    avisado_el,
    arreglado_el,
    fotos,
    ...d
  }: DanoLeido): Promise<DanoPropioDto> {
    return {
      ...d,
      avisado_el: avisado_el && enDia(avisado_el),
      arreglado_el: arreglado_el && enDia(arreglado_el),
      fotos: await Promise.all(fotos.map((f) => this.vistaDeFoto(f))),
    };
  }

  // ---- Fotos ----

  async listarFotos(id: string, inquilinoId: string): Promise<FotoPropiaDto[]> {
    await this.exigirMio(id, inquilinoId);
    return this.fotosDe(id);
  }

  /** Las del lugar, sin las de los daños. */
  async fotosDe(arriendoId: string): Promise<FotoPropiaDto[]> {
    const fotos = await this.prisma.fotoPropia.findMany({
      where: { arriendo_id: arriendoId, dano_id: null },
      orderBy: ORDEN_DE_FOTOS,
      select: SELECT_FOTO,
    });
    return Promise.all(fotos.map((f) => this.vistaDeFoto(f)));
  }

  /** Del lugar, con su espacio, o de un daño. */
  async subirFoto(
    id: string,
    inquilinoId: string,
    de: { espacio: string } | { danoId: string },
    foto: Express.Multer.File | undefined,
    clave?: string,
  ): Promise<{ valor: FotoPropiaDto; repetido: boolean }> {
    if (!foto) {
      throw new BadRequestException({
        codigo: 'FALTA_EL_ARCHIVO',
        mensaje: 'Adjunta la foto.',
      });
    }
    const danoId = 'danoId' in de ? de.danoId : null;
    const { valor, repetido } = await this.unaVez(
      inquilinoId,
      'POST /inquilino/mi-arriendo/:id/fotos',
      clave,
      { id, ...de, foto: huellaDeArchivo(foto.buffer) },
      (alCrear) =>
        this.conFoto(id, inquilinoId, foto, async (tx, ruta) => {
          if (danoId) {
            const dano = await tx.danoPropio.findFirst({
              where: { id: danoId, arriendo_id: id },
              select: { _count: { select: { fotos: true } } },
            });
            if (!dano) throw new NotFoundException('Ese daño no existe.');
            if (dano._count.fotos >= MAXIMO_FOTOS_POR_DANO) {
              throw demasiados(
                'DEMASIADAS_FOTOS',
                `Un daño lleva hasta ${MAXIMO_FOTOS_POR_DANO} fotos.`,
              );
            }
          } else {
            const cuantas = await tx.fotoPropia.count({
              where: { arriendo_id: id, dano_id: null },
            });
            if (cuantas >= MAXIMO_FOTOS) {
              throw demasiados(
                'DEMASIADAS_FOTOS',
                `Del lugar caben ${MAXIMO_FOTOS} fotos.`,
              );
            }
          }
          const nueva = await tx.fotoPropia.create({
            data: {
              arriendo_id: id,
              dano_id: danoId,
              espacio: 'espacio' in de ? de.espacio : null,
              ruta: ruta!,
            },
            select: { id: true },
          });
          await alCrear(tx, nueva.id);
          return nueva.id;
        }),
    );
    // Al repetir la clave, la foto pudo borrarse entre los dos envíos.
    const nueva = await this.prisma.fotoPropia.findUnique({
      where: { id: valor },
      select: SELECT_FOTO,
    });
    if (!nueva) throw new NotFoundException('Esa foto ya no está.');
    return { valor: await this.vistaDeFoto(nueva), repetido };
  }

  /** Es solo suya: se borra de verdad, con su archivo. */
  async borrarFoto(id: string, fotoId: string, inquilinoId: string) {
    const ruta = await this.enTransaccion(async (tx) => {
      await exigirMiArriendoActivo(tx, id, inquilinoId);
      const foto = await tx.fotoPropia.findFirst({
        where: { id: fotoId, arriendo_id: id },
        select: { ruta: true },
      });
      if (!foto) throw new NotFoundException('Esa foto no existe.');
      await tx.fotoPropia.delete({
        where: { id: fotoId },
        select: { id: true },
      });
      return foto.ruta;
    });
    await borrarFotoPropia(
      this.almacenamiento,
      ruta,
      `inquilinos/${inquilinoId}/`,
      this.logger,
      'una foto de «Mi arriendo»',
    );
  }

  private async vistaDeFoto({
    ruta,
    ...foto
  }: FotoLeida): Promise<FotoPropiaDto> {
    return {
      ...foto,
      foto_url: await this.firmar(ruta, `la foto propia ${foto.id}`),
    };
  }

  // ---- PDF ----

  async pdf(id: string, inquilinoId: string): Promise<StreamableFile> {
    const a = await this.prisma.arriendoPropio.findFirst({
      where: { id, inquilino_id: inquilinoId },
      include: {
        inquilino: { select: { nombre: true } },
        pagos: { orderBy: ORDEN_DE_PAGOS },
        invitaciones: SELECT_RESPUESTAS,
        danos: { orderBy: { creado_en: 'asc' }, select: SELECT_DANO },
        fotos: {
          where: { dano_id: null },
          orderBy: ORDEN_DE_FOTOS,
          select: SELECT_FOTO,
        },
      },
    });
    if (!a) throw noEstaMiArriendo();
    const { invitaciones, inquilino, pagos, ...arriendo } = a;
    return new StreamableFile(
      pdfDeMiArriendo(
        {
          ...arriendo,
          nombre: inquilino.nombre,
          hecho_en: new Date(),
          meses: mesesDe(a, pagos),
          pagos: pagos.map((p) => vistaDePago(p, invitaciones)),
        },
        (ruta) => this.almacenamiento.descargarArchivo(ruta),
      ),
      {
        type: 'application/pdf',
        disposition: 'attachment; filename="mi-arriendo.pdf"',
      },
    );
  }

  // ---- Lo común ----

  private async exigirMio(id: string, inquilinoId: string): Promise<void> {
    const mio = await this.prisma.arriendoPropio.findFirst({
      where: { id, inquilino_id: inquilinoId },
      select: { id: true },
    });
    if (!mio) throw noEstaMiArriendo();
  }

  private mesPosible(texto: string): Date {
    const mes = mesDeTexto(texto)!;
    const actual = primerDiaDe(hoyEnBogota());
    if (mes > actual || mes < sumarMesesUTC(actual, -MAXIMO_MESES)) {
      throw new BadRequestException({
        codigo: 'MES_INVALIDO',
        mensaje:
          'Escoge un mes desde hace veinte años hasta el actual, no uno que no ha llegado.',
      });
    }
    return mes;
  }

  private unaVez(
    inquilinoId: string,
    endpoint: EndpointIdempotente,
    clave: string | undefined,
    cuerpo: Record<string, unknown>,
    crear: (alCrear: AlCrear) => Promise<string>,
  ) {
    return this.idempotencia.unaVez(
      clave
        ? {
            inquilinoId,
            endpoint,
            clave,
            huella: calcularHuellaDeCuerpo(cuerpo),
          }
        : undefined,
      { repetir: (id) => Promise.resolve(id), crear },
    );
  }

  private conFoto<T>(
    id: string,
    inquilinoId: string,
    foto: Express.Multer.File | undefined,
    guardar: (
      tx: Prisma.TransactionClient,
      ruta: string | null,
      arriendo: Awaited<ReturnType<typeof exigirMiArriendoActivo>>,
    ) => Promise<T>,
  ): Promise<T> {
    return conArchivoSubido(
      this.almacenamiento,
      this.logger,
      // Bajo la carpeta de la persona: en la baja se borra con lo demás.
      `inquilinos/${inquilinoId}/mi-arriendo`,
      foto,
      (ruta) =>
        this.enTransaccion(async (tx) =>
          guardar(tx, ruta, await exigirMiArriendoActivo(tx, id, inquilinoId)),
        ),
    );
  }

  private firmar(ruta: string, que: string) {
    return firmarTolerante(this.almacenamiento, ruta, this.logger, que);
  }

  private enTransaccion<T>(
    hacer: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(hacer, {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
    });
  }
}
