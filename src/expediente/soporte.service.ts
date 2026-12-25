import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, RolSolicitante } from '@prisma/client';
import { AlmacenamientoService } from '../almacenamiento/almacenamiento.service';
import { conArchivoSubido } from '../common/con-archivo-subido';
import { tipoDeComprobante } from '../common/comprobante-tipo.util';
import { firmarTolerante } from '../common/firma-tolerante';
import {
  calcularHuellaDeCuerpo,
  huellaDeArchivo,
} from '../common/huella-idempotencia.util';
import { exigirContratoDe, type QuienMira } from '../common/quien-mira';
import { bloquearContrato } from '../contrato/reglas-contrato';
import { quienEs, registrarHecho } from '../hecho/registrar-hecho';
import { IdempotenciaService } from '../idempotencia/idempotencia.service';
import { PrismaService } from '../prisma/prisma.service';
import type {
  GuardarSoporteDto,
  SoporteDto,
  SoportesDto,
} from './dto/expediente.dto';

export const MAXIMO_SOPORTES = 50;

const SELECT_SOPORTE = {
  id: true,
  tipo: true,
  titulo: true,
  fecha_documento: true,
  subido_por: true,
  creado_en: true,
  huella: true,
  ruta: true,
  retirado_en: true,
  motivo_retiro: true,
} satisfies Prisma.SoporteContratoSelect;

type Soporte = Prisma.SoporteContratoGetPayload<{
  select: typeof SELECT_SOPORTE;
}>;

/**
 * Papeles que cualquiera de los dos guarda con el arriendo (BK2 G6), como la respuesta de una empresa de servicios. No se
 * borran: se retiran con motivo. RentCheck no dice si prueban algo.
 */
@Injectable()
export class SoporteService {
  private readonly logger = new Logger(SoporteService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly almacenamiento: AlmacenamientoService,
    private readonly idempotencia: IdempotenciaService,
  ) {}

  async listar(contratoId: string, quien: QuienMira): Promise<SoportesDto> {
    await exigirContratoDe(this.prisma, contratoId, quien);
    const soportes = await this.prisma.soporteContrato.findMany({
      where: { contrato_id: contratoId },
      orderBy: [{ creado_en: 'desc' }, { id: 'desc' }],
      select: SELECT_SOPORTE,
    });
    return {
      soportes: await Promise.all(soportes.map((s) => this.vista(s, quien))),
      maximo: MAXIMO_SOPORTES,
    };
  }

  async guardar(
    contratoId: string,
    quien: QuienMira,
    dto: GuardarSoporteDto,
    archivo: Express.Multer.File | undefined,
    clave: string | undefined,
  ): Promise<{ soporte: SoporteDto; repetido: boolean }> {
    if (!archivo) {
      throw new BadRequestException({
        codigo: 'FALTA_EL_ARCHIVO',
        mensaje: 'Adjunta el archivo.',
      });
    }
    await exigirContratoDe(this.prisma, contratoId, quien);
    const huella = huellaDeArchivo(archivo.buffer);
    const { valor, repetido } = await this.idempotencia.unaVez(
      clave
        ? {
            ...(quien.rol === RolSolicitante.ARRENDADOR
              ? { arrendadorId: quien.id }
              : { inquilinoId: quien.id }),
            endpoint: 'POST /contratos/:id/soportes',
            clave,
            huella: calcularHuellaDeCuerpo({ contratoId, ...dto, huella }),
          }
        : undefined,
      {
        repetir: (id) => Promise.resolve(id),
        crear: (alCrear) =>
          conArchivoSubido(
            this.almacenamiento,
            this.logger,
            `contratos/${contratoId}/soportes`,
            archivo,
            (ruta) =>
              this.conContrato(contratoId, quien, async (tx) => {
                const guardados = await tx.soporteContrato.count({
                  where: { contrato_id: contratoId, retirado_en: null },
                });
                if (guardados >= MAXIMO_SOPORTES) {
                  throw new ConflictException({
                    codigo: 'DEMASIADOS_SOPORTES',
                    mensaje: `Este arriendo ya tiene ${MAXIMO_SOPORTES} soportes. Retira uno para guardar otro.`,
                  });
                }
                const { id } = await tx.soporteContrato.create({
                  data: {
                    contrato_id: contratoId,
                    subido_por: quien.rol,
                    ...dto,
                    ruta: ruta!,
                    huella,
                  },
                  select: { id: true },
                });
                await registrarHecho(tx, {
                  tipo: 'SOPORTE_GUARDADO',
                  contrato_id: contratoId,
                  quien: quienEs(quien.rol, quien.id),
                  antes: null,
                  despues: { tipo: dto.tipo },
                });
                await alCrear(tx, id);
                return id;
              }),
          ),
      },
    );
    return { soporte: await this.leer(valor, quien), repetido };
  }

  /** Solo quien lo subió. Queda escrito qué era, quién lo subió y por qué se retiró. */
  async retirar(
    contratoId: string,
    soporteId: string,
    quien: QuienMira,
    motivo: string,
  ): Promise<SoporteDto> {
    await this.conContrato(contratoId, quien, async (tx) => {
      const soporte = await tx.soporteContrato.findFirst({
        where: { id: soporteId, contrato_id: contratoId },
        select: { tipo: true, subido_por: true },
      });
      if (!soporte) throw new NotFoundException('Ese soporte no existe.');
      if (soporte.subido_por !== quien.rol) {
        throw new ConflictException({
          codigo: 'NO_ES_TU_SOPORTE',
          mensaje: 'Solo puede retirarlo quien lo subió.',
        });
      }
      const { count } = await tx.soporteContrato.updateMany({
        where: { id: soporteId, retirado_en: null },
        data: { retirado_en: new Date(), motivo_retiro: motivo },
      });
      if (count === 0) {
        throw new ConflictException({
          codigo: 'SOPORTE_YA_RETIRADO',
          mensaje: 'Ese soporte ya se había retirado.',
        });
      }
      await registrarHecho(tx, {
        tipo: 'SOPORTE_RETIRADO',
        contrato_id: contratoId,
        quien: quienEs(quien.rol, quien.id),
        antes: null,
        despues: { tipo: soporte.tipo },
      });
    });
    return this.leer(soporteId, quien);
  }

  private async leer(id: string, quien: QuienMira): Promise<SoporteDto> {
    return this.vista(
      await this.prisma.soporteContrato.findUniqueOrThrow({
        where: { id },
        select: SELECT_SOPORTE,
      }),
      quien,
    );
  }

  /** Si se retiró, el archivo solo lo sigue abriendo quien lo subió: pudo haber sido por error. */
  private async vista(
    { ruta, fecha_documento, ...soporte }: Soporte,
    { rol }: QuienMira,
  ): Promise<SoporteDto> {
    const seAbre = !soporte.retirado_en || soporte.subido_por === rol;
    return {
      ...soporte,
      fecha_documento: fecha_documento.toISOString().slice(0, 10),
      archivo_tipo: tipoDeComprobante(ruta),
      archivo_url: seAbre
        ? await firmarTolerante(
            this.almacenamiento,
            ruta,
            this.logger,
            `el soporte ${soporte.id}`,
          )
        : null,
    };
  }

  private conContrato<T>(
    contratoId: string,
    quien: QuienMira,
    hacer: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(
      async (tx) => {
        await exigirContratoDe(tx, contratoId, quien);
        await bloquearContrato(tx, contratoId);
        return hacer(tx);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }
}
