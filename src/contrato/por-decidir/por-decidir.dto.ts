import { ApiProperty } from '@nestjs/swagger';
import { TipoPlantillaContrato } from '@prisma/client';
import { VistaPreviaIncrementoDto } from '../dto/vista-previa.dto';

/** Contadores de los meses que ya vencieron, desde la misma cuenta de siempre. Sin puntaje. */
export class ComoHaPagadoDto {
  @ApiProperty({ example: 9 })
  a_tiempo!: number;

  @ApiProperty({ example: 1 })
  tarde!: number;

  /** Meses vencidos sin pagar o pagados en parte. */
  @ApiProperty({ example: 0 })
  debe!: number;

  /** Meses con un pago que falta revisar: no cuentan como pagados. */
  @ApiProperty({ example: 0 })
  por_confirmar!: number;

  /** Meses vencidos que se están pagando en un acuerdo sin cuotas vencidas: no cuentan en `debe`. */
  @ApiProperty({ example: 0 })
  en_acuerdo!: number;

  @ApiProperty({ example: 0 })
  deuda_centavos!: number;

  /** Meses que se pagaron, del todo o en parte, con pagos en línea de prueba: no suman en `a_tiempo` ni en `tarde`. Dilo si no es cero. */
  @ApiProperty({ example: 0 })
  de_prueba!: number;
}

export const COMO_SE_PAGO = [
  'A_TIEMPO',
  'TARDE',
  'EN_PARTE',
  'SIN_PAGAR',
  'POR_CONFIRMAR',
  'NO_HA_VENCIDO',
  'EN_ACUERDO',
] as const;

export class MesPagadoDto {
  @ApiProperty({ example: '2026-11' })
  mes!: string;

  /** EN_ACUERDO: lo cubre un acuerdo de pago sin cuotas vencidas. EN_PARTE y SIN_PAGAR: ya venció. POR_CONFIRMAR: hay un pago que falta revisar. */
  @ApiProperty({ enum: COMO_SE_PAGO, enumName: 'ComoSePago' })
  como!: (typeof COMO_SE_PAGO)[number];

  /** Se pagó, del todo o en parte, con pagos en línea de prueba: `como` no dice nada de la persona. Muéstralo siempre. */
  @ApiProperty({ example: false })
  de_prueba!: boolean;
}

export class ContratoPorDecidirDto {
  @ApiProperty()
  contrato_id!: string;

  /** URL firmada de la foto principal; null si no hay o no está disponible. */
  @ApiProperty({ type: String, nullable: true })
  foto_url!: string | null;

  @ApiProperty({ example: 'Apto 101' })
  unidad!: string;

  @ApiProperty({ example: 'Calle 45 # 12-30' })
  inmueble!: string;

  /** Como quedó en el contrato. */
  @ApiProperty()
  inquilino_nombre!: string;

  @ApiProperty({
    enum: TipoPlantillaContrato,
    enumName: 'TipoPlantillaContrato',
  })
  tipo_plantilla!: TipoPlantillaContrato;

  @ApiProperty({ example: '2027-03-31' })
  fecha_fin!: string;

  /** Último día para avisar por escrito. `null` en local y parqueadero: depende de lo pactado. */
  @ApiProperty({ type: String, nullable: true, example: '2026-12-31' })
  fecha_limite!: string | null;

  @ApiProperty()
  limite_vencido!: boolean;

  /** Qué significa la fecha límite, o por qué no hay. */
  @ApiProperty()
  nota!: string;

  /** Entradas de la base legal con las causales y condiciones para terminar. Vacío si no es vivienda. */
  @ApiProperty({ type: [String] })
  base_legal!: string[];

  @ApiProperty({ type: () => ComoHaPagadoDto })
  pagos!: ComoHaPagadoDto;

  /** Hasta 12, del más viejo al de hoy. Menos si las cuentas empezaron hace menos. */
  @ApiProperty({ type: () => [MesPagadoDto] })
  ultimos_12_meses!: MesPagadoDto[];

  /** Cómo quedaría con el aumento, si ya se puede aplicar. */
  @ApiProperty({ type: () => VistaPreviaIncrementoDto, nullable: true })
  aumento!: VistaPreviaIncrementoDto | null;

  /** Por qué no hay aumento: INCREMENTO_ANTES_DE_12_MESES o IPC_NO_CONFIGURADO. */
  @ApiProperty({ type: String, nullable: true })
  sin_aumento_por!: string | null;

  @ApiProperty({ example: 0 })
  arreglos_abiertos!: number;

  @ApiProperty({ example: 0 })
  desacuerdos_abiertos!: number;
}
