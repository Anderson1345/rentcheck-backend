import type { TipoDocumentoIdentidad } from '@prisma/client';
import { IsNotEmpty, IsString } from 'class-validator';
import { TipoDocumentoOpcional } from './tipo-documento.decorator';

export class CrearInquilinoDto {
  @IsString()
  @IsNotEmpty()
  nombre!: string;

  @IsString()
  @IsNotEmpty()
  cedula!: string;

  @TipoDocumentoOpcional()
  tipo_documento?: TipoDocumentoIdentidad;

  @IsString()
  @IsNotEmpty()
  telefono!: string;
}
