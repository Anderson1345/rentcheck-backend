import type {
  AnuncioPublicoDto,
  TotalDelMesDto,
} from '../dto/anuncio-publico.dto';

// Lo que dicen igual la página, su vista previa y el letrero.

/** «Niza, Suba, Bogotá». */
export function zonaEnTexto({
  barrio,
  localidad,
  ciudad,
}: Pick<AnuncioPublicoDto, 'barrio' | 'localidad' | 'ciudad'>): string {
  return [
    ...new Set([barrio, localidad, ciudad].filter((lugar) => lugar !== null)),
  ].join(', ');
}

/** Qué trae el total además del arriendo: «con administración y servicios». Vacío si nada. */
export function queIncluye({ renglones }: TotalDelMesDto): string {
  const nombres = { ADMINISTRACION: 'administración', SERVICIOS: 'servicios' };
  const partes = renglones.flatMap(({ concepto, valor_centavos, incluido }) =>
    concepto !== 'ARRIENDO' && (incluido || valor_centavos > 0)
      ? [nombres[concepto]]
      : [],
  );
  return partes.length > 0 ? `con ${partes.join(' y ')}` : '';
}
