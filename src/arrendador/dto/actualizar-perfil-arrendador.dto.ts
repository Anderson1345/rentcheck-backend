import { ApiPropertyOptional } from '@nestjs/swagger';
import type { TipoDocumentoIdentidad } from '@prisma/client';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsOptional,
  IsString,
  Matches,
  ValidateIf,
} from 'class-validator';
import { TipoDocumentoOpcional } from '../../inquilino/dto/tipo-documento.decorator';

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

  /** Una empresa pone NIT. */
  @TipoDocumentoOpcional(
    'Sin él sigue el que ya había. Solo, sin `cedula`, le cambia el tipo al número que ya está.',
  )
  tipo_documento?: TipoDocumentoIdentidad;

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

  /**
   * Matrícula de arrendador. La ley la pide a quien pasa de cinco contratos de vivienda (Ley 820 de 2003, art. 28);
   * conviene consultarlo en la alcaldía. RentCheck no la comprueba. `null` o vacío la borra.
   */
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string'
      ? value.replace(/\s+/g, ' ').trim() || null
      : value,
  )
  @IsOptional()
  @IsString()
  @Matches(/^[\p{L}\d .\-/]{1,40}$/u, {
    message:
      'matricula_arrendador admite hasta 40 caracteres: letras, números, espacios, puntos, guiones y barras.',
  })
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: 40,
    example: '20270145',
  })
  matricula_arrendador?: string | null;

  /** Encender o apagar los pagos en línea de prueba en sus arriendos (BK4 J6). Es una demostración: no entra plata de verdad. */
  @ValidateIf(
    (dto: ActualizarPerfilArrendadorDto) =>
      dto.acepta_pago_en_linea !== undefined,
  )
  @IsBoolean()
  @ApiPropertyOptional()
  acepta_pago_en_linea?: boolean;
}
