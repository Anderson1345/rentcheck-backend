import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { TipoPlantillaContrato, UrgenciaMantenimiento } from '@prisma/client';
import {
  AVISOS_CONTRATO,
  type AvisoContrato,
  type BorradorArreglo,
  type BorradorCobros,
  type BorradorContrato,
  type CobroPropuesto,
  type DatosContrato,
  FALTANTES_CONTRATO,
  type FaltanteContrato,
  type OpcionContrato,
  type OpcionUnidad,
} from './borradores.tipos';

const uuidONull = { type: String, format: 'uuid', nullable: true } as const;
const textoONull = { type: String, nullable: true } as const;
const enteroONull = { type: 'integer', nullable: true } as const;
const diaONull = {
  type: String,
  format: 'date',
  nullable: true,
  description: 'AAAA-MM-DD',
} as const;

export class DatosBorradorContratoDto implements DatosContrato {
  @ApiProperty(uuidONull)
  inmueble_id!: string | null;

  @ApiProperty(uuidONull)
  unidad_id!: string | null;

  @ApiProperty(textoONull)
  unidad!: string | null;

  @ApiProperty(textoONull)
  direccion!: string | null;

  @ApiProperty({ enum: TipoPlantillaContrato, nullable: true })
  plantilla!: TipoPlantillaContrato | null;

  @ApiProperty(textoONull)
  inquilino_nombre!: string | null;

  @ApiProperty({
    ...enteroONull,
    description: 'Solo si la persona lo escribió con ese valor.',
  })
  canon_centavos!: number | null;

  @ApiProperty(enteroONull)
  dia_pago!: number | null;

  @ApiProperty(textoONull)
  forma_pago!: string | null;

  @ApiProperty(diaONull)
  fecha_inicio!: string | null;

  @ApiProperty(diaONull)
  fecha_fin!: string | null;

  @ApiProperty({
    ...enteroONull,
    description: 'null si el plazo no es de meses completos.',
  })
  duracion_meses!: number | null;
}

export class PrimerCobroBorradorDto {
  @ApiProperty({ format: 'date' })
  periodo!: string;

  @ApiProperty({ format: 'date' })
  fecha_limite!: string;

  @ApiProperty({ type: 'integer' })
  monto_centavos!: number;
}

export class OpcionUnidadDto implements OpcionUnidad {
  @ApiProperty({ format: 'uuid' })
  inmueble_id!: string;

  @ApiProperty({ format: 'uuid' })
  unidad_id!: string;

  @ApiProperty()
  unidad!: string;

  @ApiProperty()
  direccion!: string;

  @ApiProperty({ description: 'Sin contrato activo ni programado.' })
  libre!: boolean;
}

export class AvisoContratoDto implements AvisoContrato {
  @ApiProperty({ enum: AVISOS_CONTRATO })
  codigo!: AvisoContrato['codigo'];

  @ApiProperty()
  mensaje!: string;

  @ApiPropertyOptional({
    type: 'integer',
    description: 'Solo en SUPERA_TOPE.',
  })
  tope_centavos?: number;

  @ApiPropertyOptional({
    format: 'date',
    description:
      'Solo en UNIDAD_OCUPADA y FECHAS_CHOCAN: primer día en que queda libre.',
  })
  desde?: string;
}

export class BorradorContratoDto implements BorradorContrato {
  @ApiProperty({ enum: ['CONTRATO'] })
  tipo!: 'CONTRATO';

  @ApiProperty({ type: () => DatosBorradorContratoDto })
  datos!: DatosBorradorContratoDto;

  @ApiProperty({ type: () => PrimerCobroBorradorDto, nullable: true })
  primer_cobro!: PrimerCobroBorradorDto | null;

  @ApiProperty({
    enum: FALTANTES_CONTRATO,
    isArray: true,
    description:
      'Lo que la app debe pedir. INQUILINO_CEDULA, INQUILINO_TELEFONO y DATOS_RECAUDO vienen siempre.',
  })
  faltantes!: FaltanteContrato[];

  @ApiProperty({
    type: () => [OpcionUnidadDto],
    maxItems: 8,
    description: 'Solo si no se supo cuál unidad es: primero las libres.',
  })
  opciones_unidad!: OpcionUnidadDto[];

  @ApiProperty({ type: () => [AvisoContratoDto] })
  avisos!: AvisoContratoDto[];
}

export class CobroPropuestoDto implements CobroPropuesto {
  @ApiProperty({ format: 'uuid' })
  contrato_id!: string;

  @ApiProperty(textoONull)
  inquilino!: string | null;

  @ApiProperty()
  unidad!: string;

  @ApiProperty({ type: 'integer' })
  saldo_centavos!: number;

  @ApiProperty({ type: 'integer' })
  periodos!: number;

  @ApiProperty({ type: 'integer' })
  dias_mora!: number;

  @ApiProperty({ format: 'date' })
  periodo_mas_antiguo!: string;
}

export class BorradorCobrosDto implements BorradorCobros {
  @ApiProperty({ enum: ['COBROS'] })
  tipo!: 'COBROS';

  @ApiProperty({
    type: () => [CobroPropuestoDto],
    maxItems: 20,
    description:
      'De mayor a menor saldo. Sin teléfono ni mensaje: los pone la app con sus reglas de horario y frecuencia.',
  })
  contratos!: CobroPropuestoDto[];

  @ApiProperty({
    type: 'integer',
    description: 'De todos los que deben, también los omitidos.',
  })
  total_centavos!: number;

  @ApiProperty({
    type: 'integer',
    description: 'Cuántos no cupieron en `contratos`.',
  })
  omitidos!: number;
}

export class OpcionContratoDto implements OpcionContrato {
  @ApiProperty({ format: 'uuid' })
  contrato_id!: string;

  @ApiProperty({ format: 'uuid' })
  unidad_id!: string;

  @ApiProperty()
  unidad!: string;

  @ApiProperty()
  direccion!: string;
}

export class BorradorArregloDto implements BorradorArreglo {
  @ApiProperty({ enum: ['ARREGLO'] })
  tipo!: 'ARREGLO';

  @ApiProperty(uuidONull)
  contrato_id!: string | null;

  @ApiProperty(uuidONull)
  unidad_id!: string | null;

  @ApiProperty(textoONull)
  unidad!: string | null;

  @ApiProperty({ maxLength: 500 })
  descripcion!: string;

  @ApiProperty({ enum: UrgenciaMantenimiento })
  urgencia!: UrgenciaMantenimiento;

  @ApiProperty({
    type: () => [OpcionContratoDto],
    description: 'Solo si tiene varios contratos activos y no se supo cuál es.',
  })
  opciones_contrato!: OpcionContratoDto[];

  @ApiProperty({
    description:
      'La decide el servidor por palabras clave (gas, fuego, inundación, chispas): muestra primero las líneas 123 y 164.',
  })
  emergencia!: boolean;
}
