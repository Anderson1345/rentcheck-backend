import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  EstadoContrato,
  EstadoSolicitudMantenimiento,
  Prisma,
  RespuestaArreglo,
  RolSolicitante,
  TipoAlerta,
  TipoSeguimientoArreglo,
  UrgenciaMantenimiento,
} from '@prisma/client';
import {
  alertarAlArrendadorDelContrato,
  alertarAlInquilinoDelContrato,
} from '../alerta/crear-alerta';
import { AlmacenamientoService } from '../almacenamiento/almacenamiento.service';
import { conArchivoSubido } from '../common/con-archivo-subido';
import { exigirContratoDelArrendador } from '../common/contrato-del-arrendador';
import { hoyEnBogota, inicioDelDiaBogota } from '../common/hoy-bogota.util';
import { bloquearContrato, soloDia } from '../contrato/reglas-contrato';
import {
  calcularHuellaDeCuerpo,
  huellaDeArchivo,
} from '../common/huella-idempotencia.util';
import { diaDeHecho } from '../hecho/hecho.tipos';
import {
  elArrendador,
  elInquilino,
  quienEs,
  registrarHecho,
} from '../hecho/registrar-hecho';
import { IdempotenciaService } from '../idempotencia/idempotencia.service';
import { PrismaService } from '../prisma/prisma.service';
import type {
  AgregarSeguimientoDto,
  AnotarArregloDto,
  CambiarArregloDto,
  ResponderArregloDto,
} from './dto/arreglo.dto';
import { SolicitudMantenimientoService } from './solicitud-mantenimiento.service';
import {
  type Arreglo,
  bloquearArreglo,
  lugarDelHecho,
} from './bloquear-arreglo';
import { arreglosDelInquilino } from './vista-arreglo';

export const MAXIMO_SEGUIMIENTOS = 20;

export interface QuienMira {
  rol: RolSolicitante;
  id: string;
}

const ultimosDatos = [
  'titulo',
  'costo_centavos',
  'lo_arreglo_nombre',
  'lo_arreglo_telefono',
] as const;

/** Lo que cada parte hace con un arreglo además de pedirlo y cambiarle el estado (BK2 G2). */
@Injectable()
export class ArregloService {
  private readonly logger = new Logger(ArregloService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly almacenamiento: AlmacenamientoService,
    private readonly idempotencia: IdempotenciaService,
    private readonly solicitudes: SolicitudMantenimientoService,
  ) {}

  /** Lo anota quien arrienda, incluso ya terminado. Quien vive ahí se entera si tiene cuenta. */
  async anotar(
    contratoId: string,
    arrendadorId: string,
    dto: AnotarArregloDto,
    clave?: string,
  ) {
    this.validarFechas(dto);
    await exigirContratoDelArrendador(this.prisma, arrendadorId, contratoId);
    const { valor, repetido } = await this.idempotencia.unaVez(
      clave
        ? {
            arrendadorId,
            endpoint: 'POST /contratos/:id/arreglos',
            clave,
            huella: calcularHuellaDeCuerpo({ contratoId, ...dto }),
          }
        : undefined,
      {
        repetir: (id) => Promise.resolve(id),
        crear: (alCrear) =>
          this.prisma.$transaction(async (tx) => {
            await bloquearContrato(tx, contratoId);
            const contrato = await tx.contrato.findUniqueOrThrow({
              where: { id: contratoId },
              select: { estado: true, unidad_id: true, inquilino_id: true },
            });
            const resuelta = dto.resuelta_el ? soloDia(dto.resuelta_el) : null;
            this.exigirContratoParaAnotar(contrato.estado, resuelta !== null);
            const { id, estado, urgencia } =
              await tx.solicitudMantenimiento.create({
                data: {
                  arrendador_id: arrendadorId,
                  unidad_id: contrato.unidad_id,
                  inquilino_id: contrato.inquilino_id,
                  contrato_id: contratoId,
                  descripcion: dto.descripcion,
                  urgencia: dto.urgencia ?? UrgenciaMantenimiento.MEDIO,
                  pedida_por: dto.pedida_por ?? RolSolicitante.ARRENDADOR,
                  anotada_por: RolSolicitante.ARRENDADOR,
                  pedida_el: dto.pedida_el ? soloDia(dto.pedida_el) : null,
                  titulo: dto.titulo,
                  visita_en: dto.visita_en ? soloDia(dto.visita_en) : null,
                  visita_franja: dto.visita_franja,
                  costo_centavos: dto.costo_centavos,
                  lo_arreglo_nombre: dto.lo_arreglo_nombre,
                  lo_arreglo_telefono: dto.lo_arreglo_telefono,
                  ...(resuelta
                    ? {
                        estado: EstadoSolicitudMantenimiento.RESUELTO,
                        resuelta_en: inicioDelDiaBogota(resuelta),
                      }
                    : {}),
                },
                select: { id: true, estado: true, urgencia: true },
              });
            await registrarHecho(tx, {
              tipo: 'ARREGLO_ANOTADO',
              contrato_id: contratoId,
              solicitud_id: id,
              quien: elArrendador(arrendadorId),
              antes: null,
              despues: { estado, urgencia },
            });
            await alertarAlInquilinoDelContrato(tx, contratoId, {
              tipo: TipoAlerta.ARREGLO_ANOTADO,
              solicitud_mantenimiento_id: id,
              mensaje: resuelta
                ? 'Se anotó un arreglo ya hecho en {unidad}. Ábrelo y cuenta si quedó bien.'
                : 'Se anotó un arreglo en {unidad}. Ábrelo para ver cómo va.',
            });
            await alCrear(tx, id);
            return id;
          }),
      },
    );
    return {
      arreglo: await this.solicitudes.encontrarUno(valor, arrendadorId),
      repetido,
    };
  }

  /** Lo que no llega queda como estaba. */
  async cambiar(id: string, arrendadorId: string, dto: CambiarArregloDto) {
    const quien = { rol: RolSolicitante.ARRENDADOR, id: arrendadorId };
    await this.exigirDe(id, quien);
    await this.prisma.$transaction(async (tx) => {
      const { arreglo, contratoId } = await bloquearArreglo(tx, id);
      const visita = this.visitaQueQueda(arreglo, dto);
      const cambiaVisita =
        visita.visita_en?.getTime() !== arreglo.visita_en?.getTime() ||
        visita.visita_franja !== arreglo.visita_franja;
      const datos = ultimosDatos.filter((campo) => dto[campo] !== undefined);
      if (!cambiaVisita && datos.length === 0) return;
      if (
        cambiaVisita &&
        arreglo.estado === EstadoSolicitudMantenimiento.RESUELTO
      ) {
        throw new ConflictException({
          codigo: 'ARREGLO_RESUELTO',
          mensaje: 'Este arreglo ya está resuelto: no necesita visita.',
        });
      }
      await tx.solicitudMantenimiento.update({
        where: { id },
        data: {
          ...visita,
          ...Object.fromEntries(datos.map((campo) => [campo, dto[campo]])),
        },
        select: { id: true },
      });
      const lugar = lugarDelHecho(arreglo, contratoId);
      if (datos.length > 0) {
        await registrarHecho(tx, {
          ...lugar,
          tipo: 'ARREGLO_DATOS_CAMBIADOS',
          quien: elArrendador(arrendadorId),
          antes: null,
          despues: { campos: datos },
        });
      }
      if (cambiaVisita) {
        await registrarHecho(tx, {
          ...lugar,
          tipo: 'ARREGLO_VISITA',
          quien: elArrendador(arrendadorId),
          antes: visitaEnHecho(arreglo),
          despues: visitaEnHecho(visita),
        });
        if (contratoId) {
          await alertarAlInquilinoDelContrato(tx, contratoId, {
            tipo: TipoAlerta.ARREGLO_VISITA,
            solicitud_mantenimiento_id: id,
            mensaje: visita.visita_en
              ? 'Hay fecha para la visita de un arreglo en {unidad}.'
              : 'Se quitó la fecha de la visita de un arreglo en {unidad}.',
          });
        }
      }
    });
    return this.solicitudes.encontrarUno(id, arrendadorId);
  }

  async agregarSeguimiento(
    id: string,
    quien: QuienMira,
    dto: AgregarSeguimientoDto,
    archivo: Express.Multer.File | undefined,
    clave?: string,
  ) {
    exigirContenido(dto, archivo);
    await this.exigirDe(id, quien);
    const { repetido } = await this.idempotencia.unaVez(
      clave
        ? {
            ...(quien.rol === RolSolicitante.ARRENDADOR
              ? { arrendadorId: quien.id }
              : { inquilinoId: quien.id }),
            endpoint: 'POST /solicitudes-mantenimiento/:id/seguimientos',
            clave,
            huella: calcularHuellaDeCuerpo({
              id,
              ...dto,
              archivo: archivo ? huellaDeArchivo(archivo.buffer) : null,
            }),
          }
        : undefined,
      {
        repetir: () => Promise.resolve(),
        crear: (alCrear) =>
          this.conArchivo(id, archivo, (ruta) =>
            this.prisma.$transaction(async (tx) => {
              const { arreglo, contratoId } = await bloquearArreglo(tx, id);
              const cuantos = await tx.seguimientoArreglo.count({
                where: { solicitud_id: id },
              });
              if (cuantos >= MAXIMO_SEGUIMIENTOS) {
                throw new ConflictException({
                  codigo: 'DEMASIADOS_SEGUIMIENTOS',
                  mensaje: `Un arreglo admite hasta ${MAXIMO_SEGUIMIENTOS} notas, fotos y facturas.`,
                });
              }
              const seguimiento = await tx.seguimientoArreglo.create({
                data: {
                  solicitud_id: id,
                  autor: quien.rol,
                  tipo: dto.tipo,
                  texto: dto.texto,
                  archivo_ruta: ruta,
                },
                select: { id: true },
              });
              await this.avisarSeguimiento(
                tx,
                arreglo,
                contratoId,
                quien,
                dto.tipo,
              );
              await alCrear(tx, seguimiento.id);
            }),
          ),
      },
    );
    return { arreglo: await this.detalle(id, quien), repetido };
  }

  /** Solo desde la cuenta de quien vive ahí. No responder no es un sí (R12). */
  async responder(
    id: string,
    inquilinoId: string,
    dto: ResponderArregloDto,
    foto: Express.Multer.File | undefined,
  ) {
    const quien = { rol: RolSolicitante.INQUILINO, id: inquilinoId };
    const reabre = dto.respuesta === RespuestaArreglo.SIGUE_DANADO;
    if (reabre && !dto.texto && !foto) {
      throw new BadRequestException({
        codigo: 'SEGUIMIENTO_INCOMPLETO',
        mensaje: 'Cuenta qué sigue dañado o adjunta una foto.',
      });
    }
    await this.exigirDe(id, quien);
    await this.conArchivo(id, foto, (ruta) =>
      this.prisma.$transaction(async (tx) => {
        const { arreglo, contratoId, visto } = await bloquearArreglo(tx, id);
        this.exigirQueSePuedaResponder(arreglo, visto);
        if (reabre) await this.exigirContratoActivo(tx, contratoId);
        await tx.solicitudMantenimiento.update({
          where: { id },
          data: {
            respuesta_inquilino: dto.respuesta,
            respondida_en: new Date(),
            // Fuera del tope: quedarse sin espacio no puede impedir decir que sigue dañado.
            ...(dto.texto || ruta
              ? {
                  seguimientos: {
                    create: {
                      autor: RolSolicitante.INQUILINO,
                      tipo: ruta
                        ? TipoSeguimientoArreglo.FOTO
                        : TipoSeguimientoArreglo.NOTA,
                      texto: dto.texto,
                      archivo_ruta: ruta,
                    },
                  },
                }
              : {}),
            ...(reabre
              ? {
                  estado: EstadoSolicitudMantenimiento.EN_PROCESO,
                  resuelta_en: null,
                  // La visita era para lo que se dio por resuelto.
                  visita_en: null,
                  visita_franja: null,
                  veces_reabierta: { increment: 1 },
                }
              : {}),
          },
          select: { id: true },
        });
        const hecho = {
          ...lugarDelHecho(arreglo, contratoId),
          quien: elInquilino(inquilinoId),
        };
        if (!reabre) {
          await registrarHecho(tx, {
            ...hecho,
            tipo: 'ARREGLO_QUEDO_BIEN',
            antes: null,
            despues: null,
          });
          return;
        }
        await registrarHecho(tx, {
          ...hecho,
          tipo: 'ARREGLO_REABIERTO',
          antes: { estado: EstadoSolicitudMantenimiento.RESUELTO },
          despues: {
            estado: EstadoSolicitudMantenimiento.EN_PROCESO,
            con_foto: ruta !== null,
          },
        });
        if (contratoId) {
          await alertarAlArrendadorDelContrato(
            tx,
            contratoId,
            TipoAlerta.ARREGLO_REABIERTO,
            'Un arreglo de {unidad} sigue dañado, según quien vive ahí. Volvió a quedar en proceso.',
            { solicitud_mantenimiento_id: id },
          );
        }
      }),
    );
    return this.detalle(id, quien);
  }

  private detalle(id: string, { rol, id: duenoId }: QuienMira) {
    return rol === RolSolicitante.ARRENDADOR
      ? this.solicitudes.encontrarUno(id, duenoId)
      : this.solicitudes.encontrarUnaDelInquilino(id, duenoId);
  }

  private async exigirDe(id: string, { rol, id: duenoId }: QuienMira) {
    const arreglo = await this.prisma.solicitudMantenimiento.findFirst({
      where: {
        id,
        ...(rol === RolSolicitante.ARRENDADOR
          ? { arrendador_id: duenoId }
          : arreglosDelInquilino(duenoId)),
      },
      select: { id: true },
    });
    if (!arreglo) {
      throw new NotFoundException('Arreglo no encontrado.');
    }
  }

  private conArchivo<T>(
    id: string,
    archivo: Express.Multer.File | undefined,
    guardar: (ruta: string | null) => Promise<T>,
  ) {
    return conArchivoSubido(
      this.almacenamiento,
      this.logger,
      `solicitudes-mantenimiento/${id}`,
      archivo,
      guardar,
    );
  }

  /** La factura de quien arrienda es suya: no se avisa ni sale en la historia de quien vive ahí. */
  private async avisarSeguimiento(
    tx: Prisma.TransactionClient,
    arreglo: Arreglo,
    contratoId: string | null,
    { rol, id }: QuienMira,
    tipo: TipoSeguimientoArreglo,
  ) {
    const esArrendador = rol === RolSolicitante.ARRENDADOR;
    const hecho = {
      ...lugarDelHecho(arreglo, contratoId),
      quien: quienEs(rol, id),
      antes: null,
    };
    if (esArrendador && tipo === TipoSeguimientoArreglo.FACTURA) {
      await registrarHecho(tx, {
        ...hecho,
        tipo: 'ARREGLO_DATOS_CAMBIADOS',
        despues: { campos: ['factura'] },
      });
      return;
    }
    await registrarHecho(tx, {
      ...hecho,
      tipo: 'ARREGLO_SEGUIMIENTO',
      despues: { tipo },
    });
    if (!contratoId) return;
    const vinculo = { solicitud_mantenimiento_id: arreglo.id };
    const mensaje = 'Hay algo nuevo en un arreglo de {unidad}.';
    if (esArrendador) {
      await alertarAlInquilinoDelContrato(tx, contratoId, {
        tipo: TipoAlerta.ARREGLO_SEGUIMIENTO,
        mensaje,
        ...vinculo,
      });
    } else {
      await alertarAlArrendadorDelContrato(
        tx,
        contratoId,
        TipoAlerta.ARREGLO_SEGUIMIENTO,
        mensaje,
        vinculo,
      );
    }
  }

  private validarFechas(dto: AnotarArregloDto) {
    if (
      dto.pedida_el &&
      dto.resuelta_el &&
      soloDia(dto.pedida_el) > soloDia(dto.resuelta_el)
    ) {
      throw new BadRequestException({
        codigo: 'FECHAS_INVALIDAS',
        mensaje: 'Un arreglo no puede quedar listo antes de pedirse.',
      });
    }
    if (dto.resuelta_el && dto.visita_en) {
      throw new BadRequestException({
        codigo: 'FECHAS_INVALIDAS',
        mensaje: 'Un arreglo ya hecho no necesita visita.',
      });
    }
    this.visitaQueQueda({ visita_en: null, visita_franja: null }, dto);
  }

  private visitaQueQueda(
    antes: Pick<Arreglo, 'visita_en' | 'visita_franja'>,
    dto: CambiarArregloDto,
  ): Pick<Arreglo, 'visita_en' | 'visita_franja'> {
    const visita_en =
      dto.visita_en === undefined
        ? antes.visita_en
        : dto.visita_en && soloDia(dto.visita_en);
    if (dto.visita_en && visita_en && visita_en < hoyEnBogota()) {
      throw new BadRequestException({
        codigo: 'VISITA_PASADA',
        mensaje: 'El día de la visita ya pasó.',
      });
    }
    if (!visita_en) {
      if (dto.visita_franja) {
        throw new BadRequestException({
          codigo: 'VISITA_SIN_DIA',
          mensaje: 'Elige el día de la visita.',
        });
      }
      return { visita_en: null, visita_franja: null };
    }
    return {
      visita_en,
      visita_franja:
        dto.visita_franja === undefined
          ? antes.visita_franja
          : dto.visita_franja,
    };
  }

  private exigirContratoParaAnotar(estado: EstadoContrato, yaHecho: boolean) {
    const sirve =
      estado === EstadoContrato.ACTIVO ||
      (yaHecho &&
        (estado === EstadoContrato.VENCIDO ||
          estado === EstadoContrato.TERMINADO_ANTICIPADAMENTE));
    if (!sirve) {
      throw new ConflictException({
        codigo: 'CONTRATO_NO_ACTIVO',
        mensaje: yaHecho
          ? 'En este contrato no se pueden anotar arreglos.'
          : 'El contrato no está activo. Solo puedes anotar arreglos que ya se hicieron.',
      });
    }
  }

  private exigirQueSePuedaResponder(
    arreglo: Arreglo,
    visto: EstadoSolicitudMantenimiento,
  ) {
    const { RESUELTO } = EstadoSolicitudMantenimiento;
    if (arreglo.estado !== RESUELTO || visto !== RESUELTO) {
      throw new ConflictException({
        codigo: 'ARREGLO_NO_RESUELTO',
        mensaje: 'Este arreglo todavía no está resuelto.',
      });
    }
    if (arreglo.respuesta_inquilino === RespuestaArreglo.QUEDO_BIEN) {
      throw new ConflictException({
        codigo: 'ARREGLO_CERRADO',
        mensaje:
          'Ya dijiste que quedó bien. Si se volvió a dañar, pide otro arreglo.',
      });
    }
  }

  private async exigirContratoActivo(
    tx: Prisma.TransactionClient,
    contratoId: string | null,
  ) {
    const contrato = contratoId
      ? await tx.contrato.findUnique({
          where: { id: contratoId },
          select: { estado: true },
        })
      : null;
    if (contrato?.estado !== EstadoContrato.ACTIVO) {
      throw new ConflictException({
        codigo: 'CONTRATO_NO_ACTIVO',
        mensaje: 'El contrato ya no está activo: el arreglo no se reabre.',
      });
    }
  }
}

function exigirContenido(
  { tipo, texto }: AgregarSeguimientoDto,
  archivo: Express.Multer.File | undefined,
) {
  const mal = (mensaje: string) =>
    new BadRequestException({ codigo: 'SEGUIMIENTO_INCOMPLETO', mensaje });
  if (tipo === TipoSeguimientoArreglo.NOTA) {
    if (!texto) throw mal('Escribe la nota.');
    if (archivo) throw mal('Una nota no lleva archivo: mándalo como foto.');
    return;
  }
  if (!archivo) throw mal('Adjunta el archivo.');
  if (
    tipo === TipoSeguimientoArreglo.FOTO &&
    archivo.mimetype === 'application/pdf'
  ) {
    throw mal('Una foto es una imagen. Un PDF va como factura.');
  }
}

const visitaEnHecho = (v: Pick<Arreglo, 'visita_en' | 'visita_franja'>) =>
  v.visita_en && {
    visita_en: diaDeHecho(v.visita_en),
    visita_franja: v.visita_franja,
  };
