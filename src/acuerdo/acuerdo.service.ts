import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  EstadoAcuerdoPago,
  EstadoContrato,
  Prisma,
  RolSolicitante,
  TipoAlerta,
} from '@prisma/client';
import { alertarALaContraparte } from '../alerta/crear-alerta';
import {
  acuerdoVigente,
  cuotasConEstado,
  cuotaVencida,
} from '../common/acuerdo-cuenta.util';
import type { RespuestaDeLaParte } from '../common/dto-respuesta-parte';
import { hoyEnBogota } from '../common/hoy-bogota.util';
import { calcularHuellaDeCuerpo } from '../common/huella-idempotencia.util';
import { exigirInquilinoConCuenta } from '../common/inquilino-con-cuenta';
import { exigirContratoDe, type QuienMira } from '../common/quien-mira';
import { recalcularEstadoPagoContrato } from '../common/recalcular-estado-pago';
import { sumar } from '../common/sumar';
import { bloquearContrato } from '../contrato/reglas-contrato';
import { quienEs, registrarHecho } from '../hecho/registrar-hecho';
import {
  type AlCrear,
  IdempotenciaService,
} from '../idempotencia/idempotencia.service';
import { PrismaService } from '../prisma/prisma.service';
import { exigirSinPagosPorRevisar, leerDeuda } from './deuda-del-contrato';
import { DocumentoAcuerdoService } from './documento-acuerdo.service';
import type {
  AcuerdoDto,
  AcuerdosDelContratoDto,
  ProponerAcuerdoDto,
  VistaPreviaAcuerdoDto,
} from './dto/acuerdo.dto';
import {
  armarCuotas,
  type Deuda,
  escogerDeudas,
  huellaDeDeuda,
  pagoPorMes,
} from './plan-acuerdo';
import { pasarAcuerdoA, SELECT_PARA_CAMBIAR } from './revisar-acuerdo';
import { SELECT_ACUERDO, vistaDeAcuerdo } from './vista-acuerdo';

const CON_CUENTA_ABIERTA = new Set<EstadoContrato>([
  EstadoContrato.ACTIVO,
  EstadoContrato.VENCIDO,
  EstadoContrato.TERMINADO_ANTICIPADAMENTE,
]);

const soloLaDeuda = ({
  concepto,
  periodo,
  cobro_arreglo_id,
  valor_centavos,
}: Deuda) => ({ concepto, periodo, cobro_arreglo_id, valor_centavos });

/**
 * Acuerdo para pagar en cuotas lo que se debe (BK2 G5). Lo propone cualquiera y solo la otra parte, desde su cuenta, lo
 * puede aceptar. No tiene intereses y no cambia el contrato.
 */
@Injectable()
export class AcuerdoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly documentos: DocumentoAcuerdoService,
    private readonly idempotencia: IdempotenciaService,
  ) {}

  async listar(
    contratoId: string,
    quien: QuienMira,
  ): Promise<AcuerdosDelContratoDto> {
    await exigirContratoDe(this.prisma, contratoId, quien);
    const { deudas, hoy } = await leerDeuda(this.prisma, contratoId);
    const acuerdos = await this.prisma.acuerdoPago.findMany({
      where: { contrato_id: contratoId },
      orderBy: [{ propuesto_en: 'desc' }, { id: 'desc' }],
      select: SELECT_ACUERDO,
    });
    return {
      se_puede_cubrir: deudas.map((d) => ({
        ...soloLaDeuda(d),
        en_acuerdo: d.en_acuerdo,
      })),
      acuerdos: acuerdos.map((a) => vistaDeAcuerdo(a, hoy)),
    };
  }

  /** Lo mismo que se guardaría. No guarda nada. */
  async vistaPrevia(
    contratoId: string,
    quien: QuienMira,
    dto: ProponerAcuerdoDto,
  ): Promise<VistaPreviaAcuerdoDto> {
    await exigirContratoDe(this.prisma, contratoId, quien);
    return this.plan(this.prisma, contratoId, dto);
  }

  /** Con la misma clave y el mismo cuerpo no se propone otra vez: ni reemplaza la abierta ni avisa de nuevo (BK4 J1). */
  proponer(
    contratoId: string,
    quien: QuienMira,
    dto: ProponerAcuerdoDto,
    clave?: string,
  ): Promise<{ valor: AcuerdoDto; repetido: boolean }> {
    return this.idempotencia.unaVez(
      clave
        ? {
            ...(quien.rol === RolSolicitante.ARRENDADOR
              ? {
                  arrendadorId: quien.id,
                  endpoint: 'POST /contratos/:id/acuerdos',
                }
              : {
                  inquilinoId: quien.id,
                  endpoint: 'POST /inquilino/contratos/:id/acuerdos',
                }),
            clave,
            huella: calcularHuellaDeCuerpo({ contrato: contratoId, ...dto }),
          }
        : undefined,
      {
        repetir: (id) => this.leer(id),
        crear: (alCrear) => this.proponerNuevo(contratoId, quien, dto, alCrear),
      },
    );
  }

  private async proponerNuevo(
    contratoId: string,
    quien: QuienMira,
    dto: ProponerAcuerdoDto,
    alCrear: AlCrear,
  ): Promise<AcuerdoDto> {
    const id = await this.conContrato(contratoId, quien, async (tx) => {
      await exigirInquilinoConCuenta(tx, contratoId);
      const plan = await this.plan(tx, contratoId, dto);
      const [abierta, vigente] = await Promise.all(
        [EstadoAcuerdoPago.PROPUESTO, EstadoAcuerdoPago.VIGENTE].map((estado) =>
          tx.acuerdoPago.findFirst({
            where: { contrato_id: contratoId, estado },
            select: SELECT_PARA_CAMBIAR,
          }),
        ),
      );
      const autor = quienEs(quien.rol, quien.id);
      if (abierta) {
        await pasarAcuerdoA(tx, abierta, EstadoAcuerdoPago.REEMPLAZADO, autor);
      }
      const creado = await tx.acuerdoPago.create({
        data: {
          contrato_id: contratoId,
          propuesto_por: quien.rol,
          huella: plan.huella,
          anterior_id: (abierta ?? vigente)?.id,
          cubiertos: {
            create: plan.cubiertos.map((c, i) => ({ ...c, orden: i + 1 })),
          },
          cuotas: { create: plan.cuotas },
        },
        select: { id: true },
      });
      await alCrear(tx, creado.id);
      await registrarHecho(tx, {
        tipo: 'ACUERDO_PROPUESTO',
        contrato_id: contratoId,
        quien: autor,
        antes: null,
        despues: {
          total_centavos: plan.total_centavos,
          cuotas: plan.cuotas.length,
        },
      });
      await this.avisar(
        tx,
        contratoId,
        quien,
        TipoAlerta.ACUERDO_PROPUESTO,
        abierta && abierta.propuesto_por !== quien.rol
          ? 'Piden otro plazo para el acuerdo de pago de {unidad}. Míralo y responde.'
          : 'Proponen pagar por cuotas lo que se debe de {unidad}. Míralo y responde.',
      );
      return creado.id;
    });
    return this.leer(id);
  }

  async aceptar(
    contratoId: string,
    acuerdoId: string,
    quien: QuienMira,
  ): Promise<AcuerdoDto> {
    await this.conContrato(contratoId, quien, async (tx) => {
      const acuerdo = await this.propuesta(tx, contratoId, acuerdoId);
      exigirLaOtraParte(acuerdo.propuesto_por, quien);
      const { deudas, hoy } = await leerDeuda(tx, contratoId);
      const { cubre } = escogerDeudas(deudas, acuerdo.cubiertos);
      await exigirSinPagosPorRevisar(tx, contratoId, [
        ...cubre,
        ...acuerdo.cubiertos,
      ]);
      exigirLaMismaDeuda(acuerdo.huella, cubre);
      if (acuerdo.cuotas[0].vence < hoy) {
        throw new ConflictException({
          codigo: 'PRIMERA_CUOTA_VENCIDA',
          mensaje:
            'La primera cuota ya pasó. Propón otra vez con fechas nuevas.',
        });
      }
      const autor = quienEs(quien.rol, quien.id);
      const vigente = await tx.acuerdoPago.findFirst({
        where: {
          contrato_id: contratoId,
          estado: EstadoAcuerdoPago.VIGENTE,
        },
        select: SELECT_PARA_CAMBIAR,
      });
      if (vigente) {
        await pasarAcuerdoA(tx, vigente, EstadoAcuerdoPago.REEMPLAZADO, autor);
      }
      await exigirQueAplique(
        pasarAcuerdoA(tx, acuerdo, EstadoAcuerdoPago.VIGENTE, autor, {
          aceptado_en: new Date(),
          ...(vigente ? { anterior_id: vigente.id } : {}),
        }),
      );
      await recalcularEstadoPagoContrato(tx, contratoId);
      await this.avisar(
        tx,
        contratoId,
        quien,
        TipoAlerta.ACUERDO_RESPONDIDO,
        'Aceptaron el acuerdo de pago de {unidad}. Ya está vigente.',
      );
    });
    // Como el recibo: el acuerdo ya quedó firme y el documento, si falla, se crea al pedirlo.
    await this.documentos.generarSinPropagarErrores(acuerdoId);
    return this.leer(acuerdoId);
  }

  async noAceptar(contratoId: string, acuerdoId: string, quien: QuienMira) {
    await this.conContrato(contratoId, quien, async (tx) => {
      const acuerdo = await this.propuesta(tx, contratoId, acuerdoId);
      exigirLaOtraParte(acuerdo.propuesto_por, quien);
      await exigirQueAplique(
        pasarAcuerdoA(
          tx,
          acuerdo,
          EstadoAcuerdoPago.NO_ACEPTADO,
          quienEs(quien.rol, quien.id),
        ),
      );
      await this.avisar(
        tx,
        contratoId,
        quien,
        TipoAlerta.ACUERDO_RESPONDIDO,
        'No aceptaron el acuerdo de pago de {unidad}. La cuenta sigue igual.',
      );
    });
    return this.leer(acuerdoId);
  }

  async retirar(contratoId: string, acuerdoId: string, quien: QuienMira) {
    await this.conContrato(contratoId, quien, async (tx) => {
      const acuerdo = await this.propuesta(tx, contratoId, acuerdoId);
      if (acuerdo.propuesto_por !== quien.rol) {
        throw new ConflictException({
          codigo: 'NO_ES_TU_PROPUESTA',
          mensaje: 'Solo puede retirarla quien la propuso.',
        });
      }
      await exigirQueAplique(
        pasarAcuerdoA(
          tx,
          acuerdo,
          EstadoAcuerdoPago.RETIRADO,
          quienEs(quien.rol, quien.id),
        ),
      );
      await this.avisar(
        tx,
        contratoId,
        quien,
        TipoAlerta.ACUERDO_RETIRADO,
        'Retiraron la propuesta de acuerdo de pago de {unidad}.',
      );
    });
    return this.leer(acuerdoId);
  }

  /** Quien arrienda, solo y con una cuota vencida; en los demás casos queda pedido hasta que el otro acepte. */
  async terminar(contratoId: string, acuerdoId: string, quien: QuienMira) {
    await this.conContrato(contratoId, quien, async (tx) => {
      const acuerdo = await this.vigente(tx, contratoId, acuerdoId);
      const vencida = cuotasConEstado(acuerdo.cuotas, hoyEnBogota()).some(
        cuotaVencida,
      );
      if (quien.rol === RolSolicitante.ARRENDADOR && vencida) {
        await this.cerrarVigente(tx, acuerdo, quien);
        await this.avisar(
          tx,
          contratoId,
          quien,
          TipoAlerta.ACUERDO_TERMINADO,
          'Quien te arrienda terminó el acuerdo de pago de {unidad}: había una cuota vencida. Lo que falta volvió a sus meses.',
        );
        return;
      }
      const { count } = await tx.acuerdoPago.updateMany({
        where: {
          id: acuerdoId,
          estado: EstadoAcuerdoPago.VIGENTE,
          terminar_pedido_por: null,
        },
        data: {
          terminar_pedido_por: quien.rol,
          terminar_pedido_en: new Date(),
        },
      });
      if (count === 0) {
        throw new ConflictException({
          codigo: 'YA_SE_PIDIO',
          mensaje: 'Ya se pidió terminarlo. Falta la respuesta.',
        });
      }
      await registrarHecho(tx, {
        tipo: 'ACUERDO_TERMINAR_PEDIDO',
        contrato_id: contratoId,
        quien: quienEs(quien.rol, quien.id),
        antes: null,
        despues: null,
      });
      await this.avisar(
        tx,
        contratoId,
        quien,
        TipoAlerta.ACUERDO_TERMINAR_PEDIDO,
        'Piden terminar el acuerdo de pago de {unidad}. Mira y responde.',
      );
    });
    return this.leer(acuerdoId);
  }

  async responderTerminar(
    contratoId: string,
    acuerdoId: string,
    quien: QuienMira,
    respuesta: RespuestaDeLaParte,
  ) {
    await this.conContrato(contratoId, quien, async (tx) => {
      const acuerdo = await this.vigente(tx, contratoId, acuerdoId);
      if (!acuerdo.terminar_pedido_por) {
        throw new ConflictException({
          codigo: 'NADIE_LO_PIDIO',
          mensaje: 'Nadie ha pedido terminar este acuerdo.',
        });
      }
      exigirLaOtraParte(acuerdo.terminar_pedido_por, quien);
      if (respuesta === 'ACEPTO') {
        await this.cerrarVigente(tx, acuerdo, quien);
        await this.avisar(
          tx,
          contratoId,
          quien,
          TipoAlerta.ACUERDO_TERMINADO,
          'Aceptaron terminar el acuerdo de pago de {unidad}. Lo que falta volvió a sus meses.',
        );
        return;
      }
      await tx.acuerdoPago.update({
        where: { id: acuerdoId },
        data: { terminar_pedido_por: null, terminar_pedido_en: null },
        select: { id: true },
      });
      await registrarHecho(tx, {
        tipo: 'ACUERDO_TERMINAR_NO_ACEPTADO',
        contrato_id: contratoId,
        quien: quienEs(quien.rol, quien.id),
        antes: null,
        despues: null,
      });
      await this.avisar(
        tx,
        contratoId,
        quien,
        TipoAlerta.ACUERDO_TERMINAR_NO_ACEPTADO,
        'No aceptaron terminar el acuerdo de pago de {unidad}. Sigue vigente.',
      );
    });
    return this.leer(acuerdoId);
  }

  /** Lo pagado se queda donde cubrió: la cuenta lo sigue leyendo. Lo que falta vuelve a sus meses. */
  private async cerrarVigente(
    tx: Prisma.TransactionClient,
    acuerdo: Parameters<typeof pasarAcuerdoA>[1],
    quien: QuienMira,
  ) {
    await exigirSinPagosPorRevisar(tx, acuerdo.contrato_id, []);
    await exigirQueAplique(
      pasarAcuerdoA(
        tx,
        acuerdo,
        EstadoAcuerdoPago.TERMINADO,
        quienEs(quien.rol, quien.id),
      ),
    );
    await recalcularEstadoPagoContrato(tx, acuerdo.contrato_id);
  }

  private async plan(
    db: Prisma.TransactionClient,
    contratoId: string,
    dto: ProponerAcuerdoDto,
  ): Promise<VistaPreviaAcuerdoDto> {
    const { contrato, deudas, hoy } = await leerDeuda(db, contratoId);
    if (!CON_CUENTA_ABIERTA.has(contrato.estado)) {
      throw new ConflictException({
        codigo: 'CONTRATO_NO_ACTIVO',
        mensaje: 'En este contrato todavía no se debe nada.',
      });
    }
    const { cubre, no_se_debe } = escogerDeudas(deudas, dto.cubre);
    const vigente = acuerdoVigente(contrato.acuerdos_pago);
    await exigirSinPagosPorRevisar(db, contratoId, [
      ...cubre,
      ...dto.cubre.map((c) => ({
        concepto: c.concepto,
        periodo: c.periodo ?? null,
        cobro_arreglo_id: c.cobro_arreglo_id ?? null,
      })),
      ...(vigente?.cubiertos ?? []),
    ]);
    if (no_se_debe.length > 0 || cubre.length === 0) {
      throw new ConflictException({
        codigo: 'NO_SE_DEBE',
        mensaje:
          cubre.length === 0
            ? 'Escoge qué cubre el acuerdo: solo lo que ya se debe.'
            : 'Algo de lo que escogiste ya no se debe.',
        detalles: { se_puede_cubrir: deudas.map(soloLaDeuda) },
      });
    }
    if (dto.huella) exigirLaMismaDeuda(dto.huella, cubre);
    const total_centavos = sumar(cubre.map((d) => d.valor_centavos));
    const cuotas = armarCuotas(total_centavos, dto, hoy);
    return {
      cubiertos: cubre.map(soloLaDeuda),
      total_centavos,
      cuotas,
      por_mes: pagoPorMes(
        cuotas,
        contrato.estado === EstadoContrato.ACTIVO ? contrato.canon_centavos : 0,
      ),
      huella: huellaDeDeuda(cubre),
    };
  }

  private async propuesta(
    tx: Prisma.TransactionClient,
    contratoId: string,
    id: string,
  ) {
    const acuerdo = await this.elAcuerdo(tx, contratoId, id);
    if (acuerdo.estado !== EstadoAcuerdoPago.PROPUESTO) throw cerrada();
    return acuerdo;
  }

  private async vigente(
    tx: Prisma.TransactionClient,
    contratoId: string,
    id: string,
  ) {
    const acuerdo = await this.elAcuerdo(tx, contratoId, id);
    if (acuerdo.estado !== EstadoAcuerdoPago.VIGENTE) {
      throw new ConflictException({
        codigo: 'ACUERDO_NO_VIGENTE',
        mensaje: 'Este acuerdo no está vigente.',
      });
    }
    return acuerdo;
  }

  private async elAcuerdo(
    tx: Prisma.TransactionClient,
    contrato_id: string,
    id: string,
  ) {
    const acuerdo = await tx.acuerdoPago.findFirst({
      where: { id, contrato_id },
      select: { ...SELECT_ACUERDO, contrato_id: true, huella: true },
    });
    if (!acuerdo) throw new NotFoundException('Ese acuerdo no existe.');
    return acuerdo;
  }

  private async leer(id: string): Promise<AcuerdoDto> {
    return vistaDeAcuerdo(
      await this.prisma.acuerdoPago.findUniqueOrThrow({
        where: { id },
        select: SELECT_ACUERDO,
      }),
      hoyEnBogota(),
    );
  }

  private conContrato<T>(
    contratoId: string,
    quien: QuienMira,
    hacer: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(
      async (tx) => {
        await exigirContratoDe(tx, contratoId, quien);
        await bloquearContrato(tx, contratoId);
        return hacer(tx);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  private avisar(
    tx: Prisma.TransactionClient,
    contratoId: string,
    { rol }: QuienMira,
    tipo: TipoAlerta,
    mensaje: string,
  ) {
    return alertarALaContraparte(tx, contratoId, rol, tipo, {
      ARRENDADOR: mensaje,
      INQUILINO: mensaje,
    });
  }
}

const cerrada = () =>
  new ConflictException({
    codigo: 'PROPUESTA_CERRADA',
    mensaje: 'Esta propuesta ya se respondió, se retiró o se cambió por otra.',
  });

async function exigirQueAplique(cambio: Promise<boolean>): Promise<void> {
  if (!(await cambio)) throw cerrada();
}

function exigirLaOtraParte(propuso: RolSolicitante, quien: QuienMira): void {
  if (propuso === quien.rol) {
    throw new ConflictException({
      codigo: 'RESPONDE_LA_OTRA_PARTE',
      mensaje: 'Lo pediste tú: tiene que responder la otra parte.',
    });
  }
}

/** La cuenta nueva va en `detalles`, para que se vea qué cambió. */
function exigirLaMismaDeuda(huella: string, cubre: Deuda[]): void {
  if (huellaDeDeuda(cubre) === huella) return;
  throw new ConflictException({
    codigo: 'DEUDA_CAMBIO',
    mensaje:
      'Lo que se debe cambió desde la propuesta. Mira la cuenta nueva y propón otra vez.',
    detalles: {
      cubiertos: cubre.map(soloLaDeuda),
      total_centavos: sumar(cubre.map((d) => d.valor_centavos)),
    },
  });
}
