import { ApiProperty } from '@nestjs/swagger';
import { CuentaArrendadorDto } from '../../auth/dto/sesion.dto';

export class PerfilArrendadorDto extends CuentaArrendadorDto {
  @ApiProperty({ type: String, nullable: true })
  cedula!: string | null;

  @ApiProperty({ type: String, nullable: true })
  llave_breb!: string | null;

  /** Todavía no ha aceptado la versión vigente de la política. No bloquea nada. */
  @ApiProperty()
  requiere_aceptar_politica!: boolean;
}
