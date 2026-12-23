import {
  ApiExtraModels,
  ApiProperty,
  ApiPropertyOptional,
  getSchemaPath,
} from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  Length,
  ValidateNested,
} from 'class-validator';
import {
  BorradorArregloDto,
  BorradorCobrosDto,
  BorradorContratoDto,
} from './borradores/borrador.dto';
import type {
  AccionAsistente,
  RolAsistente,
} from './herramientas/herramientas.tipos';
import {
  MAXIMO_FILAS,
  MAXIMO_TARJETAS,
  TIPOS_TARJETA,
  TONOS_TARJETA,
} from './tarjetas';

export const MAXIMO_TURNOS_HISTORIAL = 10;

export class TurnoHistorialDto {
  @ApiProperty({ enum: ['USUARIO', 'ASISTENTE'] })
  @IsIn(['USUARIO', 'ASISTENTE'])
  autor!: 'USUARIO' | 'ASISTENTE';

  @ApiProperty({ minLength: 1, maxLength: 1500 })
  @IsString()
  @Length(1, 1500)
  texto!: string;
}

export class MensajeAsistenteDto {
  @ApiProperty({
    minLength: 1,
    maxLength: 1000,
    example: '¿Quién me debe?',
    description: 'Lo que escribe la persona (se recortan los espacios).',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @Length(1, 1000)
  mensaje!: string;

  @ApiPropertyOptional({
    type: () => [TurnoHistorialDto],
    maxItems: MAXIMO_TURNOS_HISTORIAL,
    description:
      'Turnos anteriores de la conversación (hasta 10). El servidor no guarda nada: la app los reenvía.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAXIMO_TURNOS_HISTORIAL)
  @ValidateNested({ each: true })
  @Type(() => TurnoHistorialDto)
  historial?: TurnoHistorialDto[];

  @ApiPropertyOptional({
    enum: ['ARRENDADOR', 'INQUILINO'],
    description:
      'Solo para una sesión que tenga ambos roles. Debe ser un rol que el token tenga.',
  })
  @IsOptional()
  @IsIn(['ARRENDADOR', 'INQUILINO'])
  rol?: RolAsistente;
}

export class DestinoAccionDto {
  @ApiProperty({
    enum: [
      'CONTRATO',
      'PAGO',
      'ESTADO_CUENTA',
      'RECIBO',
      'PAZ_Y_SALVO',
      'DOCUMENTO_CONTRATO',
    ],
  })
  objeto!: AccionAsistente['destino']['objeto'];

  @ApiPropertyOptional()
  contratoId?: string;

  @ApiPropertyOptional()
  pagoId?: string;

  @ApiPropertyOptional()
  documentoId?: string;
}

export class AccionAsistenteDto {
  @ApiProperty({ enum: ['ABRIR_PANTALLA', 'ABRIR_DOCUMENTO'] })
  tipo!: string;

  @ApiProperty()
  etiqueta!: string;

  @ApiProperty({ type: () => DestinoAccionDto })
  destino!: DestinoAccionDto;
}

export class FilaTarjetaDto {
  @ApiProperty({ maxLength: 60 })
  etiqueta!: string;

  @ApiPropertyOptional()
  detalle?: string;

  @ApiPropertyOptional({ type: 'integer' })
  valor_centavos?: number;

  @ApiPropertyOptional({
    type: 'integer',
    description: 'Solo en BARRAS: el mismo mes del año anterior.',
  })
  valor_anterior_centavos?: number;

  @ApiPropertyOptional({ description: 'Un valor que no es dinero.' })
  valor_texto?: string;

  @ApiProperty({ enum: TONOS_TARJETA })
  tono!: (typeof TONOS_TARJETA)[number];

  @ApiPropertyOptional({
    type: () => DestinoAccionDto,
    description: 'A dónde lleva la fila al tocarla.',
  })
  destino?: DestinoAccionDto;
}

export class TarjetaAsistenteDto {
  @ApiProperty({ enum: TIPOS_TARJETA })
  tipo!: (typeof TIPOS_TARJETA)[number];

  @ApiProperty()
  titulo!: string;

  @ApiPropertyOptional()
  subtitulo?: string;

  @ApiPropertyOptional({
    type: 'integer',
    description: 'Cuántas filas hay en total; solo viene si se recortaron.',
  })
  total?: number;

  @ApiProperty({ type: () => [FilaTarjetaDto], maxItems: MAXIMO_FILAS })
  filas!: FilaTarjetaDto[];
}

export class FuenteLegalDto {
  @ApiProperty({ example: 'Ley 820 de 2003' })
  norma!: string;

  @ApiProperty()
  articulo!: string;

  @ApiProperty()
  titulo!: string;

  @ApiProperty({ description: 'Fuente oficial.' })
  url!: string;

  @ApiProperty({ description: 'AAAA-MM-DD en que se verificó.' })
  fecha_verificacion!: string;
}

@ApiExtraModels(BorradorContratoDto, BorradorCobrosDto, BorradorArregloDto)
export class RespuestaAsistenteDto {
  @ApiProperty({ description: 'Texto para la persona (sin enlaces).' })
  respuesta!: string;

  @ApiProperty({
    type: () => [AccionAsistenteDto],
    maxItems: 5,
    description:
      'Botones que la persona puede tocar en la app (máximo 5, sin duplicados). Los arma el servidor.',
  })
  acciones!: AccionAsistenteDto[];

  @ApiProperty({ type: [String] })
  herramientas_usadas!: string[];

  @ApiProperty({
    format: 'date-time',
    description: 'Instante en que se leyeron los datos de la respuesta.',
  })
  calculado_en!: string;

  @ApiProperty({
    type: () => [TarjetaAsistenteDto],
    maxItems: MAXIMO_TARJETAS,
    description: 'Los datos de la respuesta, armados por el servidor.',
  })
  tarjetas!: TarjetaAsistenteDto[];

  @ApiProperty({
    type: () => [FuenteLegalDto],
    maxItems: 3,
    description: 'Normas verificadas que se consultaron para este mensaje.',
  })
  fuentes_legales!: FuenteLegalDto[];

  @ApiProperty({
    nullable: true,
    oneOf: [
      { $ref: getSchemaPath(BorradorContratoDto) },
      { $ref: getSchemaPath(BorradorCobrosDto) },
      { $ref: getSchemaPath(BorradorArregloDto) },
    ],
    discriminator: {
      propertyName: 'tipo',
      mapping: {
        CONTRATO: getSchemaPath(BorradorContratoDto),
        COBROS: getSchemaPath(BorradorCobrosDto),
        ARREGLO: getSchemaPath(BorradorArregloDto),
      },
    },
    description:
      'Una propuesta para que la persona la revise y la confirme en la app. El servidor no guardó, creó ni envió nada.',
  })
  borrador!:
    BorradorContratoDto | BorradorCobrosDto | BorradorArregloDto | null;

  @ApiProperty({
    description:
      'True si el mensaje actual del INQUILINO describe un peligro (gas, fuego, inundación, chispas): `respuesta` empieza con el aviso de llamar al 123 o al 164, traiga o no `borrador`. Siempre false para el ARRENDADOR.',
  })
  emergencia!: boolean;
}
