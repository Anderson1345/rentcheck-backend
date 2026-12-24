import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  EstadoPago,
  MedioHecho,
  Prisma,
  RespuestaInquilinoPago,
  RolSolicitante,
  TipoAlerta,
} from '@prisma/client';
import { randomUUID } from 'node:crypto';
import {
  alertarAlArrendadorDelContrato,
  alertarAlInquilinoDelContrato,
} from '../../alerta/crear-alerta';
import { mesDePeriodo, textoPagoAnulado } from '../../alerta/textos-alerta';
import { AlmacenamientoService } from '../../almacenamiento/almacenamiento.service';
import { extensionDeComprobante } from '../../common/comprobante-tipo.util';
import { contratoVinculadoDelInquilino } from '../../common/contrato-vinculado-inquilino';
import { recalcularEstadoPagoContrato } from '../../common/recalcular-estado-pago';
import { bloquearContrato } from '../../contrato/reglas-contrato';
import { pagoEnHecho } from '../../hecho/hecho.tipos';
import {
  ClienteDeTransaccion,
  elArrendador,
  elInquilino,
  quienEs,
  registrarHecho,
} from '../../hecho/registrar-hecho';
import { PrismaService } from '../../prisma/prisma.service';
import { ReciboService } from '../../recibo/recibo.service';
import { AnularPagoDto, validarMotivoAnulacion } from '../dto/anular-pago.dto';
import { PagoService } from '../pago.service';
import {
  abrirDesacuerdo,
  cerrarDesacuerdo,
  desacuerdoAbierto,
  errorSinDesacuerdo,
  REGLA_DE_RESOLUCION,
} from './desacuerdo';
import {
  RESOLUCIONES_ARRENDADOR,
  RESOLUCIONES_INQUILINO,
  ResponderPagoDto,
} from './dto';

/** Quién pide y quién es: el id sale siempre del token. */
export interface Parte {
  rol: RolSolicitante;
  id: string;
}

type Resolucion =
  | (typeof RESOLUCIONES_ARRENDADOR)[number]
  | (typeof RESOLUCIONES_INQUILINO)[number];

const SELECT_PAGO = {
  id: true,
  contrato_id: true,
  periodo: true,
  estado: true,
  registrado_por: true,
  resuelto_en: true,
  creado_en: true,
} as const satisfies Prisma.PagoSelect;

/** Un id que no existe: un pago inventado y uno ajeno fallan en la misma consulta, con el mismo 404. */
const NINGUN_CONTRATO = '00000000-0000-0000-0000-000000000000';

/**
 * Lo que pasa con un pago después de anotado o aprobado: la respuesta del inquilino, los desacuerdos y la anulación
 * (BK1 F2). RentCheck guarda lo que cuenta cada parte y no dice quién tiene la razón; un desacuerdo se cierra solo
 * cuando cede quien puede hacerlo.
 */
@Injectable()
export class PagoDesacuerdoService {
  private readonly logger = new Logger(PagoDesacuerdoService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly almacenamiento: AlmacenamientoService,
    private readonly pagos: PagoService,
    private readonly recibos: ReciboService,
  ) {}

  /** El pago si es de esa parte; ajeno, sin vincular o inexistente: el mismo 404. */
  private async pagoDe(
    cliente: Pick<Prisma.TransactionClient, 'pago' | 'contrato'>,
    pagoId: string,
    parte: Parte,
  ) {
    const pago = await cliente.pago.findUnique({
      where: { id: pagoId },
      select: { ...SELECT_PAGO, arrendador_id: true },
    });
    if (parte.rol === RolSolicitante.INQUILINO) {
      await contratoVinculadoDelInquilino(
        cliente,
        parte.id,
        pago?.contrato_id ?? NINGUN_CONTRATO,
        { id: true },
      );
    }
    if (
      !pago ||
      (parte.rol === RolSolicitante.ARRENDADOR &&
        pago.arrendador_id !== parte.id)
    ) {
      throw new NotFoundException(
        'Pago no encontrado o no pertenece al arrendador autenticado.',
      );
    }
    return pago;
  }

  /** Corre `cambio` en una transacción con el contrato bloqueado y el pago leído DESPUÉS de bloquear. */
  private conPagoBloqueado<T>(
    pagoId: string,
    parte: Parte,
    cambio: (
      tx: ClienteDeTransaccion,
      pago: Awaited<ReturnType<PagoDesacuerdoService['pagoDe']>>,
    ) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(
      async (tx) => {
        const { contrato_id } = await this.pagoDe(tx, pagoId, parte);
        await bloquearContrato(tx, contrato_id);
        return cambio(tx, await this.pagoDe(tx, pagoId, parte));
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  /** El pago como lo ve cada parte. */
  private leer(pagoId: string, parte: Parte) {
    return parte.rol === RolSolicitante.ARRENDADOR
      ? this.pagos.encontrarUno(pagoId, parte.id)
      : this.pagos.encontrarDelInquilino(pagoId, parte.id);
  }

  /** El inquilino dice si el pago que anotó el arrendador está bien. No cambia la cuenta. */
  async responder(pagoId: string, inquilinoId: string, dto: ResponderPagoDto) {
    const parte: Parte = { rol: RolSolicitante.INQUILINO, id: inquilinoId };
    await this.conPagoBloqueado(pagoId, parte, async (tx, pago) => {
      if (
        pago.registrado_por !== RolSolicitante.ARRENDADOR ||
        pago.estado !== EstadoPago.APROBADO
      ) {
        throw new ConflictException({
          codigo: 'PAGO_NO_ADMITE_RESPUESTA',
          mensaje:
            'Solo puedes responder un pago aprobado que anotó quien te arrienda.',
        });
      }
      const { count } = await tx.pago.updateMany({
        where: {
          id: pagoId,
          estado: EstadoPago.APROBADO,
          respuesta_inquilino: null,
        },
        data: {
          respuesta_inquilino: dto.respuesta,
          respondido_en: new Date(),
          respondido_medio: MedioHecho.APP,
        },
      });
      if (count === 0) {
        throw new ConflictException({
          codigo: 'PAGO_YA_RESPONDIDO',
          mensaje: 'Ya respondiste este pago.',
        });
      }
      const quien = elInquilino(inquilinoId);
      await registrarHecho(tx, {
        tipo: 'PAGO_RESPONDIDO',
        contrato_id: pago.contrato_id,
        pago_id: pagoId,
        quien,
        antes: { respuesta: null },
        despues: { respuesta: dto.respuesta },
      });
      if (dto.respuesta === RespuestaInquilinoPago.NO_FUE_ASI) {
        await abrirDesacuerdo(tx, {
          contrato_id: pago.contrato_id,
          pago_id: pagoId,
          tipo: 'NO_LO_ENTREGUE',
          abierto_por: RolSolicitante.INQUILINO,
          quien,
          versiones: [{ autor: RolSolicitante.INQUILINO, texto: dto.texto }],
        });
        await alertarAlArrendadorDelContrato(
          tx,
          pago.contrato_id,
          TipoAlerta.DESACUERDO_ABIERTO,
          `En {unidad} dicen que el pago de ${mesDePeriodo(pago.periodo)} que anotaste no fue así. Mira lo que cuentan.`,
          { pago_id: pagoId, periodo: pago.periodo },
        );
      }
    });
    return this.leer(pagoId, parte);
  }

  /** El inquilino no está de acuerdo con que se haya anulado un pago. */
  async abrirPorAnulacion(pagoId: string, inquilinoId: string, texto?: string) {
    const parte: Parte = { rol: RolSolicitante.INQUILINO, id: inquilinoId };
    await this.conPagoBloqueado(pagoId, parte, async (tx, pago) => {
      if (pago.estado !== EstadoPago.ANULADO) {
        throw new ConflictException({
          codigo: 'PAGO_NO_ADMITE_DESACUERDO',
          mensaje: 'Aquí solo puedes decir algo de un pago que se anuló.',
        });
      }
      if (await desacuerdoAbierto(tx, pagoId)) {
        throw new ConflictException({
          codigo: 'DESACUERDO_YA_ABIERTO',
          mensaje: 'Ya hay un desacuerdo abierto sobre este pago.',
        });
      }
      await abrirDesacuerdo(tx, {
        contrato_id: pago.contrato_id,
        pago_id: pagoId,
        tipo: 'NO_DEBIO_ANULARSE',
        abierto_por: RolSolicitante.INQUILINO,
        quien: elInquilino(inquilinoId),
        versiones: [{ autor: RolSolicitante.INQUILINO, texto }],
      });
      await alertarAlArrendadorDelContrato(
        tx,
        pago.contrato_id,
        TipoAlerta.DESACUERDO_ABIERTO,
        `En {unidad} no están de acuerdo con que hayas anulado el pago de ${mesDePeriodo(pago.periodo)}. Mira lo que cuentan.`,
        { pago_id: pagoId, periodo: pago.periodo },
      );
    });
    return this.leer(pagoId, parte);
  }

  /** Cualquiera de las dos partes agrega lo que cuenta: texto, foto o los dos. */
  async agregarVersion(
    pagoId: string,
    parte: Parte,
    texto: string | undefined,
    foto: Express.Multer.File | undefined,
  ) {
    if (texto === undefined && !foto) {
      throw new BadRequestException({
        codigo: 'VERSION_VACIA',
        mensaje: 'Escribe algo o adjunta una foto.',
      });
    }
    // Se comprueba antes de subir, y otra vez con el contrato bloqueado.
    const previo = await this.pagoDe(this.prisma, pagoId, parte);
    if (!(await desacuerdoAbierto(this.prisma, pagoId))) {
      throw errorSinDesacuerdo();
    }
    const ruta = foto
      ? `desacuerdos/${previo.contrato_id}/${randomUUID()}${extensionDeComprobante(foto.mimetype) ?? ''}`
      : null;
    if (foto && ruta) {
      await this.almacenamiento.subirArchivo(foto.buffer, ruta, foto.mimetype);
    }
    try {
      await this.conPagoBloqueado(pagoId, parte, async (tx, pago) => {
        const desacuerdo = await desacuerdoAbierto(tx, pagoId);
        if (!desacuerdo) {
          throw errorSinDesacuerdo();
        }
        await tx.versionDesacuerdo.create({
          data: {
            desacuerdo_id: desacuerdo.id,
            autor: parte.rol,
            medio: MedioHecho.APP,
            texto,
            foto_ruta: ruta,
            creado_en: new Date(),
          },
        });
        await registrarHecho(tx, {
          tipo: 'DESACUERDO_VERSION_AGREGADA',
          contrato_id: pago.contrato_id,
          pago_id: pagoId,
          quien: quienEs(parte.rol, parte.id),
          antes: null,
          despues: { tipo: desacuerdo.tipo, con_foto: ruta !== null },
        });
        await this.avisarAlOtro(
          tx,
          parte.rol,
          pago,
          TipoAlerta.DESACUERDO_NUEVA_VERSION,
          `Hay algo nuevo en el desacuerdo sobre el pago de ${mesDePeriodo(pago.periodo)} ({unidad}).`,
        );
      });
    } catch (error) {
      if (ruta) {
        await this.eliminarHuerfano(ruta);
      }
      throw error;
    }
    return this.leer(pagoId, parte);
  }

  /** Cierra el desacuerdo porque cede quien puede. Ninguna parte puede ceder por la otra. */
  async resolver(pagoId: string, parte: Parte, resolucion: Resolucion) {
    await this.conPagoBloqueado(pagoId, parte, async (tx, pago) => {
      const abierto = await desacuerdoAbierto(tx, pagoId);
      if (!abierto) {
        throw errorSinDesacuerdo();
      }
      const regla = REGLA_DE_RESOLUCION[resolucion];
      if (regla.tipo !== abierto.tipo || regla.cede !== parte.rol) {
        throw new ConflictException({
          codigo: 'RESOLUCION_NO_CORRESPONDE',
          mensaje: 'Ese desacuerdo no se puede cerrar así.',
        });
      }
      const quien = quienEs(parte.rol, parte.id);
      await cerrarDesacuerdo(tx, abierto, resolucion, quien);

      if (resolucion === 'SI_LO_RECIBI') {
        await this.aprobarNoRecibido(tx, pagoId, parte.id);
      }
      if (resolucion === 'SI_FUE_ASI') {
        await tx.pago.updateMany({
          where: { id: pagoId, estado: EstadoPago.APROBADO },
          data: {
            respuesta_inquilino: RespuestaInquilinoPago.CONFIRMO,
            respondido_en: new Date(),
            respondido_medio: MedioHecho.APP,
          },
        });
        await registrarHecho(tx, {
          tipo: 'PAGO_RESPONDIDO',
          contrato_id: pago.contrato_id,
          pago_id: pagoId,
          quien,
          antes: { respuesta: RespuestaInquilinoPago.NO_FUE_ASI },
          despues: { respuesta: RespuestaInquilinoPago.CONFIRMO },
        });
      }
      await this.avisarAlOtro(
        tx,
        parte.rol,
        pago,
        TipoAlerta.DESACUERDO_RESUELTO,
        resolucion === 'SI_LO_RECIBI'
          ? `Quien te arrienda confirmó que recibió tu pago de ${mesDePeriodo(pago.periodo)}.`
          : `Se cerró el desacuerdo sobre el pago de ${mesDePeriodo(pago.periodo)} ({unidad}).`,
      );
    });
    if (resolucion === 'SI_LO_RECIBI') {
      await this.recibos.generarSinPropagarErrores(pagoId);
    }
    return this.leer(pagoId, parte);
  }

  /** «Sí lo recibí»: el efectivo que se había rechazado pasa a aprobado. */
  private async aprobarNoRecibido(
    tx: ClienteDeTransaccion,
    pagoId: string,
    arrendadorId: string,
  ): Promise<void> {
    const { count } = await tx.pago.updateMany({
      where: { id: pagoId, estado: EstadoPago.RECHAZADO },
      data: {
        estado: EstadoPago.APROBADO,
        resuelto_en: new Date(),
        // Solo un RECHAZADO los trae; lo que dijo queda en su versión y en los hechos.
        motivo_rechazo: null,
        mensaje_rechazo: null,
      },
    });
    if (count === 0) {
      throw new ConflictException({
        codigo: 'PAGO_YA_PROCESADO',
        mensaje: 'El pago ya cambió. Vuelve a abrirlo.',
      });
    }
    const pago = await tx.pago.findUniqueOrThrow({ where: { id: pagoId } });
    await registrarHecho(tx, {
      tipo: 'PAGO_APROBADO',
      contrato_id: pago.contrato_id,
      pago_id: pagoId,
      quien: elArrendador(arrendadorId),
      antes: { estado: EstadoPago.RECHAZADO },
      despues: pagoEnHecho(pago),
    });
    await recalcularEstadoPagoContrato(tx, pago.contrato_id);
  }

  /**
   * Anula un pago APROBADO (B-45). El recibo queda con `anulado_en`: no se borra ni se vuelve a generar. Si el
   * inquilino había dicho que el pago no fue así, el desacuerdo se cierra.
   */
  async anular(pagoId: string, arrendadorId: string, dto: AnularPagoDto) {
    validarMotivoAnulacion(dto);
    const parte: Parte = { rol: RolSolicitante.ARRENDADOR, id: arrendadorId };
    await this.conPagoBloqueado(pagoId, parte, async (tx, pago) => {
      const ahora = new Date();
      const { count } = await tx.pago.updateMany({
        where: { id: pagoId, estado: EstadoPago.APROBADO },
        data: {
          estado: EstadoPago.ANULADO,
          anulado_en: ahora,
          motivo_anulacion: dto.motivo,
          mensaje_anulacion: dto.mensaje ?? null,
        },
      });
      if (count === 0) {
        throw new ConflictException({
          codigo: 'PAGO_NO_APROBADO',
          mensaje: 'Solo se puede anular un pago aprobado.',
        });
      }
      const pazYSalvo = await tx.documentoEmitido.findFirst({
        where: {
          contrato_id: pago.contrato_id,
          tipo: 'PAZ_Y_SALVO',
          anulado_en: null,
          emitido_en: { gte: pago.resuelto_en ?? pago.creado_en },
        },
        select: { id: true },
      });
      if (pazYSalvo) {
        throw new ConflictException({
          codigo: 'PAGO_CUBIERTO_POR_PAZ_Y_SALVO',
          mensaje:
            'Después de este pago emitiste un paz y salvo: ya no se puede anular.',
        });
      }
      await tx.documentoEmitido.updateMany({
        where: { pago_id: pagoId, anulado_en: null },
        data: { anulado_en: ahora },
      });

      const quien = elArrendador(arrendadorId);
      const abierto = await desacuerdoAbierto(tx, pagoId);
      if (abierto) {
        await cerrarDesacuerdo(tx, abierto, 'PAGO_ANULADO', quien);
      }
      const anulado = await tx.pago.findUniqueOrThrow({
        where: { id: pagoId },
      });
      await registrarHecho(tx, {
        tipo: 'PAGO_ANULADO',
        contrato_id: pago.contrato_id,
        pago_id: pagoId,
        quien,
        antes: { estado: EstadoPago.APROBADO },
        despues: { ...pagoEnHecho(anulado), motivo: dto.motivo },
      });
      await recalcularEstadoPagoContrato(tx, pago.contrato_id);
      await alertarAlInquilinoDelContrato(tx, pago.contrato_id, {
        tipo: TipoAlerta.PAGO_ANULADO,
        mensaje: textoPagoAnulado(
          pago.periodo,
          dto.motivo,
          dto.mensaje ?? null,
          abierto === null,
        ),
        pago_id: pagoId,
        periodo: pago.periodo,
      });
    });
    return this.leer(pagoId, parte);
  }

  /** Aviso a la otra parte, con el pago al que se refiere. */
  private async avisarAlOtro(
    tx: ClienteDeTransaccion,
    actor: RolSolicitante,
    pago: { id: string; contrato_id: string; periodo: Date },
    tipo: TipoAlerta,
    mensaje: string,
  ): Promise<void> {
    const vinculos = { pago_id: pago.id, periodo: pago.periodo };
    if (actor === RolSolicitante.INQUILINO) {
      await alertarAlArrendadorDelContrato(
        tx,
        pago.contrato_id,
        tipo,
        mensaje,
        vinculos,
      );
      return;
    }
    await alertarAlInquilinoDelContrato(tx, pago.contrato_id, {
      tipo,
      mensaje,
      ...vinculos,
    });
  }

  private async eliminarHuerfano(ruta: string): Promise<void> {
    try {
      await this.almacenamiento.eliminarArchivo(ruta);
    } catch {
      this.logger.warn('No se pudo eliminar una foto huérfana de desacuerdo.');
    }
  }
}
