import { fechaLarga } from '../recibo/formato-recibo';
import { reemplazarUrls } from './filtrar-respuesta';
import {
  mesEnTexto,
  ocultarDatosPersonales,
  recortarEtiqueta,
  unirPartes,
} from './herramientas/etiquetas';
import { formatearCop } from './herramientas/formatear-cop';
import {
  comoLista,
  comoRegistro,
  mapearEstadoCuenta,
  numero,
  texto,
} from './herramientas/herramientas.registro';
import type { AccionAsistente } from './herramientas/herramientas.tipos';

// Tarjetas de la respuesta (IA2-B2). Las arma el SERVIDOR con funciones puras; el modelo no las ve ni las escribe.
// Aquí no se calcula ninguna cifra de negocio: se muestran las que ya calcularon el panel y el estado de cuenta.

export const TIPOS_TARJETA = ['CIFRAS', 'BARRAS', 'LISTA'] as const;
export const TONOS_TARJETA = ['NEUTRO', 'BIEN', 'ATENCION', 'VENCIDO'] as const;
export const MAXIMO_FILAS = 12;
export const MAXIMO_TARJETAS = 2;

type Tono = (typeof TONOS_TARJETA)[number];

export interface FilaTarjeta {
  etiqueta: string;
  detalle?: string;
  valor_centavos?: number;
  valor_anterior_centavos?: number;
  valor_texto?: string;
  tono: Tono;
  destino?: AccionAsistente['destino'];
}

export interface TarjetaAsistente {
  tipo: (typeof TIPOS_TARJETA)[number];
  titulo: string;
  subtitulo?: string;
  /** Cuántas filas hay en total; solo si se recortó. */
  total?: number;
  filas: FilaTarjeta[];
}

const MAXIMO_TEXTO = 60;

/** Un texto escrito por una persona, listo para mostrar: sin enlaces ni datos personales y corto. */
export function textoVisible(valor: unknown, maximo = MAXIMO_TEXTO): string {
  return recortarEtiqueta(
    ocultarDatosPersonales(reemplazarUrls(texto(valor) ?? '')),
    maximo,
  );
}

/** null sin filas; con más de 12 se recorta y `total` dice cuántas hay. */
function armar(
  tarjeta: Omit<TarjetaAsistente, 'total'>,
  total = tarjeta.filas.length,
): TarjetaAsistente | null {
  if (tarjeta.filas.length === 0) return null;
  const filas = tarjeta.filas.slice(0, MAXIMO_FILAS);
  return {
    ...tarjeta,
    ...(total > filas.length ? { total } : {}),
    filas,
  };
}

const valor = (centavos: number | null) =>
  centavos === null ? {} : { valor_centavos: centavos };

const cuenta = (contratoId: string | null) =>
  contratoId
    ? { destino: { objeto: 'ESTADO_CUENTA' as const, contratoId } }
    : {};

export const contar = (n: number, uno: string, varios: string): string =>
  `${n} ${n === 1 ? uno : varios}`;

export function tarjetaDeRecaudo(panel: unknown): TarjetaAsistente | null {
  const p = comoRegistro(panel);
  const r = comoRegistro(p.recaudo);
  if (!numero(r.esperado_centavos)) return null;
  const mes = mesEnTexto(texto(p.mes) && `${texto(p.mes)}-01`, true);
  const pendiente = (centavos: unknown): Tono =>
    numero(centavos) ? 'ATENCION' : 'NEUTRO';
  const fila = (etiqueta: string, centavos: unknown, tono: Tono) => ({
    etiqueta,
    ...valor(numero(centavos)),
    tono,
  });
  return armar({
    tipo: 'CIFRAS',
    titulo: mes ? `Recaudo de ${mes}` : 'Recaudo del mes',
    filas: [
      fila('Aprobado', r.aprobado_centavos, 'BIEN'),
      ...(numero(comoRegistro(p.de_prueba).recaudo_aprobado_centavos)
        ? [
            fila(
              'De eso, de prueba (no es plata)',
              comoRegistro(p.de_prueba).recaudo_aprobado_centavos,
              'NEUTRO',
            ),
          ]
        : []),
      fila(
        'En revisión',
        r.en_revision_centavos,
        pendiente(r.en_revision_centavos),
      ),
      fila(
        'Sin reportar',
        r.sin_reportar_centavos,
        pendiente(r.sin_reportar_centavos),
      ),
      fila('Esperado', r.esperado_centavos, 'NEUTRO'),
    ],
  });
}

export function tarjetaDeMora(panel: unknown): TarjetaAsistente | null {
  const p = comoRegistro(panel);
  const mora = comoRegistro(p.mora);
  const morosos = comoLista(p.morosos).map(comoRegistro);
  const cantidad = numero(mora.contratos) ?? morosos.length;
  const total = numero(mora.total_centavos);
  return armar(
    {
      tipo: 'LISTA',
      titulo: 'Quién te debe',
      subtitulo: unirPartes(
        contar(cantidad, 'contrato', 'contratos'),
        total === null ? null : `${formatearCop(total)} en total`,
      ),
      filas: morosos.map((m) => {
        const dias = numero(m.dias_mora);
        return {
          etiqueta:
            textoVisible(comoRegistro(m.inquilino).nombre) || 'Sin nombre',
          detalle: unirPartes(
            textoVisible(comoRegistro(m.unidad).nombre),
            dias === null ? null : `${contar(dias, 'día', 'días')} de mora`,
          ),
          ...valor(numero(m.monto_centavos)),
          tono: 'VENCIDO',
          ...cuenta(texto(m.contrato_id)),
        };
      }),
    },
    cantidad,
  );
}

export function tarjetaDeIngresos(panel: unknown): TarjetaAsistente | null {
  const anio = comoRegistro(comoRegistro(panel).anio);
  const actual = numero(anio.anio);
  const meses = comoLista(anio.meses).map(comoRegistro);
  if (
    actual === null ||
    !meses.some((m) => numero(m.actual_centavos) || numero(m.anterior_centavos))
  )
    return null;
  return armar({
    tipo: 'BARRAS',
    titulo: `Ingresos de ${actual}`,
    subtitulo: `Comparados con ${actual - 1}`,
    filas: meses.map((m) => ({
      etiqueta: mesEnTexto(`${texto(m.mes)}-01`) ?? '',
      valor_centavos: numero(m.actual_centavos) ?? 0,
      valor_anterior_centavos: numero(m.anterior_centavos) ?? 0,
      tono: 'NEUTRO',
    })),
  });
}

const ESTADO_UNIDAD: Record<string, { nombre: string; tono: Tono }> = {
  LIBRE: { nombre: 'Libre', tono: 'ATENCION' },
  EN_MORA: { nombre: 'En mora', tono: 'VENCIDO' },
  AL_DIA: { nombre: 'Al día', tono: 'BIEN' },
  PROGRAMADA: { nombre: 'Con contrato programado', tono: 'NEUTRO' },
};

/** Recibe los inmuebles con el `estado` del panel en cada unidad. */
export function tarjetaDeUnidades(
  inmuebles: readonly unknown[],
): TarjetaAsistente | null {
  const unidades = inmuebles.map(comoRegistro).flatMap((i) =>
    comoLista(i.unidades)
      .map(comoRegistro)
      .map((u): Record<string, unknown> => ({
        ...u,
        direccion: i.direccion,
      })),
  );
  const orden = (u: Record<string, unknown>) => (u.estado === 'LIBRE' ? 0 : 1);
  return armar({
    tipo: 'LISTA',
    titulo: 'Tus unidades',
    filas: unidades
      .sort((a, b) => orden(a) - orden(b))
      .map((u) => {
        const estado = ESTADO_UNIDAD[texto(u.estado) ?? ''];
        return {
          etiqueta: textoVisible(u.nombre) || 'Unidad',
          detalle: unirPartes(estado?.nombre, textoVisible(u.direccion)),
          // Una unidad sin completar tiene el canon en 0: es un dato que falta, no "$0".
          ...valor(numero(u.canon_base_centavos) || null),
          tono: estado?.tono ?? 'NEUTRO',
        };
      }),
  });
}

const URGENCIA: Record<string, string> = {
  BAJO: 'Urgencia baja',
  MEDIO: 'Urgencia media',
  ALTO: 'Urgencia alta',
};
const ESTADO_SOLICITUD: Record<string, string> = {
  PENDIENTE: 'Pendiente',
  EN_PROCESO: 'En proceso',
  RESUELTO: 'Resuelto',
};

export function tarjetaDeSolicitudes(datos: unknown): TarjetaAsistente | null {
  const r = comoRegistro(datos);
  return armar(
    {
      tipo: 'LISTA',
      titulo: 'Solicitudes de arreglo',
      filas: comoLista(r.solicitudes)
        .map(comoRegistro)
        .map((s) => ({
          etiqueta: textoVisible(s.descripcion) || 'Sin descripción',
          detalle: unirPartes(
            textoVisible(comoRegistro(s.unidad).nombre),
            URGENCIA[texto(s.urgencia) ?? ''],
            ESTADO_SOLICITUD[texto(s.estado) ?? ''],
          ),
          tono:
            s.estado === 'RESUELTO'
              ? 'BIEN'
              : s.urgencia === 'ALTO'
                ? 'ATENCION'
                : 'NEUTRO',
        })),
    },
    numero(r.total) ?? undefined,
  );
}

const ESTADO_PERIODO: Record<string, { nombre: string; tono: Tono }> = {
  VENCIDO: { nombre: 'Vencido', tono: 'VENCIDO' },
  PARCIAL: { nombre: 'Pago parcial', tono: 'VENCIDO' },
  EN_REVISION: { nombre: 'En revisión', tono: 'ATENCION' },
  PENDIENTE: { nombre: 'Próximo pago', tono: 'NEUTRO' },
  PAGADO: { nombre: 'Pagado', tono: 'BIEN' },
  EN_ACUERDO: { nombre: 'En un acuerdo de pago', tono: 'NEUTRO' },
};

/** Los meses que importan: en mora, en revisión y el próximo; si no hay ninguno, el último pagado. */
export function tarjetaDeEstadoDeCuenta(
  estado: unknown,
  unidad: string | null,
  contratoId: string,
): TarjetaAsistente | null {
  const c = mapearEstadoCuenta(estado);
  const porPagar = [...comoLista(c.periodos), c.proximo_periodo].filter(
    Boolean,
  );
  const relevantes = porPagar.length
    ? porPagar
    : [c.ultimo_pagado].filter(Boolean);
  const total =
    [
      c.periodos_vencidos,
      c.periodos_parciales,
      c.periodos_en_revision,
    ].reduce<number>((suma, n) => suma + (numero(n) ?? 0), 0) +
    (c.proximo_periodo ? 1 : 0);
  return armar(
    {
      tipo: 'LISTA',
      titulo: unirPartes('Estado de cuenta', unidad && textoVisible(unidad)),
      filas: relevantes.map(comoRegistro).map((p) => {
        const e = ESTADO_PERIODO[texto(p.estado) ?? ''];
        const limite = texto(p.fecha_limite);
        return {
          etiqueta: mesEnTexto(texto(p.periodo), true) ?? 'Mes',
          detalle: unirPartes(
            e?.nombre,
            limite && p.estado !== 'PAGADO'
              ? `límite ${fechaLarga(new Date(limite))}`
              : null,
          ),
          ...valor(
            numero(
              p.estado === 'PAGADO' ? p.pagado_centavos : p.saldo_centavos,
            ),
          ),
          tono: e?.tono ?? 'NEUTRO',
          ...cuenta(contratoId),
        };
      }),
    },
    Math.max(total, relevantes.length),
  );
}

const ADVERTENCIA_TOPE: Record<string, string> = {
  AVALUO_SIN_ANIO: 'No se sabe de qué año es el avalúo.',
  AVALUO_DE_ANIO_ANTERIOR: 'El avalúo es de un año anterior.',
  SIN_RESPALDO_CATASTRAL:
    'Se calculó con el valor comercial declarado, sin avalúo catastral.',
  DATOS_DE_AVALUO_INVALIDOS: 'Hay un dato del avalúo que no es válido.',
};

/** Solo para el arrendador (D-24). Sin tope calculado no hay tarjeta: el motivo va en el texto. */
export function tarjetaDeTope(tope: unknown): TarjetaAsistente | null {
  const t = comoRegistro(tope);
  const centavos = numero(t.tope_centavos);
  if (centavos === null) return null;
  const anio = numero(t.avaluo_anio);
  return armar({
    tipo: 'CIFRAS',
    titulo: 'Tope legal del canon',
    filas: [
      { etiqueta: 'Tope mensual', valor_centavos: centavos, tono: 'NEUTRO' },
      ...(anio === null
        ? []
        : [
            {
              etiqueta: 'Año del avalúo',
              valor_texto: String(anio),
              tono: 'NEUTRO' as const,
            },
          ]),
      ...comoLista(t.advertencias).flatMap((a) => {
        const explicacion = ADVERTENCIA_TOPE[texto(a) ?? ''];
        return explicacion
          ? [
              {
                etiqueta: 'Advertencia',
                valor_texto: explicacion,
                tono: 'ATENCION' as const,
              },
            ]
          : [];
      }),
    ],
  });
}

export interface CuentaParaTarjeta {
  contratoId: string;
  unidad: string;
  saldo_centavos: number;
  proximo: { monto_centavos: number; fecha_limite: Date } | null;
}

/** Los contratos del inquilino: lo que debe y su próximo pago. */
export function tarjetaDeContratos(
  contratos: readonly CuentaParaTarjeta[],
): TarjetaAsistente | null {
  // Un contrato cerrado y sin deuda no tiene nada que mostrar.
  const vivos = contratos.filter((c) => c.saldo_centavos > 0 || c.proximo);
  const varios = contratos.length > 1;
  return armar({
    tipo: 'CIFRAS',
    titulo: varios
      ? 'Tus contratos'
      : unirPartes('Tu cuenta', textoVisible(contratos[0]?.unidad)),
    filas: vivos.flatMap((c) => {
      const unidad = varios ? textoVisible(c.unidad) : null;
      return [
        {
          etiqueta: 'Saldo en mora',
          ...(unidad ? { detalle: unidad } : {}),
          valor_centavos: c.saldo_centavos,
          tono: c.saldo_centavos > 0 ? ('VENCIDO' as const) : ('BIEN' as const),
          ...cuenta(c.contratoId),
        },
        ...(c.proximo
          ? [
              {
                etiqueta: 'Próximo pago',
                detalle: unirPartes(
                  unidad,
                  `Hasta el ${fechaLarga(c.proximo.fecha_limite)}`,
                ),
                valor_centavos: c.proximo.monto_centavos,
                tono: 'NEUTRO' as const,
                ...cuenta(c.contratoId),
              },
            ]
          : []),
      ];
    }),
  });
}
