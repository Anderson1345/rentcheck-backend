import { ApiProperty } from '@nestjs/swagger';
import { EstadoContrato } from '@prisma/client';
import { Equals, IsString, MaxLength } from 'class-validator';

export class AceptarPoliticaDto {
  /** La versión que leyó (`GET /legal/politica/version`). */
  @IsString()
  @ApiProperty({ example: '2026-12-24' })
  version!: string;
}

export class PoliticaAceptadaDto {
  @ApiProperty({ example: '2026-12-24' })
  version!: string;

  @ApiProperty({ enum: [false] })
  requiere_aceptar_politica!: false;
}

export class SesionNuevaDto {
  /** El único que sirve desde ahora. */
  @ApiProperty()
  access_token!: string;
}

export class BajaDto {
  @IsString()
  @MaxLength(200)
  @ApiProperty({ maxLength: 200 })
  contrasena!: string;

  /** Tiene que ser true: la baja no se puede deshacer. */
  @Equals(true, {
    message: 'Confirma que entiendes que la cuenta no se puede recuperar.',
  })
  @ApiProperty({ enum: [true] })
  entiendo!: boolean;
}

export class CuentaCerradaDto {
  @ApiProperty({ enum: [true] })
  cuenta_cerrada!: true;
}

/** Va en `detalles.contratos` del 409 TIENE_CONTRATOS_VIGENTES. */
export class ContratoVigenteDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  unidad!: string;

  @ApiProperty({ enum: EstadoContrato, enumName: 'EstadoContrato' })
  estado!: EstadoContrato;
}
