import {
  ConflictException,
  Injectable,
  NotFoundException,
  StreamableFile,
} from '@nestjs/common';
import { TipoPlantillaContrato } from '@prisma/client';
import { hoyEnBogota } from '../common/hoy-bogota.util';
import { PrismaService } from '../prisma/prisma.service';
import { filaEnMes, primerDiaDe } from '../servicio/al-dia.util';
import { pdfHojaEmpresa } from './hoja-empresa-pdf';

/** Hoja con los datos del arriendo para la empresa de servicios (BK1 F13): se hace al pedirla y no se guarda. */
@Injectable()
export class HojaEmpresaService {
  constructor(private readonly prisma: PrismaService) {}

  async hacer(
    contratoId: string,
    arrendadorId: string,
  ): Promise<StreamableFile> {
    const contrato = await this.prisma.contrato.findFirst({
      where: { id: contratoId, arrendador_id: arrendadorId },
      select: {
        tipo_plantilla: true,
        fecha_inicio: true,
        fecha_fin: true,
        canon_centavos: true,
        inquilino_nombre: true,
        inquilino_cedula: true,
        inquilino_tipo_documento: true,
        inquilino_telefono: true,
        arrendador: {
          select: {
            nombre: true,
            cedula: true,
            tipo_documento: true,
            telefono: true,
            correo: true,
          },
        },
        unidad: {
          select: {
            nombre: true,
            servicios: true,
            inmueble: {
              select: {
                direccion: true,
                ciudad: true,
                barrio: true,
                estrato: true,
                matricula_inmobiliaria: true,
              },
            },
          },
        },
      },
    });
    if (!contrato) throw new NotFoundException('Contrato no encontrado.');
    if (
      contrato.tipo_plantilla !== TipoPlantillaContrato.VIVIENDA_URBANA_LEY_820
    ) {
      throw new ConflictException({
        codigo: 'SOLO_VIVIENDA',
        mensaje: 'Esta hoja es solo para arriendos de vivienda.',
      });
    }
    const { unidad } = contrato;
    const mes = primerDiaDe(hoyEnBogota());
    const pdf = pdfHojaEmpresa({
      arrendador: contrato.arrendador,
      inmueble: {
        direccion: unidad.inmueble.direccion,
        unidad: unidad.nombre,
        ciudad: unidad.inmueble.ciudad,
        barrio: unidad.inmueble.barrio,
        estrato: unidad.inmueble.estrato,
        matricula: unidad.inmueble.matricula_inmobiliaria,
      },
      inquilino: {
        nombre: contrato.inquilino_nombre,
        cedula: contrato.inquilino_cedula,
        tipo_documento: contrato.inquilino_tipo_documento,
        telefono: contrato.inquilino_telefono,
      },
      contrato: {
        inicio: contrato.fecha_inicio,
        fin: contrato.fecha_fin,
        canon_centavos: contrato.canon_centavos,
      },
      cuentas: (['AGUA', 'LUZ', 'GAS'] as const).map((servicio) => ({
        servicio,
        numero:
          filaEnMes(unidad.servicios, servicio, mes)?.numero_cuenta ?? null,
      })),
    });
    return new StreamableFile(pdf, {
      type: 'application/pdf',
      disposition: 'attachment; filename="datos-para-la-empresa.pdf"',
    });
  }
}
