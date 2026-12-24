import type { TipoServicio } from '@prisma/client';
import { textoDelMes } from '../../servicio/al-dia.util';
import { NOMBRE_SERVICIO } from '../../servicio/reparto/textos-reparto';
import { mesYAnio } from '../formato-recibo';

export const CONCEPTOS_PAZ_Y_SALVO = [
  'ARRIENDO',
  'AGUA',
  'LUZ',
  'GAS',
  'INTERNET',
  'ADMINISTRACION',
  'EMPRESAS_DE_SERVICIOS',
  'DEPOSITO',
] as const;
export type ConceptoPazYSalvo = (typeof CONCEPTOS_PAZ_Y_SALVO)[number];

export interface RenglonPazYSalvo {
  concepto: ConceptoPazYSalvo;
  /** `AAAA-MM`, del más viejo al más nuevo; vacío si no va por meses. */
  meses: string[];
  /** Lo escribe siempre el servidor. */
  texto: string;
}

/** Lo que no escribe nadie: sale de lo guardado. */
export interface GruposDelServidor {
  con_respaldo: RenglonPazYSalvo[];
  sin_comprobar: RenglonPazYSalvo[];
}

/** Una factura propia, o la parte de una compartida. Sin factura, el mes queda sin comprobar. */
export interface MesDeServicio {
  servicio: TipoServicio;
  mes: Date;
  con_respaldo: boolean;
}

/** Los meses seguidos van juntos: «de enero de 2026 a marzo de 2026 y mayo de 2026». */
export function mesesEnTexto(meses: string[]): string {
  const fechas = meses.map((m) => new Date(`${m}-01T00:00:00Z`));
  const tramos: { desde: Date; hasta: Date }[] = [];
  for (const fecha of fechas) {
    const ultimo = tramos.at(-1);
    const siguiente =
      ultimo &&
      Date.UTC(ultimo.hasta.getUTCFullYear(), ultimo.hasta.getUTCMonth() + 1);
    if (ultimo && siguiente === fecha.getTime()) ultimo.hasta = fecha;
    else tramos.push({ desde: fecha, hasta: fecha });
  }
  const partes = tramos.map(({ desde, hasta }) =>
    desde === hasta
      ? mesYAnio(desde)
      : `de ${mesYAnio(desde)} a ${mesYAnio(hasta)}`,
  );
  return partes.length < 2
    ? partes.join('')
    : `${partes.slice(0, -1).join(', ')} y ${partes.at(-1)}`;
}

function renglon(
  concepto: ConceptoPazYSalvo,
  nombre: string,
  meses: string[],
): RenglonPazYSalvo {
  return { concepto, meses, texto: `${nombre}: ${mesesEnTexto(meses)}.` };
}

/**
 * ÚNICA regla de qué tiene respaldo (BK1 F13). Un mes de un servicio solo entra con respaldo si TODO lo de ese mes lo
 * tiene; ante cualquier duda queda sin comprobar.
 */
export function gruposDelPazYSalvo(datos: {
  mesesPagados: Date[];
  servicios: MesDeServicio[];
}): GruposDelServidor {
  const con_respaldo: RenglonPazYSalvo[] = [];
  const sin_comprobar: RenglonPazYSalvo[] = [];
  const pagados = [...new Set(datos.mesesPagados.map(textoDelMes))].sort();
  if (pagados.length > 0) {
    con_respaldo.push(renglon('ARRIENDO', 'Arriendo', pagados));
  }
  for (const [servicio, conArticulo] of Object.entries(NOMBRE_SERVICIO)) {
    const respaldo = new Map<string, boolean>();
    for (const s of datos.servicios) {
      if (s.servicio !== servicio) continue;
      const mes = textoDelMes(s.mes);
      respaldo.set(mes, (respaldo.get(mes) ?? true) && s.con_respaldo);
    }
    const nombre = conArticulo.replace(/^(el|la) /, '');
    const titulo = nombre.charAt(0).toUpperCase() + nombre.slice(1);
    const de = (tiene: boolean) =>
      [...respaldo]
        .filter(([, valor]) => valor === tiene)
        .map(([mes]) => mes)
        .sort();
    const concepto = servicio as TipoServicio;
    if (de(true).length > 0) {
      con_respaldo.push(renglon(concepto, titulo, de(true)));
    }
    if (de(false).length > 0) {
      sin_comprobar.push(renglon(concepto, titulo, de(false)));
    }
  }
  sin_comprobar.push(
    {
      concepto: 'EMPRESAS_DE_SERVICIOS',
      meses: [],
      texto:
        'Deudas ante las empresas de servicios: solo cada empresa puede certificarlas.',
    },
    {
      concepto: 'DEPOSITO',
      meses: [],
      texto: 'Depósitos o garantías, y cualquier otra cosa no nombrada aquí.',
    },
  );
  return { con_respaldo, sin_comprobar };
}
