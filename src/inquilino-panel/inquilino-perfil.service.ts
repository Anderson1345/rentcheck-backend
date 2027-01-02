import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { AlmacenamientoService } from '../almacenamiento/almacenamiento.service';
import { queDocumentoEs } from '../common/documento-identidad.util';
import { firmarFotoOpcional, reemplazarFoto } from '../common/foto-perfil';
import {
  requiereAceptarPolitica,
  SELECT_ACEPTACION_VIGENTE,
} from '../legal/aceptacion-politica';
import { PrismaService } from '../prisma/prisma.service';
import { ActualizarPerfilInquilinoDto } from './dto/actualizar-perfil-inquilino.dto';
import { PerfilInquilinoDto } from './dto/perfil-inquilino.dto';

const CAMPOS_PERFIL_INQUILINO = {
  id: true,
  nombre: true,
  cedula: true,
  tipo_documento: true,
  telefono: true,
  correo: true,
  foto_cedula_url: true,
  aceptaciones: SELECT_ACEPTACION_VIGENTE,
} as const;

/** Perfil de la propia persona (no la copia que ve el arrendador). */
@Injectable()
export class InquilinoPerfilService {
  private readonly logger = new Logger(InquilinoPerfilService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly almacenamiento: AlmacenamientoService,
  ) {}

  async verPerfil(inquilinoId: string): Promise<PerfilInquilinoDto> {
    const perfil = await this.prisma.inquilino.findUnique({
      where: { id: inquilinoId },
      select: CAMPOS_PERFIL_INQUILINO,
    });
    if (!perfil) {
      throw new NotFoundException('Inquilino no encontrado.');
    }
    const { aceptaciones, ...datos } = perfil;
    return {
      ...datos,
      tipo_documento: queDocumentoEs(datos.cedula, datos.tipo_documento),
      requiere_aceptar_politica: requiereAceptarPolitica(aceptaciones),
      // Nunca la ruta interna: URL firmada (null si no hay foto o falla la firma).
      foto_cedula_url: await firmarFotoOpcional(
        this.almacenamiento,
        perfil.foto_cedula_url,
        `inquilinos/${perfil.id}/`,
        this.logger,
      ),
    };
  }

  /**
   * Cambia el nombre y/o el teléfono del inquilino autenticado y responde con
   * el mismo perfil que `GET /inquilino/perfil`.
   *
   * Solo escribe en `Inquilino` (el perfil global de la persona). NO toca nada
   * de los contratos: la copia de lo que escribió el arrendador
   * (`Contrato.inquilino_nombre/cedula/telefono`), las versiones del PDF y los
   * `DocumentoContrato` conservan lo firmado. Por eso el arrendador sigue
   * viendo la copia del contrato (nunca este perfil).
   */
  async actualizarPerfil(
    inquilinoId: string,
    dto: ActualizarPerfilInquilinoDto,
  ) {
    const data: { nombre?: string; telefono?: string } = {};
    if (dto.nombre !== undefined) data.nombre = dto.nombre;
    if (dto.telefono !== undefined) data.telefono = dto.telefono;

    const resultado = await this.prisma.inquilino.updateMany({
      where: { id: inquilinoId, baja_en: null },
      data,
    });
    if (resultado.count === 0) {
      throw new NotFoundException('Inquilino no encontrado.');
    }
    return this.verPerfil(inquilinoId);
  }

  /** Sube o reemplaza la foto de la cédula (patrón de la portada del inmueble). */
  async subirFotoCedula(inquilinoId: string, foto: Express.Multer.File) {
    const actual = await this.prisma.inquilino.findUnique({
      where: { id: inquilinoId },
      select: { foto_cedula_url: true },
    });
    if (!actual) {
      throw new NotFoundException('Inquilino no encontrado.');
    }

    const guardada = await reemplazarFoto({
      almacenamiento: this.almacenamiento,
      logger: this.logger,
      foto,
      prefijo: `inquilinos/${inquilinoId}/`,
      nombre: 'cedula',
      rutaAnterior: actual.foto_cedula_url,
      guardar: async (rutaNueva) =>
        (
          await this.prisma.inquilino.updateMany({
            where: { id: inquilinoId, baja_en: null },
            data: { foto_cedula_url: rutaNueva },
          })
        ).count > 0
          ? true
          : null,
    });
    if (!guardada) {
      throw new NotFoundException('Inquilino no encontrado.');
    }
    return this.verPerfil(inquilinoId);
  }
}
