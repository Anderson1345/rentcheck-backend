import { BadRequestException } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import {
  EstadoAnulacionPazYSalvo,
  MotivoAnulacionPazYSalvo,
} from '@prisma/client';
import { IsEnum } from 'class-validator';
import { TextoOpcional } from '../../pago/dto/texto-corto';

export class PedirAnulacionPazYSalvoDto {
  @ApiProperty({
    enum: MotivoAnulacionPazYSalvo,
    enumName: 'MotivoAnulacionPazYSalvo',
  })
  @IsEnum(MotivoAnulacionPazYSalvo)
  motivo!: MotivoAnulacionPazYSalvo;

  @TextoOpcional(200, 'Lo lee quien vive ahí. Obligatorio con el motivo OTRO.')
  mensaje?: string;
}

export function validarMotivoDeAnulacion(
  dto: PedirAnulacionPazYSalvoDto,
): void {
  if (
    dto.motivo === MotivoAnulacionPazYSalvo.OTRO &&
    dto.mensaje === undefined
  ) {
    throw new BadRequestException({
      codigo: 'MENSAJE_REQUERIDO',
      mensaje: 'Con el motivo OTRO debes escribir por qué lo quieres anular.',
    });
  }
}

/** La última solicitud de anular un paz y salvo. */
export class AnulacionPazYSalvoDto {
  /** PEDIDA: falta la respuesta de quien vive ahí y el documento sigue vigente. */
  @ApiProperty({
    enum: EstadoAnulacionPazYSalvo,
    enumName: 'EstadoAnulacionPazYSalvo',
  })
  estado!: EstadoAnulacionPazYSalvo;

  @ApiProperty({
    enum: MotivoAnulacionPazYSalvo,
    enumName: 'MotivoAnulacionPazYSalvo',
  })
  motivo!: MotivoAnulacionPazYSalvo;

  @ApiProperty({ type: String, nullable: true })
  mensaje!: string | null;

  @ApiProperty()
  pedida_en!: Date;

  @ApiProperty({ type: Date, nullable: true })
  cerrada_en!: Date | null;
}
