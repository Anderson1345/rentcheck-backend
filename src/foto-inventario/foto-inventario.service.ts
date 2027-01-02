import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { firmarTolerante } from '../common/firma-tolerante';
import { EstadoContrato, Momento, Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import { basename, extname } from 'path';
import { AlmacenamientoService } from '../almacenamiento/almacenamiento.service';
import { extensionDeRuta } from '../common/extension-de-ruta.util';
import {
  calcularHuellaDeCuerpo,
  huellaDeArchivo,
} from '../common/huella-idempotencia.util';
import { bloquearContrato } from '../contrato/reglas-contrato';
import { elArrendador, registrarHecho } from '../hecho/registrar-hecho';
import {
  type AlCrear,
  IdempotenciaService,
} from '../idempotencia/idempotencia.service';
import { PrismaService } from '../prisma/prisma.service';
import { CrearFotoInventarioDto } from './dto/crear-foto-inventario.dto';
import { FotoInventarioDto } from './dto/fotos-desde-ficha.dto';

const CON_ENTREGA: EstadoContrato[] = [
  EstadoContrato.PROGRAMADO,
  EstadoContrato.ACTIVO,
];

@Injectable()
export class FotoInventarioService {
  private readonly logger = new Logger(FotoInventarioService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly almacenamiento: AlmacenamientoService,
    private readonly idempotencia: IdempotenciaService,
  ) {}

  /** La huella lleva el archivo: la misma clave con otra foto es otro contenido. */
  crear(
    contratoId: string,
    arrendadorId: string,
    dto: CrearFotoInventarioDto,
    foto: Express.Multer.File,
    clave?: string,
  ) {
    return this.idempotencia.unaVez(
      clave
        ? {
            arrendadorId,
            endpoint: 'POST /contratos/:id/fotos-inventario',
            clave,
            huella: calcularHuellaDeCuerpo({
              contrato: contratoId,
              momento: dto.momento,
              zona: dto.zona,
              foto: huellaDeArchivo(foto.buffer),
            }),
          }
        : undefined,
      {
        repetir: async (id) =>
          this.exponerUrlFirmada(
            await this.prisma.fotoInventario.findUniqueOrThrow({
              where: { id },
            }),
          ),
        crear: (alCrear) =>
          this.crearNueva(contratoId, arrendadorId, dto, foto, alCrear),
      },
    );
  }

  private async crearNueva(
    contratoId: string,
    arrendadorId: string,
    dto: CrearFotoInventarioDto,
    foto: Express.Multer.File,
    alCrear: AlCrear,
  ) {
    const contrato = await this.prisma.contrato.findFirst({
      where: {
        id: contratoId,
        unidad: { inmueble: { arrendador_id: arrendadorId } },
      },
    });
    if (!contrato) {
      throw new NotFoundException(
        'Contrato no encontrado o no pertenece al arrendador autenticado.',
      );
    }

    const rutaDestino = `fotos-inventario/${contratoId}/${randomUUID()}-${this.sanitizarNombreArchivo(foto.originalname)}`;

    await this.almacenamiento.subirArchivo(
      foto.buffer,
      rutaDestino,
      foto.mimetype,
    );

    try {
      const fotoInventario = await this.prisma.$transaction(async (tx) => {
        const creada = await tx.fotoInventario.create({
          data: {
            contrato_id: contratoId,
            unidad_id: contrato.unidad_id,
            momento: dto.momento,
            zona: dto.zona,
            foto_ruta: rutaDestino,
          },
        });
        await alCrear(tx, creada.id);
        await registrarHecho(tx, {
          tipo: 'FOTO_INVENTARIO_AGREGADA',
          contrato_id: contratoId,
          quien: elArrendador(arrendadorId),
          antes: null,
          despues: { momento: creada.momento },
        });
        return creada;
      });

      return this.exponerUrlFirmada(fotoInventario);
    } catch (error) {
      await this.eliminarArchivoHuérfano(rutaDestino);
      throw error;
    }
  }

  /**
   * La entrega parte de la ficha (BK1 F6): cada foto se COPIA a la carpeta del contrato, así que cambiar o quitar la de
   * la ficha no la toca. Todas o ninguna. Una foto que ya está en la entrega no se copia otra vez: repetir la petición
   * devuelve lo mismo.
   */
  async crearDesdeFicha(
    contratoId: string,
    arrendadorId: string,
    ids: string[],
  ): Promise<FotoInventarioDto[]> {
    const { unidad_id, fotos, yaEstan } = await this.fotosParaEntregar(
      this.prisma,
      contratoId,
      arrendadorId,
      ids,
    );
    const copias = new Map<string, string>();
    try {
      for (const foto of fotos.filter(({ id }) => !yaEstan.has(id))) {
        const extension = extensionDeRuta(foto.ruta) ?? '.jpg';
        const ruta = `fotos-inventario/${contratoId}/${randomUUID()}${extension}`;
        const archivo = await this.almacenamiento.descargarArchivo(foto.ruta);
        await this.almacenamiento.subirArchivo(
          archivo,
          ruta,
          extension === '.png' ? 'image/png' : 'image/jpeg',
        );
        copias.set(foto.id, ruta);
      }
    } catch {
      await this.descartar(copias);
      this.logger.error(
        `No se copiaron las fotos de la ficha a la entrega del contrato ${contratoId}.`,
      );
      throw new ServiceUnavailableException({
        codigo: 'FOTOS_SIN_COPIAR',
        mensaje:
          'No pudimos copiar las fotos y no quedó ninguna en la entrega. Intenta de nuevo.',
      });
    }

    try {
      const entregadas = await this.prisma.$transaction(async (tx) => {
        await bloquearContrato(tx, contratoId);
        // Con el contrato bloqueado se vuelve a mirar todo: mientras se copiaba pudo cambiar.
        const actual = await this.fotosParaEntregar(
          tx,
          contratoId,
          arrendadorId,
          ids,
        );
        for (const foto of actual.fotos) {
          const foto_ruta = copias.get(foto.id);
          if (actual.yaEstan.has(foto.id) || !foto_ruta) continue;
          await tx.fotoInventario.create({
            data: {
              contrato_id: contratoId,
              unidad_id,
              momento: Momento.ENTREGA,
              zona: foto.espacio,
              foto_ruta,
              foto_unidad_id: foto.id,
              tomada_en: foto.tomada_en,
            },
            select: { id: true },
          });
          copias.delete(foto.id);
          await registrarHecho(tx, {
            tipo: 'FOTO_INVENTARIO_AGREGADA',
            contrato_id: contratoId,
            quien: elArrendador(arrendadorId),
            antes: null,
            despues: { momento: Momento.ENTREGA, desde_ficha: true },
          });
        }
        return tx.fotoInventario.findMany({
          where: { contrato_id: contratoId, foto_unidad_id: { in: ids } },
        });
      });
      // Otra petición igual llegó antes: sobra la copia de esta.
      await this.descartar(copias);
      const puesto = new Map(ids.map((id, i) => [id, i]));
      const lugar = (id: string | null) => puesto.get(id ?? '') ?? 0;
      entregadas.sort(
        (a, b) => lugar(a.foto_unidad_id) - lugar(b.foto_unidad_id),
      );
      return Promise.all(entregadas.map((f) => this.exponerUrlFirmada(f)));
    } catch (error) {
      await this.descartar(copias);
      throw error;
    }
  }

  private async fotosParaEntregar(
    db: Pick<Prisma.TransactionClient, 'contrato' | 'fotoUnidad'>,
    contratoId: string,
    arrendadorId: string,
    ids: string[],
  ) {
    const contrato = await db.contrato.findFirst({
      where: { id: contratoId, arrendador_id: arrendadorId },
      select: {
        unidad_id: true,
        estado: true,
        fotos_inventario: {
          where: { foto_unidad_id: { in: ids } },
          select: { foto_unidad_id: true },
        },
      },
    });
    if (!contrato) {
      throw new NotFoundException('Contrato no encontrado');
    }
    if (!CON_ENTREGA.includes(contrato.estado)) {
      throw new ConflictException({
        codigo: 'CONTRATO_NO_ACTIVO',
        mensaje:
          'La entrega se hace en un arriendo en curso o que está por empezar.',
      });
    }
    const yaEstan = new Set(
      contrato.fotos_inventario.map(({ foto_unidad_id }) => foto_unidad_id),
    );
    const fotos = await db.fotoUnidad.findMany({
      where: {
        id: { in: ids },
        unidad_id: contrato.unidad_id,
        OR: [
          { retirada_en: null },
          // Ya se copió: quitarla de la ficha después no cambia la entrega.
          { fotos_inventario: { some: { contrato_id: contratoId } } },
        ],
      },
      select: { id: true, espacio: true, ruta: true, tomada_en: true },
    });
    if (fotos.length !== ids.length) {
      throw new NotFoundException('Foto no encontrada');
    }
    return { unidad_id: contrato.unidad_id, fotos, yaEstan };
  }

  private async descartar(copias: Map<string, string>) {
    for (const ruta of copias.values()) {
      await this.eliminarArchivoHuérfano(ruta);
    }
  }

  async listar(contratoId: string, arrendadorId: string, momento?: Momento) {
    const contrato = await this.prisma.contrato.findFirst({
      where: {
        id: contratoId,
        unidad: { inmueble: { arrendador_id: arrendadorId } },
      },
    });
    if (!contrato) {
      throw new NotFoundException(
        'Contrato no encontrado o no pertenece al arrendador autenticado.',
      );
    }

    const fotos = await this.prisma.fotoInventario.findMany({
      where: {
        contrato_id: contratoId,
        ...(momento ? { momento } : {}),
      },
      orderBy: [{ momento: 'asc' }, { zona: 'asc' }, { creado_en: 'asc' }],
    });

    return Promise.all(fotos.map((f) => this.exponerUrlFirmada(f)));
  }

  private async exponerUrlFirmada<
    T extends { id: string; foto_ruta: string | null },
  >(foto: T): Promise<Omit<T, 'foto_ruta'> & { foto_url: string | null }> {
    const { foto_ruta, ...resto } = foto;
    return {
      ...resto,
      foto_url: await firmarTolerante(
        this.almacenamiento,
        foto_ruta,
        this.logger,
        `la foto de inventario ${foto.id}`,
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
}
