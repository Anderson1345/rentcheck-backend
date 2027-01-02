import { CategoriaGasto } from '@prisma/client';
import { sumar } from '../common/sumar';
import type { DatosDelAnio } from './armar-resumen';
import { diaDelAnio } from './rango-del-anio';

export const NOMBRE_CATEGORIA: Record<CategoriaGasto, string> = {
  PREDIAL: 'Predial',
  ADMINISTRACION: 'Administración',
  SEGURO: 'Seguro',
  MEJORA: 'Mejora',
  ARREGLO: 'Arreglo',
  SERVICIOS: 'Servicios',
  OTRO: 'Otro',
};

/** Una línea del PDF o del CSV: lo recibido en un inmueble en un mes, un gasto o un arreglo. */
export interface FilaDelAnio {
  /** Primer día del mes. */
  mes: Date;
  /** Sin día: lo recibido va junto por mes. */
  dia: Date | null;
  direccion: string;
  unidad: string | null;
  categoria: string;
  en_que: string;
  recibido_centavos: number;
  gastado_centavos: number;
}

/** Mes por mes: primero lo recibido y después los gastos por día. Un arreglo que no suma nada no sale. */
export function filasDelAnio(datos: DatosDelAnio) {
  const direcciones = new Map(
    datos.inmuebles.map(({ id, direccion }) => [id, direccion]),
  );
  const de = (inmuebleId: string) => direcciones.get(inmuebleId) ?? '';
  const anio = datos.rango.desde.getUTCFullYear();
  const gasto = (g: {
    dia: Date;
    inmueble_id: string;
    unidad: string | null;
  }) => ({
    mes: diaDelAnio(anio, g.dia.getUTCMonth(), 1),
    dia: g.dia,
    direccion: de(g.inmueble_id),
    unidad: g.unidad,
    recibido_centavos: 0,
  });
  const filas: FilaDelAnio[] = [
    ...datos.inmuebles.flatMap(({ id, direccion }) =>
      (datos.recibido.get(id) ?? []).flatMap((recibido, mes) => {
        const de_prueba = datos.de_prueba?.get(id)?.[mes] ?? 0;
        const fila = (en_que: string, recibido_centavos: number) =>
          recibido_centavos === 0
            ? []
            : [
                {
                  mes: diaDelAnio(anio, mes, 1),
                  dia: null,
                  direccion,
                  unidad: null,
                  categoria: 'Recibido',
                  en_que,
                  recibido_centavos,
                  gastado_centavos: 0,
                },
              ];
        // Aparte, para que nadie tome lo de prueba por plata. Las dos suman lo recibido.
        return [
          ...fila('Pagos aprobados', recibido - de_prueba),
          ...fila('PAGOS DE PRUEBA: no entró plata', de_prueba),
        ];
      }),
    ),
    ...datos.gastos.map((g) => ({
      ...gasto(g),
      categoria: NOMBRE_CATEGORIA[g.categoria],
      en_que: g.en_que,
      gastado_centavos: g.valor_centavos,
    })),
    ...datos.arreglos
      .filter((a) => a.gastado_centavos > 0)
      .map((a) => ({
        ...gasto(a),
        categoria: NOMBRE_CATEGORIA.ARREGLO,
        en_que: a.titulo ?? 'Arreglo',
        gastado_centavos: a.gastado_centavos,
      })),
  ];
  return {
    // El orden es estable: los del mismo día quedan como se leyeron.
    filas: filas.sort(
      (a, b) =>
        a.mes.getTime() - b.mes.getTime() ||
        (a.dia?.getTime() ?? 0) - (b.dia?.getTime() ?? 0),
    ),
    total: {
      recibido_centavos: sumar(filas.map((f) => f.recibido_centavos)),
      de_prueba_centavos: sumar([...(datos.de_prueba?.values() ?? [])].flat()),
      gastado_centavos: sumar(filas.map((f) => f.gastado_centavos)),
    },
  };
}
