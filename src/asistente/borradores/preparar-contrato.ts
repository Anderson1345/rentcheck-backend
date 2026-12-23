import { BadRequestException } from '@nestjs/common';
import {
  mesesDeTermino,
  sumarDiasUTC,
  sumarMesesUTC,
} from '../../common/fechas-contrato.util';
import { finEfectivoContrato } from '../../common/traslape.util';
import type { ContratoService } from '../../contrato/contrato.service';
import { plantillaEsperadaParaUnidad } from '../../contrato/plantilla-unidad';
import {
  camposInvalidosDeContrato,
  choqueEnUnidad,
  type ContratoQueOcupa,
  validarFinFuturo,
} from '../../contrato/reglas-contrato';
import { fechaLarga } from '../../recibo/formato-recibo';
import { supera } from '../../tope-canon/exigir-confirmacion-tope';
import type { TopeCanonService } from '../../tope-canon/tope-canon.service';
import { recortar } from '../filtrar-respuesta';
import { formatearCop } from '../herramientas/formatear-cop';
import type { ResultadoHerramienta } from '../herramientas/herramientas.tipos';
import type { LecturasAsistenteService } from '../herramientas/lecturas-asistente.service';
import { contar, textoVisible } from '../tarjetas';
import {
  type AvisoContrato,
  type BorradorContrato,
  type FaltanteContrato,
  FALTANTES_CONTRATO,
  type OpcionUnidad,
} from './borradores.tipos';
import { buscarUnidades } from './buscar-unidad';
import {
  type Conversacion,
  dichoPorLaPersona,
  soloLoDicho,
} from './conversacion';
import { montosEscritos } from './montos-escritos';

export const MAXIMO_OPCIONES = 8;
const MAXIMO_MESES = 600;
const MAXIMO_DIRECCION = 100;

type UnidadLeida = Awaited<
  ReturnType<LecturasAsistenteService['unidadesParaContrato']>
>[number];

export interface DependenciasContrato {
  lecturas: Pick<LecturasAsistenteService, 'unidadesParaContrato'>;
  tope: Pick<TopeCanonService, 'obtenerTopeUnidad'>;
  /** Solo su cálculo del primer cobro: no se crea nada. */
  contratos: Pick<ContratoService, 'vistaPreviaPrimerCobro'>;
}

const aDia = (fecha: Date) => fecha.toISOString().slice(0, 10);

/** Lo que escribió el modelo, como texto; vacío, null u otro tipo es "no lo dijo". */
export function parametro(
  parametros: Record<string, unknown>,
  nombre: string,
): string | null {
  const valor = parametros[nombre];
  const texto = typeof valor === 'number' ? String(valor) : valor;
  return typeof texto === 'string' && texto.trim() ? texto.trim() : null;
}

function entero(valor: string | null): number | null {
  return valor !== null && /^\d{1,9}$/.test(valor) ? Number(valor) : null;
}

/** Un día real entre 2000 y 2100, o null. */
function dia(valor: string | null): Date | null {
  if (valor === null || !/^20\d{2}-\d{2}-\d{2}$/.test(valor)) return null;
  const fecha = new Date(`${valor}T00:00:00Z`);
  return !Number.isNaN(fecha.getTime()) && aDia(fecha) === valor ? fecha : null;
}

/** El canon que escribió el modelo, solo si la persona lo escribió con el mismo valor. En centavos. */
function canonDicho(
  valor: string | null,
  dichos: readonly string[],
): number | null {
  if (valor === null || !/^[\d.,$\s]+$/.test(valor)) return null;
  const pesos = Number(valor.replace(/\D/g, ''));
  return dichos.some((texto) => montosEscritos(texto).has(pesos))
    ? pesos * 100
    : null;
}

const FIN_CONTRADICTORIO: AvisoContrato = {
  codigo: 'FECHAS_CONTRADICTORIAS',
  mensaje:
    'La duración y la fecha de fin no coinciden: dejé la fecha de fin que dijiste.',
};
const FIN_ANTES_DEL_INICIO: AvisoContrato = {
  codigo: 'FECHAS_CONTRADICTORIAS',
  mensaje: 'La fecha de fin debe ser posterior a la de inicio: no la usé.',
};

/** Fin inclusivo, como en la app: un año desde el 1 de enero termina el 31 de diciembre. */
const finPorMeses = (inicio: Date, meses: number) =>
  sumarDiasUTC(sumarMesesUTC(inicio, meses), -1);

function resolverFechas(
  inicio: Date | null,
  finDicho: Date | null,
  mesesDichos: number | null,
  avisos: AvisoContrato[],
): { fin: Date | null; meses: number | null } {
  let fin = finDicho;
  if (inicio && fin) {
    const invalido = camposInvalidosDeContrato({
      fecha_inicio: inicio,
      fecha_fin: fin,
    }).includes('fecha_fin');
    if (invalido) {
      avisos.push(FIN_ANTES_DEL_INICIO);
      fin = null;
    }
  }
  if (!inicio) return { fin, meses: fin ? null : mesesDichos };
  const calculado =
    mesesDichos === null ? null : finPorMeses(inicio, mesesDichos);
  if (!fin) return { fin: calculado, meses: calculado ? mesesDichos : null };
  if (calculado && aDia(calculado) !== aDia(fin)) {
    avisos.push(FIN_CONTRADICTORIO);
  }
  const meses = mesesDeTermino(inicio, fin);
  return {
    fin,
    meses: aDia(finPorMeses(inicio, meses)) === aDia(fin) ? meses : null,
  };
}

/** El primer día sin contrato después del que choca, saltando los que siguen pegados. */
function primerDiaLibre(
  desde: Date,
  contratos: readonly ContratoQueOcupa[],
): Date {
  let libre = desde;
  for (;;) {
    const otro = choqueEnUnidad({ inicio: libre, fin: libre }, contratos);
    if (!otro) return libre;
    libre = sumarDiasUTC(finEfectivoContrato(otro), 1);
  }
}

function avisoDeOcupacion(
  contratos: readonly ContratoQueOcupa[],
  inicio: Date | null,
  fin: Date | null,
): AvisoContrato | null {
  // Primero el ACTIVO: es el que explica por qué está ocupada.
  const ordenados = [...contratos].sort(
    (a, b) => Number(b.estado === 'ACTIVO') - Number(a.estado === 'ACTIVO'),
  );
  const activo = ordenados.find((c) => c.estado === 'ACTIVO');
  // Sin fecha de inicio no se sabe si choca, pero sí que hoy está ocupada.
  const rango = inicio
    ? { inicio, fin: fin ?? inicio }
    : activo && { inicio: activo.fecha_inicio, fin: activo.fecha_inicio };
  const choque = rango && choqueEnUnidad(rango, ordenados);
  if (!choque) return null;
  const libre = primerDiaLibre(
    sumarDiasUTC(finEfectivoContrato(choque), 1),
    contratos,
  );
  const desde = `Quedaría libre desde el ${fechaLarga(libre)}.`;
  return choque.estado === 'ACTIVO'
    ? {
        codigo: 'UNIDAD_OCUPADA',
        mensaje: `La unidad tiene un contrato activo hasta el ${fechaLarga(finEfectivoContrato(choque))}, si no se prorroga. ${desde}`,
        desde: aDia(libre),
      }
    : {
        codigo: 'FECHAS_CHOCAN',
        mensaje: `Las fechas chocan con otro contrato programado en esta unidad. ${desde}`,
        desde: aDia(libre),
      };
}

const comoOpcion = (u: UnidadLeida): OpcionUnidad => ({
  inmueble_id: u.inmueble.id,
  unidad_id: u.id,
  unidad: textoVisible(u.nombre) || 'Unidad',
  direccion: textoVisible(u.inmueble.direccion, MAXIMO_DIRECCION),
  libre: u.contratos.length === 0,
});

/**
 * Prepara un borrador de contrato. No escribe nada: lee las unidades del dueño del token, valida con las reglas de
 * `crear()` y calcula fechas, tope y primer cobro. Lo que no se puede comprobar queda en null y en `faltantes`.
 */
export async function prepararContrato(
  { lecturas, tope, contratos }: DependenciasContrato,
  arrendadorId: string,
  parametros: Record<string, unknown>,
  conversacion: Conversacion,
): Promise<ResultadoHerramienta> {
  const leer = (nombre: string) => parametro(parametros, nombre);
  const dichos = dichoPorLaPersona(conversacion);
  const avisos: AvisoContrato[] = [];

  const unidades = await lecturas.unidadesParaContrato(arrendadorId);
  const pedida = leer('unidad');
  const halladas = pedida
    ? buscarUnidades(
        pedida,
        unidades.map((u) => ({ ...u, direccion: u.inmueble.direccion })),
      )
    : [];
  const elegida = halladas.length === 1 ? halladas[0] : null;
  const opciones = elegida
    ? []
    : (halladas.length ? halladas : unidades)
        .map(comoOpcion)
        .sort((a, b) => Number(b.libre) - Number(a.libre))
        .slice(0, MAXIMO_OPCIONES);

  const inicio = dia(leer('fecha_inicio'));
  const mesesDichos = entero(leer('duracion_meses'));
  const { fin, meses } = resolverFechas(
    inicio,
    dia(leer('fecha_fin')),
    mesesDichos && mesesDichos <= MAXIMO_MESES ? mesesDichos : null,
    avisos,
  );

  const propuesto = {
    canon_centavos: canonDicho(leer('canon_pesos'), dichos),
    dia_pago: entero(leer('dia_pago')),
    // La raíz basta: "me transfiere" → "Transferencia".
    forma_pago:
      textoVisible(soloLoDicho(leer('forma_pago'), dichos, 5)) || null,
  };
  const invalidos = camposInvalidosDeContrato({
    canon_centavos: propuesto.canon_centavos ?? undefined,
    dia_pago: propuesto.dia_pago ?? undefined,
    forma_pago: propuesto.forma_pago ?? undefined,
  });
  const valido = <K extends keyof typeof propuesto>(campo: K) =>
    invalidos.includes(campo) ? null : propuesto[campo];

  const opcion = elegida && comoOpcion(elegida);
  const datos: BorradorContrato['datos'] = {
    inmueble_id: opcion?.inmueble_id ?? null,
    unidad_id: opcion?.unidad_id ?? null,
    unidad: opcion?.unidad ?? null,
    direccion: opcion?.direccion ?? null,
    plantilla:
      elegida &&
      plantillaEsperadaParaUnidad(elegida.tipo, elegida.uso_permitido),
    inquilino_nombre:
      textoVisible(soloLoDicho(leer('inquilino'), dichos)) || null,
    canon_centavos: valido('canon_centavos'),
    dia_pago: valido('dia_pago'),
    forma_pago: valido('forma_pago'),
    fecha_inicio: inicio && aDia(inicio),
    fecha_fin: fin && aDia(fin),
    duracion_meses: meses,
  };

  if (fin) {
    try {
      validarFinFuturo(fin, conversacion.hoy);
    } catch (error) {
      if (!(error instanceof BadRequestException)) throw error;
      avisos.push({
        codigo: 'FECHA_FIN_PASADA',
        mensaje: 'La fecha de fin debe ser posterior a hoy.',
      });
    }
  }
  if (elegida) {
    const ocupacion = avisoDeOcupacion(elegida.contratos, inicio, fin);
    if (ocupacion) avisos.push(ocupacion);
    const limite = await tope.obtenerTopeUnidad(arrendadorId, elegida.id);
    if (limite.motivo_sin_tope === 'SIN_AVALUO') {
      avisos.push({
        codigo: 'SIN_AVALUO',
        mensaje:
          'El inmueble no tiene guardado su avalúo: no pude comparar el canon con el tope legal.',
      });
    } else if (
      datos.canon_centavos !== null &&
      limite.tope_centavos !== null &&
      supera(datos.canon_centavos, limite)
    ) {
      avisos.push({
        codigo: 'SUPERA_TOPE',
        mensaje: `El canon supera el tope legal de ${formatearCop(limite.tope_centavos)} para esta vivienda. Si sigues, la app te pedirá confirmarlo.`,
        tope_centavos: limite.tope_centavos,
      });
    }
  }

  let primerCobro: BorradorContrato['primer_cobro'] = null;
  if (inicio && fin && datos.dia_pago && datos.canon_centavos) {
    const p = contratos.vistaPreviaPrimerCobro({
      fecha_inicio: inicio,
      fecha_fin: fin,
      dia_pago: datos.dia_pago,
      canon_centavos: datos.canon_centavos,
    });
    primerCobro = {
      periodo: aDia(p.periodo),
      fecha_limite: aDia(p.fecha_limite),
      monto_centavos: p.monto_centavos,
    };
  }

  const presente: Partial<Record<FaltanteContrato, unknown>> = {
    UNIDAD: datos.unidad_id,
    INQUILINO_NOMBRE: datos.inquilino_nombre,
    CANON: datos.canon_centavos,
    DIA_PAGO: datos.dia_pago,
    FORMA_PAGO: datos.forma_pago,
    FECHA_INICIO: datos.fecha_inicio,
    FECHA_FIN: datos.fecha_fin,
    // La cédula, el teléfono y los datos de recaudo nunca pasan por el asistente: los pide la app.
  };
  const borrador: BorradorContrato = {
    tipo: 'CONTRATO',
    datos,
    primer_cobro: primerCobro,
    faltantes: FALTANTES_CONTRATO.filter((f) => !presente[f]),
    opciones_unidad: opciones,
    avisos,
  };
  return {
    ok: true,
    borrador,
    texto_final: describir(borrador, {
      pedida: textoVisible(pedida),
      varias: halladas.length > 1,
      canonSinConfirmar: Boolean(leer('canon_pesos')) && !datos.canon_centavos,
    }),
  };
}

const NOMBRE_FALTANTE: Partial<Record<FaltanteContrato, string>> = {
  INQUILINO_NOMBRE: 'el nombre del inquilino',
  CANON: 'el canon',
  DIA_PAGO: 'el día de pago',
  FORMA_PAGO: 'la forma de pago',
  FECHA_INICIO: 'la fecha de inicio',
  FECHA_FIN: 'la duración o la fecha de fin',
};

const largo = (valor: string) => fechaLarga(new Date(valor));

/** "a, b y c". */
export function enumerar(partes: readonly string[]): string {
  return partes.length < 2
    ? partes.join('')
    : `${partes.slice(0, -1).join(', ')} y ${partes.at(-1)}`;
}

/**
 * El texto de la respuesta, sin otra llamada al modelo. Repite TODOS los datos: es lo que el modelo leerá en el
 * historial para corregir el borrador en el turno siguiente.
 */
function describir(
  b: BorradorContrato,
  extra: { pedida: string; varias: boolean; canonSinConfirmar: boolean },
): string {
  const d = b.datos;
  const lineas = [
    `Preparé el borrador del contrato${d.unidad ? ` de ${d.unidad} (${d.direccion})` : ''}${d.inquilino_nombre ? ` con ${d.inquilino_nombre}` : ''}.`,
  ];
  const hechos = [
    d.canon_centavos && `Canon: ${formatearCop(d.canon_centavos)} al mes.`,
    d.dia_pago && `Pago: el día ${d.dia_pago} de cada mes.`,
    d.forma_pago && `Forma de pago: ${d.forma_pago}.`,
    d.fecha_inicio && `Inicio: ${largo(d.fecha_inicio)}.`,
    d.fecha_fin && `Fin: ${largo(d.fecha_fin)}.`,
    d.duracion_meses &&
      `Duración: ${contar(d.duracion_meses, 'mes', 'meses')}.`,
    b.primer_cobro &&
      `Primer cobro: ${formatearCop(b.primer_cobro.monto_centavos)}, con límite el ${largo(b.primer_cobro.fecha_limite)}.`,
  ].filter(Boolean);
  if (hechos.length) lineas.push(hechos.join(' '));

  if (!d.unidad_id) {
    if (b.opciones_unidad.length === 0) {
      lineas.push('Todavía no tienes unidades registradas en la app.');
    } else {
      const motivo = extra.varias
        ? `Hay varias unidades que coinciden con «${extra.pedida}».`
        : extra.pedida
          ? `No encontré «${extra.pedida}» entre tus unidades.`
          : 'Falta la unidad.';
      const lista = b.opciones_unidad.map(
        (o) => `${o.unidad} (${o.direccion}${o.libre ? '' : ', ocupada'})`,
      );
      lineas.push(`${motivo} ¿Cuál es? ${lista.join('; ')}.`);
    }
  }
  if (extra.canonSinConfirmar) {
    lineas.push('No pude confirmar el canon: escríbelo en cifras.');
  }
  const faltan = b.faltantes.flatMap((f) => NOMBRE_FALTANTE[f] ?? []);
  if (faltan.length) lineas.push(`Falta: ${enumerar(faltan)}.`);
  lineas.push(...b.avisos.map((a) => `Ojo: ${a.mensaje}`));
  lineas.push(
    'Es solo una propuesta: revísala y confírmala en la app, que te pedirá la cédula y el teléfono del inquilino y tus datos de recaudo.',
  );
  return recortar(lineas.join('\n'));
}
