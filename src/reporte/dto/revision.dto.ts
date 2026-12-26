import {
  EstadoReporteAnuncio,
  type MotivoReporteAnuncio,
} from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsEnum, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import type { AnuncioPublicoDto } from '../../anuncio/dto/anuncio-publico.dto';
import type { SituacionAnuncio } from '../../anuncio/tipos';

// Lo de quien revisa. No es de la app: no sale en Swagger.

const RESULTADOS = [
  EstadoReporteAnuncio.CONFIRMADO,
  EstadoReporteAnuncio.DESCARTADO,
] as const;
export type ResultadoRevision = (typeof RESULTADOS)[number];

export class ListarReportesQueryDto {
  @IsOptional()
  @IsEnum(EstadoReporteAnuncio)
  estado?: EstadoReporteAnuncio;
}

export class ResolverReporteDto {
  @IsIn(RESULTADOS)
  resultado!: ResultadoRevision;

  /** Para quien revise después. No se le muestra a nadie más. */
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string'
      ? value.replaceAll('\0', '').trim() || undefined
      : value,
  )
  @IsOptional()
  @IsString()
  @MaxLength(500)
  nota?: string;
}

export interface ReportePorRevisar {
  id: string;
  motivo: MotivoReporteAnuncio;
  grave: boolean;
  texto: string | null;
  estado: EstadoReporteAnuncio;
  nota: string | null;
  creado_en: Date;
  revisado_en: Date | null;
  /** Había una conversación con quien publicó. */
  con_conversacion: boolean;
  /** Qué tanto pesa la cuenta que reportó. Nunca cuál es. */
  cuenta: {
    correo_comprobado: boolean;
    descartados: number;
    cuenta_para_ocultar: boolean;
  };
  anuncio: {
    id: string;
    codigo: string;
    situacion: SituacionAnuncio;
    /** Desde cuándo está oculto por reportes. */
    oculto_en: Date | null;
    explicacion: string | null;
    /** Cuántos reportes de este anuncio faltan por revisar. */
    por_revisar: number;
    /** Oculto no se ve en su página: aquí está tal como salía. */
    publico: AnuncioPublicoDto;
  };
}

export interface ReportesPorRevisar {
  total: number;
  reportes: ReportePorRevisar[];
}

export interface ReporteResuelto {
  estado: ResultadoRevision;
  /** Con este, cuántos quedaron resueltos. */
  reportes_resueltos: number;
  anuncio: { id: string; situacion: SituacionAnuncio };
}
