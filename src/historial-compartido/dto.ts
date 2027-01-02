import { applyDecorators } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { TipoUnidad } from '@prisma/client';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  Equals,
  IsArray,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';
import { OpinionDelArriendoDto } from '../opinion/dto';
import { TEXTO_AUTORIZACION, VERSION_AUTORIZACION } from './autorizacion';

export const DIAS_PARA_COMPARTIR = [7, 15, 30] as const;
export const SIN_DATOS = 'Todavía no hay datos';
const MAXIMO_DE_ARRIENDOS = 50;

export class MesesPagadosDto {
  @ApiProperty({ example: 10 })
  a_tiempo!: number;

  @ApiProperty({
    example: 1,
    description: 'Ya pagados, pero después del día límite.',
  })
  tarde!: number;

  @ApiProperty({ example: 0, description: 'Vencidos y sin pagar completos.' })
  debe!: number;

  @ApiProperty({
    example: 0,
    description:
      'En un acuerdo de pago que va al día: no cuentan como tarde ni como deuda.',
  })
  en_acuerdo!: number;

  @ApiProperty({
    example: 0,
    description:
      'Se pagaron, del todo o en parte, con pagos en línea de prueba: no dicen si la persona paga a tiempo y no suman en lo demás. Dilo si no es cero.',
  })
  de_prueba!: number;
}

/** Lo ÚNICO que ve quien lo recibe de cada arriendo. Sin id, dirección, nombres, fechas ni valores. */
export class ArriendoQueSeVeDto {
  @ApiProperty({ enum: TipoUnidad, enumName: 'TipoUnidad' })
  tipo!: TipoUnidad;

  @ApiProperty({ example: 'Bogotá' })
  ciudad!: string;

  @ApiProperty({ type: String, nullable: true, example: 'Suba' })
  localidad!: string | null;

  @ApiProperty({ type: String, nullable: true, example: 'Niza' })
  barrio!: string | null;

  @ApiProperty({
    example: 14,
    description: 'Cuántos meses completos duró o lleva; menos de uno es 0.',
  })
  meses!: number;

  @ApiProperty({
    type: () => MesesPagadosDto,
    nullable: true,
    description:
      'null si hay menos de 3 meses para contar: muestra `aviso` y nunca ceros.',
  })
  pagos!: MesesPagadosDto | null;

  @ApiProperty({
    type: String,
    nullable: true,
    example: null,
    description: `«${SIN_DATOS}» si \`pagos\` es null.`,
  })
  aviso!: string | null;

  @ApiProperty({
    type: () => OpinionDelArriendoDto,
    nullable: true,
    description:
      'Lo que opinó quien arrendaba. null si no se muestra, sin decir por qué.',
  })
  opinion!: OpinionDelArriendoDto | null;
}

export class ArriendoDeMiHistorialDto extends ArriendoQueSeVeDto {
  @ApiProperty({ format: 'uuid' })
  contrato_id!: string;
}

export class AutorizacionDto {
  @ApiProperty({ example: VERSION_AUTORIZACION })
  version!: string;

  @ApiProperty({ example: TEXTO_AUTORIZACION })
  texto!: string;
}

export class MiHistorialDto {
  @ApiProperty({
    type: () => [ArriendoDeMiHistorialDto],
    description: 'El más reciente, primero.',
  })
  arriendos!: ArriendoDeMiHistorialDto[];

  @ApiProperty({
    type: () => AutorizacionDto,
    description:
      'Se lee antes de compartir, y se manda la versión que se leyó.',
  })
  autorizacion!: AutorizacionDto;
}

export class HistorialQueSeVeDto {
  @ApiProperty({
    example: '2027-01-09',
    description: 'Se ve hasta el final de este día.',
  })
  hasta!: string;

  @ApiProperty({ type: () => [ArriendoQueSeVeDto] })
  arriendos!: ArriendoQueSeVeDto[];
}

export class LoQueCompartoDto {
  @ApiProperty({
    type: [String],
    format: 'uuid',
    description: 'Los `contrato_id` que escogiste.',
  })
  contratos!: string[];

  @ApiProperty({ type: [String], format: 'uuid' })
  con_opinion!: string[];

  @ApiProperty({
    type: () => HistorialQueSeVeDto,
    description: 'Exactamente lo que ve hoy quien lo recibe.',
  })
  se_ve!: HistorialQueSeVeDto;
}

export class CompartidoEnConversacionDto {
  @ApiProperty({
    type: () => LoQueCompartoDto,
    nullable: true,
    description:
      'null si no compartes nada aquí: nunca, ya lo quitaste, se venció o la conversación se cerró.',
  })
  compartido!: LoQueCompartoDto | null;
}

const Ids = () =>
  applyDecorators(
    IsArray(),
    ArrayMaxSize(MAXIMO_DE_ARRIENDOS),
    ArrayUnique(),
    IsUUID('all', { each: true }),
  );

/** Qué se escogió. Con esto se pide la vista previa. */
export class EscogerDto {
  @ApiProperty({
    type: [String],
    format: 'uuid',
    minItems: 1,
    maxItems: MAXIMO_DE_ARRIENDOS,
    description: 'Los `contrato_id` de tu historial que van.',
  })
  @Ids()
  @ArrayMinSize(1)
  contratos!: string[];

  @ApiPropertyOptional({
    type: [String],
    format: 'uuid',
    default: [],
    description:
      'De esos, en cuáles va también lo que opinó quien arrendaba. Solo donde `opinion` no es null.',
  })
  @IsOptional()
  @Ids()
  con_opinion?: string[];

  @ApiProperty({ enum: DIAS_PARA_COMPARTIR })
  @IsIn(DIAS_PARA_COMPARTIR)
  dias!: (typeof DIAS_PARA_COMPARTIR)[number];
}

export class CompartirDto extends EscogerDto {
  @ApiProperty({
    example: VERSION_AUTORIZACION,
    description: 'La `autorizacion.version` que se leyó.',
  })
  @IsString()
  @IsNotEmpty()
  version_texto!: string;

  @ApiProperty({
    enum: [true],
    description: 'La persona leyó el texto y dice que sí.',
  })
  @Equals(true)
  entiendo!: true;
}
