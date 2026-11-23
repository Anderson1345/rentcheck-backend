export type EstadoWompi =
  'APPROVED' | 'DECLINED' | 'VOIDED' | 'ERROR' | 'PENDING' | 'DESCONOCIDO';

export function clasificarEstadoWompi(status: unknown): {
  estado: EstadoWompi;
  final: boolean;
  aprobado: boolean;
} {
  switch (status) {
    case 'APPROVED':
      return { estado: 'APPROVED', final: true, aprobado: true };
    case 'DECLINED':
    case 'VOIDED':
    case 'ERROR':
      return { estado: status, final: true, aprobado: false };
    case 'PENDING':
      return { estado: 'PENDING', final: false, aprobado: false };
    default:
      return { estado: 'DESCONOCIDO', final: false, aprobado: false };
  }
}
