import { ApiProperty } from '@nestjs/swagger';
import { PermisoAyudante } from '@prisma/client';
import { Transform } from 'class-transformer';
import {
  ArrayNotEmpty,
  ArrayUnique,
  IsEnum,
  IsNotEmpty,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import {
  ContratosPorDecidirPanelDto,
  ContratosPorVencerPanelDto,
  IncrementosDisponiblesPanelDto,
  MoraPanelDto,
  MorosoPanelDto,
  SolicitudesAbiertasPanelDto,
} from '../arrendador/dto/panel-arrendador.dto';

class PermisosDto {
  @ApiProperty({
    enum: PermisoAyudante,
    enumName: 'PermisoAyudante',
    isArray: true,
  })
  permisos!: PermisoAyudante[];
}

/** El único cuerpo con permisos: los demás son respuestas y no se validan. */
export class InvitarAyudanteDto extends PermisosDto {
  @IsEnum(PermisoAyudante, { each: true })
  @ArrayNotEmpty()
  @ArrayUnique()
  declare permisos: PermisoAyudante[];

  /** Cómo le dices. Quien vive en tus unidades ve este nombre en lo que esa persona anote. */
  @ApiProperty({ maxLength: 40, example: 'Paola' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(40)
  @Matches(/^[^@\d\p{Cc}\p{Cf}]*$/u, {
    message: 'nombre va sin números ni correos: lo ve quien vive en tu unidad',
  })
  nombre!: string;
}

export class CodigoDeAyudaDto {
  /** Con o sin guiones, en mayúsculas o minúsculas. */
  @ApiProperty({ example: 'AY-7K3Q-XM9R-2PHT-VW4C' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  codigo!: string;
}

export const ESTADOS_DE_AYUDA = ['ACTIVO', 'POR_ACEPTAR', 'VENCIDA'] as const;
export type EstadoDeAyuda = (typeof ESTADOS_DE_AYUDA)[number];

export class AyudanteDto extends PermisosDto {
  /** Con este id se quita. */
  @ApiProperty()
  id!: string;

  @ApiProperty({ type: String, nullable: true })
  nombre!: string | null;

  /** VENCIDA: nadie la aceptó a tiempo; se invita de nuevo. */
  @ApiProperty({ enum: ESTADOS_DE_AYUDA, enumName: 'EstadoDeAyuda' })
  estado!: EstadoDeAyuda;

  /** El nombre de la cuenta que aceptó, para saber que es quien esperabas; null mientras nadie acepte. */
  @ApiProperty({ type: String, nullable: true })
  cuenta!: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  creado_en!: Date;

  /** Hasta cuándo se puede aceptar. Después de aceptar no cuenta. */
  @ApiProperty({ type: String, format: 'date-time' })
  vence_en!: Date;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  aceptado_en!: Date | null;
}

export class AyudanteInvitadoDto {
  @ApiProperty({ type: () => AyudanteDto })
  ayudante!: AyudanteDto;

  /** Solo sale aquí: no se guarda ni se puede volver a ver. */
  @ApiProperty({ example: 'AY-7K3Q-XM9R-2PHT-VW4C' })
  codigo!: string;
}

export class InvitacionDeAyudaDto extends PermisosDto {
  /** Quién te invita. */
  @ApiProperty({ example: 'Rosalba Quintanilla' })
  a_quien!: string;

  /** Cómo te dice. */
  @ApiProperty({ type: String, nullable: true })
  como_te_dice!: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  vence_en!: Date;
}

export class AyudoADto extends PermisosDto {
  /** Va en el encabezado `X-Ayudo-A`. */
  @ApiProperty()
  acceso_id!: string;

  @ApiProperty({ example: 'Rosalba Quintanilla' })
  a_quien!: string;

  @ApiProperty({ type: String, nullable: true })
  como_te_dice!: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  desde!: Date;
}

export class OcupacionQueVeDto {
  @ApiProperty()
  unidades!: number;

  @ApiProperty()
  ocupadas!: number;

  @ApiProperty()
  libres!: number;
}

export class PagosQueVeDto {
  @ApiProperty()
  por_revisar!: number;

  @ApiProperty({ type: () => MoraPanelDto })
  mora!: MoraPanelDto;

  /** A quién cobrarle, con su teléfono. */
  @ApiProperty({ type: () => [MorosoPanelDto] })
  morosos!: MorosoPanelDto[];
}

export class ContratosQueHaceDto {
  @ApiProperty({ type: () => IncrementosDisponiblesPanelDto })
  incrementos_disponibles!: IncrementosDisponiblesPanelDto;
}

export class InicioAyudanteDto extends PermisosDto {
  @ApiProperty({ type: () => OcupacionQueVeDto })
  ocupacion!: OcupacionQueVeDto;

  @ApiProperty({ type: () => ContratosPorVencerPanelDto })
  contratos_por_vencer!: ContratosPorVencerPanelDto;

  @ApiProperty({ type: () => ContratosPorDecidirPanelDto })
  contratos_por_decidir!: ContratosPorDecidirPanelDto;

  /** null sin el permiso PAGOS. */
  @ApiProperty({ type: () => PagosQueVeDto, nullable: true })
  pagos!: PagosQueVeDto | null;

  /** Arreglos sin terminar; null sin el permiso ARREGLOS. */
  @ApiProperty({ type: () => SolicitudesAbiertasPanelDto, nullable: true })
  arreglos!: SolicitudesAbiertasPanelDto | null;

  /** null sin el permiso CONTRATOS. */
  @ApiProperty({ type: () => ContratosQueHaceDto, nullable: true })
  contratos!: ContratosQueHaceDto | null;
}
