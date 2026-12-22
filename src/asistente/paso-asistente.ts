import {
  Allow,
  IsIn,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  ValidateIf,
} from 'class-validator';

export type TipoPasoAsistente = 'RESPONDER' | 'USAR_HERRAMIENTA';

/**
 * Un paso del modelo (esquema de `IaService.generarJson`): responder a la persona o pedir UNA herramienta
 * del servidor. RESPONDER exige texto; USAR_HERRAMIENTA exige el nombre de la herramienta.
 */
export class PasoAsistente {
  @IsIn(['RESPONDER', 'USAR_HERRAMIENTA'])
  tipo!: TipoPasoAsistente;

  @ValidateIf((paso: PasoAsistente) => paso.tipo === 'RESPONDER')
  @IsString()
  @IsNotEmpty()
  @MaxLength(1500)
  texto?: string;

  @ValidateIf((paso: PasoAsistente) => paso.tipo === 'USAR_HERRAMIENTA')
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  herramienta?: string;

  @IsOptional()
  @IsObject()
  parametros?: Record<string, unknown>;

  /**
   * Secciones de RESUMEN_INICIAL que usó la respuesta. Se acepta cualquier cosa y la lee `leerFuentes`: un valor
   * raro se ignora, no invalida una respuesta buena (que costaría otra llamada).
   */
  @Allow()
  fuentes?: unknown;
}
