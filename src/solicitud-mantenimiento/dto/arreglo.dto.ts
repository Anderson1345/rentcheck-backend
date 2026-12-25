import { applyDecorators } from '@nestjs/common';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  FranjaVisita,
  RespuestaArreglo,
  RolSolicitante,
  TipoSeguimientoArreglo,
  UrgenciaMantenimiento,
} from '@prisma/client';
import { Transform, Type } from 'class-transformer';
import {
  IsDate,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  MAX_CENTAVOS_INT,
  MENSAJE_MAX_CENTAVOS_INT,
} from '../../common/dinero.constants';
import { NoEsFechaFutura } from '../../common/validadores-fecha';
import { TextoOpcional } from '../../pago/dto/texto-corto';

export const MAXIMO_TITULO_ARREGLO = 80;
export const MAXIMO_DESCRIPCION_ANOTADA = 1000;
export const MAXIMO_TEXTO_SEGUIMIENTO = 500;
const MAXIMO_TELEFONO = 20;

/** Texto recortado que se puede quitar mandando null (o en blanco). Sin mandar, queda como estaba. */
function TextoQueSeQuita(maximo: number, description: string) {
  return applyDecorators(
    ApiPropertyOptional({
      type: String,
      maxLength: maximo,
      nullable: true,
      description,
    }),
    Transform(({ value }): unknown =>
      typeof value === 'string' ? value.trim() || null : value,
    ),
    IsOptional(),
    IsString(),
    MaxLength(maximo),
  );
}

function Dia(description: string) {
  return applyDecorators(
    ApiPropertyOptional({
      type: String,
      format: 'date',
      nullable: true,
      description,
    }),
    IsOptional(),
    Type(() => Date),
    IsDate(),
  );
}

/** Lo que solo sabe quien arrienda. El nombre y el celular son de un tercero: nunca los ve quien vive ahí. */
export class CostoYQuienDto {
  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    minimum: 0,
    description: 'Lo que costó, en centavos. Solo lo ve quien arrienda.',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_CENTAVOS_INT, { message: MENSAJE_MAX_CENTAVOS_INT })
  costo_centavos?: number | null;

  @TextoQueSeQuita(80, 'Quién lo arregló. Solo lo ve quien arrienda.')
  lo_arreglo_nombre?: string | null;

  @TextoQueSeQuita(
    MAXIMO_TELEFONO,
    'El teléfono de quien lo arregló. Solo lo ve quien arrienda.',
  )
  lo_arreglo_telefono?: string | null;
}

/** PATCH de un arreglo: lo que no llega queda como estaba; null lo quita. */
export class CambiarArregloDto extends CostoYQuienDto {
  @TextoQueSeQuita(MAXIMO_TITULO_ARREGLO, 'Un nombre corto.')
  titulo?: string | null;

  @Dia('El día de la visita. No se puede poner en el pasado.')
  visita_en?: Date | null;

  @ApiPropertyOptional({
    enum: FranjaVisita,
    enumName: 'FranjaVisita',
    nullable: true,
    description: 'Pide `visita_en`.',
  })
  @IsOptional()
  @IsEnum(FranjaVisita)
  visita_franja?: FranjaVisita | null;
}

/** Un arreglo que anota quien arrienda: se lo pidieron de palabra o lo hizo por su cuenta. */
export class AnotarArregloDto extends CambiarArregloDto {
  @ApiProperty({ maxLength: MAXIMO_DESCRIPCION_ANOTADA })
  @Transform(({ value }): unknown =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAXIMO_DESCRIPCION_ANOTADA)
  descripcion!: string;

  @ApiPropertyOptional({
    enum: UrgenciaMantenimiento,
    enumName: 'UrgenciaMantenimiento',
    default: UrgenciaMantenimiento.MEDIO,
  })
  @IsOptional()
  @IsEnum(UrgenciaMantenimiento)
  urgencia?: UrgenciaMantenimiento;

  @ApiPropertyOptional({
    enum: RolSolicitante,
    enumName: 'RolSolicitante',
    default: RolSolicitante.ARRENDADOR,
    description:
      'INQUILINO si se lo pidieron de palabra. Siempre queda dicho que lo anotó quien arrienda.',
  })
  @IsOptional()
  @IsEnum(RolSolicitante)
  pedida_por?: RolSolicitante;

  @Dia('El día en que se pidió, si no fue hoy.')
  @NoEsFechaFutura()
  pedida_el?: Date | null;

  @Dia('El día en que quedó arreglado: entra ya RESUELTO.')
  @NoEsFechaFutura()
  resuelta_el?: Date | null;
}

export class AgregarSeguimientoDto {
  @ApiProperty({
    enum: TipoSeguimientoArreglo,
    enumName: 'TipoSeguimientoArreglo',
    description:
      'NOTA pide `texto`; FOTO pide una foto; FACTURA pide una foto o un PDF.',
  })
  @IsEnum(TipoSeguimientoArreglo)
  tipo!: TipoSeguimientoArreglo;

  @TextoOpcional(MAXIMO_TEXTO_SEGUIMIENTO)
  texto?: string;
}

export class ResponderArregloDto {
  @ApiProperty({
    enum: RespuestaArreglo,
    enumName: 'RespuestaArreglo',
    description:
      'QUEDO_BIEN lo cierra. SIGUE_DANADO lo vuelve a EN_PROCESO y pide `texto` o `foto`.',
  })
  @IsEnum(RespuestaArreglo)
  respuesta!: RespuestaArreglo;

  @TextoOpcional(MAXIMO_TEXTO_SEGUIMIENTO)
  texto?: string;
}
