import type { TipoDocumentoIdentidad } from '@prisma/client';
import { IsOptional, IsString } from 'class-validator';
import { TipoDocumentoOpcional } from '../../inquilino/dto/tipo-documento.decorator';

/**
 * Datos del inquilino escritos en el contrato (B-35). Se normalizan y validan
 * en el servicio con las mismas reglas que `inquilino_nuevo` al crear.
 */
export class CorregirInquilinoContratoDto {
  @IsOptional()
  @IsString()
  nombre?: string;

  @IsOptional()
  @IsString()
  telefono?: string;

  @IsOptional()
  @IsString()
  cedula?: string;

  @TipoDocumentoOpcional(
    'Sin él sigue el tipo que ya tenía el contrato. Solo, sin `cedula`, le cambia el tipo al número que ya está.',
  )
  tipo_documento?: TipoDocumentoIdentidad;
}
