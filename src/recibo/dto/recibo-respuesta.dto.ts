import { ApiProperty } from '@nestjs/swagger';

/** Recibo de un pago aprobado, con su huella y el enlace público de verificación. */
export class ReciboRespuestaDto {
  @ApiProperty({
    example: 123,
    description:
      'Número consecutivo del recibo dentro de la serie del arrendador.',
  })
  numero!: number;

  @ApiProperty({
    example: 'R-000123',
    description: 'Etiqueta visible del recibo.',
  })
  etiqueta!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  emitido_en!: Date;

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
      'https://rentcheck-backend-9zb6.onrender.com/verificar/recibo/ABCDEFGHJKLMNPQRSTUV',
    description:
      'Enlace público (el del código QR) que dice si el recibo es auténtico.',
  })
  url_verificacion!: string;
}

/** Recibo dentro de una lista (sin huella ni enlace de verificación). */
export class ReciboEnListaDto {
  @ApiProperty({ example: 123 })
  numero!: number;

  @ApiProperty({ example: 'R-000123' })
  etiqueta!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  emitido_en!: Date;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'URL firmada y temporal del PDF; null si el archivo no está disponible.',
  })
  url_firmada!: string | null;
}

/** Un pago aprobado del contrato y, si ya se emitió, su recibo. */
export class PagoConReciboDto {
  @ApiProperty()
  pago_id!: string;

  @ApiProperty({
    type: String,
    format: 'date-time',
    description: 'Primer día del mes que cubre el pago.',
  })
  periodo!: Date;

  @ApiProperty({ example: 150000000 })
  monto_centavos!: number;

  @ApiProperty({
    type: () => ReciboEnListaDto,
    nullable: true,
    description:
      'Null mientras no se haya emitido (un pago aprobado antes de los recibos se emite al pedirlo con GET .../pagos/:pagoId/recibo).',
  })
  recibo!: ReciboEnListaDto | null;
}
