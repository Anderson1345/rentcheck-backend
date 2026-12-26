import { ApiProperty } from '@nestjs/swagger';

export class BloqueoDto {
  @ApiProperty({
    example: true,
    description:
      'Si TÚ la tienes bloqueada. Nunca dice si la otra persona te bloqueó.',
  })
  bloqueado!: boolean;
}
