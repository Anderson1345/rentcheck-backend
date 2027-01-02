import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { firmarTolerante } from '../common/firma-tolerante';
import {
  type ConceptoPago,
  EstadoContrato,
  EstadoPago,
  Prisma,
  TipoDocumentoInmueble,
  TipoUnidad,
  UsoPermitido,
} from '@prisma/client';
import { ZipArchive } from 'archiver';
import { existsSync } from 'fs';
import { basename, extname, join } from 'path';
import { PassThrough } from 'stream';
import { quitarAnunciosDeUnidad } from '../anuncio/al-eliminar-unidad';
import { anotarSiBajoDePrecio } from '../anuncio/bajo-de-precio';
import { NovedadesDeAnuncio } from '../anuncio/novedades-anuncio';
import { AlmacenamientoService } from '../almacenamiento/almacenamiento.service';
import { ayudaEnCurso } from '../ayudante/contexto';
import { extensionDeRuta } from '../common/extension-de-ruta.util';
import {
  borrarFotoPropia,
  conFotoPrincipalFirmada,
  prefijoFotoUnidad,
  reemplazarFoto,
} from '../common/foto-perfil';
import { calcularHuellaDeCuerpo } from '../common/huella-idempotencia.util';
import { prefijoFotoFicha } from './ficha/ficha.util';
import { bloquearUnidad } from '../contrato/reglas-contrato';
import {
  type AlCrear,
  IdempotenciaService,
} from '../idempotencia/idempotencia.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  centavosABigInt,
  type ConMontosComoNumero,
  inmuebleConMontosComoNumero,
} from './avaluo.util';
import { CrearInmuebleDto } from './dto/crear-inmueble.dto';
import { ActualizarInmuebleDto } from './dto/actualizar-inmueble.dto';
import { CrearUnidadDto } from './dto/crear-unidad.dto';
import { ActualizarUnidadDto } from './dto/actualizar-unidad.dto';
import { CrearDocumentoInmuebleDto } from './dto/crear-documento-inmueble.dto';

type InmuebleConUnidades = Prisma.InmuebleGetPayload<{
  include: { unidades: true };
}>;

// Los montos de avalúo salen como number (centavos enteros): nunca un BigInt crudo en el JSON.
type InmuebleConUnidadesConUrl = Omit<
  ConMontosComoNumero<InmuebleConUnidades>,
  'foto_portada_ruta'
> & { foto_portada_url: string | null };

const INCLUDE_INMUEBLE_PARA_DESCARGA = {
  documentos: true,
  unidades: {
    select: {
      contratos: {
        select: {
          id: true,
          pdf_contrato_ruta: true,
          documentos: {
            orderBy: { version: 'asc' },
            select: { tipo: true, version: true, ruta: true },
          },
          // Solo los comprobantes aprobados: los rechazados, reemplazados y
          // pendientes no son evidencia de pago.
          pagos: {
            where: { estado: EstadoPago.APROBADO },
            orderBy: { periodo: 'asc' },
            select: {
              id: true,
              periodo: true,
              concepto: true,
              comprobante_ruta: true,
            },
          },
        },
      },
    },
  },
} as const satisfies Prisma.InmuebleInclude;

/** El avalúo y la matrícula ni se leen si pide quien ayuda (BK4 J3). */
const loQueNoVeQuienAyuda = () => {
  const ayudando = ayudaEnCurso() !== null;
  return {
    matricula_inmobiliaria: ayudando,
    avaluo_catastral_centavos: ayudando,
    avaluo_anio: ayudando,
    valor_comercial_centavos: ayudando,
  };
};

/** Lo que no es el arriendo de un mes lo dice en el nombre del archivo. */
const DE_QUE_ES: Partial<Record<ConceptoPago, string>> = {
  ARREGLO: 'arreglo-',
  CUOTA_ACUERDO: 'cuota-de-acuerdo-',
};

type InmuebleConDocumentosParaDescarga = Prisma.InmuebleGetPayload<{
  include: typeof INCLUDE_INMUEBLE_PARA_DESCARGA;
}>;

type DocumentoInmuebleConUrl = Omit<
  Prisma.DocumentoInmuebleGetPayload<object>,
  'archivo_ruta'
> & { archivo_url: string | null };

interface CamposResidenciales {
  metros_cuadrados?: number | null;
  numero_habitaciones?: number | null;
  numero_banos?: number | null;
  ocupantes_maximos?: number | null;
}

function errorEstratoRequerido(): BadRequestException {
  return new BadRequestException({
    codigo: 'ESTRATO_REQUERIDO',
    mensaje:
      'El inmueble necesita un estrato (1 a 6) para tener unidades residenciales.',
  });
}

/**
 * Una unidad residencial necesita área (>= 1), habitaciones, baños y
 * ocupantes máximos (>= 1). Con `exigirTodos` falta = error; sin él solo se
 * valida lo que llegó (los nulos de la unidad principal siguen siendo
 * válidos hasta que el usuario los complete).
 */
function validarCamposResidenciales(
  valores: CamposResidenciales,
  exigirTodos: boolean,
): void {
  const problemas: string[] = [];
  const revisar = (nombre: keyof CamposResidenciales, minimo: number): void => {
    const valor = valores[nombre];
    if (valor === undefined || valor === null) {
      if (exigirTodos) problemas.push(`${nombre} es obligatorio`);
      return;
    }
    if (valor < minimo) problemas.push(`${nombre} debe ser >= ${minimo}`);
  };
  revisar('metros_cuadrados', 1);
  revisar('numero_habitaciones', 0);
  revisar('numero_banos', 0);
  revisar('ocupantes_maximos', 1);

  if (problemas.length > 0) {
    throw new BadRequestException({
      codigo: 'CAMPOS_RESIDENCIALES_REQUERIDOS',
      mensaje:
        'Una unidad residencial requiere área, habitaciones, baños y ocupantes máximos válidos.',
      detalles: problemas,
    });
  }
}

@Injectable()
export class InmuebleService {
  private readonly logger = new Logger(InmuebleService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly almacenamiento: AlmacenamientoService,
    private readonly novedades: NovedadesDeAnuncio,
    private readonly idempotencia: IdempotenciaService,
  ) {}

  /** Con la misma clave y el mismo cuerpo, el mismo inmueble: con mala señal la app lo vuelve a mandar (BK4 J1). */
  crear(
    dto: CrearInmuebleDto,
    arrendadorId: string,
    clave?: string,
  ): Promise<{ valor: InmuebleConUnidadesConUrl; repetido: boolean }> {
    return this.idempotencia.unaVez(
      clave
        ? {
            arrendadorId,
            endpoint: 'POST /inmuebles',
            clave,
            huella: calcularHuellaDeCuerpo(dto),
          }
        : undefined,
      {
        repetir: async (id) => {
          const ya = await this.encontrarUno(id, arrendadorId);
          if (!ya) throw new NotFoundException('Inmueble no encontrado.');
          return ya;
        },
        crear: (alCrear) => this.crearNuevo(dto, arrendadorId, alCrear),
      },
    );
  }

  private async crearNuevo(
    dto: CrearInmuebleDto,
    arrendadorId: string,
    alCrear: AlCrear,
  ): Promise<InmuebleConUnidadesConUrl> {
    const usoPrincipal = dto.uso_unidad_principal ?? UsoPermitido.RESIDENCIAL;
    if (usoPrincipal === UsoPermitido.RESIDENCIAL && !dto.estrato) {
      throw errorEstratoRequerido();
    }

    const creado = await this.prisma.$transaction(async (tx) => {
      const inmueble = await tx.inmueble.create({
        data: {
          arrendador_id: arrendadorId,
          direccion: dto.direccion,
          ciudad: dto.ciudad,
          estrato: dto.estrato ?? null,
          matricula_inmobiliaria: dto.matricula_inmobiliaria,
          avaluo_catastral_centavos: centavosABigInt(
            dto.avaluo_catastral_centavos ?? null,
          ),
          avaluo_anio: dto.avaluo_anio ?? null,
          valor_comercial_centavos: centavosABigInt(
            dto.valor_comercial_centavos ?? null,
          ),
          barrio: dto.barrio ?? null,
          localidad: dto.localidad ?? null,
        },
      });

      await tx.unidad.create({
        data: {
          inmueble_id: inmueble.id,
          nombre: 'Unidad principal',
          tipo:
            usoPrincipal === UsoPermitido.COMERCIAL
              ? TipoUnidad.LOCAL
              : TipoUnidad.APARTAMENTO,
          metros_cuadrados: null,
          numero_habitaciones: null,
          numero_banos: null,
          canon_base_centavos: 0,
          ocupantes_maximos: null,
          acepta_mascotas: false,
          uso_permitido: usoPrincipal,
        },
      });
      await alCrear(tx, inmueble.id);

      return tx.inmueble.findUniqueOrThrow({
        where: { id: inmueble.id },
        include: { unidades: true },
      });
    });
    // Con la transacción cerrada: firmar sale a la red.
    return this.exponerUrlFirmadaInmueble(creado);
  }

  async listar(arrendadorId: string): Promise<InmuebleConUnidadesConUrl[]> {
    const inmuebles = await this.prisma.inmueble.findMany({
      where: { arrendador_id: arrendadorId },
      omit: loQueNoVeQuienAyuda(),
      include: { unidades: true },
      orderBy: { creado_en: 'desc' },
    });

    return Promise.all(inmuebles.map((i) => this.exponerUrlFirmadaInmueble(i)));
  }

  async encontrarUno(
    id: string,
    arrendadorId: string,
  ): Promise<InmuebleConUnidadesConUrl | null> {
    const inmueble = await this.prisma.inmueble.findFirst({
      where: { id, arrendador_id: arrendadorId },
      omit: loQueNoVeQuienAyuda(),
      include: { unidades: true },
    });
    if (!inmueble) {
      return null;
    }
    return this.exponerUrlFirmadaInmueble(inmueble);
  }

  async actualizar(
    id: string,
    dto: ActualizarInmuebleDto,
    arrendadorId: string,
  ): Promise<InmuebleConUnidadesConUrl | null> {
    if (dto.estrato === null) {
      const unidadesResidenciales = await this.prisma.unidad.count({
        where: {
          uso_permitido: UsoPermitido.RESIDENCIAL,
          inmueble: { id, arrendador_id: arrendadorId },
        },
      });
      if (unidadesResidenciales > 0) {
        throw errorEstratoRequerido();
      }
    }

    // Los montos llegan como number y se guardan como BigInt; sin el campo no cambia, con null se borra.
    const { avaluo_catastral_centavos, valor_comercial_centavos, ...resto } =
      dto;
    const resultado = await this.prisma.inmueble.updateMany({
      where: { id, arrendador_id: arrendadorId },
      data: {
        ...resto,
        ...(avaluo_catastral_centavos !== undefined && {
          avaluo_catastral_centavos: centavosABigInt(avaluo_catastral_centavos),
        }),
        ...(valor_comercial_centavos !== undefined && {
          valor_comercial_centavos: centavosABigInt(valor_comercial_centavos),
        }),
      },
    });
    if (resultado.count === 0) {
      return null;
    }
    const inmueble = await this.prisma.inmueble.findFirst({
      where: { id, arrendador_id: arrendadorId },
      include: { unidades: true },
    });
    if (!inmueble) {
      return null;
    }
    return this.exponerUrlFirmadaInmueble(inmueble);
  }

  async eliminar(id: string, arrendadorId: string) {
    const inmueble = await this.prisma.inmueble.findFirst({
      where: { id, arrendador_id: arrendadorId },
    });
    if (!inmueble) {
      return null;
    }

    const unidadesAsociadas = await this.prisma.unidad.count({
      where: { inmueble_id: id },
    });
    if (unidadesAsociadas > 0) {
      throw new ConflictException(
        'No se puede eliminar: este inmueble tiene unidades asociadas, elimínalas primero',
      );
    }

    const documentosAsociados = await this.prisma.documentoInmueble.count({
      where: { inmueble_id: id },
    });
    if (documentosAsociados > 0) {
      throw new ConflictException({
        codigo: 'INMUEBLE_CON_DOCUMENTOS',
        mensaje:
          'No se puede eliminar: este inmueble tiene documentos asociados, elimínalos primero',
      });
    }

    const facturas = await this.prisma.facturaServicio.count({
      where: { inmueble_id: id },
    });
    if (facturas > 0) {
      throw new ConflictException({
        codigo: 'INMUEBLE_CON_FACTURAS',
        mensaje:
          'No se puede eliminar: este inmueble tiene facturas de servicios guardadas.',
      });
    }

    const eliminado = await this.prisma.$transaction(async (tx) => {
      // Un gasto que se esté anotando termina antes, y se ve aquí.
      await tx.$queryRaw`SELECT id FROM "Inmueble" WHERE id = ${id}::uuid FOR UPDATE`;
      if ((await tx.gasto.count({ where: { inmueble_id: id } })) > 0) {
        throw new ConflictException({
          codigo: 'INMUEBLE_CON_GASTOS',
          mensaje: 'No se puede eliminar: este inmueble tiene gastos anotados.',
        });
      }
      // Sin facturas nunca se usó: estas reglas no respaldan nada.
      await tx.participanteReparto.deleteMany({
        where: { regla: { inmueble_id: id } },
      });
      await tx.reglaReparto.deleteMany({ where: { inmueble_id: id } });
      return tx.inmueble.delete({ where: { id } });
    });
    // La respuesta se arma antes de borrar el archivo (misma forma de siempre).
    const respuesta = await this.exponerUrlFirmadaInmueble(eliminado);
    // Con la base ya confirmada: solo la portada propia (las unidades ya no
    // existen: para eliminar el inmueble hay que eliminarlas antes).
    await borrarFotoPropia(
      this.almacenamiento,
      eliminado.foto_portada_ruta,
      `inmuebles/${id}/portada`,
      this.logger,
      `la portada del inmueble ${id}`,
    );
    return respuesta;
  }

  crearUnidad(
    inmuebleId: string,
    dto: CrearUnidadDto,
    arrendadorId: string,
    clave?: string,
  ): Promise<{
    valor: Prisma.UnidadGetPayload<object>;
    repetido: boolean;
  }> {
    return this.idempotencia.unaVez(
      clave
        ? {
            arrendadorId,
            endpoint: 'POST /inmuebles/:id/unidades',
            clave,
            huella: calcularHuellaDeCuerpo({ inmueble: inmuebleId, ...dto }),
          }
        : undefined,
      {
        repetir: async (id) => {
          const ya = await this.prisma.unidad.findFirst({
            where: { id, inmueble: { arrendador_id: arrendadorId } },
          });
          if (!ya) throw new NotFoundException('Unidad no encontrada.');
          return this.unidadConFotoFirmada(ya);
        },
        crear: (alCrear) =>
          this.crearUnidadNueva(inmuebleId, dto, arrendadorId, alCrear),
      },
    );
  }

  private async crearUnidadNueva(
    inmuebleId: string,
    dto: CrearUnidadDto,
    arrendadorId: string,
    alCrear: AlCrear,
  ): Promise<Prisma.UnidadGetPayload<object>> {
    const inmueble = await this.prisma.inmueble.findFirst({
      where: { id: inmuebleId, arrendador_id: arrendadorId },
    });
    if (!inmueble) throw new NotFoundException('Inmueble no encontrado.');
    if (dto.uso_permitido === UsoPermitido.RESIDENCIAL) {
      validarCamposResidenciales(dto, true);
      if (inmueble.estrato === null) {
        throw errorEstratoRequerido();
      }
    }
    const creada = await this.prisma.$transaction(async (tx) => {
      const unidad = await tx.unidad.create({
        data: {
          inmueble_id: inmuebleId,
          nombre: dto.nombre,
          tipo: dto.tipo,
          metros_cuadrados: dto.metros_cuadrados?.toString() ?? null,
          numero_habitaciones: dto.numero_habitaciones ?? null,
          numero_banos: dto.numero_banos ?? null,
          canon_base_centavos: dto.canon_base_centavos,
          ocupantes_maximos: dto.ocupantes_maximos ?? null,
          acepta_mascotas: dto.acepta_mascotas,
          uso_permitido: dto.uso_permitido,
        },
      });
      await alCrear(tx, unidad.id);
      return unidad;
    });
    return this.unidadConFotoFirmada(creada);
  }

  async actualizarUnidad(
    inmuebleId: string,
    unidadId: string,
    dto: ActualizarUnidadDto,
    arrendadorId: string,
  ): Promise<Prisma.UnidadGetPayload<object> | null> {
    const actualizada = await this.prisma.$transaction(async (tx) => {
      // B-48: todo ocurre con la fila de la unidad bloqueada (el mismo bloqueo
      // que toma `crear()` del contrato): pertenencia, contrato activo y
      // escritura ya no pueden intercalarse con la creación de un contrato.
      // Orden de bloqueos de siempre: unidad antes que contrato.
      await bloquearUnidad(tx, unidadId);
      const inmueble = await tx.inmueble.findFirst({
        where: { id: inmuebleId, arrendador_id: arrendadorId },
      });
      if (!inmueble) {
        return null;
      }
      const unidad = await tx.unidad.findFirst({
        where: { id: unidadId, inmueble_id: inmuebleId },
      });
      if (!unidad) {
        return null;
      }

      const cambiaTipo = dto.tipo !== undefined && dto.tipo !== unidad.tipo;
      const cambiaUso =
        dto.uso_permitido !== undefined &&
        dto.uso_permitido !== unidad.uso_permitido;

      if (cambiaTipo || cambiaUso) {
        const contratosActivos = await tx.contrato.count({
          where: {
            unidad_id: unidadId,
            estado: {
              in: [EstadoContrato.ACTIVO, EstadoContrato.PROGRAMADO],
            },
          },
        });
        if (contratosActivos > 0) {
          throw new ConflictException({
            codigo: 'UNIDAD_CON_CONTRATO_ACTIVO',
            mensaje:
              'No se puede cambiar el tipo ni el uso de una unidad con un contrato activo.',
          });
        }
      }

      const usoFinal = dto.uso_permitido ?? unidad.uso_permitido;
      if (usoFinal === UsoPermitido.RESIDENCIAL) {
        if (cambiaUso) {
          validarCamposResidenciales(
            {
              metros_cuadrados:
                dto.metros_cuadrados ?? unidad.metros_cuadrados?.toNumber(),
              numero_habitaciones:
                dto.numero_habitaciones ?? unidad.numero_habitaciones,
              numero_banos: dto.numero_banos ?? unidad.numero_banos,
              ocupantes_maximos:
                dto.ocupantes_maximos ?? unidad.ocupantes_maximos,
            },
            true,
          );
          if (inmueble.estrato === null) {
            throw errorEstratoRequerido();
          }
        } else {
          validarCamposResidenciales(dto, false);
        }
      }

      const data: Prisma.UnidadUpdateInput = {};
      if (dto.nombre !== undefined) data.nombre = dto.nombre;
      if (dto.tipo !== undefined) data.tipo = dto.tipo;
      if (dto.metros_cuadrados !== undefined)
        data.metros_cuadrados = dto.metros_cuadrados.toString();
      if (dto.numero_habitaciones !== undefined)
        data.numero_habitaciones = dto.numero_habitaciones;
      if (dto.numero_banos !== undefined) data.numero_banos = dto.numero_banos;
      if (dto.canon_base_centavos !== undefined)
        data.canon_base_centavos = dto.canon_base_centavos;
      if (dto.ocupantes_maximos !== undefined)
        data.ocupantes_maximos = dto.ocupantes_maximos;
      if (dto.acepta_mascotas !== undefined)
        data.acepta_mascotas = dto.acepta_mascotas;
      if (dto.uso_permitido !== undefined)
        data.uso_permitido = dto.uso_permitido;

      const quedo = await tx.unidad.update({ where: { id: unidadId }, data });
      return {
        quedo,
        conNovedad: await anotarSiBajoDePrecio(tx, unidadId, unidad, quedo),
      };
    });
    if (!actualizada) return null;
    if (actualizada.conNovedad) {
      await this.novedades.hubo(actualizada.conNovedad);
    }
    return this.unidadConFotoFirmada(actualizada.quedo);
  }

  async eliminarUnidad(
    inmuebleId: string,
    unidadId: string,
    arrendadorId: string,
  ) {
    const inmueble = await this.prisma.inmueble.findFirst({
      where: { id: inmuebleId, arrendador_id: arrendadorId },
    });
    if (!inmueble) {
      return null;
    }

    const unidad = await this.prisma.unidad.findFirst({
      where: { id: unidadId, inmueble_id: inmuebleId },
    });
    if (!unidad) {
      return null;
    }

    const { eliminada, fotos } = await this.prisma.$transaction(async (tx) => {
      await bloquearUnidad(tx, unidadId);
      if ((await tx.gasto.count({ where: { unidad_id: unidadId } })) > 0) {
        throw new ConflictException({
          codigo: 'UNIDAD_CON_GASTOS',
          mensaje: 'No se puede eliminar: esta unidad tiene gastos anotados.',
        });
      }
      await quitarAnunciosDeUnidad(tx, unidadId);
      const fotos = await tx.fotoUnidad.findMany({
        where: { unidad_id: unidadId, retirada_en: null },
        select: { ruta: true, miniatura_ruta: true },
      });
      await tx.fotoUnidad.deleteMany({ where: { unidad_id: unidadId } });
      // Sin contratos no hubo facturas de la unidad: esto solo dice quién iba a pagar.
      await tx.servicioUnidad.deleteMany({ where: { unidad_id: unidadId } });
      // Tampoco entró en ningún reparto: las partes guardadas no la nombran.
      await tx.participanteReparto.deleteMany({
        where: { unidad_id: unidadId },
      });
      return {
        fotos,
        eliminada: await tx.unidad.delete({ where: { id: unidadId } }),
      };
    });
    const respuesta = await this.unidadConFotoFirmada(eliminada);
    await borrarFotoPropia(
      this.almacenamiento,
      eliminada.foto_principal_url,
      prefijoFotoUnidad(inmuebleId, unidadId),
      this.logger,
      `la foto de la unidad ${unidadId}`,
    );
    for (const ruta of fotos.flatMap((f) => [f.ruta, f.miniatura_ruta])) {
      await borrarFotoPropia(
        this.almacenamiento,
        ruta,
        prefijoFotoFicha(inmuebleId, unidadId),
        this.logger,
        `una foto de la ficha de la unidad ${unidadId}`,
      );
    }
    return respuesta;
  }

  private unidadConFotoFirmada<
    T extends {
      id: string;
      inmueble_id: string;
      foto_principal_url: string | null;
    },
  >(unidad: T): Promise<T> {
    return conFotoPrincipalFirmada(unidad, this.almacenamiento, this.logger);
  }

  /**
   * Sube o reemplaza la foto principal de una unidad (patrón de la portada).
   * Devuelve la unidad con `foto_principal_url` firmada, o null si la unidad no
   * es del arrendador (no se sube nada).
   */
  async subirFotoPrincipalUnidad(
    inmuebleId: string,
    unidadId: string,
    arrendadorId: string,
    foto: Express.Multer.File,
  ) {
    const dueno = {
      id: unidadId,
      inmueble_id: inmuebleId,
      inmueble: { arrendador_id: arrendadorId },
    };
    const unidad = await this.prisma.unidad.findFirst({
      where: dueno,
      select: { foto_principal_url: true },
    });
    if (!unidad) {
      return null;
    }

    const guardada = await reemplazarFoto({
      almacenamiento: this.almacenamiento,
      logger: this.logger,
      foto,
      prefijo: `inmuebles/${inmuebleId}/unidades/${unidadId}/`,
      nombre: 'foto-principal',
      rutaAnterior: unidad.foto_principal_url,
      guardar: async (rutaNueva) =>
        (
          await this.prisma.unidad.updateMany({
            where: dueno,
            data: { foto_principal_url: rutaNueva },
          })
        ).count > 0
          ? true
          : null,
    });
    if (!guardada) {
      return null;
    }
    return this.unidadConFotoFirmada(
      await this.prisma.unidad.findUniqueOrThrow({ where: { id: unidadId } }),
    );
  }

  async crearDocumento(
    inmuebleId: string,
    arrendadorId: string,
    dto: CrearDocumentoInmuebleDto,
    archivo: Express.Multer.File,
  ): Promise<DocumentoInmuebleConUrl | null> {
    const inmueble = await this.prisma.inmueble.findFirst({
      where: { id: inmuebleId, arrendador_id: arrendadorId },
    });
    if (!inmueble) {
      return null;
    }

    const rutaDestino = `documentos/${inmuebleId}/${Date.now()}-${this.sanitizarNombreArchivo(archivo.originalname)}`;

    await this.almacenamiento.subirArchivo(
      archivo.buffer,
      rutaDestino,
      archivo.mimetype,
    );

    try {
      const documento = await this.prisma.documentoInmueble.create({
        data: {
          inmueble_id: inmuebleId,
          tipo: dto.tipo,
          archivo_ruta: rutaDestino,
        },
      });

      return this.exponerUrlFirmada(documento);
    } catch (error) {
      await this.eliminarArchivoHuérfano(rutaDestino);
      throw error;
    }
  }

  async listarDocumentos(
    inmuebleId: string,
    arrendadorId: string,
    tipo?: TipoDocumentoInmueble,
  ): Promise<DocumentoInmuebleConUrl[] | null> {
    const inmueble = await this.prisma.inmueble.findFirst({
      where: { id: inmuebleId, arrendador_id: arrendadorId },
    });
    if (!inmueble) {
      return null;
    }
    const documentos = await this.prisma.documentoInmueble.findMany({
      where: {
        inmueble_id: inmuebleId,
        ...(tipo ? { tipo } : {}),
      },
      orderBy: { creado_en: 'desc' },
    });

    return Promise.all(documentos.map((d) => this.exponerUrlFirmada(d)));
  }

  async subirFotoPortada(
    id: string,
    arrendadorId: string,
    foto: Express.Multer.File,
  ): Promise<InmuebleConUnidadesConUrl | null> {
    const inmueble = await this.prisma.inmueble.findFirst({
      where: { id, arrendador_id: arrendadorId },
    });
    if (!inmueble) {
      return null;
    }

    const rutaAnterior = inmueble.foto_portada_ruta;
    const extension = foto.mimetype === 'image/png' ? '.png' : '.jpg';
    const rutaDestino = `inmuebles/${id}/portada${extension}`;

    if (rutaAnterior && rutaAnterior !== rutaDestino) {
      await this.eliminarArchivoHuérfano(rutaAnterior);
    }

    await this.almacenamiento.subirArchivo(
      foto.buffer,
      rutaDestino,
      foto.mimetype,
      true,
    );

    try {
      const resultado = await this.prisma.inmueble.updateMany({
        where: { id, arrendador_id: arrendadorId },
        data: { foto_portada_ruta: rutaDestino },
      });
      if (resultado.count === 0) {
        return null;
      }
      return this.exponerUrlFirmadaInmueble(
        await this.prisma.inmueble.findFirstOrThrow({
          where: { id, arrendador_id: arrendadorId },
          include: { unidades: true },
        }),
      );
    } catch (error) {
      await this.eliminarArchivoHuérfano(rutaDestino);
      throw error;
    }
  }

  /**
   * Quita la foto de portada: primero la base y después el archivo, solo si es propio (best-effort). Repetirlo
   * responde lo mismo. null si el inmueble no existe o es ajeno.
   */
  async quitarFotoPortada(
    id: string,
    arrendadorId: string,
  ): Promise<InmuebleConUnidadesConUrl | null> {
    const inmueble = await this.prisma.inmueble.findFirst({
      where: { id, arrendador_id: arrendadorId },
      include: { unidades: true },
    });
    if (!inmueble) {
      return null;
    }
    const ruta = inmueble.foto_portada_ruta;
    if (ruta) {
      await this.prisma.inmueble.updateMany({
        where: { id, arrendador_id: arrendadorId, foto_portada_ruta: ruta },
        data: { foto_portada_ruta: null },
      });
      await borrarFotoPropia(
        this.almacenamiento,
        ruta,
        `inmuebles/${id}/portada`,
        this.logger,
        `la portada del inmueble ${id}`,
      );
    }
    return this.exponerUrlFirmadaInmueble({
      ...inmueble,
      foto_portada_ruta: null,
    });
  }

  private async exponerUrlFirmadaInmueble<
    T extends {
      id: string;
      foto_portada_ruta: string | null;
      avaluo_catastral_centavos: bigint | null;
      valor_comercial_centavos: bigint | null;
      unidades?: Array<{
        id: string;
        inmueble_id: string;
        foto_principal_url: string | null;
      }>;
    },
  >(
    inmueble: T,
  ): Promise<
    Omit<ConMontosComoNumero<T>, 'foto_portada_ruta'> & {
      foto_portada_url: string | null;
    }
  > {
    const { foto_portada_ruta, ...resto } =
      inmuebleConMontosComoNumero(inmueble);
    const conUnidades = resto.unidades
      ? {
          ...resto,
          unidades: await Promise.all(
            resto.unidades.map((u) => this.unidadConFotoFirmada(u)),
          ),
        }
      : resto;
    return {
      ...conUnidades,
      foto_portada_url: await firmarTolerante(
        this.almacenamiento,
        foto_portada_ruta,
        this.logger,
        `la portada del inmueble ${inmueble.id}`,
      ),
    };
  }

  private async exponerUrlFirmada<
    T extends { id: string; archivo_ruta: string | null },
  >(
    documento: T,
  ): Promise<Omit<T, 'archivo_ruta'> & { archivo_url: string | null }> {
    const { archivo_ruta, ...resto } = documento;
    return {
      ...resto,
      archivo_url: await firmarTolerante(
        this.almacenamiento,
        archivo_ruta,
        this.logger,
        `el documento ${documento.id} del inmueble`,
      ),
    };
  }

  private sanitizarNombreArchivo(nombre: string): string {
    const extension = extname(nombre);
    const base = basename(nombre, extension);
    const baseLimpia = base.replace(/[^a-zA-Z0-9_-]/g, '_');
    const extensionLimpia = extension.replace(/[^a-zA-Z0-9.]/g, '');
    return `${baseLimpia}${extensionLimpia}`;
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

  /**
   * ZIP de documentos del inmueble, por flujo (B-44). La pertenencia se valida
   * ANTES de devolver nada (null = 404). Después se devuelve el flujo ya
   * conectado y el ZIP se arma en segundo plano, un archivo a la vez: nunca
   * hay más de un archivo en memoria. `nombreArchivo` no cambia.
   *
   * Si el cliente corta la conexión, cerrar `stream` aborta el ZIP y no se
   * descarga ningún archivo más.
   */
  async construirZipDocumentos(
    id: string,
    arrendadorId: string,
  ): Promise<{ stream: PassThrough; nombreArchivo: string } | null> {
    const inmueble = await this.obtenerInmuebleParaDescarga(id, arrendadorId);
    if (!inmueble) {
      return null;
    }

    const archivo = new ZipArchive({ zlib: { level: 9 } });
    const stream = new PassThrough();
    const estado = { cancelado: false, despertar: () => {} };
    const cancelar = () => {
      estado.cancelado = true;
      estado.despertar();
    };
    archivo.on('error', (error) => {
      this.logger.error(
        `Error al generar el ZIP de documentos del inmueble ${id}`,
        error instanceof Error ? error.stack : String(error),
      );
      cancelar();
      stream.destroy(error);
    });
    stream.once('close', () => {
      if (stream.readableEnded) {
        return;
      }
      // El consumidor cerró antes de que el ZIP terminara: se aborta.
      this.logger.warn(
        `ZIP de documentos del inmueble ${id} cancelado antes de terminar (el cliente cerró la conexión).`,
      );
      cancelar();
      archivo.abort();
    });
    archivo.pipe(stream);

    void this.llenarZipDocumentos(id, inmueble, archivo, estado);

    return {
      stream,
      nombreArchivo: `documentos-${this.simplificarDireccion(inmueble.direccion)}.zip`,
    };
  }

  private obtenerInmuebleParaDescarga(
    id: string,
    arrendadorId: string,
  ): Promise<InmuebleConDocumentosParaDescarga | null> {
    return this.prisma.inmueble.findFirst({
      where: { id, arrendador_id: arrendadorId },
      include: INCLUDE_INMUEBLE_PARA_DESCARGA,
    });
  }

  /** Archivos del ZIP en orden: ruta en el bucket → nombre dentro del ZIP. */
  private planificarArchivosZip(
    inmueble: InmuebleConDocumentosParaDescarga,
  ): Array<{ ruta: string; nombreZip: string }> {
    const plan: Array<{ ruta: string; nombreZip: string }> = [];
    const agregar = (
      ruta: string | null | undefined,
      carpeta: string,
      nombre: string | null = null,
    ) => {
      if (ruta) {
        plan.push({
          ruta,
          nombreZip: `${carpeta}/${nombre ?? basename(ruta)}`,
        });
      }
    };

    for (const documento of inmueble.documentos) {
      agregar(documento.archivo_ruta, 'documentos-inmueble');
    }
    for (const unidad of inmueble.unidades) {
      for (const contrato of unidad.contratos) {
        const carpetaContrato = `contratos/${contrato.id.slice(0, 8)}`;
        // Todas las versiones: el original y cada otrosí.
        for (const documento of contrato.documentos) {
          agregar(
            documento.ruta,
            carpetaContrato,
            `v${documento.version}-${documento.tipo}${extensionDeRuta(documento.ruta) ?? '.pdf'}`,
          );
        }
        // Contrato sin historial de documentos: se conserva la ruta heredada.
        if (contrato.documentos.length === 0) {
          agregar(contrato.pdf_contrato_ruta, carpetaContrato);
        }
        // El nombre lleva período e id del pago para que dos comprobantes
        // con el mismo nombre de archivo no se pisen.
        for (const pago of contrato.pagos) {
          agregar(
            pago.comprobante_ruta,
            'comprobantes',
            `${pago.periodo.toISOString().slice(0, 10)}-${DE_QUE_ES[pago.concepto] ?? ''}${pago.id.slice(0, 8)}-${basename(pago.comprobante_ruta ?? '')}`,
          );
        }
      }
    }
    return plan;
  }

  /**
   * Llena el ZIP de a un archivo: descarga, agrega y espera a que el archivo
   * quede escrito (así la memoria y el ritmo los marca el cliente). Un archivo
   * que falla se omite y se lista en LEEME_ARCHIVOS_NO_DISPONIBLES.txt.
   */
  private async llenarZipDocumentos(
    id: string,
    inmueble: InmuebleConDocumentosParaDescarga,
    archivo: ZipArchive,
    estado: { cancelado: boolean; despertar: () => void },
  ): Promise<void> {
    const noDisponibles: string[] = [];
    // Espera a que archiver termine de escribir la entrada `nombre`, o a la cancelación.
    const esperarEntrada = (nombre: string) =>
      new Promise<void>((resolver) => {
        const alTerminar = (entrada: { name: string }) => {
          if (entrada.name === nombre) {
            liberar();
          }
        };
        const liberar = () => {
          archivo.off('entry', alTerminar);
          estado.despertar = () => {};
          resolver();
        };
        archivo.on('entry', alTerminar);
        estado.despertar = liberar;
      });

    try {
      for (const { ruta, nombreZip } of this.planificarArchivosZip(inmueble)) {
        if (estado.cancelado) {
          return;
        }
        if (ruta.startsWith('uploads/')) {
          // Rutas legacy de disco (aún no migradas, p. ej. pdf_contrato_ruta).
          const rutaAbsoluta = join(process.cwd(), ruta);
          if (!existsSync(rutaAbsoluta)) {
            noDisponibles.push(nombreZip);
            continue;
          }
          const escrita = esperarEntrada(nombreZip);
          archivo.file(rutaAbsoluta, { name: nombreZip });
          await escrita;
          continue;
        }
        let contenido: Buffer;
        try {
          contenido = await this.almacenamiento.descargarArchivo(ruta);
        } catch {
          noDisponibles.push(nombreZip);
          continue;
        }
        if (estado.cancelado) {
          return;
        }
        const escrita = esperarEntrada(nombreZip);
        archivo.append(contenido, { name: nombreZip });
        await escrita;
      }

      if (estado.cancelado) {
        return;
      }
      if (noDisponibles.length > 0) {
        this.logger.warn(
          `Archivos no descargables para el ZIP del inmueble ${id}: ${noDisponibles.join(', ')}`,
        );
        archivo.append(
          Buffer.from(
            [
              'Los siguientes archivos no estaban disponibles al generar este ZIP y no se incluyeron:',
              '',
              ...noDisponibles,
              '',
              'Vuelve a descargar más tarde o revisa el archivo en la aplicación.',
              '',
            ].join('\n'),
            'utf8',
          ),
          { name: 'LEEME_ARCHIVOS_NO_DISPONIBLES.txt' },
        );
      }
      await archivo.finalize();
    } catch (error) {
      // Un fallo del propio ZIP corta la conexión (ya se enviaron cabeceras):
      // el manejador de 'error' de construirZipDocumentos lo registra y destruye el flujo.
      archivo.emit(
        'error',
        error instanceof Error ? error : new Error(String(error)),
      );
    }
  }

  private simplificarDireccion(direccion: string): string {
    const simplificada = direccion
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return simplificada || 'inmueble';
  }
}
