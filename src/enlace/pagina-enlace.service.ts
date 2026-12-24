import { Injectable, Logger } from '@nestjs/common';
import {
  EstadoPago,
  MedioHecho,
  Prisma,
  PropositoEnlace,
  RespuestaEnlace,
  RespuestaInquilinoPago,
} from '@prisma/client';
import { AlmacenamientoService } from '../almacenamiento/almacenamiento.service';
import { bloquearContrato } from '../contrato/reglas-contrato';
import {
  impedimentoParaResponder,
  responderPago,
} from '../pago/desacuerdo/responder-pago';
import { PrismaService } from '../prisma/prisma.service';
import { etiquetaDocumento } from '../recibo/recibo.util';
import { huellaDeCodigo } from './codigo-enlace';
import { DatosDePagina } from './enlace-html';

const RESPUESTA_DEL_PAGO: Record<RespuestaEnlace, RespuestaInquilinoPago> = {
  ESTA_BIEN: RespuestaInquilinoPago.CONFIRMO,
  NO_FUE_ASI: RespuestaInquilinoPago.NO_FUE_ASI,
};

const SELECT_PAGO = {
  id: true,
  contrato_id: true,
  estado: true,
  monto_centavos: true,
  periodo: true,
  concepto: true,
  fecha_reportada: true,
  medio: true,
  registrado_por: true,
  recibido_por: true,
  respuesta_inquilino: true,
  respondido_en: true,
  respondido_medio: true,
  arrendador: { select: { nombre: true } },
  contrato: { select: { inquilino_id: true, inquilino_nombre: true } },
  documento_emitido: {
    select: { tipo: true, numero: true, ruta: true, anulado_en: true },
  },
} as const satisfies Prisma.PagoSelect;

/**
 * Lo que pasa cuando alguien abre un enlace privado (BK1 F4): sin sesión, la única llave es el código. Leer no escribe
 * NADA: WhatsApp abre los enlaces solo para armar la vista previa.
 */
@Injectable()
export class PaginaEnlaceService {
  private readonly logger = new Logger(PaginaEnlaceService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly almacenamiento: AlmacenamientoService,
  ) {}

  /** null, sin distinguir la causa, si el código no existe, venció, se anuló o no es para eso. */
  private async buscar(codigo: string, propositos: PropositoEnlace[]) {
    const huella = huellaDeCodigo(codigo);
    if (huella === null) {
      return null;
    }
    const enlace = await this.prisma.enlacePrivado.findFirst({
      where: {
        codigo_hash: huella,
        anulado_en: null,
        vence_en: { gt: new Date() },
        proposito: { in: propositos },
      },
      select: { id: true, proposito: true, pago: { select: SELECT_PAGO } },
    });
    return enlace?.pago ? { ...enlace, pago: enlace.pago } : null;
  }

  async leer(codigo: string): Promise<DatosDePagina | null> {
    const enlace = await this.buscar(codigo, [
      PropositoEnlace.VER_RECIBO,
      PropositoEnlace.RESPONDER_PAGO,
    ]);
    if (!enlace) {
      return null;
    }
    const { pago } = enlace;
    const esParaResponder = enlace.proposito === PropositoEnlace.RESPONDER_PAGO;
    return {
      codigo,
      pago,
      arrendador: pago.arrendador.nombre,
      inquilino: pago.contrato.inquilino_nombre,
      con_pdf: this.reciboVigente(pago) !== null,
      admite_respuesta:
        esParaResponder &&
        impedimentoParaResponder(pago, MedioHecho.ENLACE) === null,
      respondido:
        esParaResponder && pago.respuesta_inquilino && pago.respondido_en
          ? {
              respuesta: pago.respuesta_inquilino,
              en: pago.respondido_en,
              desde_enlace: pago.respondido_medio === MedioHecho.ENLACE,
            }
          : null,
    };
  }

  private reciboVigente(
    pago: Prisma.PagoGetPayload<{ select: typeof SELECT_PAGO }>,
  ) {
    const recibo = pago.documento_emitido;
    return pago.estado === EstadoPago.APROBADO && recibo?.anulado_en === null
      ? recibo
      : null;
  }

  /** El PDF del recibo; `archivo` null si no se pudo traer. */
  async pdf(
    codigo: string,
  ): Promise<{ nombre: string; archivo: Buffer | null } | null> {
    const enlace = await this.buscar(codigo, [
      PropositoEnlace.VER_RECIBO,
      PropositoEnlace.RESPONDER_PAGO,
    ]);
    const recibo = enlace && this.reciboVigente(enlace.pago);
    if (!recibo) {
      return null;
    }
    const etiqueta = etiquetaDocumento(recibo.tipo, recibo.numero);
    try {
      return {
        nombre: `recibo-${etiqueta}.pdf`,
        archivo: await this.almacenamiento.descargarArchivo(recibo.ruta),
      };
    } catch {
      this.logger.warn(`No se pudo descargar el recibo ${etiqueta}.`);
      return { nombre: '', archivo: null };
    }
  }

  /** ¿Sirve para responder? Aunque ya se haya respondido: entonces la página muestra qué se dijo. */
  async esParaResponder(codigo: string): Promise<boolean> {
    return (
      (await this.buscar(codigo, [PropositoEnlace.RESPONDER_PAGO])) !== null
    );
  }

  /**
   * Guarda la respuesta si todavía se puede. Si otra llegó antes, si el pago cambió o si el enlace se anuló, no hace
   * nada: la página, al volver a abrirse, dice cómo quedó.
   */
  async responder(
    codigo: string,
    respuesta: RespuestaEnlace,
    texto?: string,
  ): Promise<void> {
    const enlace = await this.buscar(codigo, [PropositoEnlace.RESPONDER_PAGO]);
    if (!enlace) {
      return;
    }
    await this.prisma.$transaction(
      async (tx) => {
        await bloquearContrato(tx, enlace.pago.contrato_id);
        const pago = await tx.pago.findUniqueOrThrow({
          where: { id: enlace.pago.id },
          select: SELECT_PAGO,
        });
        if (impedimentoParaResponder(pago, MedioHecho.ENLACE)) {
          return;
        }
        const ahora = new Date();
        const { count } = await tx.enlacePrivado.updateMany({
          where: {
            id: enlace.id,
            anulado_en: null,
            respondido_en: null,
            vence_en: { gt: ahora },
          },
          data: { respondido_en: ahora, respuesta },
        });
        if (count === 0) {
          return;
        }
        await responderPago(
          tx,
          pago,
          {
            actor: 'INQUILINO',
            actor_id: pago.contrato.inquilino_id,
            medio: MedioHecho.ENLACE,
          },
          { respuesta: RESPUESTA_DEL_PAGO[respuesta], texto },
        );
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }
}
