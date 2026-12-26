import { ApiProperty } from '@nestjs/swagger';
import { CuentaArrendadorDto } from '../../auth/dto/sesion.dto';

export class PerfilArrendadorDto extends CuentaArrendadorDto {
  @ApiProperty({ type: String, nullable: true })
  cedula!: string | null;

  @ApiProperty({ type: String, nullable: true })
  llave_breb!: string | null;

  /** Matrícula de arrendador (Ley 820 de 2003, art. 28), si la escribió. RentCheck no la comprueba. */
  @ApiProperty({ type: String, nullable: true })
  matricula_arrendador!: string | null;

  /** Todavía no ha aceptado la versión vigente de la política. No bloquea nada. */
  @ApiProperty()
  requiere_aceptar_politica!: boolean;
}
