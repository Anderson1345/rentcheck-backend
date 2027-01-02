import { ApiProperty, OmitType, PickType } from '@nestjs/swagger';
import {
  AcuerdoContrato,
  EstadoInvitacionArriendo,
  type TipoDocumentoIdentidad,
} from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsNotEmpty,
  IsString,
  IsUUID,
  Length,
  ValidateNested,
} from 'class-validator';
import {
  InquilinoDeExistenteDto,
  RegistrarExistenteDto,
} from '../../contrato/dto/arriendo-existente.dto';
import { QueDocumentoEs } from '../../inquilino/dto/tipo-documento.decorator';
import {
  DanoPropioDto,
  FotoPropiaDto,
  InvitacionArriendoDto,
  PagoPropioDto,
} from './mi-arriendo.dto';

export class InvitarDto {
  /** Los pagos se comparten siempre. */
  @ApiProperty()
  @IsBoolean()
  con_fotos!: boolean;

  @ApiProperty()
  @IsBoolean()
  con_danos!: boolean;
}

// ---- Quien arrienda ----

export class AbrirInvitacionDto {
  /** Lo que va después de `/i/` en la dirección. */
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  codigo!: string;
}

/** Los datos de `POST /contratos/existente`, el código y qué pagos recibió. */
export class TomarInvitacionDto extends OmitType(RegistrarExistenteDto, [
  'inquilino_id',
  'inquilino_nuevo',
] as const) {
  @ApiProperty()
  @IsString()
  @IsNotEmpty()
  codigo!: string;

  /** Cómo queda en el contrato quien vive ahí. */
  @ApiProperty({ type: () => InquilinoDeExistenteDto })
  @ValidateNested()
  @Type(() => InquilinoDeExistenteDto)
  @IsNotEmpty()
  inquilino_nuevo!: InquilinoDeExistenteDto;

  /** Los `id` de los pagos que recibió. Los demás no pasan al contrato. */
  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMaxSize(400)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  pagos_recibidos!: string[];
}

export class PagoCompartidoDto extends PickType(PagoPropioDto, [
  'id',
  'mes',
  'valor_centavos',
  'fecha',
  'medio',
  'desde_el_enlace',
] as const) {}

/** Para llenar el formulario de `tomar`. Todo se puede cambiar. */
export class DatosParaTomarDto {
  @ApiProperty()
  lugar_nombre!: string;

  @ApiProperty()
  inquilino_nombre!: string;

  @ApiProperty()
  canon_centavos!: number;

  @ApiProperty()
  dia_pago!: number;

  @ApiProperty({ type: String, format: 'date' })
  cuentas_desde!: string;
}

export class InvitacionAbiertaDto {
  @ApiProperty()
  id!: string;

  /** Solo el primer nombre. */
  @ApiProperty()
  inquilino!: string;

  @ApiProperty()
  lugar!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  vence_en!: Date;

  @ApiProperty({ type: () => [PagoCompartidoDto] })
  pagos!: PagoCompartidoDto[];

  /** `null` si quien vive ahí no las compartió. */
  @ApiProperty({ type: () => [FotoPropiaDto], nullable: true })
  fotos!: FotoPropiaDto[] | null;

  /** `null` si quien vive ahí no los compartió. */
  @ApiProperty({ type: () => [DanoPropioDto], nullable: true })
  danos!: DanoPropioDto[] | null;

  @ApiProperty({ type: () => DatosParaTomarDto })
  para_llenar!: DatosParaTomarDto;
}

export class InvitacionTomadaDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({
    enum: EstadoInvitacionArriendo,
    enumName: 'EstadoInvitacionArriendo',
  })
  estado!: EstadoInvitacionArriendo;

  @ApiProperty()
  lugar!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  tomada_en!: Date;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  resuelta_en!: Date | null;

  /** El contrato que se creó, si quien vive ahí dijo que sí. */
  @ApiProperty({ type: String, nullable: true })
  contrato_id!: string | null;
}

// ---- Quien vive ahí, antes de responder ----

export class CondicionesPropuestasDto {
  @ApiProperty()
  lugar!: string;

  @ApiProperty()
  direccion!: string;

  @ApiProperty()
  ciudad!: string;

  @ApiProperty()
  inquilino_nombre!: string;

  @ApiProperty()
  inquilino_telefono!: string;

  @ApiProperty({ type: String, nullable: true })
  inquilino_cedula!: string | null;

  @QueDocumentoEs()
  inquilino_tipo_documento!: TipoDocumentoIdentidad | null;

  @ApiProperty()
  canon_centavos!: number;

  @ApiProperty()
  dia_pago!: number;

  @ApiProperty({ type: String, format: 'date' })
  fecha_inicio!: string;

  @ApiProperty({ type: String, format: 'date' })
  fecha_fin!: string;

  @ApiProperty({ enum: AcuerdoContrato, enumName: 'AcuerdoContrato' })
  acuerdo!: AcuerdoContrato;

  @ApiProperty({ type: String, format: 'date' })
  cuentas_desde!: string;

  /** Lo que dice que ya se debía antes de `cuentas_desde`. */
  @ApiProperty()
  saldo_anterior_centavos!: number;

  @ApiProperty()
  deposito_centavos!: number;
}

export const ESTADOS_MES_PROPUESTO = [
  'PAGADO',
  'PARCIAL',
  'SIN_PAGAR',
  'POR_VENIR',
] as const;
export type EstadoMesPropuesto = (typeof ESTADOS_MES_PROPUESTO)[number];

export class MesPropuestoDto {
  @ApiProperty({ type: String, example: '2026-12' })
  mes!: string;

  /** Cómo quedaría en el contrato con los pagos aceptados. */
  @ApiProperty({ enum: ESTADOS_MES_PROPUESTO, enumName: 'EstadoMesPropuesto' })
  estado!: EstadoMesPropuesto;

  @ApiProperty()
  arriendo_centavos!: number;

  @ApiProperty()
  pagado_centavos!: number;
}

export class PropuestaDeContratoDto {
  /** El nombre de la cuenta de quien dice que es quien arrienda. */
  @ApiProperty()
  arrendador_nombre!: string;

  @ApiProperty({ type: () => CondicionesPropuestasDto })
  condiciones!: CondicionesPropuestasDto;

  @ApiProperty({ type: () => [PagoCompartidoDto] })
  pagos_aceptados!: PagoCompartidoDto[];

  /** Se quedan aquí como anotación. No pasan al contrato ni abren un desacuerdo. */
  @ApiProperty({ type: () => [PagoCompartidoDto] })
  pagos_no_aceptados!: PagoCompartidoDto[];

  /** La cuenta del contrato si responde que sí hoy. */
  @ApiProperty({ type: () => [MesPropuestoDto] })
  meses!: MesPropuestoDto[];

  /** Lo que saldría sin pagar de los meses ya vencidos. */
  @ApiProperty()
  sin_pagar_centavos!: number;

  /** Para responder sobre lo mismo que se vio. */
  @ApiProperty()
  huella!: string;
}

export class InvitacionDetalleDto extends InvitacionArriendoDto {
  /** Solo mientras espera respuesta (TOMADA). */
  @ApiProperty({ type: () => PropuestaDeContratoDto, nullable: true })
  propuesta!: PropuestaDeContratoDto | null;
}

export const RESPUESTAS_A_QUIEN_TOMO = [
  'ES_QUIEN_ME_ARRIENDA',
  'NO_ES',
] as const;
export type RespuestaAQuienTomo = (typeof RESPUESTAS_A_QUIEN_TOMO)[number];

export class ResponderInvitacionDto {
  @ApiProperty({
    enum: RESPUESTAS_A_QUIEN_TOMO,
    enumName: 'RespuestaAQuienTomo',
  })
  @IsIn(RESPUESTAS_A_QUIEN_TOMO)
  respuesta!: RespuestaAQuienTomo;

  /** La `huella` de la propuesta que se vio. Si cambió: 409 PROPUESTA_CAMBIO. */
  @ApiProperty()
  @IsString()
  @Length(64, 64)
  huella!: string;
}
