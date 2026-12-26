import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export const MAXIMO_TITULO = 60;
export const MAXIMO_DESCRIPCION = 600;

/** Vacío es lo mismo que nulo: el anuncio queda sin ese texto. El título va en una sola línea. */
const recortar =
  (enUnaLinea: boolean) =>
  ({ value }: { value: unknown }) =>
    typeof value === 'string'
      ? (enUnaLinea ? value.replace(/\s+/g, ' ') : value).trim() || null
      : value;

/** Los dos textos que escribe quien publica. Todo lo demás del anuncio sale de la ficha. */
export class TextosDelAnuncioDto {
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: MAXIMO_TITULO,
    description:
      'Sin título se arma uno con la ficha («Apartamento de 2 habitaciones»). Sin celular, correo, página web ni dirección (400 `TEXTO_CON_DATOS`).',
  })
  @Transform(recortar(true))
  @IsOptional()
  @IsString()
  @MaxLength(MAXIMO_TITULO)
  titulo?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    maxLength: MAXIMO_DESCRIPCION,
    description: 'Con la misma regla del título.',
  })
  @Transform(recortar(false))
  @IsOptional()
  @IsString()
  @MaxLength(MAXIMO_DESCRIPCION)
  descripcion?: string | null;
}
