import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';

export class ActualizarPerfilArrendadorDto {
  @IsOptional()
  @IsString()
  @ApiPropertyOptional()
  nombre?: string;

  @IsOptional()
  @IsString()
  @ApiPropertyOptional()
  telefono?: string;

  @IsOptional()
  @IsString()
  @ApiPropertyOptional()
  cedula?: string;

  /**
   * Llave Bre-B para que el inquilino le pague (P1-B1). Se recorta; `null` o texto vacío la borra; con
   * valor: de 3 a 60 caracteres, sin espacios ni caracteres de control (400 `LLAVE_BREB_INVALIDA`).
   * Se valida en el servicio (no aquí) para responder con ese código y sin repetir el valor.
   */
  @IsOptional()
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    minLength: 3,
    maxLength: 60,
    example: '3001234567',
  })
  llave_breb?: string | null;
}
