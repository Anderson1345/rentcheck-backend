import { ApiProperty } from '@nestjs/swagger';

export class BloqueoDto {
  @ApiProperty({
    example: true,
    description:
      'Si TÚ la tienes bloqueada. Nunca dice si la otra persona te bloqueó.',
  })
  bloqueado!: boolean;
}

export class BloqueoPropioDto {
  @ApiProperty({
    format: 'uuid',
    description: 'Para quitarlo con `DELETE .../bloqueos/:id`.',
  })
  id!: string;

  @ApiProperty({
    example: 'Hermenegildo',
    description:
      'El primer nombre, «Quien arrienda» o «Quien busca» si no escribió uno, o «Cuenta cerrada».',
  })
  nombre!: string;

  @ApiProperty()
  desde!: Date;

  @ApiProperty({
    type: String,
    format: 'uuid',
    nullable: true,
    description:
      'La última conversación entre los dos. null si nunca hablaron o si ya se borró por vieja.',
  })
  conversacion_id!: string | null;
}
