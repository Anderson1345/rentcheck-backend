import {
  EstadoActaEntrega,
  EstadoCobroArreglo,
  type EstadoContrato,
  type Momento,
  Prisma,
  RolSolicitante,
  type TipoDesacuerdo,
  type TipoDocumentoContrato,
  type TipoServicio,
  type TipoSoporte,
} from '@prisma/client';
import { PAGOS_A_TIEMPO, type Entrada } from '../historia/entrada';
import { cuotasConEstado } from '../common/acuerdo-cuenta.util';
import { tipoDeComprobante } from '../common/comprobante-tipo.util';
import { hoyEnBogota } from '../common/hoy-bogota.util';
import type { QuienMira } from '../common/quien-mira';
import { sumar } from '../common/sumar';
import { SELECT_ACUERDO } from '../acuerdo/vista-acuerdo';
import {
  fechaLarga,
  fechaLargaBogota,
  loQueCubre,
  mesYAnio,
  montoEnPesos,
} from '../recibo/formato-recibo';
import { contabanEn } from '../pagos-en-linea/de-prueba';
import { CON_PAGOS_DE_PRUEBA, PAGO_DE_PRUEBA } from '../recibo/marca-de-prueba';
import { etiquetaDocumento } from '../recibo/recibo.util';
import { NOMBRE_SERVICIO, conDe } from '../servicio/reparto/textos-reparto';
import { COBRO_QUE_MUESTRA_EL_COSTO } from '../solicitud-mantenimiento/vista-cobro';
import { seguimientosQueVe } from '../solicitud-mantenimiento/vista-arreglo';
import {
  SECCIONES_EXPEDIENTE,
  type SeccionExpediente,
  seccionDeHecho,
} from './secciones';

export interface FotoDelExpediente {
  titulo: string;
  detalle: string;
  ruta: string | null;
}

/** Algo que pasó o que se guardó. Dentro de una sección van por fecha. */
export interface Cosa {
  dia: Date;
  /** Solo si duró: así entra en un rango de meses aunque haya empezado antes. */
  hasta?: Date;
  texto: string;
  nota?: string;
  lineas?: string[];
  fotos?: FotoDelExpediente[];
}

/** Un archivo original: va en el ZIP. */
export interface ArchivoDelExpediente {
  ruta: string;
  que: string;
  dia: Date;
  /** La que se guardó al crearlo; null si es de algo que no la guarda. */
  huella: string | null;
}

export interface SeccionLeida {
  seccion: SeccionExpediente;
  /** Lo que se dice antes de la lista. */
  intro: string[];
  cosas: Cosa[];
  archivos: ArchivoDelExpediente[];
}

/** Día inicial y final, los dos incluidos. */
export interface Rango {
  desde: Date | null;
  hasta: Date | null;
}

export const QUIEN: Record<RolSolicitante, string> = {
  ARRENDADOR: 'Quien arrienda',
  INQUILINO: 'Quien vive ahí',
};
const ACTOR = { ...QUIEN, SISTEMA: 'RentCheck' };
/** Va en las secciones que nombran alguno; con ella, la portada también lo dice. */
export const HAY_DE_PRUEBA =
  'Aquí hay pagos de prueba hechos en línea: no entró plata de verdad y no demuestran que se haya pagado. Cada uno lo dice.';
export const RECONSTRUIDO =
  'Reconstruido con lo que ya estaba guardado: no se sabe quién ni a qué hora.';

type Parte = Omit<SeccionLeida, 'seccion'>;
interface Lectura {
  db: Prisma.TransactionClient;
  contratoId: string;
  rol: RolSolicitante;
  /** Los hechos de esa sección que esa parte puede ver, sin agrupar. */
  entradas: Entrada[];
}

const nada = (): Parte => ({ intro: [], cosas: [], archivos: [] });
const dia = (instante: Date) => hoyEnBogota(instante);
const huellaEnTexto = (huella: string | null) =>
  huella ? `Huella: ${huella}` : 'Se guardó antes de que hubiera huella.';

const deEntrada = (e: Entrada): Cosa => ({
  dia: e.dia,
  texto: e.texto,
  nota: e.reconstruido ? RECONSTRUIDO : e.actor ? ACTOR[e.actor] : undefined,
});

/** Agrega el archivo si existe. */
function anexar(
  archivos: ArchivoDelExpediente[],
  ruta: string | null,
  datos: { que: string; dia: Date; huella?: string | null },
): void {
  if (ruta) archivos.push({ ruta, huella: null, ...datos });
}

const DOCUMENTO: Record<TipoDocumentoContrato, string> = {
  CONTRATO_ORIGINAL: 'Contrato',
  CONTRATO_APORTADO: 'Copia del contrato firmado',
  OTROSI_INCREMENTO: 'Otrosí por el aumento',
  OTROSI_PRORROGA: 'Otrosí por la prórroga',
};
const ESTADO_CONTRATO: Record<EstadoContrato, string> = {
  PROGRAMADO: 'por empezar',
  ACTIVO: 'en curso',
  PROXIMO_A_VENCER: 'en curso',
  VENCIDO: 'terminó en su fecha',
  TERMINADO_ANTICIPADAMENTE: 'terminó antes de su fecha',
  CANCELADO: 'cancelado antes de empezar',
};

async function contrato({ db, contratoId, entradas }: Lectura): Promise<Parte> {
  const c = await db.contrato.findUniqueOrThrow({
    where: { id: contratoId },
    select: {
      estado: true,
      canon_centavos: true,
      dia_pago: true,
      deposito_centavos: true,
      fecha_inicio: true,
      fecha_fin: true,
      documentos: {
        orderBy: { version: 'asc' },
        select: {
          tipo: true,
          version: true,
          ruta: true,
          hash_sha256: true,
          generado_en: true,
        },
      },
    },
  });
  const parte = nada();
  parte.intro.push(
    `Del ${fechaLarga(c.fecha_inicio)} al ${fechaLarga(c.fecha_fin)}. Hoy está ${ESTADO_CONTRATO[c.estado]}.`,
    `Arriendo actual: ${montoEnPesos(c.canon_centavos)} al mes. Se paga el día ${c.dia_pago}.`,
  );
  if (c.deposito_centavos) {
    parte.intro.push(`Depósito: ${montoEnPesos(c.deposito_centavos)}.`);
  }
  parte.cosas.push(...entradas.map(deEntrada));
  for (const d of c.documentos) {
    const que = `${DOCUMENTO[d.tipo]}, versión ${d.version}`;
    parte.cosas.push({
      dia: dia(d.generado_en),
      texto: `Documento guardado: ${que}.`,
      nota: huellaEnTexto(d.hash_sha256),
    });
    anexar(parte.archivos, d.ruta, {
      que,
      dia: dia(d.generado_en),
      huella: d.hash_sha256,
    });
  }
  return parte;
}

async function pagos({ db, contratoId, entradas }: Lectura): Promise<Parte> {
  const parte = nada();
  parte.cosas.push(...entradas.map(deEntrada));
  const reportados = await db.pago.findMany({
    where: { contrato_id: contratoId, comprobante_ruta: { not: null } },
    select: {
      comprobante_ruta: true,
      concepto: true,
      periodo: true,
      creado_en: true,
      monto_centavos: true,
    },
  });
  for (const p of reportados) {
    anexar(parte.archivos, p.comprobante_ruta, {
      que: `Comprobante de ${montoEnPesos(p.monto_centavos)}, ${loQueCubre(p)}`,
      dia: dia(p.creado_en),
    });
  }
  const emitidos = await db.documentoEmitido.findMany({
    where: {
      contrato_id: contratoId,
      tipo: { in: ['RECIBO', 'PAZ_Y_SALVO'] },
    },
    select: {
      pago: { select: { es_de_prueba: true } },
      tipo: true,
      numero: true,
      ruta: true,
      hash_sha256: true,
      emitido_en: true,
      anulado_en: true,
    },
  });
  const dePrueba = await db.pago.findMany({
    where: { contrato_id: contratoId, es_de_prueba: true },
    select: { resuelto_en: true, anulado_en: true },
  });
  if (dePrueba.length > 0) parte.intro.push(HAY_DE_PRUEBA);
  for (const d of emitidos) {
    const marca =
      d.tipo === 'RECIBO'
        ? d.pago?.es_de_prueba
          ? ` (${PAGO_DE_PRUEBA})`
          : ''
        : contabanEn(dePrueba, d.emitido_en).length > 0
          ? ` (${CON_PAGOS_DE_PRUEBA})`
          : '';
    const que = `${d.tipo === 'RECIBO' ? 'Recibo' : 'Paz y salvo'} ${etiquetaDocumento(d.tipo, d.numero)}${marca}`;
    const anulado = d.anulado_en
      ? ` Anulado el ${fechaLargaBogota(d.anulado_en)}.`
      : '';
    parte.cosas.push({
      dia: dia(d.emitido_en),
      texto: `Documento guardado: ${que}.${anulado}`,
      nota: huellaEnTexto(d.hash_sha256),
    });
    anexar(parte.archivos, d.ruta, {
      que: `${que}${anulado && ', anulado'}`,
      dia: dia(d.emitido_en),
      huella: d.hash_sha256,
    });
  }
  return parte;
}

async function servicios({
  db,
  contratoId,
  entradas,
}: Lectura): Promise<Parte> {
  const parte = nada();
  parte.cosas.push(...entradas.map(deEntrada));
  const facturas = await db.facturaServicio.findMany({
    where: {
      OR: [
        { contrato_id: contratoId },
        {
          repartos: { some: { partes: { some: { contrato_id: contratoId } } } },
        },
      ],
    },
    select: {
      servicio: true,
      mes: true,
      foto_ruta: true,
      comprobante_ruta: true,
      creado_en: true,
      pago_anotado_en: true,
      anulada_en: true,
      reclamos: {
        where: { contrato_id: contratoId },
        select: { foto_ruta: true, creado_en: true },
      },
    },
  });
  for (const f of facturas) {
    const deCual = `${conDe(deUnMes(f.servicio, f.mes))}${f.anulada_en ? ', anulado' : ''}`;
    anexar(parte.archivos, f.foto_ruta, {
      que: `Recibo ${deCual}`,
      dia: dia(f.creado_en),
    });
    anexar(parte.archivos, f.comprobante_ruta, {
      que: `Comprobante del pago ${deCual}`,
      dia: dia(f.pago_anotado_en ?? f.creado_en),
    });
    for (const r of f.reclamos) {
      anexar(parte.archivos, r.foto_ruta, {
        que: `Foto del reclamo por el recibo ${deCual}`,
        dia: dia(r.creado_en),
      });
    }
  }
  return parte;
}

const deUnMes = (servicio: TipoServicio, mes: Date) =>
  `${NOMBRE_SERVICIO[servicio]} de ${mesYAnio(mes)}`;

/** Cada arreglo en un bloque, con todo lo que pasó en orden. Nunca dice quién lo hizo ni su teléfono: es de un tercero. */
async function arreglos({
  db,
  contratoId,
  rol,
  entradas,
}: Lectura): Promise<Parte> {
  const parte = nada();
  const porArreglo = new Map<string, Entrada[]>();
  for (const e of entradas) {
    if (!e.solicitud_id) {
      parte.cosas.push(deEntrada(e));
      continue;
    }
    porArreglo.set(e.solicitud_id, [
      ...(porArreglo.get(e.solicitud_id) ?? []),
      e,
    ]);
  }
  const solicitudes = await db.solicitudMantenimiento.findMany({
    where: {
      OR: [{ contrato_id: contratoId }, { id: { in: [...porArreglo.keys()] } }],
    },
    select: {
      id: true,
      titulo: true,
      descripcion: true,
      adjunto_ruta: true,
      creado_en: true,
      pedida_el: true,
      costo_centavos: true,
      cobros: {
        orderBy: { creado_en: 'asc' },
        select: {
          sentido: true,
          estado: true,
          motivo: true,
          creado_en: true,
          propuesto_por: true,
        },
      },
      seguimientos: {
        where: seguimientosQueVe(rol),
        orderBy: { creado_en: 'asc' },
        select: {
          autor: true,
          tipo: true,
          texto: true,
          archivo_ruta: true,
          creado_en: true,
        },
      },
    },
  });
  for (const s of solicitudes) {
    const empezo = s.pedida_el ?? dia(s.creado_en);
    const lineas: { cuando: Date; texto: string }[] = [];
    const fotos: FotoDelExpediente[] = [];
    const nombre = s.titulo ?? 'Arreglo';
    const guardar = (ruta: string | null, que: string, cuando: Date) => {
      anexar(parte.archivos, ruta, {
        que: `${que} de «${nombre}»`,
        dia: dia(cuando),
      });
      if (tipoDeComprobante(ruta) === 'IMAGEN') {
        fotos.push({ titulo: que, detalle: fechaLargaBogota(cuando), ruta });
      }
    };
    guardar(s.adjunto_ruta, 'Foto o video al pedirlo', s.creado_en);
    for (const e of porArreglo.get(s.id) ?? []) {
      // El seguimiento va con lo que dice.
      if (e.tipo === 'ARREGLO_SEGUIMIENTO') continue;
      lineas.push({
        cuando: new Date(e.orden),
        texto: `${fechaLarga(e.dia)}: ${e.texto}${e.reconstruido ? ` ${RECONSTRUIDO}` : ''}`,
      });
    }
    for (const g of s.seguimientos) {
      const que = {
        NOTA: 'Nota',
        FOTO: 'Foto',
        FACTURA: 'Factura',
      }[g.tipo];
      const deQuien = `${que} de ${QUIEN[g.autor].toLowerCase()}`;
      lineas.push({
        cuando: g.creado_en,
        texto: `${fechaLargaBogota(g.creado_en)}: ${deQuien}${g.texto ? `: «${g.texto}»` : '.'}`,
      });
      guardar(g.archivo_ruta, deQuien, g.creado_en);
    }
    for (const c of s.cobros) {
      if (!c.motivo) continue;
      lineas.push({
        cuando: c.creado_en,
        texto: `${fechaLargaBogota(c.creado_en)}: ${QUIEN[c.propuesto_por]} explicó la propuesta: «${c.motivo}»`,
      });
    }
    lineas.sort((a, b) => a.cuando.getTime() - b.cuando.getTime());
    const veElCosto =
      rol === RolSolicitante.ARRENDADOR ||
      s.cobros.some(
        (c) =>
          c.sentido === COBRO_QUE_MUESTRA_EL_COSTO.sentido &&
          c.estado !== EstadoCobroArreglo.RETIRADO,
      );
    const ultima = lineas.at(-1);
    parte.cosas.push({
      dia: empezo,
      hasta: ultima && dia(ultima.cuando),
      texto: `${nombre}: ${s.descripcion}`,
      nota:
        veElCosto && s.costo_centavos !== null
          ? `Costó ${montoEnPesos(s.costo_centavos)}.`
          : undefined,
      lineas: lineas.map((l) => l.texto),
      fotos,
    });
  }
  return parte;
}

const MOMENTO: Record<Momento, string> = {
  ENTREGA: 'Entrega',
  DEVOLUCION: 'Devolución',
};

async function entrega({ db, contratoId }: Lectura): Promise<Parte> {
  const parte = nada();
  const actas = await db.actaEntrega.findMany({
    where: {
      contrato_id: contratoId,
      estado: { not: EstadoActaEntrega.EN_ARMADO },
    },
    select: {
      momento: true,
      version: true,
      estado: true,
      juegos_de_llaves: true,
      lectura_agua: true,
      lectura_luz: true,
      lectura_gas: true,
      observacion: true,
      huella: true,
      creada_en: true,
      enviada_en: true,
      respondida_en: true,
      _count: { select: { fotos: true } },
      notas: { where: { foto_id: null }, select: { texto: true } },
    },
  });
  for (const a of actas) {
    const respuesta = a.respondida_en
      ? `La aceptó quien vive ahí el ${fechaLargaBogota(a.respondida_en)}, ${a.estado === EstadoActaEntrega.ACEPTADA_CON_NOTAS ? 'con notas' : 'sin comentarios'}.`
      : 'Nadie la respondió. No responder no es aceptar.';
    const dato = (que: string, valor: string | number | null) =>
      valor === null ? [] : [`${que}: ${valor}`];
    parte.cosas.push({
      dia: dia(a.enviada_en ?? a.creada_en),
      texto: `${MOMENTO[a.momento]}, versión ${a.version}, enviada con ${a._count.fotos} ${a._count.fotos === 1 ? 'foto' : 'fotos'}. ${respuesta}`,
      nota: huellaEnTexto(a.huella),
      lineas: [
        ...dato('Juegos de llaves', a.juegos_de_llaves),
        ...dato('Lectura del agua', a.lectura_agua),
        ...dato('Lectura de la luz', a.lectura_luz),
        ...dato('Lectura del gas', a.lectura_gas),
        ...dato('Observación de quien arrienda', a.observacion),
        ...a.notas.map((n) => `Nota de quien vive ahí: «${n.texto}»`),
      ],
    });
  }
  const fotos = await db.fotoInventario.findMany({
    where: { contrato_id: contratoId },
    orderBy: [{ creado_en: 'asc' }, { zona: 'asc' }, { id: 'asc' }],
    select: {
      momento: true,
      zona: true,
      foto_ruta: true,
      creado_en: true,
      subida_por: true,
      notas: { orderBy: { creada_en: 'asc' }, select: { texto: true } },
    },
  });
  // Las de un mismo día van juntas: así un rango de meses las separa bien.
  const porDia = new Map<string, Cosa & { fotos: FotoDelExpediente[] }>();
  for (const f of fotos) {
    const cuando = dia(f.creado_en);
    const clave = `${f.momento} ${cuando.toISOString()}`;
    const cosa = porDia.get(clave) ?? {
      dia: cuando,
      texto: `Fotos de la ${MOMENTO[f.momento].toLowerCase()}`,
      fotos: [],
    };
    porDia.set(clave, cosa);
    cosa.fotos.push({
      titulo: f.zona,
      detalle: [
        `${QUIEN[f.subida_por]}, ${fechaLarga(cuando)}`,
        ...f.notas.map((n) => `Nota de quien vive ahí: «${n.texto}»`),
      ].join('\n'),
      ruta: f.foto_ruta,
    });
    anexar(parte.archivos, f.foto_ruta, {
      que: `Foto de la ${MOMENTO[f.momento].toLowerCase()}: ${f.zona}`,
      dia: cuando,
    });
  }
  parte.cosas.push(...porDia.values());
  return parte;
}

const SOBRE_QUE: Record<TipoDesacuerdo, string> = {
  NO_LO_RECIBI:
    'Quien vive ahí reportó un pago y quien arrienda dice que no lo recibió',
  NO_LO_ENTREGUE:
    'Quien arrienda anotó un pago y quien vive ahí dice que no fue así',
  NO_DEBIO_ANULARSE:
    'Quien arrienda anuló un pago y quien vive ahí no está de acuerdo',
  SALDO_NO_ES_ASI: 'Quien vive ahí no está de acuerdo con el saldo de antes',
};

/** Las dos versiones tal como se escribieron. No dice quién tiene la razón, ni siquiera al cerrarse. */
async function desacuerdos({ db, contratoId }: Lectura): Promise<Parte> {
  const parte = nada();
  const leidos = await db.desacuerdo.findMany({
    where: { contrato_id: contratoId },
    select: {
      tipo: true,
      abierto_en: true,
      resuelto_en: true,
      pago: {
        select: {
          monto_centavos: true,
          periodo: true,
          concepto: true,
          es_de_prueba: true,
        },
      },
      versiones: {
        orderBy: { creado_en: 'asc' },
        select: {
          autor: true,
          texto: true,
          foto_ruta: true,
          creado_en: true,
        },
      },
    },
  });
  for (const d of leidos) {
    const fotos: FotoDelExpediente[] = [];
    for (const v of d.versiones) {
      const cuando = dia(v.creado_en);
      const que = `Foto de la versión de ${QUIEN[v.autor].toLowerCase()}`;
      anexar(parte.archivos, v.foto_ruta, { que, dia: cuando });
      if (tipoDeComprobante(v.foto_ruta) === 'IMAGEN') {
        fotos.push({
          titulo: que,
          detalle: fechaLarga(cuando),
          ruta: v.foto_ruta,
        });
      }
    }
    parte.cosas.push({
      dia: dia(d.abierto_en),
      hasta: dia(
        d.resuelto_en ?? d.versiones.at(-1)?.creado_en ?? d.abierto_en,
      ),
      texto: `${SOBRE_QUE[d.tipo]}${d.pago ? `: ${montoEnPesos(d.pago.monto_centavos)}, ${loQueCubre(d.pago)}${d.pago.es_de_prueba ? ', un pago de prueba en el que no entró plata' : ''}` : ''}.`,
      nota: d.resuelto_en
        ? `Se cerró el ${fechaLargaBogota(d.resuelto_en)}.`
        : 'Sigue abierto.',
      lineas: d.versiones.map(
        (v) =>
          `${QUIEN[v.autor]}, ${fechaLargaBogota(v.creado_en)}: ${v.texto ? `«${v.texto}»` : 'no escribió nada.'}`,
      ),
      fotos,
    });
  }
  return parte;
}

async function acuerdos({ db, contratoId, entradas }: Lectura): Promise<Parte> {
  const parte = nada();
  parte.cosas.push(...entradas.map(deEntrada));
  const aceptados = await db.acuerdoPago.findMany({
    where: { contrato_id: contratoId, aceptado_en: { not: null } },
    select: {
      ...SELECT_ACUERDO,
      documento: {
        select: {
          numero: true,
          ruta: true,
          hash_sha256: true,
          emitido_en: true,
        },
      },
    },
  });
  const dePrueba = await db.pago.findMany({
    where: {
      contrato_id: contratoId,
      es_de_prueba: true,
      estado: 'APROBADO',
      cuota_id: { not: null },
    },
    select: { cuota_id: true, monto_centavos: true },
  });
  if (dePrueba.length > 0) parte.intro.push(HAY_DE_PRUEBA);
  const sinPlata = (cuotaId: string) => {
    const suyos = dePrueba.filter((p) => p.cuota_id === cuotaId);
    return suyos.length > 0
      ? ` De eso, ${montoEnPesos(sumar(suyos.map((p) => p.monto_centavos)))} es de prueba: no entró plata.`
      : '';
  };
  for (const a of aceptados) {
    const { documento } = a;
    const que = documento
      ? `Acuerdo de pago ${etiquetaDocumento('ACUERDO_PAGO', documento.numero)}`
      : 'Acuerdo de pago';
    parte.cosas.push({
      dia: dia(a.aceptado_en!),
      texto: documento ? `Documento guardado: ${que}.` : `${que}.`,
      nota: documento ? huellaEnTexto(documento.hash_sha256) : undefined,
      lineas: [
        ...a.cubiertos.map(
          (c) =>
            `Cubre ${loQueCubre({ concepto: c.concepto, periodo: c.periodo ?? a.aceptado_en! }).toLowerCase()}: ${montoEnPesos(c.valor_centavos)}`,
        ),
        ...cuotasConEstado(a.cuotas, hoyEnBogota()).map(
          (c) =>
            `Cuota ${c.numero}, para el ${fechaLarga(c.vence)}: ${montoEnPesos(c.valor_centavos)}. Pagado: ${montoEnPesos(c.pagado_centavos)}.${sinPlata(c.id)}`,
        ),
      ],
    });
    if (documento) {
      anexar(parte.archivos, documento.ruta, {
        que,
        dia: dia(documento.emitido_en),
        huella: documento.hash_sha256,
      });
    }
  }
  return parte;
}

export const TIPO_SOPORTE: Record<TipoSoporte, string> = {
  RESPUESTA_EMPRESA: 'Respuesta de una empresa',
  COMUNICACION: 'Comunicación',
  OTRO: 'Otro documento',
};

/** Un archivo retirado ya no lo recibe la otra parte; que existió y por qué se retiró, sí se ve. */
async function soportes({ db, contratoId, rol }: Lectura): Promise<Parte> {
  const parte = nada();
  const guardados = await db.soporteContrato.findMany({
    where: { contrato_id: contratoId },
    select: {
      tipo: true,
      titulo: true,
      fecha_documento: true,
      subido_por: true,
      ruta: true,
      huella: true,
      creado_en: true,
      retirado_en: true,
      motivo_retiro: true,
    },
  });
  for (const s of guardados) {
    parte.cosas.push({
      dia: s.fecha_documento,
      texto: `${TIPO_SOPORTE[s.tipo]}: ${s.titulo}.${s.retirado_en ? ` Retirado el ${fechaLargaBogota(s.retirado_en)}: «${s.motivo_retiro}»` : ''}`,
      nota: `Lo guardó ${QUIEN[s.subido_por].toLowerCase()} el ${fechaLargaBogota(s.creado_en)}. ${huellaEnTexto(s.huella)}`,
    });
    if (!s.retirado_en || s.subido_por === rol) {
      anexar(parte.archivos, s.ruta, {
        que: `${TIPO_SOPORTE[s.tipo]}: ${s.titulo}${s.retirado_en ? ', retirado' : ''}`,
        dia: s.fecha_documento,
        huella: s.huella,
      });
    }
  }
  return parte;
}

const LEER: Record<SeccionExpediente, (lectura: Lectura) => Promise<Parte>> = {
  CONTRATO: contrato,
  PAGOS: pagos,
  AVISOS_COBRO: ({ entradas }) =>
    Promise.resolve({ ...nada(), cosas: entradas.map(deEntrada) }),
  SERVICIOS: servicios,
  ARREGLOS: arreglos,
  ENTREGA: entrega,
  DESACUERDOS: desacuerdos,
  ACUERDOS: acuerdos,
  SOPORTES: soportes,
};

/**
 * Lo que cada parte ya puede ver en la app, por secciones (BK2 G6). `entradas` llega sin agrupar y ya sin lo que solo es
 * de la otra parte. Lo que se lee de las tablas repite aquí las reglas de cada pantalla.
 */
export async function leerExpediente(
  db: Prisma.TransactionClient,
  contratoId: string,
  { rol }: QuienMira,
  entradas: Entrada[],
  secciones: readonly SeccionExpediente[],
  { desde, hasta }: Rango,
): Promise<SeccionLeida[]> {
  const enElRango = (c: { dia: Date; hasta?: Date }) =>
    (!hasta || c.dia <= hasta) && (!desde || (c.hasta ?? c.dia) >= desde);
  const leidas: SeccionLeida[] = [];
  for (const seccion of SECCIONES_EXPEDIENTE) {
    if (!secciones.includes(seccion)) continue;
    const parte = await LEER[seccion]({
      db,
      contratoId,
      rol,
      // Llegan de lo más nuevo a lo más viejo: al revés, lo de un mismo día queda en el orden en que pasó.
      entradas: entradas
        .filter(
          (e) =>
            e.tipo !== PAGOS_A_TIEMPO && seccionDeHecho(e.tipo) === seccion,
        )
        .reverse(),
    });
    const porDia = (a: { dia: Date }, b: { dia: Date }) =>
      a.dia.getTime() - b.dia.getTime();
    leidas.push({
      seccion,
      intro: parte.intro,
      cosas: parte.cosas.filter(enElRango).sort(porDia),
      archivos: parte.archivos.filter(enElRango).sort(porDia),
    });
  }
  return leidas;
}
