import { UsoPermitido } from '@prisma/client';
import {
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';
import {
  CampoAnioAvaluo,
  CampoBarrio,
  CampoLocalidad,
  CampoMontoAvaluo,
} from './campos-avaluo';

export class CrearInmuebleDto {
  @IsString()
  @IsNotEmpty()
  direccion!: string;

  @IsString()
  @IsNotEmpty()
  ciudad!: string;

  /** Obligatorio si la unidad principal es residencial (regla 6). */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(6)
  estrato?: number;

  @IsString()
  @IsNotEmpty()
  matricula_inmobiliaria!: string;

  /** Uso de la unidad principal automática. Por defecto RESIDENCIAL. */
  @IsOptional()
  @IsEnum(UsoPermitido)
  uso_unidad_principal?: UsoPermitido;

  // RP06-A: datos para calcular el tope legal del canon (solo los ve el arrendador).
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
