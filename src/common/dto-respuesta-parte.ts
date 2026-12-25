import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';

/** Lo que dice una parte de algo que propuso la otra (BK2). No responder nunca es una de las dos. */
export const RESPUESTAS_DE_LA_PARTE = ['ACEPTO', 'NO_ACEPTO'] as const;
export type RespuestaDeLaParte = (typeof RESPUESTAS_DE_LA_PARTE)[number];

export class ResponderPropuestaDto {
  @ApiProperty({ enum: RESPUESTAS_DE_LA_PARTE, enumName: 'RespuestaDeLaParte' })
  @IsIn(RESPUESTAS_DE_LA_PARTE)
  respuesta!: RespuestaDeLaParte;
}
