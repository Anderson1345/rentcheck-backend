import { ApiProperty } from '@nestjs/swagger';
import { TipoPlantillaContrato } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDate,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { ayudaEnCurso } from '../../ayudante/contexto';
import { FechaFinPosteriorAFechaInicio } from '../../common/validadores-fecha';
import {
  MAX_CENTAVOS_INT,
  MENSAJE_MAX_CENTAVOS_INT,
} from '../../common/dinero.constants';
import { CrearInquilinoDto } from '../../inquilino/dto/crear-inquilino.dto';

export class CrearContratoDto {
  @IsString()
  @IsNotEmpty()
  unidad_id!: string;

  /**
   * Inquilino que ya tiene un contrato con este arrendador (o una ficha
   * propia de `POST /inquilinos`). Exactamente uno de `inquilino_id` o
   * `inquilino_nuevo`.
   */
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  inquilino_id?: string;

  /**
   * Datos del inquilino tal como los escribe el arrendador. Se busca la
   * persona por cédula normalizada y se reutiliza sin modificarla.
   */
  @IsOptional()
  @ValidateNested()
  @Type(() => CrearInquilinoDto)
  inquilino_nuevo?: CrearInquilinoDto;

  @IsEnum(TipoPlantillaContrato)
  tipo_plantilla!: TipoPlantillaContrato;

  @IsInt()
  @IsPositive()
  @Max(MAX_CENTAVOS_INT, { message: MENSAJE_MAX_CENTAVOS_INT })
  canon_centavos!: number;

  @IsInt()
  @Min(1)
  @Max(31)
  dia_pago!: number;

  @IsString()
  @IsNotEmpty()
  forma_pago!: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_CENTAVOS_INT, { message: MENSAJE_MAX_CENTAVOS_INT })
  deposito_centavos?: number;

  /**
   * Obligatorio. Solo quien ayuda a otra persona (`X-Ayudo-A`) no lo manda: se usa lo que ya puso quien arrienda.
   */
  @ApiProperty({ required: false })
  @ValidateIf((_dto, valor) => valor !== undefined || !ayudaEnCurso())
  @IsString()
  @IsNotEmpty()
  datos_recaudo!: string;

  @IsOptional()
  @IsString()
  datos_fiador_o_poliza?: string;

  @IsOptional()
  @IsString()
  condicionesParticularesTexto?: string;

  @Type(() => Date)
  @IsDate()
  fecha_inicio!: Date;

  @Type(() => Date)
  @IsDate()
  @FechaFinPosteriorAFechaInicio()
  fecha_fin!: Date;

  /**
   * Solo vivienda (VIVIENDA_URBANA_LEY_820). Si el canon supera el tope legal calculado con el avalúo
   * del inmueble, el contrato se rechaza con 409 CANON_SUPERA_TOPE_LEGAL salvo que se envíe `true`
   * (D-23: se advierte y se pide confirmación explícita; no se bloquea).
   */
  @IsOptional()
  @IsBoolean()
  confirmar_supera_tope?: boolean;

  /**
   * La conversación de donde sale, si es de esta unidad y sigue abierta: quien preguntó puede verlo y aceptarlo desde ahí,
   * sin escribir el código.
   */
  @IsOptional()
  @IsUUID()
  conversacion_id?: string;
}
