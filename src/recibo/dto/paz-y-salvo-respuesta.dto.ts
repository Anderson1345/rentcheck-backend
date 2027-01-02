import { ApiProperty } from '@nestjs/swagger';
import { AlcancePazYSalvo } from '@prisma/client';
import { GruposPazYSalvoDto } from '../completo/completo.dto';
import { AnulacionPazYSalvoDto } from './anulacion-paz-y-salvo.dto';

/** Paz y salvo de cánones de un contrato, con su huella y el enlace público de verificación. */
export class PazYSalvoRespuestaDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({
    example: 45,
    description:
      'Número consecutivo dentro de la serie de paz y salvo del arrendador (independiente de la de recibos).',
  })
  numero!: number;

  @ApiProperty({
    example: 'PS-000045',
    description: 'Etiqueta visible del documento.',
  })
  etiqueta!: string;

  @ApiProperty({
    type: String,
    format: 'date-time',
    description:
      'Día (Bogotá) hasta el que se certifica: el de la emisión, calculado en el servidor (medianoche UTC de ese día).',
  })
  fecha_corte!: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  emitido_en!: Date;

  @ApiProperty({
    example: 'ABCDEFGHJKLMNPQRSTUV',
    description:
      'Código de verificación (20 símbolos): es el último tramo del enlace del código QR.',
  })
  codigo_verificacion!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'URL firmada y temporal del PDF. Es null si el archivo no está disponible; nunca se guarda: se vuelve a pedir.',
  })
  url_firmada!: string | null;

  @ApiProperty({
    example: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    description: 'SHA-256 del PDF emitido, en hexadecimal.',
  })
  hash_sha256!: string;

  @ApiProperty({
    example:
      'https://rentcheck-backend-9zb6.onrender.com/verificar/paz-y-salvo/ABCDEFGHJKLMNPQRSTUV',
    description:
      'Enlace público (el del código QR) que dice si el paz y salvo es auténtico.',
  })
  url_verificacion!: string;

  @ApiProperty({ description: 'True si el documento fue anulado.' })
  anulado!: boolean;

  @ApiProperty({ type: Date, nullable: true })
  anulado_en!: Date | null;

  /** La última solicitud de anularlo, o `null` si nadie lo ha pedido. */
  @ApiProperty({ type: () => AnulacionPazYSalvoDto, nullable: true })
  anulacion!: AnulacionPazYSalvoDto | null;

  @ApiProperty({ enum: AlcancePazYSalvo, enumName: 'AlcancePazYSalvo' })
  alcance!: AlcancePazYSalvo;

  /** Solo en COMPLETO. */
  @ApiProperty({ type: () => GruposPazYSalvoDto, nullable: true })
  grupos!: GruposPazYSalvoDto | null;

  /** Algo de lo que da por pagado se pagó con pagos de prueba. El PDF y la página pública lo dicen en grande. */
  @ApiProperty()
  con_pagos_de_prueba!: boolean;
}
