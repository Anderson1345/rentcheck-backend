import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { queDocumentoEs } from '../common/documento-identidad.util';
import {
  AdjuntoTipo,
  extensionDeAdjunto,
  tipoDeAdjunto,
} from '../common/adjunto-tipo.util';
import { tipoDeComprobante } from '../common/comprobante-tipo.util';
import { firmarTolerante } from '../common/firma-tolerante';
import {
  EstadoContrato,
  EstadoSolicitudMantenimiento,
  Prisma,
  RolSolicitante,
  TipoAlerta,
  UrgenciaMantenimiento,
} from '@prisma/client';
import { crearAlerta } from '../alerta/crear-alerta';
import {
  elArrendador,
  elInquilino,
  registrarHecho,
} from '../hecho/registrar-hecho';
import { basename, extname } from 'path';
import { ayudaEnCurso } from '../ayudante/contexto';
import { AlmacenamientoService } from '../almacenamiento/almacenamiento.service';
import { contratoVinculadoDelInquilino } from '../common/contrato-vinculado-inquilino';
import { conFotoDeUnidadAnidada } from '../common/foto-perfil';
import { calcularHuellaSolicitud } from '../common/huella-idempotencia.util';
import { resolverIdContratoDelInquilino } from '../common/resolver-contrato-inquilino';
import {
  IdempotenciaService,
  ParametrosClave,
} from '../idempotencia/idempotencia.service';
import { PrismaService } from '../prisma/prisma.service';
import { exigirCostoAlcanza } from './costo-y-cobro';
import { cobrosDelArreglo } from './vista-cobro';
import { ActualizarEstadoSolicitudMantenimientoDto } from './dto/actualizar-estado-solicitud-mantenimiento.dto';
import { CrearSolicitudMantenimientoDto } from './dto/crear-solicitud-mantenimiento.dto';
import { ListarSolicitudesMantenimientoQueryDto } from './dto/listar-solicitudes-mantenimiento-query.dto';
import { bloquearArreglo, lugarDelHecho } from './bloquear-arreglo';
import {
  arreglosDelInquilino,
  baseLegalDeArreglo,
  contratoDeSolicitud,
  type DatosDelArreglo,
  seguimientosQueVe,
  separarLoDeQuienArrienda,
} from './vista-arreglo';

const URGENCIA_EN_TEXTO: Record<UrgenciaMantenimiento, string> = {
  [UrgenciaMantenimiento.BAJO]: 'baja',
  [UrgenciaMantenimiento.MEDIO]: 'media',
  [UrgenciaMantenimiento.ALTO]: 'alta',
};

const CAMPOS_COSTO_Y_QUIEN = [
  'costo_centavos',
  'lo_arreglo_nombre',
  'lo_arreglo_telefono',
] as const;

@Injectable()
export class SolicitudMantenimientoService {
  private readonly logger = new Logger(SolicitudMantenimientoService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly almacenamiento: AlmacenamientoService,
    private readonly idempotencia: IdempotenciaService,
  ) {}

  async crear(
    dto: CrearSolicitudMantenimientoDto,
    inquilinoId: string,
    adjunto?: Express.Multer.File,
    claveIdempotencia?: string,
  ) {
    let parametrosClave: ParametrosClave | undefined;
    if (claveIdempotencia) {
      parametrosClave = {
        inquilinoId,
        endpoint: 'POST /solicitudes-mantenimiento',
        clave: claveIdempotencia,
        huella: calcularHuellaSolicitud({
          unidadId: dto.unidadId,
          descripcion: dto.descripcion,
          urgencia: dto.urgencia,
          adjunto: adjunto?.buffer ?? null,
        }),
      };
      const recursoId =
        await this.idempotencia.buscarRecursoExistente(parametrosClave);
      if (recursoId) {
        return this.reproducirSolicitud(recursoId);
      }
    }

    const donde = {
      unidad_id: dto.unidadId,
      inquilino_id: inquilinoId,
    };
    const include = {
      unidad: {
        select: {
          nombre: true,
          inmueble: { select: { arrendador_id: true } },
        },
      },
    };

    const contratoId = await resolverIdContratoDelInquilino(this.prisma, donde);
    const contrato = contratoId
      ? await this.prisma.contrato.findUnique({
          where: { id: contratoId },
          include,
        })
      : null;

    if (!contrato) {
      throw new NotFoundException(
        'No existe un contrato para el inquilino autenticado en esa unidad.',
      );
    }

    if (contrato.estado !== EstadoContrato.ACTIVO) {
      throw new ConflictException({
        codigo: 'CONTRATO_NO_ACTIVO',
        mensaje:
          contrato.estado === EstadoContrato.PROGRAMADO
            ? 'No puedes crear solicitudes de mantenimiento todavía: tu contrato aún no está activo.'
            : 'No puedes crear solicitudes de mantenimiento, tu contrato ya no está activo.',
      });
    }

    let reclamoId: string | undefined;
    if (parametrosClave) {
      const reclamo = await this.idempotencia.reclamar(parametrosClave);
      if ('recursoId' in reclamo) {
        return this.reproducirSolicitud(reclamo.recursoId);
      }
      reclamoId = reclamo.reclamoId;
    }

    let adjuntoRuta: string | null = null;
    let adjuntoSubido = false;
    let solicitud: Awaited<
      ReturnType<PrismaService['solicitudMantenimiento']['create']>
    >;

    try {
      if (adjunto) {
        adjuntoRuta = `solicitudes-mantenimiento/${dto.unidadId}/${Date.now()}-${this.nombreDeAdjunto(adjunto.originalname, adjunto.mimetype)}`;
        await this.almacenamiento.subirArchivo(
          adjunto.buffer,
          adjuntoRuta,
          adjunto.mimetype,
        );
        adjuntoSubido = true;
      }

      const datos = {
        arrendador_id: contrato.unidad.inmueble.arrendador_id,
        unidad_id: dto.unidadId,
        inquilino_id: inquilinoId,
        contrato_id: contrato.id,
        descripcion: dto.descripcion,
        adjunto_ruta: adjuntoRuta,
        urgencia: dto.urgencia,
        estado: EstadoSolicitudMantenimiento.PENDIENTE,
      };

      solicitud = await this.crearConAlerta(datos, reclamoId, {
        contratoId: contrato.id,
        unidad: contrato.unidad.nombre,
      });
    } catch (error) {
      if (reclamoId) {
        await this.idempotencia.liberarReclamo(reclamoId);
      }
      if (adjuntoSubido && adjuntoRuta) {
        await this.eliminarArchivoHuérfano(adjuntoRuta);
      }
      throw error;
    }

    return {
      solicitud: await this.exponerUrlFirmada(solicitud),
      reproducido: false,
    };
  }

  /**
   * Crea la solicitud y la alerta al ARRENDADOR (B-69) en la misma transacción; con clave de
   * idempotencia también asocia el reclamo. Una repetición con la misma clave nunca llega aquí (devuelve
   * la solicitud existente), así que no crea otra alerta.
   */
  private crearConAlerta(
    datos: Prisma.SolicitudMantenimientoUncheckedCreateInput,
    reclamoId: string | undefined,
    contexto: { contratoId: string; unidad: string },
  ) {
    return this.prisma.$transaction(async (tx) => {
      const creada = await tx.solicitudMantenimiento.create({ data: datos });
      await crearAlerta(tx, {
        arrendador_id: datos.arrendador_id,
        tipo: TipoAlerta.SOLICITUD_MANTENIMIENTO_CREADA,
        solicitud_mantenimiento_id: creada.id,
        contrato_id: contexto.contratoId,
        mensaje: `Nueva solicitud de mantenimiento en la unidad ${contexto.unidad} (urgencia ${URGENCIA_EN_TEXTO[datos.urgencia]}).`,
      });
      await registrarHecho(tx, {
        tipo: 'ARREGLO_PEDIDO',
        contrato_id: contexto.contratoId,
        solicitud_id: creada.id,
        quien: elInquilino(creada.inquilino_id),
        antes: null,
        despues: { estado: creada.estado, urgencia: creada.urgencia },
      });
      if (reclamoId) {
        await this.idempotencia.asociarRecurso(tx, reclamoId, creada.id);
      }
      return creada;
    });
  }

  private async reproducirSolicitud(solicitudId: string) {
    const solicitud =
      await this.prisma.solicitudMantenimiento.findUniqueOrThrow({
        where: { id: solicitudId },
      });
    return {
      solicitud: await this.exponerUrlFirmada(solicitud),
      reproducido: true,
    };
  }

  /**
   * Solicitudes del inquilino; con `contratoId`, solo las de la unidad de ese
   * contrato (que debe ser suyo, estar vinculado y no cancelado).
   */
  async listarMias(inquilinoId: string, contratoId?: string) {
    const unidadDelFiltro = contratoId
      ? (
          await contratoVinculadoDelInquilino(
            this.prisma,
            inquilinoId,
            contratoId,
            { unidad_id: true },
          )
        ).unidad_id
      : undefined;
    const solicitudes = await this.prisma.solicitudMantenimiento.findMany({
      where: {
        ...arreglosDelInquilino(inquilinoId),
        ...(unidadDelFiltro ? { unidad_id: unidadDelFiltro } : {}),
      },
      orderBy: { creado_en: 'desc' },
    });

    return Promise.all(solicitudes.map((s) => this.exponerUrlFirmada(s)));
  }

  /** Una solicitud propia, solo si su unidad tiene un contrato suyo vinculado. */
  async encontrarUnaDelInquilino(id: string, inquilinoId: string) {
    const solicitud = await this.prisma.solicitudMantenimiento.findFirst({
      where: { id, ...arreglosDelInquilino(inquilinoId) },
    });
    if (!solicitud) {
      throw new NotFoundException('Solicitud de mantenimiento no encontrada.');
    }
    return {
      ...(await this.exponerUrlFirmada(solicitud)),
      ...(await this.loDelDetalle(solicitud, RolSolicitante.INQUILINO)),
    };
  }

  /** Los seguimientos que esa persona puede ver y las normas que tratan del tema, sin decir a quién le toca. */
  private async loDelDetalle(
    solicitud: Parameters<typeof contratoDeSolicitud>[1],
    rol: RolSolicitante,
  ) {
    const filas = await this.prisma.seguimientoArreglo.findMany({
      where: { solicitud_id: solicitud.id, ...seguimientosQueVe(rol) },
      orderBy: [{ creado_en: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        autor: true,
        tipo: true,
        texto: true,
        archivo_ruta: true,
        creado_en: true,
      },
    });
    const contratoId = await contratoDeSolicitud(this.prisma, solicitud);
    const contrato =
      contratoId &&
      (await this.prisma.contrato.findUnique({
        where: { id: contratoId },
        select: { tipo_plantilla: true },
      }));
    return {
      cobros: await cobrosDelArreglo(this.prisma, solicitud.id),
      seguimientos: await Promise.all(
        filas.map(async ({ archivo_ruta, ...seguimiento }) => ({
          ...seguimiento,
          archivo_url: await firmarTolerante(
            this.almacenamiento,
            archivo_ruta,
            this.logger,
            `un seguimiento del arreglo ${solicitud.id}`,
          ),
          archivo_tipo: tipoDeComprobante(archivo_ruta),
        })),
      ),
      base_legal: baseLegalDeArreglo(contrato ? contrato.tipo_plantilla : null),
    };
  }

  private get INCLUDE_SOLICITUD() {
    return {
      unidad: {
        include: {
          inmueble: {
            select: {
              id: true,
              direccion: true,
              ciudad: true,
              estrato: true,
              matricula_inmobiliaria: !ayudaEnCurso(),
              creado_en: true,
            },
          },
        },
      },
    } as const;
  }

  /**
   * Nombre, cédula y teléfono del inquilino según lo que escribió el
   * arrendador: la copia del contrato más reciente no cancelado de esa unidad
   * con esa persona. La solicitud no tiene `contrato_id`; si no se encuentra
   * ningún contrato, los tres datos van en null (nunca los del perfil global).
   */
  private async conInquilinoDeLaCopia<
    T extends {
      arrendador_id: string;
      unidad_id: string;
      inquilino_id: string;
    },
  >(solicitudes: T[]) {
    if (solicitudes.length === 0) {
      return [];
    }
    const contratos = await this.prisma.contrato.findMany({
      where: {
        arrendador_id: solicitudes[0].arrendador_id,
        estado: { not: EstadoContrato.CANCELADO },
        unidad_id: { in: [...new Set(solicitudes.map((s) => s.unidad_id))] },
        inquilino_id: {
          in: [...new Set(solicitudes.map((s) => s.inquilino_id))],
        },
      },
      orderBy: { creado_en: 'desc' },
      select: {
        unidad_id: true,
        inquilino_id: true,
        inquilino_nombre: true,
        // Lo de contactar a quien vive ahí lo tapa `taparLoQueNoVe` según el permiso; la cédula, nunca se lee.
        inquilino_cedula: !ayudaEnCurso(),
        inquilino_tipo_documento: !ayudaEnCurso(),
        inquilino_telefono: true,
      },
    });
    return solicitudes.map((solicitud) => {
      const copia = contratos.find(
        (c) =>
          c.unidad_id === solicitud.unidad_id &&
          c.inquilino_id === solicitud.inquilino_id,
      );
      return {
        ...solicitud,
        inquilino: {
          id: solicitud.inquilino_id,
          nombre: copia?.inquilino_nombre ?? null,
          cedula: copia?.inquilino_cedula ?? null,
          tipo_documento: queDocumentoEs(
            copia?.inquilino_cedula,
            copia?.inquilino_tipo_documento,
          ),
          telefono: copia?.inquilino_telefono ?? null,
        },
      };
    });
  }

  async listar(
    arrendadorId: string,
    query: ListarSolicitudesMantenimientoQueryDto,
  ) {
    const solicitudes = await this.prisma.solicitudMantenimiento.findMany({
      where: {
        arrendador_id: arrendadorId,
        ...(query.estado ? { estado: query.estado } : {}),
        ...(query.urgencia ? { urgencia: query.urgencia } : {}),
        ...(query.unidadId ? { unidad_id: query.unidadId } : {}),
      },
      include: this.INCLUDE_SOLICITUD,
      orderBy: [{ urgencia: 'desc' }, { creado_en: 'desc' }],
    });

    return Promise.all(
      (await this.conInquilinoDeLaCopia(solicitudes)).map((s) =>
        this.paraQuienArrienda(s),
      ),
    );
  }

  async encontrarUno(id: string, arrendadorId: string) {
    const solicitud = await this.prisma.solicitudMantenimiento.findFirst({
      where: { id, arrendador_id: arrendadorId },
      include: this.INCLUDE_SOLICITUD,
    });
    if (!solicitud) {
      throw new NotFoundException(
        'Solicitud de mantenimiento no encontrada o no pertenece al arrendador autenticado.',
      );
    }
    const [conCopia] = await this.conInquilinoDeLaCopia([solicitud]);
    return {
      ...(await this.paraQuienArrienda(conCopia)),
      ...(await this.loDelDetalle(solicitud, RolSolicitante.ARRENDADOR)),
    };
  }

  async actualizarEstado(
    id: string,
    arrendadorId: string,
    dto: ActualizarEstadoSolicitudMantenimientoDto,
  ) {
    const costoYQuien = Object.fromEntries(
      CAMPOS_COSTO_Y_QUIEN.map((campo) => [campo, dto[campo]]),
    );
    const actualizada = await this.prisma.$transaction(async (tx) => {
      const solicitudExistente = await tx.solicitudMantenimiento.findFirst({
        where: { id, arrendador_id: arrendadorId },
        select: {
          inquilino_id: true,
          unidad: { select: { nombre: true } },
        },
      });
      if (!solicitudExistente) {
        throw new NotFoundException(
          'Solicitud de mantenimiento no encontrada o no pertenece al arrendador autenticado.',
        );
      }
      // Bloqueada: el estado anterior que se registra es el que de verdad tenía. `visto` es el de antes de esperar: si
      // quien vive ahí la reabrió mientras tanto, este cambio ya no vale (gana una sola).
      const { arreglo, contratoId, visto } = await bloquearArreglo(tx, id);
      await exigirCostoAlcanza(tx, id, dto.costo_centavos);

      // Reglas de transición: RESUELTO no cambia de estado; EN_PROCESO solo
      // puede pasar a RESUELTO (no "cambiar" a EN_PROCESO otra vez).
      const estadosOrigenValidos =
        dto.estado === EstadoSolicitudMantenimiento.EN_PROCESO
          ? [EstadoSolicitudMantenimiento.PENDIENTE]
          : [
              EstadoSolicitudMantenimiento.PENDIENTE,
              EstadoSolicitudMantenimiento.EN_PROCESO,
            ];

      const resultado = await tx.solicitudMantenimiento.updateMany({
        where: {
          id,
          arrendador_id: arrendadorId,
          estado: { in: estadosOrigenValidos.filter((e) => e === visto) },
        },
        data: {
          ...costoYQuien,
          // La respuesta era sobre lo que se dio por resuelto antes.
          ...(dto.estado === EstadoSolicitudMantenimiento.RESUELTO
            ? { respuesta_inquilino: null, respondida_en: null }
            : {}),
          estado: dto.estado,
          resuelta_en:
            dto.estado === EstadoSolicitudMantenimiento.RESUELTO
              ? new Date()
              : null,
        },
      });

      if (resultado.count === 0) {
        throw new ConflictException({
          codigo: 'TRANSICION_INVALIDA',
          mensaje:
            'La transición de estado no es válida para el estado actual de la solicitud.',
        });
      }

      const hecho = {
        ...lugarDelHecho(arreglo, contratoId),
        quien: elArrendador(arrendadorId),
      };
      await registrarHecho(tx, {
        ...hecho,
        tipo: 'ARREGLO_CAMBIO_ESTADO',
        antes: { estado: arreglo.estado },
        despues: { estado: dto.estado },
      });
      const campos = CAMPOS_COSTO_Y_QUIEN.filter((c) => dto[c] !== undefined);
      if (campos.length > 0) {
        await registrarHecho(tx, {
          ...hecho,
          tipo: 'ARREGLO_DATOS_CAMBIADOS',
          antes: null,
          despues: { campos },
        });
      }

      // Alerta al inquilino de la solicitud, solo porque la transición se aplicó (count 0 lanzó 409).
      await crearAlerta(tx, {
        inquilino_id: solicitudExistente.inquilino_id,
        tipo: TipoAlerta.MANTENIMIENTO_CAMBIO_ESTADO,
        solicitud_mantenimiento_id: id,
        mensaje:
          dto.estado === EstadoSolicitudMantenimiento.RESUELTO
            ? `Tu solicitud de mantenimiento en la unidad ${solicitudExistente.unidad.nombre} fue resuelta.`
            : `Tu solicitud de mantenimiento en la unidad ${solicitudExistente.unidad.nombre} está en proceso.`,
      });

      return tx.solicitudMantenimiento.findUniqueOrThrow({
        where: { id },
        include: this.INCLUDE_SOLICITUD,
      });
    });

    const [conCopia] = await this.conInquilinoDeLaCopia([actualizada]);
    return this.paraQuienArrienda(conCopia);
  }

  /** Además, lo que solo ve quien arrienda: el costo y quién lo arregló. */
  private async paraQuienArrienda<T extends DatosDelArreglo & { id: string }>(
    solicitud: T,
  ) {
    return {
      ...(await this.exponerUrlFirmada(solicitud)),
      ...separarLoDeQuienArrienda(solicitud).deQuienArrienda,
    };
  }

  /** Lo que ven los dos: sin rutas, ni costo, ni datos de quien lo arregló. */
  private async exponerUrlFirmada<T extends DatosDelArreglo & { id: string }>(
    solicitud: T,
  ) {
    const { adjunto_ruta, comun } = separarLoDeQuienArrienda(solicitud);
    // La unidad anidada trae `foto_principal_url`: siempre firmada, nunca la ruta.
    const resto = await conFotoDeUnidadAnidada(
      comun,
      this.almacenamiento,
      this.logger,
    );
    return {
      ...resto,
      adjunto_url: await firmarTolerante(
        this.almacenamiento,
        adjunto_ruta,
        this.logger,
        `el adjunto de la solicitud ${solicitud.id}`,
      ),
      // Por la extensión de la ruta; la ruta misma nunca sale (B-68).
      adjunto_tipo: tipoDeAdjunto(adjunto_ruta) satisfies AdjuntoTipo | null,
    };
  }

  /**
   * Nombre del archivo guardado: el nombre base del cliente, saneado, y una extensión que sale del
   * mimetype ya validado por el contenido real (el validador de B0.5-C comprueba los bytes antes de
   * llegar aquí), nunca de la extensión que mande el cliente.
   */
  private nombreDeAdjunto(nombre: string, mimetype: string): string {
    const base = basename(nombre, extname(nombre));
    const baseLimpia = base.replace(/[^a-zA-Z0-9_-]/g, '_');
    return `${baseLimpia}${extensionDeAdjunto(mimetype) ?? ''}`;
  }

  private async eliminarArchivoHuérfano(ruta: string): Promise<void> {
    try {
      await this.almacenamiento.eliminarArchivo(ruta);
    } catch {
      this.logger.warn(
        `No se pudo eliminar el archivo huérfano '${ruta}' del bucket.`,
      );
    }
  }
}
