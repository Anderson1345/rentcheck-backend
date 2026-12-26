import { ApiProperty } from '@nestjs/swagger';
import {
  EstadoCobroArreglo,
  RolSolicitante,
  SentidoCobroArreglo,
} from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  Equals,
  IsInt,
  IsNotEmpty,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  MAX_CENTAVOS_INT,
  MENSAJE_MAX_CENTAVOS_INT,
} from '../../common/dinero.constants';
import { DescuentoDeMesDto } from '../../common/dto-otros-cobros';
import { TextoOpcional } from '../../pago/dto/texto-corto';

export const MAXIMO_MOTIVO_COBRO = 200;

class ValorDto {
  @ApiProperty({ type: Number, minimum: 1, description: 'En centavos.' })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_CENTAVOS_INT, { message: MENSAJE_MAX_CENTAVOS_INT })
  valor_centavos!: number;
}

/** Quien arrienda propone que quien vive ahí pague una parte. */
export class ProponerCobroDto extends ValorDto {
  @ApiProperty({
    maxLength: MAXIMO_MOTIVO_COBRO,
    description: 'Lo lee quien vive ahí antes de responder.',
  })
  @Transform(({ value }): unknown =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAXIMO_MOTIVO_COBRO)
  motivo!: string;
}

/** Quien vive ahí lo pagó y pide que se lo descuenten. La factura va en `factura`. */
export class PedirDescuentoDto extends ValorDto {
  @TextoOpcional(MAXIMO_MOTIVO_COBRO)
  motivo?: string;
}

/** Perdonar no se puede deshacer: la app lo dice y la persona responde que lo entiende. */
export class PerdonarCobroDto {
  @ApiProperty({ enum: [true] })
  @Equals(true)
  entiendo!: true;
}

export class VistaPreviaDescuentoQueryDto extends ValorDto {}

export class VistaPreviaDescuentoDto {
  @ApiProperty()
  valor_centavos!: number;

  /** Cada mes, hasta el 30 % de su canon. Suman exactamente el valor. */
  @ApiProperty({ type: () => DescuentoDeMesDto, isArray: true })
  descuentos!: DescuentoDeMesDto[];

  /** El id de la norma del 30 % si es vivienda; vacío si no, aunque el reparto es el mismo. */
  @ApiProperty({ type: [String] })
  base_legal!: string[];
}

export class DescuentoDeCobroDto extends DescuentoDeMesDto {
  /** Los dos aceptaron quitarlo: ya no cuenta. */
  @ApiProperty()
  quitado!: boolean;
}

/** Una propuesta sobre quién paga un arreglo. Mientras no se acepte no es deuda ni cambia ninguna cuenta. */
export class CobroArregloDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ enum: SentidoCobroArreglo, enumName: 'SentidoCobroArreglo' })
  sentido!: SentidoCobroArreglo;

  @ApiProperty()
  valor_centavos!: number;

  @ApiProperty({ type: String, nullable: true })
  motivo!: string | null;

  @ApiProperty({ enum: EstadoCobroArreglo, enumName: 'EstadoCobroArreglo' })
  estado!: EstadoCobroArreglo;

  /** Solo puede responder la otra parte. */
  @ApiProperty({ enum: RolSolicitante, enumName: 'RolSolicitante' })
  propuesto_por!: RolSolicitante;

  @ApiProperty({ type: String, format: 'date-time' })
  creado_en!: Date;

  /** Cuándo se aceptó, no se aceptó o se retiró. */
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  cerrado_en!: Date | null;

  /** Lo que costó el arreglo. Solo con LO_PAGA_EL_INQUILINO; null en los demás. */
  @ApiProperty({ type: Number, nullable: true })
  costo_centavos!: number | null;

  /** Pagos aprobados de este cobro y lo que le abonaron las cuotas de un acuerdo. */
  @ApiProperty()
  pagado_centavos!: number;

  /** Lo que quien arrienda perdonó; 0 si nada. En PERDONADO, pagado + perdonado = valor. */
  @ApiProperty()
  perdonado_centavos!: number;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  perdonado_en!: Date | null;

  /** 0 si no está aceptado: no se debe. */
  @ApiProperty()
  pendiente_centavos!: number;

  /** Con SE_LE_DESCUENTA: sin responder, cómo quedaría si se acepta hoy; aceptado, lo que quedó. */
  @ApiProperty({ type: () => DescuentoDeCobroDto, isArray: true })
  descuentos!: DescuentoDeCobroDto[];

  /** Quién pidió quitar lo que falta por descontar, si espera respuesta. */
  @ApiProperty({
    enum: RolSolicitante,
    enumName: 'RolSolicitante',
    nullable: true,
  })
  quitar_pedido_por!: RolSolicitante | null;
}
