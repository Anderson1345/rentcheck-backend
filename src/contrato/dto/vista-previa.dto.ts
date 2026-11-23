import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsNumber,
  IsOptional,
  IsPositive,
  Max,
  Min,
} from 'class-validator';

// Vistas previas de incremento y prórroga (B-90). Las consultas validan igual que los cuerpos de los POST
// (`AplicarIncrementoDto` y `ProrrogarContratoDto`); las respuestas solo describen lo que devuelve el
// servicio. Los decoradores van explícitos para que el esquema salga igual con o sin el plugin de Swagger.

/** `?porcentaje=` de `GET /contratos/:id/incremento/vista-previa` (las mismas reglas que el cuerpo del POST). */
export class VistaPreviaIncrementoQueryDto {
  /**
   * Porcentaje del incremento (hasta 2 decimales, mayor que 0 y máximo 100). Sin él se usa el IPC del
   * año calendario anterior; en vivienda no puede superarlo.
   */
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  @Max(100)
  @ApiPropertyOptional({ type: Number, example: 5.1, minimum: 0, maximum: 100 })
  porcentaje?: number;
}

/** `?meses=` de `GET /contratos/:id/prorroga/vista-previa` (las mismas reglas que el cuerpo del POST). */
export class VistaPreviaProrrogaQueryDto {
  /** Meses de la prórroga (1 a 60). Sin ellos, el término inicial del contrato. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(60)
  @ApiPropertyOptional({ type: Number, example: 12, minimum: 1, maximum: 60 })
  meses?: number;
}

export class VistaPreviaIncrementoDto {
  /** Canon vigente hoy. */
  @ApiProperty({ example: 1000000 })
  canon_actual_centavos!: number;

  /** Canon que quedaría tras el incremento (redondeo al centavo, igual que el POST). */
  @ApiProperty({ example: 1051000 })
  canon_nuevo_centavos!: number;

  /** Porcentaje que se aplicaría: el pedido o, sin pedido, el IPC del año anterior. */
  @ApiProperty({ example: 5.1 })
  porcentaje!: number;

  /** Día en que regiría: hoy en Bogotá (el incremento es inmediato; medianoche UTC del día). */
  @ApiProperty({ type: String, format: 'date-time' })
  fecha_efectiva!: Date;

  /**
   * Tope legal del canon de la unidad (RP06-A), en centavos; null si no hay (sin avalúo, no es vivienda
   * o es parte de un inmueble). Solo lo ve el arrendador.
   */
  @ApiProperty({ type: Number, nullable: true, example: 80000000 })
  tope_canon_centavos!: number | null;

  /** `true` si `canon_nuevo_centavos` supera el tope: aplicar el incremento pedirá `confirmar_supera_tope`. */
  @ApiProperty({ example: false })
  supera_tope_legal!: boolean;

  /** Advertencias del cálculo del tope (p. ej. AVALUO_DE_ANIO_ANTERIOR); vacío si no hay tope. */
  @ApiProperty({ type: [String], example: [] })
  advertencias_tope!: string[];
}

export class VistaPreviaProrrogaDto {
  @ApiProperty({ type: String, format: 'date-time' })
  fecha_fin_actual!: Date;

  /** Fecha de fin tras prorrogar `meses` meses desde la fecha de fin actual. */
  @ApiProperty({ type: String, format: 'date-time' })
  fecha_fin_nueva!: Date;

  /** Meses pedidos o, sin pedido, los del término inicial del contrato. */
  @ApiProperty({ example: 12 })
  meses!: number;
}
