import { EstadoParte, Prisma, RolSolicitante } from '@prisma/client';
import { resumirPendientes } from '../common/pendientes.util';
import { porResponder } from '../common/por-responder';
import { esDelUltimoReparto } from '../servicio/reparto/parte.util';
import { textoDelMes } from '../servicio/al-dia.util';
import type {
  AcuerdosDelPanelDto,
  CobrosDelPanelDto,
  CuotasDelPanelDto,
  DesacuerdosDelPanelDto,
  PartesDelPanelDto,
  ReclamosDelPanelDto,
  ServiciosDelPanelDto,
} from './dto/pendientes-panel.dto';

const CONTRATO = {
  select: {
    id: true,
    unidad: {
      select: { nombre: true, inmueble: { select: { direccion: true } } },
    },
  },
} as const satisfies Prisma.ContratoDefaultArgs;

const FACTURA = { id: true, servicio: true, mes: true } as const;

const dondeQueda = (c: Prisma.ContratoGetPayload<typeof CONTRATO>) => ({
  contrato_id: c.id,
  unidad: c.unidad.nombre,
  inmueble: c.unidad.inmueble.direccion,
});
const deQueRecibo = (
  f: Prisma.FacturaServicioGetPayload<{
    select: typeof FACTURA;
  }>,
) => ({
  factura_id: f.id,
  servicio: f.servicio,
  mes: textoDelMes(f.mes),
});

export interface PendientesPorResponder {
  desacuerdos_abiertos: DesacuerdosDelPanelDto;
  partes_por_confirmar: PartesDelPanelDto;
  reclamos_de_partes: ReclamosDelPanelDto;
  servicios_por_confirmar: ServiciosDelPanelDto;
  cobros_por_responder: CobrosDelPanelDto;
  acuerdos_por_responder: AcuerdosDelPanelDto;
  cuotas_vencidas: CuotasDelPanelDto;
}

/** Lo que espera respuesta de quien arrienda (BK1-C). Una lectura por bloque, sin importar cuántos contratos tenga. */
export async function pendientesPorResponder(
  cliente: Prisma.TransactionClient,
  arrendadorId: string,
  hoy: Date,
): Promise<PendientesPorResponder> {
  const contrato = { arrendador_id: arrendadorId };
  const [desacuerdos, partes, reclamos, servicios] = await Promise.all([
    cliente.desacuerdo.findMany({
      where: { contrato, resuelto_en: null },
      select: {
        id: true,
        pago_id: true,
        tipo: true,
        abierto_en: true,
        contrato: CONTRATO,
      },
      orderBy: [{ abierto_en: 'asc' }, { id: 'asc' }],
    }),
    cliente.parteFactura.findMany({
      where: {
        contrato,
        estado: EstadoParte.DICE_QUE_DIO,
        reparto: { factura: { anulada_en: null } },
      },
      select: {
        id: true,
        dicho_centavos: true,
        dicha_en: true,
        contrato: CONTRATO,
        reparto: {
          select: {
            version: true,
            factura: {
              select: { ...FACTURA, repartos: { select: { version: true } } },
            },
          },
        },
      },
      orderBy: [{ dicha_en: 'asc' }, { id: 'asc' }],
    }),
    cliente.reclamoParte.findMany({
      where: { contrato, resuelto_en: null, factura: { anulada_en: null } },
      select: {
        id: true,
        parte_id: true,
        motivo: true,
        creado_en: true,
        contrato: CONTRATO,
        factura: { select: FACTURA },
      },
      orderBy: [{ creado_en: 'asc' }, { id: 'asc' }],
    }),
    // Lo mismo que el tablero del mes dice «por confirmar» (`estadoDeFactura`).
    cliente.facturaServicio.findMany({
      where: {
        contrato,
        anulada_en: null,
        pagada_en: { not: null },
        comprobante_ruta: null,
        pago_confirmado_en: null,
      },
      select: {
        ...FACTURA,
        valor_centavos: true,
        pagada_en: true,
        contrato: CONTRATO,
      },
      orderBy: [{ pago_anotado_en: 'asc' }, { id: 'asc' }],
    }),
  ]);

  const { cobros, acuerdos, cuotas } = await porResponder(
    cliente,
    RolSolicitante.ARRENDADOR,
    contrato,
    hoy,
  );
  const donde = new Map(
    (
      await cliente.contrato.findMany({
        where: {
          id: {
            in: [...cobros, ...acuerdos, ...cuotas].map((x) => x.contrato_id),
          },
        },
        ...CONTRATO,
      })
    ).map((c) => [c.id, dondeQueda(c)]),
  );
  const conLugar = <T extends { contrato_id: string }>(x: T) => ({
    ...x,
    ...donde.get(x.contrato_id)!,
  });

  return {
    cobros_por_responder: resumirPendientes(cobros, conLugar),
    acuerdos_por_responder: resumirPendientes(acuerdos, conLugar),
    cuotas_vencidas: resumirPendientes(cuotas, conLugar),
    desacuerdos_abiertos: resumirPendientes(desacuerdos, (d) => ({
      desacuerdo_id: d.id,
      ...dondeQueda(d.contrato),
      pago_id: d.pago_id,
      tipo: d.tipo,
      abierto_en: d.abierto_en,
    })),
    partes_por_confirmar: resumirPendientes(
      partes.filter(esDelUltimoReparto),
      (p) => ({
        parte_id: p.id,
        ...deQueRecibo(p.reparto.factura),
        ...dondeQueda(p.contrato!),
        dicho_centavos: p.dicho_centavos,
        dicha_en: p.dicha_en,
      }),
    ),
    reclamos_de_partes: resumirPendientes(reclamos, (r) => ({
      reclamo_id: r.id,
      parte_id: r.parte_id,
      ...deQueRecibo(r.factura),
      ...dondeQueda(r.contrato),
      motivo: r.motivo,
      creado_en: r.creado_en,
    })),
    servicios_por_confirmar: resumirPendientes(servicios, (f) => ({
      ...deQueRecibo(f),
      ...dondeQueda(f.contrato!),
      valor_centavos: f.valor_centavos,
      pagada_en: f.pagada_en!,
    })),
  };
}
