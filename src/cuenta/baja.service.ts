import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  EstadoContrato,
  EstadoPago,
  Prisma,
  RolSolicitante,
  TipoAlerta,
} from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { alertarAlArrendadorDelContrato } from '../alerta/crear-alerta';
import { DocumentoAcuerdoService } from '../acuerdo/documento-acuerdo.service';
import { cerrarAccesosPorBaja } from '../ayudante/cerrar-accesos';
import { prefijoDeGastos } from '../gasto/ruta-gasto';
import { AlmacenamientoService } from '../almacenamiento/almacenamiento.service';
import { borrarFotoPropia } from '../common/foto-perfil';
import { DocumentoContratoService } from '../contrato/documento-contrato.service';
import { IntentosCodigoService } from '../contrato/intentos-codigo.service';
import {
  elArrendador,
  elInquilino,
  registrarHecho,
} from '../hecho/registrar-hecho';
import type { Titular } from '../legal/aceptacion-politica';
import { PrismaService } from '../prisma/prisma.service';
import { duenoDe, quitarDispositivos } from '../push/dispositivos';
import { ReciboService } from '../recibo/recibo.service';
import {
  olvidarLoPublicado,
  olvidarLoQueBuscaba,
  quedaEnElPortal,
  quitarDelPortal,
} from './baja-portal';
import { cederElPaso, cuentaOcupada } from './ceder-el-paso';
import { ContratoVigenteDto } from './dto/cuenta.dto';

/** Lo que queda en lugar del nombre: la fila se conserva porque los contratos y pagos cuelgan de ella. */
export const NOMBRE_CUENTA_CERRADA = 'Cuenta cerrada';

/** Cuántas veces se vuelve a quitar lo que alguien publique justo mientras se cierra la cuenta. */
const VUELTAS_DEL_PORTAL = 5;

const VIGENTES = [EstadoContrato.ACTIVO, EstadoContrato.PROGRAMADO];

class ContrasenaIncorrecta extends ForbiddenException {
  constructor() {
    super({
      codigo: 'CONTRASENA_INCORRECTA',
      mensaje: 'La contraseña no es correcta.',
    });
  }
}

const faltanDocumentos = () =>
  new ServiceUnavailableException({
    codigo: 'DOCUMENTOS_SIN_GENERAR',
    mensaje:
      'No pudimos terminar los recibos y documentos que faltan. Tu cuenta sigue abierta; intenta de nuevo en un rato.',
  });

/**
 * Baja de la cuenta (BK1 F5, B-46): se borra lo que es solo de la persona y se conserva lo que también es de la otra
 * parte. No se borra ninguna fila de contratos, pagos ni documentos.
 */
@Injectable()
export class BajaService {
  private readonly logger = new Logger(BajaService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly almacenamiento: AlmacenamientoService,
    private readonly intentos: IntentosCodigoService,
    private readonly documentos: DocumentoContratoService,
    private readonly recibos: ReciboService,
    private readonly acuerdos: DocumentoAcuerdoService,
  ) {}

  /** Cinco contraseñas equivocadas seguidas bloquean 15 minutos: un token robado no sirve para adivinarla. */
  cerrar(
    titular: Titular,
    contrasena: string,
  ): Promise<{ cuenta_cerrada: true }> {
    return this.intentos.ejecutar(
      `baja:${titular.id}`,
      async () => {
        await (titular.rol === RolSolicitante.ARRENDADOR
          ? this.cerrarArrendador(titular.id, contrasena)
          : this.cerrarInquilino(titular.id, contrasena));
        return { cuenta_cerrada: true as const };
      },
      (error) => error instanceof ContrasenaIncorrecta,
    );
  }

  private async exigirContrasena(contrasena: string, hash: string | null) {
    if (!hash || !(await bcrypt.compare(contrasena, hash))) {
      throw new ContrasenaIncorrecta();
    }
  }

  private async cerrarArrendador(
    id: string,
    contrasena: string,
  ): Promise<void> {
    const cuenta = await this.prisma.arrendador.findUniqueOrThrow({
      where: { id },
      select: {
        correo: true,
        contrasena_hash: true,
        foto_cedula_nit_url: true,
      },
    });
    await this.exigirContrasena(contrasena, cuenta.contrasena_hash);
    await this.exigirSinVigentes(this.prisma, id);
    // Los PDF llevan su nombre: lo que falte se hace ahora, con el nombre todavía puesto.
    await this.emitirLoQueFalta(id);

    let archivos: string[] | null = null;
    for (let i = 0; archivos === null && i < VUELTAS_DEL_PORTAL; i += 1) {
      await quitarDelPortal(this.prisma, id);
      archivos = await this.anonimizarArrendador(id, cuenta);
    }
    if (archivos === null) throw cuentaOcupada();

    await borrarFotoPropia(
      this.almacenamiento,
      cuenta.foto_cedula_nit_url,
      `arrendadores/${id}/`,
      this.logger,
      'la foto de la cédula de una cuenta cerrada',
    );
    for (const archivo of archivos) {
      await borrarFotoPropia(
        this.almacenamiento,
        archivo,
        archivo.startsWith(prefijoDeGastos(id))
          ? prefijoDeGastos(id)
          : 'inmuebles/',
        this.logger,
        'un archivo de una cuenta cerrada',
      );
    }
  }

  /**
   * Devuelve los archivos que ya no son de nadie, o null, sin cambiar nada, si alcanzó a publicarse algo: hay que quitarlo
   * primero.
   */
  private anonimizarArrendador(
    id: string,
    cuenta: { correo: string; contrasena_hash: string },
  ): Promise<string[] | null> {
    return cederElPaso(this.prisma, async (tx) => {
      // Un contrato nuevo de esta cuenta espera este bloqueo (su clave foránea lo pide).
      await tx.$queryRaw`SELECT id FROM "Arrendador" WHERE id = ${id}::uuid FOR UPDATE`;
      await this.exigirSinVigentes(tx, id);
      if (
        (await this.pagosSinRecibo(tx, id)).length > 0 ||
        (await this.acuerdosSinDocumento(tx, id)).length > 0
      ) {
        throw faltanDocumentos();
      }
      if (await quedaEnElPortal(tx, id)) return null;
      const ahora = new Date();
      const { count } = await tx.arrendador.updateMany({
        where: {
          id,
          baja_en: null,
          contrasena_hash: cuenta.contrasena_hash,
        },
        data: {
          nombre: NOMBRE_CUENTA_CERRADA,
          // La columna es única y obligatoria. No es una dirección válida: nadie puede registrarla ni recuperarla.
          correo: `cerrada-${id}`,
          telefono: '',
          cedula: null,
          llave_breb: null,
          matricula_arrendador: null,
          tipo_documento: null,
          acepta_pago_en_linea: false,
          contrasena_hash: '',
          foto_cedula_nit_url: null,
          correo_verificado_en: null,
          sesiones_desde: ahora,
          baja_en: ahora,
        },
      });
      if (count === 0) {
        throw new ContrasenaIncorrecta();
      }
      await tx.codigoCorreo.deleteMany({ where: { correo: cuenta.correo } });
      await this.olvidarAvisos(tx, { rol: RolSolicitante.ARRENDADOR, id });
      await registrarHecho(tx, {
        tipo: 'CUENTA_CERRADA',
        contrato_id: null,
        arrendador_id: id,
        unidad_id: null,
        quien: elArrendador(id),
        antes: null,
        despues: null,
      });
      // Datos de un tercero que solo veía esta cuenta.
      await tx.solicitudMantenimiento.updateMany({
        where: { arrendador_id: id },
        data: { lo_arreglo_nombre: null, lo_arreglo_telefono: null },
      });
      // Lo que propuso y nadie respondió ya no puede volverse un arriendo.
      await tx.invitacionArriendo.updateMany({
        where: { tomada_por: id, estado: 'TOMADA' },
        data: {
          estado: 'ANULADA',
          resuelta_en: ahora,
          propuesta: Prisma.DbNull,
        },
      });
      await olvidarLoPublicado(tx, id);
      await cerrarAccesosPorBaja(tx, id, ahora);
      // Lo que respondió a una opinión del lugar; la opinión es de quien vivió ahí y se queda.
      await tx.opinion.updateMany({
        where: { contrato: { arrendador_id: id } },
        data: { respuesta: null },
      });
      const gastos = await tx.gasto.findMany({
        where: { arrendador_id: id, archivo_ruta: { not: null } },
        select: { archivo_ruta: true },
      });
      await tx.gasto.deleteMany({ where: { arrendador_id: id } });
      // Las fotos de la ficha ya no le sirven a nadie; las de cada entrega son otra copia y se quedan.
      const fotos = await tx.fotoUnidad.updateManyAndReturn({
        where: {
          retirada_en: null,
          unidad: { inmueble: { arrendador_id: id } },
        },
        data: { retirada_en: ahora },
        select: { ruta: true, miniatura_ruta: true },
      });
      return [
        ...fotos.flatMap(({ ruta, miniatura_ruta }) =>
          miniatura_ruta ? [ruta, miniatura_ruta] : [ruta],
        ),
        ...gastos.map(({ archivo_ruta }) => archivo_ruta!),
      ];
    });
  }

  private async exigirSinVigentes(
    db: Pick<Prisma.TransactionClient, 'contrato'>,
    arrendadorId: string,
  ) {
    const vigentes = await db.contrato.findMany({
      where: { arrendador_id: arrendadorId, estado: { in: VIGENTES } },
      orderBy: { creado_en: 'asc' },
      select: { id: true, estado: true, unidad: { select: { nombre: true } } },
    });
    if (vigentes.length === 0) {
      return;
    }
    const contratos: ContratoVigenteDto[] = vigentes.map(
      ({ id, estado, unidad }) => ({ id, estado, unidad: unidad.nombre }),
    );
    throw new ConflictException({
      codigo: 'TIENE_CONTRATOS_VIGENTES',
      mensaje:
        'Todavía tienes arriendos en curso o por empezar. Termínalos antes de cerrar la cuenta.',
      detalles: { contratos },
    });
  }

  private pagosSinRecibo(
    db: Pick<Prisma.TransactionClient, 'pago'>,
    arrendadorId: string,
  ) {
    return db.pago.findMany({
      where: {
        arrendador_id: arrendadorId,
        estado: EstadoPago.APROBADO,
        documento_emitido: null,
      },
      orderBy: [{ periodo: 'asc' }, { creado_en: 'asc' }],
      select: { id: true },
    });
  }

  private acuerdosSinDocumento(
    db: Pick<Prisma.TransactionClient, 'acuerdoPago'>,
    arrendadorId: string,
  ) {
    return db.acuerdoPago.findMany({
      where: {
        contrato: { arrendador_id: arrendadorId },
        aceptado_en: { not: null },
        documento: null,
      },
      orderBy: { aceptado_en: 'asc' },
      select: { id: true },
    });
  }

  /** De a uno, en orden. Si alguno falla, la baja no sigue; lo ya emitido se conserva. */
  private async emitirLoQueFalta(arrendadorId: string) {
    try {
      const contratos = await this.prisma.contrato.findMany({
        where: { arrendador_id: arrendadorId },
        select: { id: true },
      });
      for (const { id } of contratos) {
        const { fallo } = await this.documentos.generarFaltantes(id);
        if (fallo) throw faltanDocumentos();
      }
      for (const { id } of await this.pagosSinRecibo(
        this.prisma,
        arrendadorId,
      )) {
        await this.recibos.emitirParaPago(id);
      }
      for (const { id } of await this.acuerdosSinDocumento(
        this.prisma,
        arrendadorId,
      )) {
        await this.acuerdos.emitir(id);
      }
    } catch {
      this.logger.error(
        `La baja de la cuenta ${arrendadorId} no siguió: faltan documentos por generar.`,
      );
      throw faltanDocumentos();
    }
  }

  /** Sus celulares y lo que quería recibir en ellos (BK1 F7). */
  private async olvidarAvisos(tx: Prisma.TransactionClient, titular: Titular) {
    await quitarDispositivos(tx, titular);
    await tx.preferenciaAviso.deleteMany({ where: duenoDe(titular) });
  }

  private async cerrarInquilino(id: string, contrasena: string) {
    const cuenta = await this.prisma.inquilino.findUniqueOrThrow({
      where: { id },
      select: { correo: true, contrasena_hash: true, foto_cedula_url: true },
    });
    await this.exigirContrasena(contrasena, cuenta.contrasena_hash);

    const archivos = await cederElPaso(this.prisma, async (tx) => {
      // Lo que esté preguntando, escribiendo o guardando termina antes; lo que llegue después ya la ve cerrada.
      await tx.$queryRaw`SELECT id FROM "Inquilino" WHERE id = ${id}::uuid FOR UPDATE`;
      await olvidarLoQueBuscaba(tx, id);
      const ahora = new Date();
      const { count } = await tx.inquilino.updateMany({
        where: {
          id,
          baja_en: null,
          contrasena_hash: cuenta.contrasena_hash,
        },
        data: {
          nombre: NOMBRE_CUENTA_CERRADA,
          correo: null,
          telefono: null,
          cedula: null,
          tipo_documento: null,
          contrasena_hash: null,
          foto_cedula_url: null,
          correo_verificado_en: null,
          sesiones_desde: ahora,
          baja_en: ahora,
        },
      });
      if (count === 0) {
        throw new ContrasenaIncorrecta();
      }
      if (cuenta.correo) {
        await tx.codigoCorreo.deleteMany({ where: { correo: cuenta.correo } });
      }
      await this.olvidarAvisos(tx, { rol: RolSolicitante.INQUILINO, id });
      // `vinculado_en` no cambia: el arrendador no puede volver a editar un contrato que ya se usó.
      const contratos = await tx.contrato.findMany({
        where: {
          inquilino_id: id,
          vinculado_en: { not: null },
          estado: { not: EstadoContrato.CANCELADO },
        },
        select: { id: true, estado: true },
      });
      for (const contrato of contratos) {
        await registrarHecho(tx, {
          tipo: 'CUENTA_CERRADA',
          contrato_id: contrato.id,
          quien: elInquilino(id),
          antes: null,
          despues: null,
        });
        if (VIGENTES.some((estado) => estado === contrato.estado)) {
          await alertarAlArrendadorDelContrato(
            tx,
            contrato.id,
            TipoAlerta.INQUILINO_CERRO_CUENTA,
            'La persona que vive en la unidad {unidad} cerró su cuenta de RentCheck. El contrato sigue igual; desde ahora los avisos no le llegan por la app.',
          );
        }
      }
      return this.olvidarMiArriendo(tx, id);
    });

    await borrarFotoPropia(
      this.almacenamiento,
      cuenta.foto_cedula_url,
      `inquilinos/${id}/`,
      this.logger,
      'la foto de la cédula de una cuenta cerrada',
    );
    for (const ruta of archivos) {
      await borrarFotoPropia(
        this.almacenamiento,
        ruta,
        `inquilinos/${id}/`,
        this.logger,
        'una foto de «Mi arriendo» de una cuenta cerrada',
      );
    }
  }

  /**
   * «Mi arriendo» es solo suyo: se borra completo (BK2 G7). Lo que pasó a un contrato se queda en el contrato. Devuelve los
   * archivos que ya no son de nadie.
   */
  private async olvidarMiArriendo(
    tx: Prisma.TransactionClient,
    inquilinoId: string,
  ): Promise<string[]> {
    // Primero la fila, como quien anota: nada entra mientras se borra.
    await tx.$queryRaw`SELECT id FROM "ArriendoPropio" WHERE inquilino_id = ${inquilinoId}::uuid ORDER BY id FOR UPDATE`;
    const arriendo = { inquilino_id: inquilinoId };
    const fotos = await tx.fotoPropia.findMany({
      where: { arriendo },
      select: { ruta: true },
    });
    const pagos = await tx.pagoPropio.findMany({
      where: { arriendo, foto_ruta: { not: null } },
      select: { foto_ruta: true },
    });
    await tx.arriendoPropio.deleteMany({ where: arriendo });
    // Dicen cómo le decía al lugar.
    await tx.alerta.deleteMany({
      where: {
        inquilino_id: inquilinoId,
        tipo: {
          in: [
            TipoAlerta.INVITACION_ARRIENDO_MARCADA,
            TipoAlerta.INVITACION_ARRIENDO_TOMADA,
          ],
        },
      },
    });
    return [...fotos.map((f) => f.ruta), ...pagos.map((p) => p.foto_ruta!)];
  }
}
