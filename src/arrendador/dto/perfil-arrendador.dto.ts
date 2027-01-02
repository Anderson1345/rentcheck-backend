import { ApiProperty } from '@nestjs/swagger';
import type { TipoDocumentoIdentidad } from '@prisma/client';
import { CuentaArrendadorDto } from '../../auth/dto/sesion.dto';
import { QueDocumentoEs } from '../../inquilino/dto/tipo-documento.decorator';

export class PerfilArrendadorDto extends CuentaArrendadorDto {
  @ApiProperty({ type: String, nullable: true })
  cedula!: string | null;

  @QueDocumentoEs()
  tipo_documento!: TipoDocumentoIdentidad | null;

  @ApiProperty({ type: String, nullable: true })
  llave_breb!: string | null;

  /** Matrícula de arrendador (Ley 820 de 2003, art. 28), si la escribió. RentCheck no la comprueba. */
  @ApiProperty({ type: String, nullable: true })
  matricula_arrendador!: string | null;

  /** Todavía no ha aceptado la versión vigente de la política. No bloquea nada. */
  @ApiProperty()
  requiere_aceptar_politica!: boolean;
}
