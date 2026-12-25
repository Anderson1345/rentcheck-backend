import { ApiProperty, IntersectionType } from '@nestjs/swagger';
import {
  MotivoReclamoParte,
  TipoDesacuerdo,
  TipoServicio,
} from '@prisma/client';
import {
  AcuerdoPorResponderDto,
  CobroPorResponderDto,
  CuotaVencidaDto,
} from '../../common/dto-por-responder';

// Lo que espera a quien arrienda (BK1-C). Cada bloque trae la cantidad de verdad y hasta 5 elementos, primero los más
// viejos, con los ids para abrirlos. Nunca llevan el nombre de una persona ni textos que alguien escribió.

class DeUnaUnidadDto {
  @ApiProperty()
  contrato_id!: string;

  @ApiProperty({ example: 'Apto 101' })
  unidad!: string;

  @ApiProperty({ example: 'Calle 45 # 12-30' })
  inmueble!: string;
}

class DeUnReciboDto extends DeUnaUnidadDto {
  @ApiProperty()
  factura_id!: string;

  @ApiProperty({ enum: TipoServicio, enumName: 'TipoServicio' })
  servicio!: TipoServicio;

  @ApiProperty({ example: '2026-12' })
  mes!: string;
}

export class DesacuerdoDelPanelDto extends DeUnaUnidadDto {
  @ApiProperty()
  desacuerdo_id!: string;

  /** Null si es sobre el saldo de antes: se abre con `GET /contratos/{contrato_id}/saldo-anterior`. */
  @ApiProperty({ type: String, nullable: true })
  pago_id!: string | null;

  @ApiProperty({ enum: TipoDesacuerdo, enumName: 'TipoDesacuerdo' })
  tipo!: TipoDesacuerdo;

  @ApiProperty({ type: String, format: 'date-time' })
  abierto_en!: Date;
}

export class ParteDelPanelDto extends DeUnReciboDto {
  @ApiProperty()
  parte_id!: string;

  /** Lo que dice que dio y falta confirmar. */
  @ApiProperty({ example: 4500000 })
  dicho_centavos!: number;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  dicha_en!: Date | null;
}

export class ReclamoDelPanelDto extends DeUnReciboDto {
  @ApiProperty()
  reclamo_id!: string;

  /** La parte como estaba al reclamar. */
  @ApiProperty()
  parte_id!: string;

  @ApiProperty({ enum: MotivoReclamoParte, enumName: 'MotivoReclamoParte' })
  motivo!: MotivoReclamoParte;

  @ApiProperty({ type: String, format: 'date-time' })
  creado_en!: Date;
}

export class ServicioDelPanelDto extends DeUnReciboDto {
  @ApiProperty({ example: 8000000 })
  valor_centavos!: number;

  /** El día en que dice que le pagó a la empresa. */
  @ApiProperty({ type: String, format: 'date-time' })
  pagada_en!: Date;
}

export class CobroDelPanelDto extends IntersectionType(
  DeUnaUnidadDto,
  CobroPorResponderDto,
) {}

export class AcuerdoDelPanelDto extends IntersectionType(
  DeUnaUnidadDto,
  AcuerdoPorResponderDto,
) {}

export class CuotaDelPanelDto extends IntersectionType(
  DeUnaUnidadDto,
  CuotaVencidaDto,
) {}

export class CobrosDelPanelDto {
  @ApiProperty({ example: 1 })
  cantidad!: number;

  @ApiProperty({ type: () => [CobroDelPanelDto] })
  elementos!: CobroDelPanelDto[];
}

export class AcuerdosDelPanelDto {
  @ApiProperty({ example: 1 })
  cantidad!: number;

  @ApiProperty({ type: () => [AcuerdoDelPanelDto] })
  elementos!: AcuerdoDelPanelDto[];
}

export class CuotasDelPanelDto {
  @ApiProperty({ example: 1 })
  cantidad!: number;

  @ApiProperty({ type: () => [CuotaDelPanelDto] })
  elementos!: CuotaDelPanelDto[];
}

export class DesacuerdosDelPanelDto {
  @ApiProperty({ example: 1 })
  cantidad!: number;

  @ApiProperty({ type: () => [DesacuerdoDelPanelDto] })
  elementos!: DesacuerdoDelPanelDto[];
}

export class PartesDelPanelDto {
  @ApiProperty({ example: 1 })
  cantidad!: number;

  @ApiProperty({ type: () => [ParteDelPanelDto] })
  elementos!: ParteDelPanelDto[];
}

export class ReclamosDelPanelDto {
  @ApiProperty({ example: 1 })
  cantidad!: number;

  @ApiProperty({ type: () => [ReclamoDelPanelDto] })
  elementos!: ReclamoDelPanelDto[];
}

export class ServiciosDelPanelDto {
  @ApiProperty({ example: 1 })
  cantidad!: number;

  @ApiProperty({ type: () => [ServicioDelPanelDto] })
  elementos!: ServicioDelPanelDto[];
}
