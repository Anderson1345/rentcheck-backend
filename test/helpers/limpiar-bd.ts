import { Prisma, PrismaClient } from '@prisma/client';

/**
 * Borra el registro de hechos y las aceptaciones de la política. La base lo rechaza salvo con esta variable, LOCAL a la transacción: solo la usan
 * las pruebas y `scripts/sembrar-datos-prueba.js`, nunca `src/` (hay una prueba que lo comprueba).
 */
export async function limpiarHechos(
  tx: Prisma.TransactionClient,
): Promise<void> {
  await tx.$queryRaw`SELECT set_config('rentcheck.permitir_limpiar_hechos', 'si', true)`;
  await tx.hecho.deleteMany();
  await tx.aceptacionPolitica.deleteMany();
}

export async function limpiarBd(prisma: PrismaClient): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await limpiarHechos(tx);
    await tx.claveIdempotencia.deleteMany();
    await tx.intentoCodigo.deleteMany();
    await tx.codigoCorreo.deleteMany();
    await tx.envioPush.deleteMany();
    await tx.dispositivoPush.deleteMany();
    await tx.preferenciaAviso.deleteMany();
    await tx.alerta.deleteMany();
    await tx.accesoAyudante.deleteMany();
    await tx.gasto.deleteMany();
    await tx.opinion.deleteMany();
    await tx.historialCompartido.deleteMany();
    await tx.eventoPagoEnLinea.deleteMany();
    await tx.intentoPagoEnLinea.deleteMany();
    await tx.bloqueo.deleteMany();
    await tx.reporteAnuncio.deleteMany();
    await tx.visita.deleteMany();
    await tx.mensajeConversacion.deleteMany();
    await tx.conversacion.deleteMany();
    await tx.coincidenciaBusqueda.deleteMany();
    await tx.busquedaGuardada.deleteMany();
    await tx.anuncioGuardado.deleteMany();
    await tx.anuncio.deleteMany();
    await tx.codigoAcceso.deleteMany();
    await tx.notaEntrega.deleteMany();
    await tx.fotoDeActa.deleteMany();
    await tx.fotoInventario.deleteMany();
    await tx.actaEntrega.deleteMany();
    await tx.soporteContrato.deleteMany();
    await tx.fotoPropia.deleteMany();
    await tx.danoPropio.deleteMany();
    await tx.pagoPropio.deleteMany();
    await tx.invitacionArriendo.deleteMany();
    await tx.arriendoPropio.deleteMany();
    await tx.fotoUnidad.deleteMany();
    await tx.anulacionPazYSalvo.deleteMany();
    await tx.documentoEmitido.deleteMany();
    await tx.versionDesacuerdo.deleteMany();
    await tx.desacuerdo.deleteMany();
    await tx.enlacePrivado.deleteMany();
    await tx.reclamoParte.deleteMany();
    await tx.parteFactura.deleteMany();
    await tx.repartoFactura.deleteMany();
    await tx.participanteReparto.deleteMany();
    await tx.reglaReparto.deleteMany();
    await tx.facturaServicio.deleteMany();
    await tx.servicioUnidad.deleteMany();
    await tx.pago.deleteMany();
    await tx.cuotaAcuerdo.deleteMany();
    await tx.cubiertoPorAcuerdo.deleteMany();
    await tx.acuerdoPago.updateMany({ data: { anterior_id: null } });
    await tx.acuerdoPago.deleteMany();
    await tx.descuentoCanon.deleteMany();
    await tx.cobroArreglo.deleteMany();
    await tx.avisoNoRenovacion.deleteMany();
    await tx.documentoContrato.deleteMany();
    await tx.incrementoIPC.deleteMany();
    await tx.seguimientoArreglo.deleteMany();
    await tx.solicitudMantenimiento.deleteMany();
    await tx.documentoInmueble.deleteMany();
    await tx.prorroga.deleteMany();
    await tx.contrato.deleteMany();
    await tx.unidad.deleteMany();
    await tx.inquilino.deleteMany();
    await tx.inmueble.deleteMany();
    await tx.configuracionIpc.deleteMany();
    await tx.arrendador.deleteMany();
  });
}
