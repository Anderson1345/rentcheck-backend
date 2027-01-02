import { ApiProperty } from '@nestjs/swagger';
import type { TipoDocumentoIdentidad } from '@prisma/client';
import { QueDocumentoEs } from '../../inquilino/dto/tipo-documento.decorator';

export class PerfilInquilinoDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  nombre!: string;

  /** null si nadie la ha dicho. */
  @ApiProperty({ type: String, nullable: true })
  cedula!: string | null;

  @QueDocumentoEs()
  tipo_documento!: TipoDocumentoIdentidad | null;

  /** null solo en una cuenta creada sin teléfono. */
  @ApiProperty({ type: String, nullable: true })
  telefono!: string | null;

  @ApiProperty({ type: String, nullable: true })
  correo!: string | null;

  /** URL firmada; null si no hay foto. */
  @ApiProperty({ type: String, nullable: true })
  foto_cedula_url!: string | null;

  /** Todavía no ha aceptado la versión vigente de la política. No bloquea nada. */
  @ApiProperty()
  requiere_aceptar_politica!: boolean;
}
