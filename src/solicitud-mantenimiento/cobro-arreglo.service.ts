import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  type CobroArreglo,
  EstadoCobroArreglo,
  EstadoContrato,
  EstadoPago,
  Prisma,
  RolSolicitante,
  SentidoCobroArreglo,
  TipoAlerta,
  TipoPlantillaContrato,
  TipoSeguimientoArreglo,
} from '@prisma/client';
import {
  alertarAlArrendadorDelContrato,
  alertarAlInquilinoDelContrato,
} from '../alerta/crear-alerta';
import { AlmacenamientoService } from '../almacenamiento/almacenamiento.service';
import { enAcuerdo } from '../common/acuerdo-cuenta.util';
import { conArchivoSubido } from '../common/con-archivo-subido';
import type { RespuestaDeLaParte } from '../common/dto-respuesta-parte';
import { hoyEnBogota } from '../common/hoy-bogota.util';
import { exigirInquilinoConCuenta } from '../common/inquilino-con-cuenta';
import {
  otrosCobrosDe,
  SELECT_OTROS_COBROS,
} from '../common/otros-cobros.util';
import type { QuienMira } from '../common/quien-mira';
import { recalcularEstadoPagoContrato } from '../common/recalcular-estado-pago';
import { sumar } from '../common/sumar';
import { quienEs, registrarHecho } from '../hecho/registrar-hecho';
import { exigirSinPagosEnLinea } from '../pagos-en-linea/en-curso';
import { PrismaService } from '../prisma/prisma.service';
import { bloquearArreglo } from './bloquear-arreglo';
import { COBRO_VIVO } from './costo-y-cobro';
import type {
  PedirDescuentoDto,
  ProponerCobroDto,
  VistaPreviaDescuentoDto,
} from './dto/cobro-arreglo.dto';
import { descuentosQueSePuedenQuitar, repartoDeHoy } from './reparto-descuento';
import { SolicitudMantenimientoService } from './solicitud-mantenimiento.service';
import { contratoDeSolicitud, exigirArregloDe } from './vista-arreglo';

const NORMA_DEL_DESCUENTO = 'ley820-art27-descuento-reparaciones';

/**
 * Quién paga un arreglo (BK2 G3). Una parte propone y solo la otra, desde su cuenta, puede aceptar: mientras no lo haga
 * no hay deuda ni descuento. RentCheck no dice a quién le toca.
 */
@Injectable()
export class CobroArregloService {
  private readonly logger = new Logger(CobroArregloService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly almacenamiento: AlmacenamientoService,
    private readonly solicitudes: SolicitudMantenimientoService,
  ) {}

  /** Quien arrienda le propone a quien vive ahí que pague una parte. */
  async proponerCobro(id: string, arrendadorId: string, dto: ProponerCobroDto) {
    const quien = { rol: RolSolicitante.ARRENDADOR, id: arrendadorId };
    await exigirArregloDe(this.prisma, id, quien);
    await this.enElArreglo(id, async (tx, contratoId) => {
      await exigirContrato(tx, contratoId, [
        EstadoContrato.ACTIVO,
        EstadoContrato.VENCIDO,
        EstadoContrato.TERMINADO_ANTICIPADAMENTE,
      ]);
      const { costo_centavos } =
        await tx.solicitudMantenimiento.findUniqueOrThrow({
          where: { id },
          select: { costo_centavos: true },
        });
      if (!costo_centavos) {
        throw new ConflictException({
          codigo: 'ARREGLO_SIN_COSTO',
          mensaje: 'Escribe primero cuánto costó el arreglo.',
        });
      }
      if (dto.valor_centavos > costo_centavos) {
        throw new ConflictException({
          codigo: 'SUPERA_EL_COSTO',
          mensaje: 'No puedes proponer más de lo que costó el arreglo.',
          detalles: { costo_centavos },
        });
      }
      await this.crear(tx, id, contratoId, quien, {
        sentido: SentidoCobroArreglo.LO_PAGA_EL_INQUILINO,
        ...dto,
      });
    });
    return this.detalle(id, quien);
  }

  /** Quien vive ahí lo pagó, adjunta la factura y pide que se lo descuenten del arriendo. */
  async pedirDescuento(
    id: string,
    inquilinoId: string,
    dto: PedirDescuentoDto,
    factura: Express.Multer.File | undefined,
  ) {
    if (!factura) {
      throw new BadRequestException({
        codigo: 'FALTA_LA_FACTURA',
        mensaje: 'Adjunta la factura de lo que pagaste.',
      });
    }
    const quien = { rol: RolSolicitante.INQUILINO, id: inquilinoId };
    await exigirArregloDe(this.prisma, id, quien);
    await conArchivoSubido(
      this.almacenamiento,
      this.logger,
      `solicitudes-mantenimiento/${id}`,
      factura,
      (archivo_ruta) =>
        this.enElArreglo(id, async (tx, contratoId) => {
          await exigirContrato(tx, contratoId, [EstadoContrato.ACTIVO]);
          await repartoDeHoy(tx, contratoId, dto.valor_centavos);
          // Fuera del tope de seguimientos: sin la factura no se puede pedir.
          await tx.seguimientoArreglo.create({
            data: {
              solicitud_id: id,
              autor: RolSolicitante.INQUILINO,
              tipo: TipoSeguimientoArreglo.FACTURA,
              archivo_ruta,
            },
            select: { id: true },
          });
          await this.crear(tx, id, contratoId, quien, {
            sentido: SentidoCobroArreglo.SE_LE_DESCUENTA,
            ...dto,
          });
        }),
    );
    return this.detalle(id, quien);
  }

  async vistaPrevia(
    id: string,
    inquilinoId: string,
    valor_centavos: number,
  ): Promise<VistaPreviaDescuentoDto> {
    await exigirArregloDe(this.prisma, id, {
      rol: RolSolicitante.INQUILINO,
      id: inquilinoId,
    });
    const arreglo = await this.prisma.solicitudMantenimiento.findUniqueOrThrow({
      where: { id },
      select: {
        id: true,
        contrato_id: true,
        unidad_id: true,
        inquilino_id: true,
        creado_en: true,
      },
    });
    const contratoId = conContrato(
      await contratoDeSolicitud(this.prisma, arreglo),
    );
    const plantilla = await exigirContrato(this.prisma, contratoId, [
      EstadoContrato.ACTIVO,
    ]);
    return {
      valor_centavos,
      descuentos: await repartoDeHoy(this.prisma, contratoId, valor_centavos),
      base_legal:
        plantilla === TipoPlantillaContrato.VIVIENDA_URBANA_LEY_820
          ? [NORMA_DEL_DESCUENTO]
          : [],
    };
  }

  /** Solo la otra parte, y una sola vez. */
  async responder(
    id: string,
    cobroId: string,
    quien: QuienMira,
    respuesta: RespuestaDeLaParte,
  ) {
    await exigirArregloDe(this.prisma, id, quien);
    await this.enElArreglo(id, async (tx, contratoId) => {
      const cobro = await cobroDe(tx, id, cobroId);
      exigirLaOtraParte(cobro.propuesto_por, quien);
      const acepta = respuesta === 'ACEPTO';
      const estado = acepta
        ? EstadoCobroArreglo.ACEPTADO
        : EstadoCobroArreglo.NO_ACEPTADO;
      await cerrarPropuesta(tx, cobroId, estado);
      if (acepta && cobro.sentido === SentidoCobroArreglo.SE_LE_DESCUENTA) {
        await exigirContrato(tx, contratoId, [EstadoContrato.ACTIVO]);
        const reparto = await repartoDeHoy(
          tx,
          contratoId,
          cobro.valor_centavos,
        );
        await tx.descuentoCanon.createMany({
          data: reparto.map((d) => ({
            ...d,
            contrato_id: contratoId,
            cobro_id: cobroId,
          })),
        });
        await recalcularEstadoPagoContrato(tx, contratoId);
      }
      await registrarHecho(tx, {
        tipo: 'COBRO_ARREGLO_RESPONDIDO',
        contrato_id: contratoId,
        solicitud_id: id,
        quien: quienEs(quien.rol, quien.id),
        antes: { estado: EstadoCobroArreglo.PROPUESTO },
        despues: { ...enHecho(cobro), estado },
      });
      await this.avisar(
        tx,
        { id, contratoId },
        quien,
        TipoAlerta.COBRO_ARREGLO_RESPONDIDO,
        acepta
          ? 'Aceptaron tu propuesta sobre quién paga un arreglo de {unidad}.'
          : 'No aceptaron tu propuesta sobre quién paga un arreglo de {unidad}.',
      );
    });
    return this.detalle(id, quien);
  }

  /** Solo quien la hizo y mientras no la hayan respondido. */
  async retirar(id: string, cobroId: string, quien: QuienMira) {
    await exigirArregloDe(this.prisma, id, quien);
    await this.enElArreglo(id, async (tx, contratoId) => {
      const cobro = await cobroDe(tx, id, cobroId);
      if (cobro.propuesto_por !== quien.rol) {
        throw new ConflictException({
          codigo: 'NO_ES_TU_PROPUESTA',
          mensaje: 'Solo puede retirarla quien la propuso.',
        });
      }
      await cerrarPropuesta(tx, cobroId, EstadoCobroArreglo.RETIRADO);
      await registrarHecho(tx, {
        tipo: 'COBRO_ARREGLO_RETIRADO',
        contrato_id: contratoId,
        solicitud_id: id,
        quien: quienEs(quien.rol, quien.id),
        antes: null,
        despues: enHecho(cobro),
      });
      await this.avisar(
        tx,
        { id, contratoId },
        quien,
        TipoAlerta.COBRO_ARREGLO_RETIRADO,
        'Se retiró la propuesta sobre quién paga un arreglo de {unidad}.',
      );
    });
    return this.detalle(id, quien);
  }

  /**
   * Quien arrienda deja de cobrar lo que falta de un cobro aceptado (BK3 H1). Lo ya pagado se queda pagado, con su
   * recibo, y nada de esto suma en Ingresos. Compite con pagar, anotar, aprobar y acordar: todos bloquean el contrato.
   */
  async perdonar(id: string, cobroId: string, arrendadorId: string) {
    const quien = { rol: RolSolicitante.ARRENDADOR, id: arrendadorId };
    await exigirArregloDe(this.prisma, id, quien);
    await this.enElArreglo(id, async (tx, contratoId) => {
      const cobro = await cobroDe(tx, id, cobroId);
      const falta = await exigirQueSePuedaPerdonar(tx, contratoId, cobroId);
      const { count } = await tx.cobroArreglo.updateMany({
        where: { id: cobroId, estado: EstadoCobroArreglo.ACEPTADO },
        // `cerrado_en` sigue siendo cuándo se aceptó: de ahí sale el mes en que se ve en el cierre.
        data: {
          estado: EstadoCobroArreglo.PERDONADO,
          perdonado_en: new Date(),
          perdonado_centavos: (cobro.perdonado_centavos ?? 0) + falta,
        },
      });
      if (count === 0) throw nadaPorPerdonar();
      await registrarHecho(tx, {
        tipo: 'COBRO_ARREGLO_PERDONADO',
        contrato_id: contratoId,
        solicitud_id: id,
        quien: quienEs(quien.rol, quien.id),
        antes: null,
        despues: { valor_centavos: falta },
      });
      await this.avisar(
        tx,
        { id, contratoId },
        quien,
        TipoAlerta.COBRO_ARREGLO_PERDONADO,
        'Quien te arrienda perdonó lo que faltaba de un arreglo de {unidad}. Ya no lo debes.',
      );
    });
    return this.detalle(id, quien);
  }

  /** Cualquiera de los dos puede pedir que no se descuente lo que falta. No pasa nada hasta que el otro acepte. */
  async pedirQuitarDescuento(id: string, cobroId: string, quien: QuienMira) {
    await exigirArregloDe(this.prisma, id, quien);
    await this.enElArreglo(id, async (tx, contratoId) => {
      await cobroDe(tx, id, cobroId);
      const { quitables } = await this.porQuitar(tx, contratoId, cobroId);
      const { count } = await tx.cobroArreglo.updateMany({
        where: {
          id: cobroId,
          estado: EstadoCobroArreglo.ACEPTADO,
          quitar_pedido_por: null,
        },
        data: { quitar_pedido_por: quien.rol, quitar_pedido_en: new Date() },
      });
      if (count === 0) {
        throw new ConflictException({
          codigo: 'YA_SE_PIDIO',
          mensaje: 'Ya se pidió quitarlo. Falta la respuesta.',
        });
      }
      await registrarHecho(tx, {
        tipo: 'DESCUENTO_QUITAR_PEDIDO',
        contrato_id: contratoId,
        solicitud_id: id,
        quien: quienEs(quien.rol, quien.id),
        antes: null,
        despues: { valor_centavos: total(quitables) },
      });
      await this.avisar(
        tx,
        { id, contratoId },
        quien,
        TipoAlerta.DESCUENTO_QUITAR_PEDIDO,
        'Piden quitar lo que falta por descontar de un arreglo de {unidad}. Mira y responde.',
      );
    });
    return this.detalle(id, quien);
  }

  async responderQuitarDescuento(
    id: string,
    cobroId: string,
    quien: QuienMira,
    respuesta: RespuestaDeLaParte,
  ) {
    await exigirArregloDe(this.prisma, id, quien);
    await this.enElArreglo(id, async (tx, contratoId) => {
      const cobro = await cobroDe(tx, id, cobroId);
      if (!cobro.quitar_pedido_por) {
        throw new ConflictException({
          codigo: 'NADIE_LO_PIDIO',
          mensaje: 'Nadie ha pedido quitar este descuento.',
        });
      }
      exigirLaOtraParte(cobro.quitar_pedido_por, quien);
      const quitado = respuesta === 'ACEPTO';
      let valor = 0;
      let quedan = 1;
      if (quitado) {
        const porQuitar = await this.porQuitar(tx, contratoId, cobroId);
        ({ quedan } = porQuitar);
        valor = total(porQuitar.quitables);
        await tx.descuentoCanon.updateMany({
          where: { id: { in: porQuitar.quitables.map((d) => d.id) } },
          data: { quitado_en: new Date() },
        });
      }
      await tx.cobroArreglo.update({
        where: { id: cobroId },
        data: {
          quitar_pedido_por: null,
          quitar_pedido_en: null,
          // Si no se alcanzó a descontar nada, se puede volver a proponer.
          ...(quedan === 0
            ? { estado: EstadoCobroArreglo.RETIRADO, cerrado_en: new Date() }
            : {}),
        },
        select: { id: true },
      });
      if (quitado) await recalcularEstadoPagoContrato(tx, contratoId);
      await registrarHecho(tx, {
        tipo: 'DESCUENTO_QUITAR_RESPONDIDO',
        contrato_id: contratoId,
        solicitud_id: id,
        quien: quienEs(quien.rol, quien.id),
        antes: null,
        despues: { quitado, valor_centavos: valor },
      });
      await this.avisar(
        tx,
        { id, contratoId },
        quien,
        TipoAlerta.DESCUENTO_QUITAR_RESPONDIDO,
        quitado
          ? 'Aceptaron quitar lo que faltaba por descontar de un arreglo de {unidad}.'
          : 'No aceptaron quitar lo que falta por descontar de un arreglo de {unidad}. Sigue igual.',
      );
    });
    return this.detalle(id, quien);
  }

  private async porQuitar(
    tx: Prisma.TransactionClient,
    contratoId: string,
    cobroId: string,
  ) {
    const porQuitar = await descuentosQueSePuedenQuitar(
      tx,
      contratoId,
      cobroId,
    );
    if (porQuitar.quitables.length === 0) {
      throw new ConflictException({
        codigo: 'NADA_POR_QUITAR',
        mensaje:
          'No hay nada por quitar: lo de un mes ya pagado o vencido se queda.',
      });
    }
    return porQuitar;
  }

  private async crear(
    tx: Prisma.TransactionClient,
    solicitud_id: string,
    contrato_id: string,
    quien: QuienMira,
    datos: {
      sentido: SentidoCobroArreglo;
      valor_centavos: number;
      motivo?: string;
    },
  ) {
    await exigirInquilinoConCuenta(tx, contrato_id);
    const vivo = await tx.cobroArreglo.findFirst({
      where: {
        solicitud_id,
        sentido: datos.sentido,
        estado: { in: COBRO_VIVO },
      },
      select: { id: true, estado: true },
    });
    if (vivo) {
      throw new ConflictException({
        codigo: 'YA_HAY_UN_COBRO',
        mensaje:
          vivo.estado === EstadoCobroArreglo.PERDONADO
            ? 'Ya perdonaste lo que faltaba de este arreglo.'
            : 'Este arreglo ya tiene una propuesta sin responder o aceptada.',
        detalles: { cobro_arreglo_id: vivo.id },
      });
    }
    await tx.cobroArreglo.create({
      data: {
        solicitud_id,
        contrato_id,
        propuesto_por: quien.rol,
        sentido: datos.sentido,
        valor_centavos: datos.valor_centavos,
        motivo: datos.motivo,
      },
      select: { id: true },
    });
    await registrarHecho(tx, {
      tipo: 'COBRO_ARREGLO_PROPUESTO',
      contrato_id,
      solicitud_id,
      quien: quienEs(quien.rol, quien.id),
      antes: null,
      despues: enHecho(datos),
    });
    await this.avisar(
      tx,
      { id: solicitud_id, contratoId: contrato_id },
      quien,
      TipoAlerta.COBRO_ARREGLO_PROPUESTO,
      'Hay una propuesta sobre quién paga un arreglo de {unidad}. Mírala y responde.',
    );
  }

  /** Bloquea contrato y arreglo, en ese orden. */
  private enElArreglo(
    id: string,
    hacer: (tx: Prisma.TransactionClient, contratoId: string) => Promise<void>,
  ): Promise<void> {
    return this.prisma.$transaction(
      async (tx) => {
        const { contratoId } = await bloquearArreglo(tx, id);
        await hacer(tx, conContrato(contratoId));
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  /** A la otra parte. */
  private async avisar(
    tx: Prisma.TransactionClient,
    { id, contratoId }: { id: string; contratoId: string },
    quien: QuienMira,
    tipo: TipoAlerta,
    mensaje: string,
  ) {
    const vinculo = { solicitud_mantenimiento_id: id };
    if (quien.rol === RolSolicitante.INQUILINO) {
      await alertarAlArrendadorDelContrato(
        tx,
        contratoId,
        tipo,
        mensaje,
        vinculo,
      );
    } else {
      await alertarAlInquilinoDelContrato(tx, contratoId, {
        tipo,
        mensaje,
        ...vinculo,
      });
    }
  }

  private detalle(id: string, { rol, id: duenoId }: QuienMira) {
    return rol === RolSolicitante.ARRENDADOR
      ? this.solicitudes.encontrarUno(id, duenoId)
      : this.solicitudes.encontrarUnaDelInquilino(id, duenoId);
  }
}

const enHecho = ({
  sentido,
  valor_centavos,
}: Pick<CobroArreglo, 'sentido' | 'valor_centavos'>) => ({
  sentido,
  valor_centavos,
});

const total = (descuentos: { valor_centavos: number }[]) =>
  sumar(descuentos.map((d) => d.valor_centavos));

function conContrato(contratoId: string | null): string {
  if (!contratoId) {
    throw new ConflictException({
      codigo: 'ARREGLO_SIN_CONTRATO',
      mensaje: 'No se sabe de qué contrato es este arreglo.',
    });
  }
  return contratoId;
}

async function exigirContrato(
  db: Pick<Prisma.TransactionClient, 'contrato'>,
  contratoId: string,
  estados: EstadoContrato[],
): Promise<TipoPlantillaContrato | null> {
  const { estado, tipo_plantilla } = await db.contrato.findUniqueOrThrow({
    where: { id: contratoId },
    select: { estado: true, tipo_plantilla: true },
  });
  if (!estados.includes(estado)) {
    throw new ConflictException({
      codigo: 'CONTRATO_NO_ACTIVO',
      mensaje:
        estados.length === 1
          ? 'El contrato ya no está activo: no hay arriendo del cual descontar.'
          : 'En este contrato no se puede cobrar un arreglo.',
    });
  }
  return tipo_plantilla;
}

async function cobroDe(
  tx: Prisma.TransactionClient,
  solicitud_id: string,
  id: string,
): Promise<CobroArreglo> {
  const cobro = await tx.cobroArreglo.findFirst({
    where: { id, solicitud_id },
  });
  if (!cobro) {
    throw new NotFoundException('Esa propuesta no existe.');
  }
  return cobro;
}

const nadaPorPerdonar = () =>
  new ConflictException({
    codigo: 'NADA_POR_PERDONAR',
    mensaje:
      'No hay nada por perdonar: no lo han aceptado, ya está pago o ya se perdonó.',
  });

/** Lo que falta de un cobro aceptado, si nadie más lo está resolviendo. Quien llama ya bloqueó el contrato. */
async function exigirQueSePuedaPerdonar(
  tx: Prisma.TransactionClient,
  contratoId: string,
  cobroId: string,
): Promise<number> {
  const contrato = await tx.contrato.findUniqueOrThrow({
    where: { id: contratoId },
    select: SELECT_OTROS_COBROS,
  });
  const cobro = otrosCobrosDe(contrato).find(
    (c) => c.cobro_arreglo_id === cobroId,
  );
  if (!cobro || cobro.pendiente === 0) throw nadaPorPerdonar();
  const cubierto = enAcuerdo(
    contrato.acuerdos_pago,
    { concepto: 'ARREGLO', cobro_arreglo_id: cobroId },
    hoyEnBogota(),
  );
  if (cubierto) {
    throw new ConflictException({
      codigo: 'COBRO_EN_ACUERDO',
      mensaje:
        'Este cobro se está pagando en un acuerdo. Para perdonarlo, primero hay que terminar el acuerdo.',
    });
  }
  const porRevisar = await tx.pago.findFirst({
    where: { cobro_arreglo_id: cobroId, estado: EstadoPago.PENDIENTE },
    select: { id: true },
  });
  if (porRevisar) {
    throw new ConflictException({
      codigo: 'PAGO_POR_REVISAR',
      mensaje: 'Hay un pago sin revisar de este cobro. Resuélvelo primero.',
      detalles: { pago_id: porRevisar.id },
    });
  }
  await exigirSinPagosEnLinea(tx, contratoId, [
    { concepto: 'ARREGLO', cobro_arreglo_id: cobroId },
  ]);
  return cobro.pendiente;
}

function exigirLaOtraParte(propuso: RolSolicitante, quien: QuienMira): void {
  if (propuso === quien.rol) {
    throw new ConflictException({
      codigo: 'RESPONDE_LA_OTRA_PARTE',
      mensaje: 'La propuesta es tuya: tiene que responder la otra parte.',
    });
  }
}

async function cerrarPropuesta(
  tx: Prisma.TransactionClient,
  id: string,
  estado: EstadoCobroArreglo,
): Promise<void> {
  const { count } = await tx.cobroArreglo.updateMany({
    where: { id, estado: EstadoCobroArreglo.PROPUESTO },
    data: { estado, cerrado_en: new Date() },
  });
  if (count === 0) {
    throw new ConflictException({
      codigo: 'PROPUESTA_CERRADA',
      mensaje: 'Esta propuesta ya se respondió o se retiró.',
    });
  }
}
