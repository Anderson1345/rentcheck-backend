import { ApiProperty } from '@nestjs/swagger';

export class CuentaInquilinoDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  nombre!: string;

  @ApiProperty({ type: String, nullable: true })
  correo!: string | null;

  /** null solo en una cuenta creada sin teléfono. */
  @ApiProperty({ type: String, nullable: true })
  telefono!: string | null;

  @ApiProperty()
  creado_en!: Date;
}

export class CuentaArrendadorDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  nombre!: string;

  @ApiProperty()
  correo!: string;

  @ApiProperty()
  telefono!: string;

  /** URL firmada; null si no hay foto. */
  @ApiProperty({ type: String, nullable: true })
  foto_cedula_nit_url!: string | null;

  @ApiProperty()
  creado_en!: Date;
}

export class SesionInquilinoDto {
  @ApiProperty()
  access_token!: string;

  @ApiProperty({ type: () => CuentaInquilinoDto })
  inquilino!: CuentaInquilinoDto;

  /** Todavía no ha aceptado la versión vigente de la política. No bloquea nada. */
  @ApiProperty()
  requiere_aceptar_politica!: boolean;
}

export class SesionArrendadorDto {
  @ApiProperty()
  access_token!: string;

  @ApiProperty({ type: () => CuentaArrendadorDto })
  arrendador!: CuentaArrendadorDto;

  /** Todavía no ha aceptado la versión vigente de la política. No bloquea nada. */
  @ApiProperty()
  requiere_aceptar_politica!: boolean;
}

/** Con proveedor de correo: no hay sesión hasta escribir el código que llega al correo. */
export class RequiereVerificacionDto {
  @ApiProperty({ enum: [true] })
  requiere_verificacion!: true;

  @ApiProperty()
  correo!: string;
}
