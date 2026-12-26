import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, MaxLength, MinLength } from 'class-validator';
import { FiltrosPortalDto } from '../dto/filtros-portal.dto';

export const MAXIMO_TEXTO = 300;

export class EntenderDto {
  @ApiProperty({
    maxLength: MAXIMO_TEXTO,
    example:
      'Apartamento en Suba de 2 habitaciones, hasta un millón y medio, que acepten perro',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.replaceAll('\0', '').trim() : value,
  )
  @IsString()
  @MinLength(1)
  @MaxLength(MAXIMO_TEXTO)
  texto!: string;
}

export class IaUsadaDto {
  @ApiProperty({
    description: '`true` si además de las reglas del servidor ayudó la IA.',
  })
  usada!: boolean;
}

export class EntendidoDto {
  @ApiProperty({
    type: () => FiltrosPortalDto,
    description:
      'Solo lo que se entendió; lo demás no viene. Muéstralos para que la persona los revise antes de buscar o guardar.',
    example: {
      tipo: 'APARTAMENTO',
      zonas: ['Suba'],
      habitaciones_minimas: 2,
      maximo_centavos: 150_000_000,
      mascotas: true,
    },
  })
  filtros!: FiltrosPortalDto;

  @ApiProperty({
    type: [String],
    example: ['cerca a un parque'],
    description:
      'Hasta 10 pedazos, con las palabras de la persona: lo que no se entendió, no tiene filtro o se puede leer de dos formas. Tampoco hay filtros sobre las personas.',
  })
  no_entendido!: string[];

  @ApiProperty({ type: () => IaUsadaDto })
  ia!: IaUsadaDto;
}
