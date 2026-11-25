import { ApiProperty } from '@nestjs/swagger';
import { MEDIOS_COMPROBANTE } from '../../../lectura-comprobante';

// Respuesta de `POST /pagos/leer-comprobante`. Las clases solo DESCRIBEN lo que arma
// `armarRespuestaLectura`; los decoradores van explícitos para que el esquema salga igual con o sin el
// plugin de Swagger.

const COINCIDENCIAS = ['IGUAL', 'DIFIERE', 'SIN_DATO'] as const;
const SEMAFOROS = ['VERDE', 'AMARILLO', 'ROJO', 'SIN_LECTURA'] as const;

export class LecturaComprobanteDto {
  @ApiProperty({
    type: Number,
    nullable: true,
    example: 150000000,
    description: 'Monto leído, en centavos (null si no se vio).',
  })
  monto_centavos!: number | null;

  @ApiProperty({
    type: String,
    nullable: true,
    format: 'date',
    example: '2026-11-05',
    description: 'Fecha de la transacción (AAAA-MM-DD, America/Bogota).',
  })
  fecha!: string | null;

  @ApiProperty({
    enum: MEDIOS_COMPROBANTE,
    enumName: 'MedioComprobante',
    nullable: true,
  })
  medio!: (typeof MEDIOS_COMPROBANTE)[number] | null;

  @ApiProperty({ type: String, nullable: true, example: '123456' })
  numero_aprobacion!: string | null;

  @ApiProperty({ type: String, nullable: true, example: 'REF-AB12C-DE34F' })
  referencia!: string | null;

  @ApiProperty({
    description: 'true si al menos el monto o la fecha vienen con valor.',
  })
  legible!: boolean;
}

export class EsperadoComprobanteDto {
  @ApiProperty({
    type: String,
    format: 'date',
    example: '2026-11-01',
    description: 'Primer día del mes que cubre el pago.',
  })
  periodo!: string;

  @ApiProperty({
    example: 150000000,
    description:
      'Saldo pendiente del período (canon vigente menos lo ya aprobado).',
  })
  monto_centavos!: number;

  @ApiProperty({
    example: 'REF-AB12C-DE34F',
    description: 'Referencia de pago del período.',
  })
  referencia!: string;

  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'Siempre null: la fecha leída solo se compara con la reportada.',
  })
  fecha!: null;
}

export class ReportadoComprobanteDto {
  @ApiProperty({ type: Number, nullable: true })
  monto_centavos!: number | null;

  @ApiProperty({ type: String, nullable: true, format: 'date' })
  fecha!: string | null;
}

export class ComparacionComprobanteDto {
  @ApiProperty({ enum: COINCIDENCIAS, enumName: 'CoincidenciaLectura' })
  monto!: (typeof COINCIDENCIAS)[number];

  @ApiProperty({ enum: COINCIDENCIAS, enumName: 'CoincidenciaLectura' })
  fecha!: (typeof COINCIDENCIAS)[number];

  @ApiProperty({ enum: COINCIDENCIAS, enumName: 'CoincidenciaLectura' })
  referencia!: (typeof COINCIDENCIAS)[number];
}

export class RespuestaLecturaComprobanteDto {
  @ApiProperty({ type: LecturaComprobanteDto })
  lectura!: LecturaComprobanteDto;

  @ApiProperty({ type: EsperadoComprobanteDto })
  esperado!: EsperadoComprobanteDto;

  @ApiProperty({
    type: ReportadoComprobanteDto,
    nullable: true,
    description:
      'Null si no se enviaron `monto_centavos` ni `fecha_reportada`.',
  })
  reportado!: ReportadoComprobanteDto | null;

  @ApiProperty({
    type: ComparacionComprobanteDto,
    nullable: true,
    description: 'Null cuando el semáforo es SIN_LECTURA.',
  })
  comparacion!: ComparacionComprobanteDto | null;

  @ApiProperty({
    enum: SEMAFOROS,
    enumName: 'SemaforoLectura',
    description:
      'Informativo: la IA solo lee, nunca aprueba ni rechaza un pago. VERDE: todo coincide; AMARILLO: falta algún dato o la fecha difiere; ROJO: el monto o la referencia no coinciden; SIN_LECTURA: no se pudo usar nada de la imagen (sigue el reporte manual).',
  })
  semaforo!: (typeof SEMAFOROS)[number];

  @ApiProperty({
    type: [String],
    example: ['FECHA_SIN_DATO'],
    description:
      'Por qué no es VERDE: códigos MONTO_/FECHA_/REFERENCIA_ + NO_COINCIDE o SIN_DATO. Con SIN_LECTURA, los errores de la lectura en texto.',
  })
  motivos!: string[];

  @ApiProperty({
    description:
      'true si el modelo no se volvió a consultar porque esta misma imagen se leyó en las últimas 24 horas.',
  })
  desde_cache!: boolean;
}
