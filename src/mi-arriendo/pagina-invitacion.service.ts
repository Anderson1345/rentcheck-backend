import { Injectable } from '@nestjs/common';
import { Prisma, TipoAlerta } from '@prisma/client';
import { createHash } from 'node:crypto';
import { crearAlerta } from '../alerta/crear-alerta';
import { huellaDeCodigo } from '../enlace/codigo-enlace';
import { primerNombre } from '../enlace/enlace-html';
import { PrismaService } from '../prisma/prisma.service';
import { bloquearArriendoPropio } from './bloquear-arriendo-propio';
import type { DatosDeInvitacion } from './invitacion-html';

const ORDEN = [
  { mes: 'desc' },
  { fecha: 'desc' },
  { creado_en: 'desc' },
  { id: 'asc' },
] satisfies Prisma.PagoPropioOrderByWithRelationInput[];

/** Con qué se nombra un pago en el formulario: depende del código, así que no sirve en ninguna otra parte. */
const casillaDe = (codigo: string, pagoId: string) =>
  createHash('sha256').update(`${codigo}:${pagoId}`).digest('hex').slice(0, 16);

/**
 * La invitación abierta desde el navegador, sin sesión (BK2 G7). Leer no escribe NADA: WhatsApp abre los enlaces solo para
 * armar la vista previa.
 */
@Injectable()
export class PaginaInvitacionService {
  constructor(private readonly prisma: PrismaService) {}

  /** null, sin distinguir la causa, si el código no existe, venció, se anuló o ya la tomaron. */
  async leer(codigo: string): Promise<DatosDeInvitacion | null> {
    const invitacion = await this.buscar(this.prisma, codigo);
    if (!invitacion) return null;
    const { arriendo, con_fotos, con_danos, respondida_en } = invitacion;
    // Después de responder se muestra lo que se vio, aunque se anoten más pagos.
    const pagos = respondida_en
      ? arriendo.pagos.filter((p) => invitacion.pagos_vistos.includes(p.id))
      : arriendo.pagos;
    return {
      codigo,
      inquilino: primerNombre(arriendo.inquilino.nombre) ?? 'quien vive ahí',
      lugar: arriendo.lugar,
      respondida_en,
      fotos: con_fotos ? arriendo._count.fotos : null,
      danos: con_danos ? arriendo._count.danos : null,
      pagos: pagos.map(({ id, ...p }) => ({
        ...p,
        casilla: casillaDe(codigo, id),
        marcado: invitacion.pagos_marcados.includes(id),
      })),
    };
  }

  /** Una sola vez: la segunda no cambia nada y muestra la primera. false si el enlace ya no sirve. */
  async responder(
    codigo: string,
    { vistas, marcadas }: { vistas: string[]; marcadas: string[] },
  ): Promise<boolean> {
    const antes = await this.buscar(this.prisma, codigo);
    if (!antes) return false;
    return this.prisma.$transaction(
      async (tx) => {
        await bloquearArriendoPropio(tx, antes.arriendo.id);
        const invitacion = await this.buscar(tx, codigo);
        if (!invitacion) return false;
        if (invitacion.respondida_en) return true;
        const { id, arriendo } = invitacion;
        // Uno que se anotó mientras tenía la página abierta no lo vio: no queda como «sin marcar».
        const vistos = arriendo.pagos
          .map((p) => p.id)
          .filter((pagoId) => vistas.includes(casillaDe(codigo, pagoId)));
        await tx.invitacionArriendo.updateMany({
          where: { id, estado: 'ABIERTA', respondida_en: null },
          data: {
            respondida_en: new Date(),
            pagos_vistos: vistos,
            pagos_marcados: vistos.filter((pagoId) =>
              marcadas.includes(casillaDe(codigo, pagoId)),
            ),
          },
        });
        await crearAlerta(tx, {
          inquilino_id: arriendo.inquilino_id,
          tipo: TipoAlerta.INVITACION_ARRIENDO_MARCADA,
          mensaje: `Se respondió desde el enlace sobre los pagos de «${arriendo.lugar}». No se sabe quién lo abrió.`,
        });
        return true;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  private async buscar(db: Prisma.TransactionClient, codigo: string) {
    const huella = huellaDeCodigo(codigo);
    if (huella === null) return null;
    return db.invitacionArriendo.findFirst({
      where: {
        codigo_hash: huella,
        estado: 'ABIERTA',
        vence_en: { gt: new Date() },
        arriendo: { estado: 'ACTIVO' },
      },
      select: {
        id: true,
        con_fotos: true,
        con_danos: true,
        respondida_en: true,
        pagos_vistos: true,
        pagos_marcados: true,
        arriendo: {
          select: {
            id: true,
            inquilino_id: true,
            lugar: true,
            inquilino: { select: { nombre: true } },
            pagos: {
              where: { anulado_en: null },
              orderBy: ORDEN,
              select: {
                id: true,
                mes: true,
                valor_centavos: true,
                fecha: true,
                medio: true,
              },
            },
            _count: {
              select: { fotos: { where: { dano_id: null } }, danos: true },
            },
          },
        },
      },
    });
  }
}
