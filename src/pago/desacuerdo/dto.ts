import { ApiProperty } from '@nestjs/swagger';
import {
  MedioHecho,
  ResolucionDesacuerdo,
  RespuestaInquilinoPago,
  RolSolicitante,
  TipoDesacuerdo,
} from '@prisma/client';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsEnum,
  IsIn,
  IsUUID,
} from 'class-validator';
import { TextoOpcional } from '../dto/texto-corto';

/** Tope de lo que cuenta cada parte (también lo impone la base). */
export const MAXIMO_TEXTO_VERSION = 500;

export const RESOLUCIONES_ARRENDADOR = ['SI_LO_RECIBI'] as const;
export const RESOLUCIONES_INQUILINO = [
  'ME_EQUIVOQUE',
  'SI_FUE_ASI',
  'ESTA_BIEN',
] as const;

export class ResponderPagoDto {
  @ApiProperty({
    enum: RespuestaInquilinoPago,
    enumName: 'RespuestaInquilinoPago',
  })
  @IsEnum(RespuestaInquilinoPago)
  respuesta!: RespuestaInquilinoPago;

  @TextoOpcional(
    MAXIMO_TEXTO_VERSION,
    'Solo con NO_FUE_ASI: lo que cuenta el inquilino. Queda como su primera versión.',
  )
  texto?: string;
}

export class TextoDesacuerdoDto {
  @TextoOpcional(MAXIMO_TEXTO_VERSION, 'Lo que cuenta esta parte.')
  texto?: string;
}

export class ResolverComoArrendadorDto {
  /** SI_LO_RECIBI: el efectivo sí llegó; el pago pasa a aprobado y sale el recibo. */
  @ApiProperty({
    enum: RESOLUCIONES_ARRENDADOR,
    enumName: 'ResolucionDelArrendador',
  })
  @IsIn(RESOLUCIONES_ARRENDADOR)
  resolucion!: (typeof RESOLUCIONES_ARRENDADOR)[number];
}

export class ResolverComoInquilinoDto {
  /**
   * ME_EQUIVOQUE (no lo entregó; el mes sigue sin pagar), SI_FUE_ASI (el pago anotado está bien) o ESTA_BIEN (acepta
   * que se haya anulado).
   */
  @ApiProperty({
    enum: RESOLUCIONES_INQUILINO,
    enumName: 'ResolucionDelInquilino',
  })
  @IsIn(RESOLUCIONES_INQUILINO)
  resolucion!: (typeof RESOLUCIONES_INQUILINO)[number];
}

export class VersionDesacuerdoDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ enum: RolSolicitante, enumName: 'RolSolicitante' })
  autor!: RolSolicitante;

  /** ENLACE: se escribió desde un enlace privado, no desde la cuenta. */
  @ApiProperty({ enum: MedioHecho, enumName: 'MedioHecho' })
  medio!: MedioHecho;

  /** null si solo adjuntó una foto o si no escribió nada al reportar o responder. */
  @ApiProperty({ type: String, nullable: true })
  texto!: string | null;

  /** URL firmada de la foto (caduca), o null. */
  @ApiProperty({ type: String, nullable: true })
  foto_url!: string | null;

  @ApiProperty({ type: String, format: 'date-time' })
  creado_en!: Date;
}

/** Las dos partes no cuentan lo mismo. RentCheck guarda las versiones y no dice quién tiene la razón. */
export class DesacuerdoDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ enum: TipoDesacuerdo, enumName: 'TipoDesacuerdo' })
  tipo!: TipoDesacuerdo;

  @ApiProperty({ enum: RolSolicitante, enumName: 'RolSolicitante' })
  abierto_por!: RolSolicitante;

  @ApiProperty({ type: String, format: 'date-time' })
  abierto_en!: Date;

  /** null mientras siga abierto. */
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  resuelto_en!: Date | null;

  @ApiProperty({
    enum: RolSolicitante,
    enumName: 'RolSolicitante',
    nullable: true,
  })
  resuelto_por!: RolSolicitante | null;

  @ApiProperty({
    enum: ResolucionDesacuerdo,
    enumName: 'ResolucionDesacuerdo',
    nullable: true,
  })
  resolucion!: ResolucionDesacuerdo | null;

  /** De la primera a la última. */
  @ApiProperty({ type: () => VersionDesacuerdoDto, isArray: true })
  versiones!: VersionDesacuerdoDto[];
}

export const MAXIMO_PAGOS_A_LA_VEZ = 60;

/** Solo para confirmar: un «No fue así» va de a uno, con lo que la persona cuenta. */
export class ConfirmarVariosDto {
  @ApiProperty({
    type: [String],
    format: 'uuid',
    minItems: 1,
    maxItems: MAXIMO_PAGOS_A_LA_VEZ,
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAXIMO_PAGOS_A_LA_VEZ)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  pago_ids!: string[];

  @ApiProperty({ enum: [RespuestaInquilinoPago.CONFIRMO] })
  @IsIn([RespuestaInquilinoPago.CONFIRMO])
  respuesta!: 'CONFIRMO';
}

export class PagoRespondidoDto {
  @ApiProperty()
  pago_id!: string;

  @ApiProperty()
  confirmado!: boolean;

  /** Por qué no: PAGO_YA_RESPONDIDO, PAGO_NO_ADMITE_RESPUESTA o NO_ENCONTRADO. */
  @ApiProperty({ type: String, nullable: true })
  codigo!: string | null;
}
