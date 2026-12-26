import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  ConfiguracionIpc,
  EstadoContrato,
  Prisma,
  TipoPlantillaContrato,
} from '@prisma/client';
import { calcularCanonNuevo } from '../common/canon-incremento.util';
import { MAX_CENTAVOS_INT } from '../common/dinero.constants';
import { sumarDiasUTC } from '../common/fechas-contrato.util';
import {
  anioIpcParaIncremento,
  incrementoDisponibleDesde,
} from '../common/incremento-disponible.util';
import { fechaFinTrasProrroga, mesesParaProrrogar } from './aplicar-prorroga';

// Reglas de incremento (Ley 820, art. 20) y de prórroga (Ley 820, art. 6), UNA sola vez: las usan tanto
// el POST (que luego escribe en su transacción) como la vista previa (que no escribe nada) para que no
// puedan diferir. Cada función lanza los mismos errores, con los mismos códigos y en el mismo orden que
// tenía `ContratoService` cuando las reglas vivían dentro de sus transacciones.

// ---------------------------------------------------------------------------------------------
// Incremento
// ---------------------------------------------------------------------------------------------

/** Lo que `evaluarIncremento` lee del contrato (el último incremento, para los 12 meses). */
export const SELECT_CONTRATO_PARA_INCREMENTO = {
  id: true,
  estado: true,
  tipo_plantilla: true,
  canon_centavos: true,
  fecha_inicio: true,
  ultimo_aumento_previo: true,
  incrementos_ipc: {
    select: { fecha_aplicacion: true },
    orderBy: { fecha_aplicacion: 'desc' },
    take: 1,
  },
} as const satisfies Prisma.ContratoSelect;

export type ContratoParaIncremento = Prisma.ContratoGetPayload<{
  select: typeof SELECT_CONTRATO_PARA_INCREMENTO;
}>;

export interface EvaluacionIncremento {
  canon_actual_centavos: number;
  canon_nuevo_centavos: number;
  /** Porcentaje que se aplicaría: el pedido o, sin pedido, el IPC del año anterior. */
  porcentaje: number;
  /** Día en que rige: hoy en Bogotá (el incremento es inmediato). */
  fecha_efectiva: Date;
  /** Año y fila del IPC de referencia (el POST los guarda en el historial). */
  anio_ipc: number;
  ipc: ConfiguracionIpc;
}

/**
 * Valida un incremento y calcula cómo quedaría, sin escribir nada. Orden de las reglas: contrato
 * ACTIVO (409 CONTRATO_NO_ACTIVO), 12 meses desde el último incremento o el inicio (409
 * INCREMENTO_ANTES_DE_12_MESES), IPC del año anterior configurado (409 IPC_NO_CONFIGURADO) y, en
 * vivienda, porcentaje no mayor que el IPC (400 PORCENTAJE_SUPERIOR_AL_IPC). `leerIpc` lee la fila
 * del IPC de un año (en el POST, con la transacción abierta; en la vista previa, sin ella).
 */
export async function evaluarIncremento(
  contrato: ContratoParaIncremento,
  hoy: Date,
  porcentajeSolicitado: number | undefined,
  leerIpc: (anio: number) => Promise<ConfiguracionIpc | null>,
): Promise<EvaluacionIncremento> {
  if (contrato.estado !== EstadoContrato.ACTIVO) {
    throw new ConflictException({
      codigo: 'CONTRATO_NO_ACTIVO',
      mensaje: 'El contrato no está activo.',
    });
  }

  const puedeDesde = incrementoDisponibleDesde(
    contrato.fecha_inicio,
    contrato.incrementos_ipc[0]?.fecha_aplicacion ??
      contrato.ultimo_aumento_previo,
  );
  if (hoy.getTime() < puedeDesde.getTime()) {
    throw new ConflictException({
      codigo: 'INCREMENTO_ANTES_DE_12_MESES',
      mensaje:
        'Solo se puede aplicar un incremento cuando pasaron 12 meses desde el último incremento o desde el inicio del contrato.',
      detalles: {
        puede_aplicarse_desde: puedeDesde.toISOString().slice(0, 10),
      },
    });
  }

  const anioIpc = anioIpcParaIncremento(hoy);
  const ipc = await leerIpc(anioIpc);
  if (!ipc) {
    throw new ConflictException({
      codigo: 'IPC_NO_CONFIGURADO',
      mensaje: `No hay un IPC configurado para el año ${anioIpc}.`,
      detalles: { anio: anioIpc },
    });
  }

  const ipcPorcentaje = ipc.porcentaje.toNumber();
  const porcentaje = porcentajeSolicitado ?? ipcPorcentaje;
  if (
    contrato.tipo_plantilla === TipoPlantillaContrato.VIVIENDA_URBANA_LEY_820 &&
    porcentaje > ipcPorcentaje
  ) {
    throw new BadRequestException({
      codigo: 'PORCENTAJE_SUPERIOR_AL_IPC',
      mensaje:
        'En vivienda urbana el incremento no puede superar el IPC del año calendario anterior (Ley 820 de 2003, art. 20).',
      detalles: { ipc_referencia_porcentaje: ipcPorcentaje },
    });
  }

  const canonNuevo = calcularCanonNuevo(contrato.canon_centavos, porcentaje);
  if (canonNuevo > MAX_CENTAVOS_INT) {
    throw new BadRequestException({
      codigo: 'CANON_SUPERA_MAXIMO',
      mensaje:
        'Con ese aumento el arriendo pasa de $21.474.836, que es el máximo.',
      detalles: { maximo_centavos: MAX_CENTAVOS_INT },
    });
  }

  return {
    canon_actual_centavos: contrato.canon_centavos,
    canon_nuevo_centavos: canonNuevo,
    porcentaje,
    fecha_efectiva: hoy,
    anio_ipc: anioIpc,
    ipc,
  };
}

// ---------------------------------------------------------------------------------------------
// Prórroga
// ---------------------------------------------------------------------------------------------

/** Lo que `evaluarProrroga` lee del contrato (la primera prórroga, para el término inicial). */
export const SELECT_CONTRATO_PARA_PRORROGA = {
  id: true,
  estado: true,
  fecha_inicio: true,
  fecha_fin: true,
  termino_meses: true,
  prorrogas: {
    select: { fecha_fin_anterior: true },
    orderBy: [{ fecha_aplicacion: 'asc' }, { creado_en: 'asc' }],
    take: 1,
  },
} as const satisfies Prisma.ContratoSelect;

export type ContratoParaProrroga = Prisma.ContratoGetPayload<{
  select: typeof SELECT_CONTRATO_PARA_PRORROGA;
}>;

export interface EvaluacionProrroga {
  fecha_fin_actual: Date;
  fecha_fin_nueva: Date;
  meses: number;
}

/**
 * Valida una prórroga manual y calcula cómo quedaría, sin escribir nada. Orden de las reglas:
 * contrato ACTIVO (409 CONTRATO_NO_ACTIVO) y dentro de los 90 días previos al vencimiento, con la
 * fecha de fin incluida (409 PRORROGA_FUERA_DE_VENTANA). Sin `mesesSolicitados`, el término inicial
 * del contrato (el de antes de cualquier prórroga).
 */
export function evaluarProrroga(
  contrato: ContratoParaProrroga,
  hoy: Date,
  mesesSolicitados: number | undefined,
): EvaluacionProrroga {
  if (contrato.estado !== EstadoContrato.ACTIVO) {
    throw new ConflictException({
      codigo: 'CONTRATO_NO_ACTIVO',
      mensaje: 'El contrato no está activo.',
    });
  }

  const ventanaDesde = sumarDiasUTC(contrato.fecha_fin, -90);
  if (
    hoy.getTime() < ventanaDesde.getTime() ||
    hoy.getTime() > contrato.fecha_fin.getTime()
  ) {
    throw new ConflictException({
      codigo: 'PRORROGA_FUERA_DE_VENTANA',
      mensaje:
        'La prórroga solo se puede hacer dentro de los 90 días previos al vencimiento del contrato.',
      detalles: {
        puede_prorrogarse_desde: ventanaDesde.toISOString().slice(0, 10),
        puede_prorrogarse_hasta: contrato.fecha_fin.toISOString().slice(0, 10),
      },
    });
  }

  const meses = mesesSolicitados ?? mesesParaProrrogar(contrato);

  return {
    fecha_fin_actual: contrato.fecha_fin,
    fecha_fin_nueva: fechaFinTrasProrroga(contrato.fecha_fin, meses),
    meses,
  };
}
