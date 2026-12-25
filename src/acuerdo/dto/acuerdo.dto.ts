import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ConceptoPago,
  EstadoAcuerdoPago,
  RolSolicitante,
} from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  Equals,
  IsArray,
  IsDate,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { CuotaConEstadoDto, CuotaDto } from '../../common/dto-acuerdo-vigente';
import {
  MAXIMO_DE_CUOTA,
  MAXIMO_DE_CUOTAS,
  MINIMO_DE_CUOTAS,
} from '../plan-acuerdo';

const SE_PUEDE_CUBRIR = [
  ConceptoPago.CANON,
  ConceptoPago.SALDO_ANTERIOR,
  ConceptoPago.ARREGLO,
];

/** Algo de lo que se debe. */
export class CubreDto {
  @ApiProperty({
    enum: SE_PUEDE_CUBRIR,
    description:
      'CANON: un mes (`periodo`). SALDO_ANTERIOR: el saldo de antes. ARREGLO: un cobro aceptado (`cobro_arreglo_id`).',
  })
  @IsIn(SE_PUEDE_CUBRIR)
  concepto!: ConceptoPago;

  @ApiPropertyOptional({ type: String, format: 'date', example: '2026-10-01' })
  @ValidateIf((c: CubreDto) => c.concepto === ConceptoPago.CANON)
  @Type(() => Date)
  @IsDate()
  periodo?: Date;

  @ApiPropertyOptional({ type: String, format: 'uuid' })
  @ValidateIf((c: CubreDto) => c.concepto === ConceptoPago.ARREGLO)
  @IsUUID()
  cobro_arreglo_id?: string;
}

export class CuotasIgualesDto {
  @ApiProperty({ minimum: MINIMO_DE_CUOTAS, maximum: MAXIMO_DE_CUOTAS })
  @IsInt()
  @Min(MINIMO_DE_CUOTAS)
  @Max(MAXIMO_DE_CUOTAS)
  cantidad!: number;

  /** Desde hoy. Las demás van el mismo día de los meses siguientes. */
  @ApiProperty({ type: String, format: 'date', example: '2027-01-15' })
  @Type(() => Date)
  @IsDate()
  primera!: Date;
}

export class CuotaEscritaDto {
  @ApiProperty({ minimum: 100 })
  @IsInt()
  @Min(100)
  @Max(MAXIMO_DE_CUOTA)
  valor_centavos!: number;

  @ApiProperty({ type: String, format: 'date', example: '2027-01-15' })
  @Type(() => Date)
  @IsDate()
  vence!: Date;
}

/** Sin intereses ni cobros extra: las cuotas suman exactamente lo que se debe. */
export class ProponerAcuerdoDto {
  /** Si ya hay un acuerdo vigente, lo que le falta entra siempre: aquí solo va lo que se quiera sumar. */
  @ApiProperty({ type: () => [CubreDto], maxItems: 130 })
  @IsArray()
  @ArrayMaxSize(130)
  @ValidateNested({ each: true })
  @Type(() => CubreDto)
  cubre!: CubreDto[];

  /** Cuotas iguales, una por mes. O esto, o `cuotas`. */
  @ApiPropertyOptional({ type: () => CuotasIgualesDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => CuotasIgualesDto)
  iguales?: CuotasIgualesDto;

  /** Escritas a mano, en orden de fecha. */
  @ApiPropertyOptional({
    type: () => [CuotaEscritaDto],
    minItems: MINIMO_DE_CUOTAS,
    maxItems: MAXIMO_DE_CUOTAS,
  })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(MINIMO_DE_CUOTAS)
  @ArrayMaxSize(MAXIMO_DE_CUOTAS)
  @ValidateNested({ each: true })
  @Type(() => CuotaEscritaDto)
  cuotas?: CuotaEscritaDto[];

  /** La `huella` de la vista previa. Si la deuda cambió desde que se vio: 409 DEUDA_CAMBIO. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(64, 64)
  huella?: string;
}

export class AceptarAcuerdoDto {
  /** La persona dijo que entiende lo que acepta. */
  @ApiProperty({ enum: [true] })
  @Equals(true)
  entiendo!: true;
}

export class DeudaPorCubrirDto {
  @ApiProperty({ enum: SE_PUEDE_CUBRIR })
  concepto!: ConceptoPago;

  /** Solo con CANON: primer día del mes. */
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  periodo!: Date | null;

  @ApiProperty({ type: String, nullable: true })
  cobro_arreglo_id!: string | null;

  @ApiProperty()
  valor_centavos!: number;

  /** El acuerdo vigente ya lo cubre: en una propuesta nueva entra siempre. */
  @ApiProperty()
  en_acuerdo!: boolean;
}

export class CubiertoDto {
  @ApiProperty({ enum: SE_PUEDE_CUBRIR })
  concepto!: ConceptoPago;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  periodo!: Date | null;

  @ApiProperty({ type: String, nullable: true })
  cobro_arreglo_id!: string | null;

  @ApiProperty()
  valor_centavos!: number;
}

export class CubiertoConAbonoDto extends CubiertoDto {
  /** Lo que ya pagaron las cuotas: llenan en este orden, de lo más viejo a lo más nuevo. */
  @ApiProperty()
  abonado_centavos!: number;
}

export class PagoDelMesDto {
  @ApiProperty({ example: '2027-01' })
  mes!: string;

  /** El canon de hoy; 0 si el contrato ya terminó. */
  @ApiProperty()
  arriendo_centavos!: number;

  @ApiProperty()
  cuotas_centavos!: number;

  @ApiProperty()
  total_centavos!: number;
}

export class VistaPreviaAcuerdoDto {
  @ApiProperty({ type: () => [CubiertoDto] })
  cubiertos!: CubiertoDto[];

  @ApiProperty()
  total_centavos!: number;

  @ApiProperty({ type: () => [CuotaDto] })
  cuotas!: CuotaDto[];

  @ApiProperty({ type: () => [PagoDelMesDto] })
  por_mes!: PagoDelMesDto[];

  @ApiProperty()
  huella!: string;
}

export class AcuerdoDto {
  @ApiProperty()
  id!: string;

  /** REEMPLAZADO: se propuso o se aceptó otro en su lugar. TERMINADO: se dejó antes de completarse. */
  @ApiProperty({ enum: EstadoAcuerdoPago, enumName: 'EstadoAcuerdoPago' })
  estado!: EstadoAcuerdoPago;

  @ApiProperty({ enum: RolSolicitante, enumName: 'RolSolicitante' })
  propuesto_por!: RolSolicitante;

  @ApiProperty()
  total_centavos!: number;

  @ApiProperty()
  pagado_centavos!: number;

  /** Lo que falta de las cuotas. En uno que ya no está vigente no se debe por aquí: volvió a sus meses o pasó al nuevo. */
  @ApiProperty()
  pendiente_centavos!: number;

  @ApiProperty({ type: () => [CubiertoConAbonoDto] })
  cubiertos!: CubiertoConAbonoDto[];

  @ApiProperty({ type: () => [CuotaConEstadoDto] })
  cuotas!: CuotaConEstadoDto[];

  /** La primera sin completar, si está vigente: no se puede pagar otra antes. */
  @ApiProperty({ type: String, nullable: true })
  cuota_que_toca!: string | null;

  /** Con una vencida, lo cubierto vuelve a contar como mora y quien arrienda puede terminar el acuerdo. */
  @ApiProperty()
  con_cuota_vencida!: boolean;

  /** Quién pidió terminarlo, mientras el otro no responda. */
  @ApiProperty({
    enum: RolSolicitante,
    enumName: 'RolSolicitante',
    nullable: true,
  })
  terminar_pedido_por!: RolSolicitante | null;

  /** El que reemplazó. */
  @ApiProperty({ type: String, nullable: true })
  anterior_id!: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  propuesto_en!: Date;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  aceptado_en!: Date | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  cerrado_en!: Date | null;
}

export class AcuerdosDelContratoDto {
  /** Lo que se puede meter en un acuerdo hoy, de lo más viejo a lo más nuevo. */
  @ApiProperty({ type: () => [DeudaPorCubrirDto] })
  se_puede_cubrir!: DeudaPorCubrirDto[];

  /** Del más reciente al más viejo. */
  @ApiProperty({ type: () => [AcuerdoDto] })
  acuerdos!: AcuerdoDto[];
}

export class DocumentoAcuerdoDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 'AP-000012' })
  etiqueta!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  emitido_en!: Date;

  /** null si el archivo no está disponible. */
  @ApiProperty({ type: String, nullable: true })
  url_firmada!: string | null;

  @ApiProperty()
  hash_sha256!: string;

  @ApiProperty()
  codigo_verificacion!: string;

  @ApiProperty()
  url_verificacion!: string;
}
