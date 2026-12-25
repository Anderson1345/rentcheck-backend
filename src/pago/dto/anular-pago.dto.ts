import { BadRequestException } from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import { MotivoAnulacionPago } from '@prisma/client';
import { IsEnum } from 'class-validator';
import { MAXIMO_MENSAJE_RECHAZO } from './rechazar-pago.dto';
import { TextoOpcional } from './texto-corto';

export class AnularPagoDto {
  @ApiProperty({ enum: MotivoAnulacionPago, enumName: 'MotivoAnulacionPago' })
  @IsEnum(MotivoAnulacionPago)
  motivo!: MotivoAnulacionPago;

  @TextoOpcional(
    MAXIMO_MENSAJE_RECHAZO,
    'Mensaje para el inquilino. Obligatorio con el motivo OTRO.',
  )
  mensaje?: string;
}

export function validarMotivoAnulacion(dto: AnularPagoDto): void {
  if (dto.motivo === MotivoAnulacionPago.OTRO && dto.mensaje === undefined) {
    throw new BadRequestException({
      codigo: 'MENSAJE_REQUERIDO',
      mensaje:
        'Con el motivo OTRO debes escribir un mensaje que explique por qué lo anulas.',
    });
  }
}
