import { ApiPropertyOptional } from '@nestjs/swagger';
import { Equals, IsString, ValidateIf } from 'class-validator';

/**
 * La política, en los registros que ya existían (BK2 G1). La app publicada no manda estos campos: sin ellos todo sigue
 * igual. Van juntos o no van.
 */
export class AceptaPoliticaOpcionalDto {
  @ValidateIf(vieneAlguno)
  @Equals(true, {
    message: 'Si envías la política, acepta_politica tiene que ser true.',
  })
  @ApiPropertyOptional({ enum: [true] })
  acepta_politica?: boolean;

  /** La versión que leyó (`GET /legal/politica/version`). */
  @ValidateIf(vieneAlguno)
  @IsString()
  @ApiPropertyOptional({ example: '2026-12-25' })
  politica_version?: string;
}

function vieneAlguno(dto: AceptaPoliticaOpcionalDto): boolean {
  return (
    dto.acepta_politica !== undefined || dto.politica_version !== undefined
  );
}
