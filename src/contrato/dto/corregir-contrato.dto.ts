import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDate,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsPositive,
  IsString,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import { FechaFinPosteriorAFechaInicio } from '../../common/validadores-fecha';
import {
  MAX_CENTAVOS_INT,
  MENSAJE_MAX_CENTAVOS_INT,
} from '../../common/dinero.constants';

/**
 * Corrección de un contrato sin vincular (B-35). Todos los campos son
 * opcionales y siguen las mismas reglas que `CrearContratoDto`. No se pueden
 * cambiar la unidad, el inquilino por id, la plantilla, el estado ni el código.
 */
export class CorregirContratoDto {
  @ValidateIf((_objeto, valor) => valor !== undefined)
  @IsInt()
  @IsPositive()
  @Max(MAX_CENTAVOS_INT, { message: MENSAJE_MAX_CENTAVOS_INT })
  canon_centavos?: number;

  @ValidateIf((_objeto, valor) => valor !== undefined)
  @IsInt()
  @Min(1)
  @Max(31)
  dia_pago?: number;

  @ValidateIf((_objeto, valor) => valor !== undefined)
  @IsString()
  @IsNotEmpty()
  forma_pago?: string;

  @ValidateIf((_objeto, valor) => valor !== undefined)
  @IsString()
  @IsNotEmpty()
  datos_recaudo?: string;

  /** Solo Local y Parqueadero; `null` o 0 quitan el depósito. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_CENTAVOS_INT, { message: MENSAJE_MAX_CENTAVOS_INT })
  deposito_centavos?: number | null;

  /** Garantías (fiador, codeudor o póliza); `null` las quita. */
  @IsOptional()
  @IsString()
  datos_fiador_o_poliza?: string | null;

  @IsOptional()
  @IsString()
  condicionesParticularesTexto?: string | null;

  @ValidateIf((_objeto, valor) => valor !== undefined)
  @Type(() => Date)
  @IsDate()
  fecha_inicio?: Date;

  @ValidateIf((_objeto, valor) => valor !== undefined)
  @Type(() => Date)
  @IsDate()
  @FechaFinPosteriorAFechaInicio()
  fecha_fin?: Date;

  /**
   * Solo vivienda (VIVIENDA_URBANA_LEY_820), y solo cuando el canon cambia. Si el canon nuevo supera
   * el tope legal calculado con el avalúo del inmueble, la corrección se rechaza con 409
   * CANON_SUPERA_TOPE_LEGAL salvo que se envíe `true` (D-23: se advierte y se pide confirmación
   * explícita; no se bloquea). No es un campo corregible: por sí solo no cuenta para SIN_CAMPOS.
   */
  @IsOptional()
  @IsBoolean()
  confirmar_supera_tope?: boolean;
}
