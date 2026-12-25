import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  EstadoAnulacionPazYSalvo,
  Prisma,
  RolSolicitante,
  TipoAlerta,
  TipoDocumentoEmitido,
} from '@prisma/client';
import {
  alertarAlArrendadorDelContrato,
  alertarAlInquilinoDelContrato,
} from '../alerta/crear-alerta';
import { exigirContratoDelArrendador } from '../common/contrato-del-arrendador';
import { contratoVinculadoDelInquilino } from '../common/contrato-vinculado-inquilino';
import type { RespuestaDeLaParte } from '../common/dto-respuesta-parte';
import { exigirInquilinoConCuenta } from '../common/inquilino-con-cuenta';
import { bloquearContrato } from '../contrato/reglas-contrato';
import {
  type ClienteDeTransaccion,
  elArrendador,
  elInquilino,
  registrarHecho,
} from '../hecho/registrar-hecho';
import type { Titular } from '../legal/aceptacion-politica';
import { PrismaService } from '../prisma/prisma.service';
import {
  type PedirAnulacionPazYSalvoDto,
  validarMotivoDeAnulacion,
} from './dto/anulacion-paz-y-salvo.dto';
import { etiquetaDocumento } from './recibo.util';

/** Qué paz y salvo, y quién habla: el id sale siempre del token. */
export interface PazYSalvoDe {
  contratoId: string;
  documentoId: string;
  quien: Titular;
}

type Documento = { id: string; numero: number; anulado_en: Date | null };

/**
 * Anular un paz y salvo, entre los dos (BK2 G1). Es una prueba de quien vive ahí: quien arrienda solo puede pedirlo, y
 * el único que escribe `anulado_en` en un paz y salvo es `responder`, con la sesión del inquilino.
 */
@Injectable()
export class AnulacionPazYSalvoService {
  constructor(private readonly prisma: PrismaService) {}

  async pedir(
    donde: PazYSalvoDe,
    dto: PedirAnulacionPazYSalvoDto,
  ): Promise<void> {
    validarMotivoDeAnulacion(dto);
    await this.enElDocumento(donde, async (tx, documento) => {
      if (documento.anulado_en) {
        throw new ConflictException({
          codigo: 'PAZ_Y_SALVO_ANULADO',
          mensaje: 'Ese paz y salvo ya está anulado.',
        });
      }
      await exigirInquilinoConCuenta(tx, donde.contratoId);
      // El índice único de la base es la última defensa.
      const { count } = await tx.anulacionPazYSalvo.createMany({
        data: [
          {
            documento_id: documento.id,
            contrato_id: donde.contratoId,
            motivo: dto.motivo,
            mensaje: dto.mensaje,
            pedida_en: new Date(),
          },
        ],
        skipDuplicates: true,
      });
      if (count === 0) {
        throw new ConflictException({
          codigo: 'ANULACION_YA_PEDIDA',
          mensaje: 'Ya pediste anularlo y falta que respondan.',
        });
      }
      await registrarHecho(tx, {
        tipo: 'ANULACION_PAZ_Y_SALVO_PEDIDA',
        contrato_id: donde.contratoId,
        documento_emitido_id: documento.id,
        quien: elArrendador(donde.quien.id),
        antes: null,
        despues: { numero: documento.numero, motivo: dto.motivo },
      });
      await alertarAlInquilinoDelContrato(tx, donde.contratoId, {
        tipo: TipoAlerta.ANULACION_PAZ_Y_SALVO_PEDIDA,
        mensaje: `Te piden anular el paz y salvo ${this.etiqueta(documento)}. Sigue vigente mientras no lo aceptes.`,
      });
    });
  }

  async retirar(donde: PazYSalvoDe): Promise<void> {
    await this.enElDocumento(donde, async (tx, documento) => {
      await this.cerrar(tx, documento.id, EstadoAnulacionPazYSalvo.RETIRADA);
      await registrarHecho(tx, {
        tipo: 'ANULACION_PAZ_Y_SALVO_RETIRADA',
        contrato_id: donde.contratoId,
        documento_emitido_id: documento.id,
        quien: elArrendador(donde.quien.id),
        antes: null,
        despues: { numero: documento.numero },
      });
    });
  }

  /** Solo desde la cuenta de quien vive ahí. */
  async responder(
    donde: PazYSalvoDe,
    respuesta: RespuestaDeLaParte,
  ): Promise<void> {
    await this.enElDocumento(donde, async (tx, documento) => {
      const acepta = respuesta === 'ACEPTO';
      const { motivo } = await this.cerrar(
        tx,
        documento.id,
        acepta
          ? EstadoAnulacionPazYSalvo.ACEPTADA
          : EstadoAnulacionPazYSalvo.NO_ACEPTADA,
      );
      const comun = {
        contrato_id: donde.contratoId,
        documento_emitido_id: documento.id,
        quien: elInquilino(donde.quien.id),
        antes: null,
      };
      if (acepta) {
        await tx.documentoEmitido.updateMany({
          where: { id: documento.id, anulado_en: null },
          data: { anulado_en: new Date() },
        });
        await registrarHecho(tx, {
          ...comun,
          tipo: 'PAZ_Y_SALVO_ANULADO',
          despues: { numero: documento.numero, motivo },
        });
      } else {
        await registrarHecho(tx, {
          ...comun,
          tipo: 'ANULACION_PAZ_Y_SALVO_NO_ACEPTADA',
          despues: { numero: documento.numero },
        });
      }
      await alertarAlArrendadorDelContrato(
        tx,
        donde.contratoId,
        TipoAlerta.ANULACION_PAZ_Y_SALVO_RESPONDIDA,
        acepta
          ? `En {unidad} aceptaron anular el paz y salvo ${this.etiqueta(documento)}. Ya no vale.`
          : `En {unidad} no aceptaron anular el paz y salvo ${this.etiqueta(documento)}. Sigue vigente.`,
      );
    });
  }

  private etiqueta({ numero }: Documento): string {
    return etiquetaDocumento(TipoDocumentoEmitido.PAZ_Y_SALVO, numero);
  }

  private async cerrar(
    tx: ClienteDeTransaccion,
    documentoId: string,
    estado: EstadoAnulacionPazYSalvo,
  ) {
    const [cerrada] = await tx.anulacionPazYSalvo.updateManyAndReturn({
      where: {
        documento_id: documentoId,
        estado: EstadoAnulacionPazYSalvo.PEDIDA,
      },
      data: { estado, cerrada_en: new Date() },
      select: { motivo: true },
    });
    if (!cerrada) {
      throw new ConflictException({
        codigo: 'SIN_ANULACION_PEDIDA',
        mensaje: 'No hay una solicitud de anulación por responder.',
      });
    }
    return cerrada;
  }

  /** Con el contrato bloqueado, que es lo mismo que bloquea la emisión y todo lo que mira si hay uno vigente. */
  private enElDocumento(
    { contratoId, documentoId, quien }: PazYSalvoDe,
    hacer: (tx: ClienteDeTransaccion, documento: Documento) => Promise<void>,
  ): Promise<void> {
    return this.prisma.$transaction(
      async (tx) => {
        if (quien.rol === RolSolicitante.ARRENDADOR) {
          await exigirContratoDelArrendador(tx, quien.id, contratoId);
        } else {
          await contratoVinculadoDelInquilino(tx, quien.id, contratoId, {
            id: true,
          });
        }
        await bloquearContrato(tx, contratoId);
        const documento = await tx.documentoEmitido.findFirst({
          where: {
            id: documentoId,
            contrato_id: contratoId,
            tipo: TipoDocumentoEmitido.PAZ_Y_SALVO,
          },
          select: { id: true, numero: true, anulado_en: true },
        });
        if (!documento) {
          throw new NotFoundException('Paz y salvo no encontrado.');
        }
        await hacer(tx, documento);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }
}
