import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Prisma, type TipoDocumentoIdentidad } from '@prisma/client';
import { AlmacenamientoService } from '../almacenamiento/almacenamiento.service';
import {
  documentoCorregido,
  documentoSinNumero,
  queDocumentoEs,
} from '../common/documento-identidad.util';
import { firmarFotoOpcional, reemplazarFoto } from '../common/foto-perfil';
import {
  requiereAceptarPolitica,
  SELECT_ACEPTACION_VIGENTE,
} from '../legal/aceptacion-politica';
import { EXPLICACION_PARA_QUIEN_ARRIENDA } from '../pagos-en-linea/textos';
import { PrismaService } from '../prisma/prisma.service';
import { ActualizarPerfilArrendadorDto } from './dto/actualizar-perfil-arrendador.dto';
import { PerfilArrendadorDto } from './dto/perfil-arrendador.dto';
import { normalizarLlaveBreb } from './llave-breb';

const CAMPOS_PERFIL = {
  id: true,
  nombre: true,
  correo: true,
  telefono: true,
  cedula: true,
  tipo_documento: true,
  foto_cedula_nit_url: true,
  llave_breb: true,
  matricula_arrendador: true,
  acepta_pago_en_linea: true,
  creado_en: true,
  aceptaciones: SELECT_ACEPTACION_VIGENTE,
} as const;

@Injectable()
export class ArrendadorService {
  private readonly logger = new Logger(ArrendadorService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly almacenamiento: AlmacenamientoService,
  ) {}

  /** El perfil nunca expone la ruta interna: `foto_cedula_nit_url` va firmada. */
  private async conFotoFirmada({
    aceptaciones,
    ...perfil
  }: Prisma.ArrendadorGetPayload<{
    select: typeof CAMPOS_PERFIL;
  }>): Promise<PerfilArrendadorDto> {
    return {
      ...perfil,
      tipo_documento: queDocumentoEs(perfil.cedula, perfil.tipo_documento),
      requiere_aceptar_politica: requiereAceptarPolitica(aceptaciones),
      explicacion_pago_en_linea: EXPLICACION_PARA_QUIEN_ARRIENDA,
      foto_cedula_nit_url: await firmarFotoOpcional(
        this.almacenamiento,
        perfil.foto_cedula_nit_url,
        `arrendadores/${perfil.id}/`,
        this.logger,
      ),
    };
  }

  async verPerfil(arrendadorId: string) {
    const perfil = await this.prisma.arrendador.findUnique({
      where: { id: arrendadorId },
      select: CAMPOS_PERFIL,
    });
    return perfil ? this.conFotoFirmada(perfil) : null;
  }

  async actualizarPerfil(
    arrendadorId: string,
    dto: ActualizarPerfilArrendadorDto,
  ) {
    const data: {
      nombre?: string;
      telefono?: string;
      cedula?: string | null;
      tipo_documento?: TipoDocumentoIdentidad | null;
      llave_breb?: string | null;
      matricula_arrendador?: string | null;
      acepta_pago_en_linea?: boolean;
    } = {};
    if (dto.acepta_pago_en_linea !== undefined) {
      data.acepta_pago_en_linea = dto.acepta_pago_en_linea;
    }
    if (dto.nombre !== undefined) data.nombre = dto.nombre;
    if (dto.telefono !== undefined) data.telefono = dto.telefono;
    if (dto.matricula_arrendador !== undefined) {
      data.matricula_arrendador = dto.matricula_arrendador;
    }
    // Antes de escribir nada: una llave inválida (400 LLAVE_BREB_INVALIDA) no deja guardar el resto.
    if (dto.llave_breb !== undefined) {
      data.llave_breb = normalizarLlaveBreb(dto.llave_breb);
    }

    const arrendador = await this.prisma.$transaction(async (tx) => {
      if (dto.cedula !== undefined || dto.tipo_documento) {
        Object.assign(data, await this.documentoDe(tx, arrendadorId, dto));
      }
      return tx.arrendador.update({
        where: { id: arrendadorId, baja_en: null },
        data,
        select: CAMPOS_PERFIL,
      });
    });

    if (!arrendador) {
      throw new NotFoundException('Arrendador no encontrado.');
    }

    return this.conFotoFirmada(arrendador);
  }

  /**
   * El número y el tipo que quedan (BK4 J5), con la cuenta bloqueada: dos cambios a la vez, uno del número y otro del tipo,
   * no dejan una pareja que no sirve. Sin tipo, el número se guarda como se escribió, igual que antes.
   */
  private async documentoDe(
    tx: Prisma.TransactionClient,
    arrendadorId: string,
    { cedula, tipo_documento }: ActualizarPerfilArrendadorDto,
  ): Promise<{
    cedula?: string | null;
    tipo_documento: TipoDocumentoIdentidad | null;
  }> {
    if (cedula !== undefined && !cedula?.trim()) {
      if (tipo_documento) throw documentoSinNumero();
      return { cedula, tipo_documento: null };
    }
    await tx.$queryRaw`SELECT id FROM "Arrendador" WHERE id = ${arrendadorId}::uuid FOR NO KEY UPDATE`;
    const antes = await tx.arrendador.findUnique({
      where: { id: arrendadorId },
      select: { cedula: true, tipo_documento: true },
    });
    const { numero, tipo } = documentoCorregido(
      { numero: antes?.cedula, tipo: antes?.tipo_documento },
      { cedula, tipo_documento },
      (valor) => valor,
    );
    return { cedula: numero, tipo_documento: tipo };
  }

  /**
   * Sube o reemplaza la foto de la cédula/NIT del arrendador autenticado (patrón
   * de la portada del inmueble). Responde con el perfil y la foto firmada.
   */
  async subirFotoCedula(arrendadorId: string, foto: Express.Multer.File) {
    const actual = await this.prisma.arrendador.findUnique({
      where: { id: arrendadorId },
      select: { foto_cedula_nit_url: true },
    });
    if (!actual) {
      throw new NotFoundException('Arrendador no encontrado.');
    }

    const guardada = await reemplazarFoto({
      almacenamiento: this.almacenamiento,
      logger: this.logger,
      foto,
      prefijo: `arrendadores/${arrendadorId}/`,
      nombre: 'cedula-nit',
      rutaAnterior: actual.foto_cedula_nit_url,
      guardar: async (rutaNueva) =>
        (
          await this.prisma.arrendador.updateMany({
            where: { id: arrendadorId, baja_en: null },
            data: { foto_cedula_nit_url: rutaNueva },
          })
        ).count > 0
          ? true
          : null,
    });
    if (!guardada) {
      throw new NotFoundException('Arrendador no encontrado.');
    }

    const perfil = await this.verPerfil(arrendadorId);
    if (!perfil) {
      throw new NotFoundException('Arrendador no encontrado.');
    }
    return perfil;
  }
}
