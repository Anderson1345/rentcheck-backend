import { ApiProperty } from '@nestjs/swagger';
import { GrupoAviso } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  Matches,
  ValidateNested,
} from 'class-validator';

export class DispositivoDto {
  /** El que da Expo en ese celular. */
  @ApiProperty({ example: 'ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]' })
  @Matches(/^Expo(nent)?PushToken\[[\w-]{10,100}\]$/, {
    message: 'codigo no es un código de dispositivo válido',
  })
  codigo!: string;
}

export class ListoDto {
  @ApiProperty({ enum: [true] })
  listo!: true;
}

export class PreferenciaDto {
  @ApiProperty({ enum: GrupoAviso, enumName: 'GrupoAviso' })
  @IsEnum(GrupoAviso)
  grupo!: GrupoAviso;

  @ApiProperty()
  @IsBoolean()
  activo!: boolean;
}

export class CambiarPreferenciasDto {
  /** Solo las que cambian. */
  @ApiProperty({ type: () => [PreferenciaDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(3)
  @ArrayUnique(({ grupo }: PreferenciaDto) => grupo)
  @ValidateNested({ each: true })
  @Type(() => PreferenciaDto)
  preferencias!: PreferenciaDto[];
}

export class PreferenciasDto {
  /** false: el servidor todavía no manda avisos al celular. */
  @ApiProperty()
  disponible!: boolean;

  /** Todos los grupos de su rol. */
  @ApiProperty({ type: () => [PreferenciaDto] })
  preferencias!: PreferenciaDto[];
}
