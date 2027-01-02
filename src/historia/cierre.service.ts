import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { Prisma, RolSolicitante } from '@prisma/client';
import { createHash } from 'node:crypto';
import { hoyEnBogota, inicioDelDiaBogota } from '../common/hoy-bogota.util';
import { bloquearContrato } from '../contrato/reglas-contrato';
import {
  type ClienteDeTransaccion,
  quienEs,
  registrarHecho,
} from '../hecho/registrar-hecho';
import { mesesDePrueba, pagosDePruebaDe } from '../pagos-en-linea/de-prueba';
import { PrismaService } from '../prisma/prisma.service';
import { AlDiaService } from '../servicio/al-dia.service';
import { mesDeTexto, primerDiaDe } from '../servicio/al-dia.util';
import type { Quien } from '../servicio/factura-servicio.service';
import { loNuevoDelMes, soloLoQueHay } from './cierre-de-bk2';
import {
  ArregloDelCierreDto,
  CierreMesDto,
  ConformeDto,
  DesacuerdoDelCierreDto,
  PagoDelCierreDto,
} from './dto/historia.dto';

const dia = (fecha: Date) => fecha.toISOString().slice(0, 10);

/**
 * El resumen de un mes que ya terminó (BK1 F11). No guarda nada ni bloquea nada: lo que cada parte acepta queda como
 * hecho, con la huella de lo que vio. Si algo cambia después, la huella ya no coincide y el cierre lo dice.
 */
@Injectable()
export class CierreService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly alDia: AlDiaService,
  ) {}

  /** Con `tx` lee todo por esa conexión y las facturas salen sin enlaces; la huella es la misma, porque no los cuenta. */
  async ver(
    quien: Quien,
    contratoId: string,
    textoMes: string,
    tx?: ClienteDeTransaccion,
  ): Promise<CierreMesDto> {
    const db = tx ?? this.prisma;
    const mes = this.mesTerminado(textoMes);
    // También comprueba que el contrato sea suyo y que el mes sea de ese contrato.
    const { arriendo, servicios } = await this.alDia.delMes(
      quien,
      contratoId,
      textoMes,
      tx,
    );
    const resumen = {
      contrato_id: contratoId,
      mes: textoMes,
      arriendo,
      pagos: await this.pagos(db, contratoId, mes),
      servicios,
      arreglos: await this.arreglos(db, contratoId, mes),
      desacuerdos: await this.desacuerdos(db, contratoId, mes),
    };
    const nuevo = await loNuevoDelMes(db, contratoId, mes);
    const dePrueba = await pagosDePruebaDe(db, contratoId, new Date());
    const deEsteMes = new Set(
      [...nuevo.cobros, ...nuevo.cuotas].flatMap((x) =>
        'cobro_id' in x ? x.cobro_id : x.cuota_id,
      ),
    );
    const huella = huellaDe({ ...resumen, ...soloLoQueHay(nuevo) });
    const conformes = await this.conformes(db, contratoId, textoMes, huella);
    const cambio = Object.values(conformes).some((c) => c.estado === 'CAMBIO');
    return {
      ...resumen,
      ...nuevo,
      huella,
      conformes,
      aviso: cambio ? 'Cambió después de que lo aceptaron.' : null,
      // Por fuera de la huella: los pagos ya la cambian, y un mes de antes conserva la suya.
      con_pagos_de_prueba:
        mesesDePrueba(dePrueba).has(textoMes) ||
        dePrueba.some(
          (p) =>
            deEsteMes.has(p.cobro_arreglo_id ?? '') ||
            deEsteMes.has(p.cuota_id ?? ''),
        ),
    };
  }

  /** Repetirlo con lo mismo no agrega nada. */
  async aceptar(
    quien: Quien,
    contratoId: string,
    textoMes: string,
    huella: string,
  ): Promise<CierreMesDto> {
    await this.prisma.$transaction(
      async (tx) => {
        await bloquearContrato(tx, contratoId);
        const actual = await this.ver(quien, contratoId, textoMes, tx);
        if (actual.huella !== huella) {
          throw new ConflictException({
            codigo: 'CIERRE_CAMBIO',
            mensaje: 'El resumen cambió desde que lo viste. Revísalo otra vez.',
          });
        }
        const mio =
          quien.rol === RolSolicitante.ARRENDADOR
            ? actual.conformes.arrendador
            : actual.conformes.inquilino;
        if (mio.estado === 'VIGENTE') return;
        await registrarHecho(tx, {
          tipo: 'CIERRE_ACEPTADO',
          contrato_id: contratoId,
          quien: quienEs(quien.rol, quien.id),
          antes: null,
          despues: { mes: textoMes, huella },
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
    return this.ver(quien, contratoId, textoMes);
  }

  private mesTerminado(texto: string): Date {
    const mes = mesDeTexto(texto);
    if (!mes) {
      throw new BadRequestException({
        codigo: 'VALIDACION',
        mensaje: 'Los datos enviados no son válidos.',
        detalles: ['Escribe el mes como AAAA-MM.'],
      });
    }
    if (mes >= primerDiaDe(hoyEnBogota())) {
      throw new BadRequestException({
        codigo: 'MES_SIN_TERMINAR',
        mensaje: 'El resumen sale cuando termina el mes.',
      });
    }
    return mes;
  }

  private async pagos(
    db: Prisma.TransactionClient,
    contratoId: string,
    mes: Date,
  ): Promise<PagoDelCierreDto[]> {
    const pagos = await db.pago.findMany({
      where: { contrato_id: contratoId, periodo: mes, concepto: 'CANON' },
      orderBy: [{ creado_en: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        monto_centavos: true,
        fecha_reportada: true,
        estado: true,
        medio: true,
        registrado_por: true,
        comprobante_ruta: true,
        documento_emitido: { select: { numero: true, anulado_en: true } },
      },
    });
    return pagos.map(
      ({ fecha_reportada, comprobante_ruta, documento_emitido, ...pago }) => ({
        ...pago,
        fecha: dia(fecha_reportada),
        con_comprobante: comprobante_ruta !== null,
        recibo:
          documento_emitido && !documento_emitido.anulado_en
            ? documento_emitido.numero
            : null,
      }),
    );
  }

  /** Cómo estaban al terminar el mes: que uno se arregle después no cambia lo que ese mes fue. */
  private async arreglos(
    db: Prisma.TransactionClient,
    contratoId: string,
    mes: Date,
  ): Promise<ArregloDelCierreDto[]> {
    const siguiente = inicioDelDiaBogota(
      new Date(Date.UTC(mes.getUTCFullYear(), mes.getUTCMonth() + 1, 1)),
    );
    const contrato = await db.contrato.findUniqueOrThrow({
      where: { id: contratoId },
      select: { unidad_id: true, inquilino_id: true },
    });
    const solicitudes = await db.solicitudMantenimiento.findMany({
      where: {
        ...contrato,
        creado_en: { gte: inicioDelDiaBogota(mes), lt: siguiente },
      },
      orderBy: [{ creado_en: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        urgencia: true,
        creado_en: true,
        estado: true,
        hechos: {
          where: {
            tipo: { in: ['ARREGLO_CAMBIO_ESTADO', 'ARREGLO_REABIERTO'] },
          },
          orderBy: { secuencia: 'asc' },
          select: { ocurrido_en: true, antes: true },
        },
      },
    });
    return solicitudes.map(({ hechos, creado_en, estado, ...arreglo }) => {
      // Como estaba antes del primer cambio que ya no fue de ese mes.
      const despues = hechos.find((h) => h.ocurrido_en >= siguiente)?.antes as
        { estado?: typeof estado } | null | undefined;
      return {
        ...arreglo,
        pedido: dia(hoyEnBogota(creado_en)),
        estado: despues?.estado ?? estado,
      };
    });
  }

  private async desacuerdos(
    db: Prisma.TransactionClient,
    contratoId: string,
    mes: Date,
  ): Promise<DesacuerdoDelCierreDto[]> {
    const dePagos = await db.desacuerdo.findMany({
      where: {
        contrato_id: contratoId,
        pago: { periodo: mes, concepto: 'CANON' },
      },
      orderBy: [{ abierto_en: 'asc' }, { id: 'asc' }],
      select: { id: true, tipo: true, pago_id: true, resuelto_en: true },
    });
    const dePartes = await db.reclamoParte.findMany({
      where: {
        contrato_id: contratoId,
        factura: { mes, anulada_en: null },
      },
      orderBy: [{ creado_en: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        resuelto_en: true,
        factura: { select: { servicio: true } },
      },
    });
    return [
      ...dePagos.map(({ resuelto_en, ...desacuerdo }) => ({
        ...desacuerdo,
        servicio: null,
        abierto: resuelto_en === null,
      })),
      ...dePartes.map(({ id, resuelto_en, factura }) => ({
        id,
        tipo: 'PARTE_DE_SERVICIO' as const,
        pago_id: null,
        servicio: factura.servicio,
        abierto: resuelto_en === null,
      })),
    ];
  }

  private async conformes(
    db: Prisma.TransactionClient,
    contratoId: string,
    mes: string,
    huella: string,
  ) {
    const hechos = await db.hecho.findMany({
      where: {
        contrato_id: contratoId,
        tipo: 'CIERRE_ACEPTADO',
        despues: { path: ['mes'], equals: mes },
      },
      orderBy: { secuencia: 'desc' },
      select: { actor: true, ocurrido_en: true, despues: true },
    });
    const de = (rol: RolSolicitante): ConformeDto => {
      const ultimo = hechos.find((h) => h.actor === rol);
      if (!ultimo) return { estado: 'SIN_RESPONDER', aceptado_en: null };
      const vista = (ultimo.despues as { huella?: string } | null)?.huella;
      return {
        estado: vista === huella ? 'VIGENTE' : 'CAMBIO',
        aceptado_en: ultimo.ocurrido_en,
      };
    };
    return {
      arrendador: de(RolSolicitante.ARRENDADOR),
      inquilino: de(RolSolicitante.INQUILINO),
    };
  }
}

/** Lo que se agregó a las facturas en BK2 y no cambia nada del mes: con ello, lo ya aceptado parecería otro. */
const AGREGADO_DESPUES = new Set([
  'inmueble_id',
  'pago_confirmado',
  'foto_tipo',
  'comprobante_tipo',
]);

/** Sin las direcciones firmadas de los archivos, que cambian cada vez. */
export function huellaDe(resumen: object): string {
  return createHash('sha256')
    .update(
      JSON.stringify(resumen, (clave, valor: unknown) =>
        clave.endsWith('_url') || AGREGADO_DESPUES.has(clave)
          ? undefined
          : valor,
      ),
    )
    .digest('hex');
}
