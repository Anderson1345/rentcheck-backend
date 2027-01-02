import { type Prisma } from '@prisma/client';
import { descuentosPorVenir } from '../../common/descuento-canon.util';
import { sumarMesesUTC } from '../../common/fechas-contrato.util';
import {
  periodosDelContrato,
  SELECT_PARA_ESTADO_CUENTA,
} from '../../common/recalcular-estado-pago';
import { sumar } from '../../common/sumar';
import { filaEnMes, SERVICIOS } from '../../servicio/al-dia.util';
import { mesesDelContrato } from '../../servicio/mes-del-contrato';
import { estadoDeParte } from '../../servicio/reparto/parte.util';
import { mesesDePrueba, pagosDePruebaDe } from '../../pagos-en-linea/de-prueba';
import {
  gruposDelPazYSalvo,
  type GruposDelServidor,
  type MesDeServicio,
} from './grupos.util';

export interface LoDeServicios {
  /** Partes de recibos compartidos que falta dar o confirmar, en la última versión de cada reparto. */
  partes: { cantidad: number; total_centavos: number };
  reclamosAbiertos: number;
  grupos: GruposDelServidor;
}

/** Con `cliente` = la transacción que tiene bloqueado el contrato, es lo que vale al emitir. */
export async function leerCompleto(
  cliente: Prisma.TransactionClient,
  contratoId: string,
  hoy: Date,
): Promise<LoDeServicios> {
  const contrato = await cliente.contrato.findUniqueOrThrow({
    where: { id: contratoId },
    select: {
      ...SELECT_PARA_ESTADO_CUENTA,
      _count: {
        select: { cobros_arreglo: { where: { estado: 'PROPUESTO' } } },
      },
      unidad: { select: { servicios: true } },
      facturas_servicio: {
        where: { anulada_en: null },
        select: {
          servicio: true,
          mes: true,
          pagada_en: true,
          comprobante_ruta: true,
        },
      },
    },
  });
  const compartidas = await cliente.facturaServicio.findMany({
    where: {
      anulada_en: null,
      contrato_id: null,
      repartos: { some: { partes: { some: { contrato_id: contratoId } } } },
    },
    select: {
      servicio: true,
      mes: true,
      pagada_en: true,
      comprobante_ruta: true,
      repartos: {
        orderBy: { version: 'desc' },
        take: 1,
        select: { partes: { where: { contrato_id: contratoId } } },
      },
      reclamos: {
        where: { contrato_id: contratoId, resuelto_en: null },
        select: { id: true },
      },
    },
  });

  const conComprobante = (f: {
    pagada_en: Date | null;
    comprobante_ruta: string | null;
  }) => f.pagada_en !== null && f.comprobante_ruta !== null;
  const servicios: MesDeServicio[] = contrato.facturas_servicio.map((f) => ({
    servicio: f.servicio,
    mes: f.mes,
    con_respaldo: conComprobante(f),
  }));
  const partes = { cantidad: 0, total_centavos: 0 };
  let reclamosAbiertos = 0;
  for (const f of compartidas) {
    reclamosAbiertos += f.reclamos.length;
    // Sin parte en la última versión: el reparto cambió y ya no le toca.
    for (const parte of f.repartos[0]?.partes ?? []) {
      const recibida = estadoDeParte(parte, false) === 'RECIBIDA';
      if (!recibida) {
        partes.cantidad += 1;
        partes.total_centavos += Math.max(
          0,
          parte.valor_centavos - parte.entregado_centavos,
        );
      }
      servicios.push({
        servicio: f.servicio,
        mes: f.mes,
        con_respaldo: recibida && conComprobante(f),
      });
    }
  }

  const dePrueba = await pagosDePruebaDe(cliente, contratoId, new Date());
  const periodos = periodosDelContrato(contrato, hoy);
  const hay = new Set(
    servicios.map((s) => `${s.servicio}|${s.mes.toISOString()}`),
  );
  // Los meses que lleva el arriendo, como en el tablero: los períodos del canon van por su fecha de pago y pueden ser otros.
  const { primero, ultimo } = mesesDelContrato(contrato);
  for (let mes = primero; mes <= ultimo; mes = sumarMesesUTC(mes, 1)) {
    for (const servicio of SERVICIOS) {
      const modo = filaEnMes(contrato.unidad.servicios, servicio, mes)?.modo;
      const leToca = modo === 'QUIEN_VIVE_AHI' || modo === 'SE_REPARTE';
      if (leToca && !hay.has(`${servicio}|${mes.toISOString()}`)) {
        // Nadie subió el recibo: no se afirma que deba ni que esté pago.
        servicios.push({ servicio, mes, con_respaldo: false });
      }
    }
  }
  return {
    partes,
    reclamosAbiertos,
    grupos: gruposDelPazYSalvo({
      mesesPagados: periodos
        .filter((p) => p.estado === 'PAGADO')
        .map((p) => p.periodo),
      mesesDePrueba: mesesDePrueba(dePrueba),
      servicios,
      arreglos: {
        sin_responder: contrato._count.cobros_arreglo,
        por_descontar_centavos: sumar(
          descuentosPorVenir(periodos, contrato.descuentos_canon).map(
            (d) => d.valor_centavos,
          ),
        ),
      },
    }),
  };
}
