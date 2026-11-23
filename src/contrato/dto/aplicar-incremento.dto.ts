import {
  IsBoolean,
  IsNumber,
  IsOptional,
  IsPositive,
  Max,
} from 'class-validator';

export class AplicarIncrementoDto {
  /**
   * Porcentaje del incremento (hasta 2 decimales, mayor que 0 y máximo 100).
   * Por defecto se usa el IPC del año calendario anterior. En vivienda no
   * puede superarlo.
   */
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  @Max(100)
  porcentaje?: number;

  /**
   * Si el canon nuevo supera el tope legal de la vivienda, el incremento se rechaza con 409
   * CANON_SUPERA_TOPE_LEGAL salvo que se envíe `true` (D-23: se advierte y se pide confirmación
   * explícita; no se bloquea).
   */
  @IsOptional()
  @IsBoolean()
  confirmar_supera_tope?: boolean;
}
