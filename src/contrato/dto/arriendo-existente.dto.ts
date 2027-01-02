import {
  ApiProperty,
  ApiPropertyOptional,
  OmitType,
  PartialType,
  PickType,
} from '@nestjs/swagger';
import {
  AcuerdoContrato,
  type TipoDocumentoIdentidad,
  TipoUnidad,
} from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  IsDate,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsPositive,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  MAX_CENTAVOS_INT,
  MENSAJE_MAX_CENTAVOS_INT,
} from '../../common/dinero.constants';
import { SaldoAnteriorDto } from '../../common/dto-saldo-anterior';
import { TipoDocumentoOpcional } from '../../inquilino/dto/tipo-documento.decorator';
import {
  InquilinoDePagoDto,
  UnidadDePagoDto,
} from '../../pago/dto/pago-respuesta.dto';
import { ContratoListaDto } from './contrato-lista.dto';

const recortar = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/** El lugar del arriendo cuando todavía no está en RentCheck: se crean el inmueble y su unidad. */
export class LugarNuevoDto {
  @ApiProperty({ example: 'Apto 201', maxLength: 80 })
  @Transform(recortar)
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  nombre!: string;

  @ApiProperty({ example: 'Calle 10 # 4-32', maxLength: 200 })
  @Transform(recortar)
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  direccion!: string;

  @ApiProperty({ example: 'Tunja', maxLength: 80 })
  @Transform(recortar)
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  ciudad!: string;

  @ApiProperty({ enum: TipoUnidad, enumName: 'TipoUnidad' })
  @IsEnum(TipoUnidad)
  tipo!: TipoUnidad;
}

export class InquilinoDeExistenteDto {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  nombre!: string;

  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  telefono!: string;

  /** Opcional: se puede agregar después con `PATCH /contratos/:id/inquilino`. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  cedula?: string;

  /** Solo junto con `cedula` (400 DOCUMENTO_SIN_NUMERO). */
  @TipoDocumentoOpcional()
  tipo_documento?: TipoDocumentoIdentidad;
}

/** Cuerpo de `POST /contratos/existente`. */
export class RegistrarExistenteDto {
  /** Exactamente uno de `unidad_id` o `lugar_nuevo`. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  unidad_id?: string;

  @ApiPropertyOptional({ type: () => LugarNuevoDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => LugarNuevoDto)
  lugar_nuevo?: LugarNuevoDto;

  /** Exactamente uno de `inquilino_id` o `inquilino_nuevo`. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  inquilino_id?: string;

  @ApiPropertyOptional({ type: () => InquilinoDeExistenteDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => InquilinoDeExistenteDto)
  inquilino_nuevo?: InquilinoDeExistenteDto;

  @ApiProperty({ example: 120000000, description: 'En centavos.' })
  @IsInt()
  @IsPositive()
  @Max(MAX_CENTAVOS_INT, { message: MENSAJE_MAX_CENTAVOS_INT })
  canon_centavos!: number;

  @ApiProperty({ minimum: 1, maximum: 31 })
  @IsInt()
  @Min(1)
  @Max(31)
  dia_pago!: number;

  /** Cuándo empezó el arriendo. No puede ser futura. */
  @ApiProperty({ type: String, format: 'date' })
  @Type(() => Date)
  @IsDate()
  fecha_inicio!: Date;

  /** Obligatoria en local y parqueadero. En vivienda, sin ella: 12 meses, hasta el próximo aniversario. */
  @ApiPropertyOptional({ type: String, format: 'date' })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  fecha_fin?: Date;

  /**
   * De cuántos meses es el término pactado: es lo que se prorroga. Sin él y con más de 12 meses entre inicio y fin, 12.
   */
  @ApiPropertyOptional({ minimum: 1, maximum: 120 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(120)
  termino_meses?: number;

  @ApiProperty({ enum: AcuerdoContrato, enumName: 'AcuerdoContrato' })
  @IsEnum(AcuerdoContrato)
  acuerdo!: AcuerdoContrato;

  /** Primer mes que lleva RentCheck: el día 1, desde el mes de inicio hasta el mes entrante. */
  @ApiProperty({ type: String, format: 'date' })
  @Type(() => Date)
  @IsDate()
  cuentas_desde!: Date;

  /** Lo que ya se debía antes de `cuentas_desde`, en centavos. 0 o sin él: nada. */
  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_CENTAVOS_INT, { message: MENSAJE_MAX_CENTAVOS_INT })
  saldo_anterior_centavos?: number;

  /** Día del último aumento, si hubo: desde ahí se cuentan los 12 meses del siguiente. */
  @ApiPropertyOptional({ type: String, format: 'date' })
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  ultimo_aumento?: Date;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  forma_pago?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  datos_recaudo?: string;

  /** Las reglas de siempre: en vivienda no se permite. */
  @ApiPropertyOptional({ minimum: 0 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_CENTAVOS_INT, { message: MENSAJE_MAX_CENTAVOS_INT })
  deposito_centavos?: number;
}

/** Uno de los dos, o los dos, con las mismas reglas de al registrar. Un saldo de 0 es que no se debía nada. */
export class CorregirSaldoAnteriorDto extends PartialType(
  PickType(RegistrarExistenteDto, [
    'saldo_anterior_centavos',
    'cuentas_desde',
  ] as const),
) {}

export class UnidadDeContratoDetalleDto extends OmitType(UnidadDePagoDto, [
  'inmueble',
] as const) {}

/** El contrato como en `GET /contratos/:id`, más la advertencia del tope. */
export class ArriendoExistenteRespuestaDto extends OmitType(ContratoListaDto, [
  'unidad',
  'inquilino',
] as const) {
  @ApiProperty({ type: () => UnidadDeContratoDetalleDto })
  unidad!: UnidadDeContratoDetalleDto;

  @ApiProperty({ type: () => InquilinoDePagoDto })
  inquilino!: InquilinoDePagoDto;

  @ApiProperty({ type: () => SaldoAnteriorDto, nullable: true })
  saldo_anterior!: SaldoAnteriorDto | null;

  /** El arriendo supera el tope legal de la vivienda (con el avalúo guardado). Solo se advierte: no se bloquea. */
  @ApiProperty()
  supera_tope!: boolean;
}
