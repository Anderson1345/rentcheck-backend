export type RolBaseLegal = 'ARRENDADOR' | 'INQUILINO';

export interface EntradaBaseLegal {
  id: string;
  norma: string;
  articulo: string;
  titulo: string;
  resumen: string;
  visiblePara: RolBaseLegal[];
  etiquetas: string[];
  fuenteUrl: string;
  fechaVerificacion: string;
  estado: 'VERIFICADA' | 'PENDIENTE';
}
