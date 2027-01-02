import {
  ConceptoPago,
  EstadoContrato,
  EstadoPago,
  Prisma,
  RolSolicitante,
} from '@prisma/client';
import { lugarPublico } from '../anuncio/texto-con-datos';
import {
  periodosDeContrato,
  resumirDeuda,
  SELECT_PARA_CUENTA,
} from '../common/deuda-contrato.util';
import {
  faltaFueraDelAcuerdo,
  type PeriodoEstadoCuenta,
} from '../common/estado-cuenta.util';
import { sumarDiasUTC, sumarMesesUTC } from '../common/fechas-contrato.util';
import { hoyEnBogota } from '../common/hoy-bogota.util';
import { puntualidad } from '../common/puntualidad.util';
import { fechaFinParaEstadoCuenta } from '../common/terminacion.util';
import {
  contabanEn,
  mesesDePrueba,
  SELECT_PAGOS_DE_PRUEBA,
} from '../pagos-en-linea/de-prueba';
import type { OpinionDelArriendoDto } from '../opinion/dto';
import { respuestasDe } from '../opinion/opinion.service';
import { seVe } from '../opinion/reglas-opinion';
import {
  type ArriendoQueSeVeDto,
  type HistorialQueSeVeDto,
  type MesesPagadosDto,
  type ArriendoDeMiHistorialDto,
  SIN_DATOS,
} from './dto';

const MESES_MINIMOS = 3;

// Aquí no se lee ninguna dirección, nombre ni desacuerdo: lo que no se lee no se puede escapar.
const SELECT = {
  ...SELECT_PARA_CUENTA,
  id: true,
  pagos: {
    select: {
      ...SELECT_PARA_CUENTA.pagos.select,
      ...SELECT_PAGOS_DE_PRUEBA.select,
      es_de_prueba: true,
      fecha_reportada: true,
      creado_en: true,
    },
  },
  unidad: {
    select: {
      tipo: true,
      inmueble: { select: { ciudad: true, localidad: true, barrio: true } },
    },
  },
  opiniones: { where: { autor: RolSolicitante.ARRENDADOR } },
} as const satisfies Prisma.ContratoSelect;
type Fila = Prisma.ContratoGetPayload<{ select: typeof SELECT }>;

/** Los arriendos de la persona que ya empezaron y que unió a su cuenta. */
export const suyos = (inquilinoId: string) =>
  ({
    inquilino_id: inquilinoId,
    vinculado_en: { not: null },
    estado: { notIn: [EstadoContrato.CANCELADO, EstadoContrato.PROGRAMADO] },
  }) satisfies Prisma.ContratoWhereInput;

/** Meses completos entre dos días, sin el primero incompleto: a diferencia de `mesesDeTermino`, aquí puede ser 0. */
function mesesCompletos(desde: Date, hasta: Date): number {
  const fin = sumarDiasUTC(hasta, 1);
  let meses = 0;
  while (sumarMesesUTC(desde, meses + 1) <= fin) meses += 1;
  return meses;
}

/** Lo cubre un acuerdo sin cuotas vencidas: ya no cuenta como tarde ni como deuda, aunque una cuota ya lo haya pagado. */
const enAcuerdoAlDia = (periodo: PeriodoEstadoCuenta): boolean =>
  periodo.acuerdo !== undefined &&
  !periodo.acuerdo.con_cuota_vencida &&
  faltaFueraDelAcuerdo(periodo) === 0;

/**
 * Con `puntualidad`, la misma del panel. Los que tienen un pago por revisar no cuentan todavía, como allá. Un mes que se pagó
 * con algo de prueba no dice si la persona paga a tiempo: va aparte y no suma en lo demás (BK4 J6).
 */
export function contarMeses(
  contrato: Pick<Fila, keyof typeof SELECT_PARA_CUENTA>,
  hoy: Date,
): MesesPagadosDto {
  const dePrueba = mesesDePrueba(
    contabanEn(
      contrato.pagos.filter((p) => p.es_de_prueba),
      new Date(),
    ),
  );
  // Lo que todavía se debe se sigue debiendo, y lo que no ha vencido tampoco cuenta en lo demás.
  const esDePrueba = (periodo: PeriodoEstadoCuenta) =>
    periodo.estado === 'PAGADO' &&
    periodo.fecha_limite < hoy &&
    dePrueba.has(periodo.periodo.toISOString().slice(0, 7));
  const todos = periodosDeContrato(contrato, hoy);
  const periodos = todos.filter((periodo) => !esDePrueba(periodo));
  const { a_tiempo, total } = puntualidad(
    periodos.filter((periodo) => !enAcuerdoAlDia(periodo)),
    contrato.pagos.filter(
      (pago) =>
        pago.estado === EstadoPago.APROBADO &&
        pago.concepto === ConceptoPago.CANON,
    ),
    hoy,
  );
  const debe = resumirDeuda(periodos).cantidad;
  return {
    a_tiempo,
    tarde: total - a_tiempo - debe,
    debe,
    en_acuerdo: periodos.filter(enAcuerdoAlDia).length,
    de_prueba: todos.filter(esDePrueba).length,
  };
}

function armar(
  fila: Fila,
  conOpinion: boolean,
  ahora: Date,
): ArriendoDeMiHistorialDto {
  const hoy = hoyEnBogota(ahora);
  const fin = fechaFinParaEstadoCuenta(fila);
  const meses = mesesCompletos(fila.fecha_inicio, fin < hoy ? fin : hoy);
  const cuenta = contarMeses(fila, hoy);
  const contados =
    cuenta.a_tiempo + cuenta.tarde + cuenta.debe + cuenta.en_acuerdo;
  const hayDatos = meses >= MESES_MINIMOS && contados >= MESES_MINIMOS;
  const { tipo, inmueble } = fila.unidad;
  const opinion = fila.opiniones.at(0);
  return {
    contrato_id: fila.id,
    tipo,
    ciudad: lugarPublico(inmueble.ciudad) ?? 'Colombia',
    localidad: lugarPublico(inmueble.localidad),
    barrio: lugarPublico(inmueble.barrio),
    meses,
    pagos: hayDatos ? cuenta : null,
    aviso: hayDatos ? null : SIN_DATOS,
    opinion:
      conOpinion && seVe(opinion, ahora)
        ? respuestasDe<OpinionDelArriendoDto>(opinion)
        : null,
  };
}

/** El historial completo de la persona, que es suyo (R24). */
export async function leerHistorial(
  db: Pick<Prisma.TransactionClient, 'contrato'>,
  inquilinoId: string,
  ahora: Date,
  escogidos?: { contratos: string[]; con_opinion: string[] },
): Promise<ArriendoDeMiHistorialDto[]> {
  const filas = await db.contrato.findMany({
    where: {
      ...suyos(inquilinoId),
      ...(escogidos && { id: { in: escogidos.contratos } }),
    },
    orderBy: [{ fecha_inicio: 'desc' }, { id: 'asc' }],
    select: SELECT,
  });
  return filas.map((fila) =>
    armar(fila, escogidos?.con_opinion.includes(fila.id) ?? true, ahora),
  );
}

export interface Permiso {
  inquilino_id: string;
  contratos: string[];
  con_opinion: string[];
  /** El último instante en que se ve. */
  hasta: Date;
}

/** ÚNICA función de lo que ve quien lo recibe: la vista previa y la conversación muestran esto mismo. */
export async function loQueSeVe(
  db: Pick<Prisma.TransactionClient, 'contrato'>,
  { inquilino_id, hasta, ...escogidos }: Permiso,
  ahora: Date,
): Promise<HistorialQueSeVeDto> {
  const arriendos = await leerHistorial(db, inquilino_id, ahora, escogidos);
  return {
    hasta: hoyEnBogota(hasta).toISOString().slice(0, 10),
    arriendos: arriendos.map(
      ({
        tipo,
        ciudad,
        localidad,
        barrio,
        meses,
        pagos,
        aviso,
        opinion,
      }): ArriendoQueSeVeDto => ({
        tipo,
        ciudad,
        localidad,
        barrio,
        meses,
        pagos,
        aviso,
        opinion,
      }),
    ),
  };
}
