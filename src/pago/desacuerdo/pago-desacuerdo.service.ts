import {
  ConflictException,
  HttpException,
  Injectable,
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
import {
  alertarAlArrendadorDelContrato,
  alertarAlInquilinoDelContrato,
  vinculosDelPago,
} from '../../alerta/crear-alerta';
import {
  elPago,
  type PagoQueSeNombra,
  textoPagoAnulado,
  tuPago,
} from '../../alerta/textos-alerta';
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
import { revisarAcuerdoDeCuota } from '../../acuerdo/revisar-acuerdo';
import { AbonoPorAprobar, exigirAbonoPosible } from '../abono-saldo';
import { devolverDeLoPerdonado, reabrirLoQueSeDebe } from '../cobro-perdonado';
import { PagoService } from '../pago.service';
import {
  abrirDesacuerdo,
  agregarVersion,
  cerrarDesacuerdo,
  desacuerdoAbierto,
  errorDesacuerdoYaAbierto,
  errorSinDesacuerdo,
  REGLA_DE_RESOLUCION,
} from './desacuerdo';
import {
  type PagoRespondidoDto,
  RESOLUCIONES_ARRENDADOR,
  RESOLUCIONES_INQUILINO,
  ResponderPagoDto,
} from './dto';
import { FotoVersionService } from './foto-version.service';
import { responderPago } from './responder-pago';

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
  concepto: true,
  cobro_arreglo_id: true,
  cuota_id: true,
  monto_centavos: true,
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
  constructor(
    private readonly prisma: PrismaService,
    private readonly fotos: FotoVersionService,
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
    await this.conPagoBloqueado(pagoId, parte, (tx, pago) =>
      responderPago(tx, pago, elInquilino(inquilinoId), dto),
    );
    return this.leer(pagoId, parte);
  }

  /**
   * Confirma varios pagos que se anotaron antes de que tuviera cuenta (BK2 G1). Cada uno pasa por `responderPago` en su
   * propia transacción: uno que no se pueda no detiene a los demás.
   */
  async confirmarVarios(
    contratoId: string,
    pagoIds: string[],
    inquilinoId: string,
  ): Promise<PagoRespondidoDto[]> {
    await contratoVinculadoDelInquilino(this.prisma, inquilinoId, contratoId, {
      id: true,
    });
    const parte: Parte = { rol: RolSolicitante.INQUILINO, id: inquilinoId };
    const resultados: PagoRespondidoDto[] = [];
    for (const pago_id of pagoIds) {
      try {
        await this.conPagoBloqueado(pago_id, parte, async (tx, pago) => {
          if (pago.contrato_id !== contratoId) {
            throw new NotFoundException('Pago no encontrado.');
          }
          await responderPago(tx, pago, elInquilino(inquilinoId), {
            respuesta: RespuestaInquilinoPago.CONFIRMO,
          });
        });
        resultados.push({ pago_id, confirmado: true, codigo: null });
      } catch (error) {
        if (!(error instanceof HttpException)) throw error;
        const { codigo } = error.getResponse() as { codigo?: string };
        resultados.push({
          pago_id,
          confirmado: false,
          codigo: codigo ?? 'NO_ENCONTRADO',
        });
      }
    }
    return resultados;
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
        throw errorDesacuerdoYaAbierto();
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
        `En {unidad} no están de acuerdo con que hayas anulado ${elPago(pago)}. Mira lo que cuentan.`,
        vinculosDelPago(pago),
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
    this.fotos.exigirContenido(texto, foto);
    // Se comprueba antes de subir, y otra vez con el contrato bloqueado.
    const previo = await this.pagoDe(this.prisma, pagoId, parte);
    if (!(await desacuerdoAbierto(this.prisma, pagoId))) {
      throw errorSinDesacuerdo();
    }
    await this.fotos.conFoto(previo.contrato_id, foto, (ruta) =>
      this.conPagoBloqueado(pagoId, parte, async (tx, pago) => {
        const desacuerdo = await desacuerdoAbierto(tx, pagoId);
        if (!desacuerdo) {
          throw errorSinDesacuerdo();
        }
        await agregarVersion(
          tx,
          desacuerdo,
          { autor: parte.rol, texto, foto_ruta: ruta },
          quienEs(parte.rol, parte.id),
        );
        await this.avisarAlOtro(
          tx,
          parte.rol,
          pago,
          TipoAlerta.DESACUERDO_NUEVA_VERSION,
          `Hay algo nuevo en el desacuerdo sobre ${elPago(pago)} ({unidad}).`,
        );
      }),
    );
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
      if (!regla.tipos.includes(abierto.tipo) || regla.cede !== parte.rol) {
        throw new ConflictException({
          codigo: 'RESOLUCION_NO_CORRESPONDE',
          mensaje: 'Ese desacuerdo no se puede cerrar así.',
        });
      }
      const quien = quienEs(parte.rol, parte.id);
      await cerrarDesacuerdo(tx, abierto, resolucion, quien);

      if (resolucion === 'SI_LO_RECIBI') {
        await this.aprobarNoRecibido(tx, pago, parte.id);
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
          ? `Quien te arrienda confirmó que recibió ${tuPago(pago)}.`
          : `Se cerró el desacuerdo sobre ${elPago(pago)} ({unidad}).`,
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
    previo: AbonoPorAprobar & { id: string },
    arrendadorId: string,
  ): Promise<void> {
    const pagoId = previo.id;
    await devolverDeLoPerdonado(tx, previo);
    await exigirAbonoPosible(tx, previo);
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
    await revisarAcuerdoDeCuota(tx, pago.cuota_id);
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
      await revisarAcuerdoDeCuota(tx, pago.cuota_id);
      await reabrirLoQueSeDebe(tx, pago.contrato_id);
      await recalcularEstadoPagoContrato(tx, pago.contrato_id);
      await alertarAlInquilinoDelContrato(tx, pago.contrato_id, {
        tipo: TipoAlerta.PAGO_ANULADO,
        mensaje: textoPagoAnulado(
          pago,
          dto.motivo,
          dto.mensaje ?? null,
          abierto === null,
        ),
        ...vinculosDelPago(pago),
      });
    });
    return this.leer(pagoId, parte);
  }

  /** Aviso a la otra parte, con el pago al que se refiere. */
  private async avisarAlOtro(
    tx: ClienteDeTransaccion,
    actor: RolSolicitante,
    pago: PagoQueSeNombra & { id: string; contrato_id: string },
    tipo: TipoAlerta,
    mensaje: string,
  ): Promise<void> {
    const vinculos = vinculosDelPago(pago);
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
}
