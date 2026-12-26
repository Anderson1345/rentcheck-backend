import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, Max, Min } from 'class-validator';
import {
  CampoAnioAvaluo,
  CampoBarrio,
  CampoLocalidad,
  CampoMontoAvaluo,
} from './campos-avaluo';

export class ActualizarInmuebleDto {
  @IsOptional()
  @IsString()
  @ApiPropertyOptional()
  direccion?: string;

  @IsOptional()
  @IsString()
  @ApiPropertyOptional()
  ciudad?: string;

  /** `null` quita el estrato (solo si ninguna unidad es residencial). */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(6)
  @ApiPropertyOptional()
  estrato?: number | null;

  @IsOptional()
  @IsString()
  @ApiPropertyOptional()
  matricula_inmobiliaria?: string;

  // RP06-A: datos para calcular el tope legal del canon (solo los ve el arrendador).
  // Sin el campo no cambia; con null se borra.
  @CampoMontoAvaluo('Avalúo catastral del inmueble.')
  avaluo_catastral_centavos?: number | null;

  @CampoAnioAvaluo()
  avaluo_anio?: number | null;

  @CampoMontoAvaluo('Valor comercial del inmueble declarado por el arrendador.')
  valor_comercial_centavos?: number | null;

  @CampoBarrio()
  barrio?: string | null;

  @CampoLocalidad()
  localidad?: string | null;
}
