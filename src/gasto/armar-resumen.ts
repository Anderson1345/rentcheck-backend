import { CategoriaGasto } from '@prisma/client';
import { sumar } from '../common/sumar';
import type { ArregloResuelto } from './leer-arreglos';
import type { RecibidoPorInmueble } from './leer-recibido';
import type { RangoDelAnio } from './rango-del-anio';

export interface GastoDelAnio {
  inmueble_id: string;
  unidad: string | null;
  categoria: CategoriaGasto;
  en_que: string;
  valor_centavos: number;
  dia: Date;
}

/** Todo lo que se leyó de un año. De aquí salen el resumen, el PDF y el CSV: los tres dicen lo mismo. */
export interface DatosDelAnio {
  rango: RangoDelAnio;
  inmuebles: { id: string; direccion: string }[];
  recibido: RecibidoPorInmueble;
  /** Cuánto de `recibido` es de pagos de prueba. Sin él, nada. */
  de_prueba?: RecibidoPorInmueble;
  /** Los anotados y sin anular. */
  gastos: GastoDelAnio[];
  arreglos: ArregloResuelto[];
  /** Con costo, pero se resolvieron antes de que se guardara el día: no son de ningún año. */
  arreglos_sin_fecha: number;
}

const dosCifras = (n: number) => String(n).padStart(2, '0');

interface Movimiento {
  inmueble_id: string;
  /** 0 es enero. */
  mes: number;
  recibido: number;
  /** De lo recibido. */
  de_prueba?: number;
  gastado: number;
  categoria: CategoriaGasto | null;
}

/** Cada peso del año, una sola vez, con su inmueble, su mes y su categoría: las tres particiones salen de esta lista. */
function movimientosDe(datos: DatosDelAnio): Movimiento[] {
  return [
    ...[...datos.recibido].flatMap(([inmueble_id, meses]) =>
      meses.map((recibido, mes) => ({
        inmueble_id,
        mes,
        recibido,
        de_prueba: datos.de_prueba?.get(inmueble_id)?.[mes],
        gastado: 0,
        categoria: null,
      })),
    ),
    ...datos.gastos.map((g) => ({
      inmueble_id: g.inmueble_id,
      mes: g.dia.getUTCMonth(),
      recibido: 0,
      gastado: g.valor_centavos,
      categoria: g.categoria,
    })),
    ...datos.arreglos.map((a) => ({
      inmueble_id: a.inmueble_id,
      mes: a.dia.getUTCMonth(),
      recibido: 0,
      gastado: a.gastado_centavos,
      categoria: CategoriaGasto.ARREGLO,
    })),
  ];
}

const totalesDe = (movimientos: Movimiento[]) => {
  const recibido_centavos = sumar(movimientos.map((m) => m.recibido));
  const gastado_centavos = sumar(movimientos.map((m) => m.gastado));
  return {
    recibido_centavos,
    recibido_de_prueba_centavos: sumar(
      movimientos.map((m) => m.de_prueba ?? 0),
    ),
    gastado_centavos,
    quedo_centavos: recibido_centavos - gastado_centavos,
  };
};

function agrupar<K>(
  movimientos: Movimiento[],
  clave: (m: Movimiento) => K,
): (k: K) => Movimiento[] {
  const grupos = new Map<K, Movimiento[]>();
  for (const m of movimientos) {
    const grupo = grupos.get(clave(m));
    if (grupo) grupo.push(m);
    else grupos.set(clave(m), [m]);
  }
  return (k) => grupos.get(k) ?? [];
}

export const diaEnTexto = (dia: Date): string => dia.toISOString().slice(0, 10);

/** El resumen del año. Las tres particiones suman exactamente el total. */
export function armarResumen(datos: DatosDelAnio) {
  const { rango, inmuebles, arreglos } = datos;
  const anio = rango.desde.getUTCFullYear();
  const movimientos = movimientosDe(datos);
  const deInmueble = agrupar(movimientos, (m) => m.inmueble_id);
  const delMes = agrupar(movimientos, (m) => m.mes);
  const deCategoria = agrupar(movimientos, (m) => m.categoria);
  const conCosto = arreglos.filter((a) => a.costo_centavos !== null);
  return {
    anio,
    hasta: diaEnTexto(rango.hasta),
    ...totalesDe(movimientos),
    por_categoria: Object.values(CategoriaGasto).map((categoria) => ({
      categoria,
      gastado_centavos: totalesDe(deCategoria(categoria)).gastado_centavos,
    })),
    por_inmueble: inmuebles.map(({ id, direccion }) => ({
      inmueble_id: id,
      direccion,
      ...totalesDe(deInmueble(id)),
    })),
    por_mes: Array.from(
      { length: rango.hasta.getUTCMonth() + 1 },
      (_, mes) => ({
        mes: `${anio}-${dosCifras(mes + 1)}`,
        ...totalesDe(delMes(mes)),
      }),
    ),
    arreglos: {
      gastado_centavos: sumar(conCosto.map((a) => a.gastado_centavos)),
      sin_costo: arreglos.length - conCosto.length,
      sin_fecha: datos.arreglos_sin_fecha,
      con_costo: conCosto.map((a) => ({
        solicitud_id: a.id,
        titulo: a.titulo,
        inmueble_id: a.inmueble_id,
        unidad: a.unidad,
        dia: diaEnTexto(a.dia),
        costo_centavos: a.costo_centavos!,
        descontado_centavos: a.descontado_centavos,
        pagado_por_inquilino_centavos: a.pagado_por_inquilino_centavos,
        gastado_centavos: a.gastado_centavos,
      })),
    },
  };
}

export type ResumenDelAnio = ReturnType<typeof armarResumen>;
