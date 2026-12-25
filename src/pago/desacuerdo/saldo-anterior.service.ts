import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, RolSolicitante, TipoAlerta } from '@prisma/client';
import {
  alertarAlArrendadorDelContrato,
  alertarAlInquilinoDelContrato,
} from '../../alerta/crear-alerta';
import { AlmacenamientoService } from '../../almacenamiento/almacenamiento.service';
import { exigirContratoDelArrendador } from '../../common/contrato-del-arrendador';
import { contratoVinculadoDelInquilino } from '../../common/contrato-vinculado-inquilino';
import {
  type SaldoAnterior,
  saldoAnteriorDe,
  SELECT_PARA_SALDO_ANTERIOR,
} from '../../common/saldo-anterior.util';
import { bloquearContrato } from '../../contrato/reglas-contrato';
import {
  ClienteDeTransaccion,
  elArrendador,
  elInquilino,
  quienEs,
  registrarHecho,
} from '../../hecho/registrar-hecho';
import { PrismaService } from '../../prisma/prisma.service';
import {
  abrirDesacuerdo,
  agregarVersion,
  cerrarDesacuerdo,
  desacuerdoDeSaldoAbierto,
  errorDesacuerdoYaAbierto,
  errorSinDesacuerdo,
  exponerDesacuerdo,
  INCLUDE_DESACUERDO,
} from './desacuerdo';
import { FotoVersionService } from './foto-version.service';
import type { Parte } from './pago-desacuerdo.service';
import { SaldoAnteriorDetalleDto } from './saldo-anterior.dto';

/** Lo que falta del saldo ya se acordó en cuotas: para cambiarlo, primero se termina o se cambia el acuerdo (BK2 G5). */
async function exigirSaldoFueraDelAcuerdo(
  tx: Pick<Prisma.TransactionClient, 'acuerdoPago'>,
  contrato_id: string,
): Promise<void> {
  const acuerdo = await tx.acuerdoPago.findFirst({
    where: {
      contrato_id,
      estado: 'VIGENTE',
      cubiertos: { some: { concepto: 'SALDO_ANTERIOR' } },
    },
    select: { id: true },
  });
  if (acuerdo) {
    throw new ConflictException({
      codigo: 'ACUERDO_VIGENTE',
      mensaje:
        'El saldo de antes se está pagando en un acuerdo. Termínenlo o cámbienlo primero.',
      detalles: { acuerdo_id: acuerdo.id },
    });
  }
}

/**
 * El desacuerdo sobre el saldo de antes (BK1 F3): el mismo camino de los pagos, pero del contrato. Lo abre el
 * inquilino y se cierra cuando acepta el saldo o cuando el arrendador lo corrige.
 */
@Injectable()
export class SaldoAnteriorService {
  private readonly logger = new Logger(SaldoAnteriorService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly almacenamiento: AlmacenamientoService,
    private readonly fotos: FotoVersionService,
  ) {}

  /** 404 si el contrato no es de esa parte o no tiene saldo de antes. */
  private async saldoDe(
    cliente: Pick<Prisma.TransactionClient, 'contrato'>,
    contratoId: string,
    parte: Parte,
  ): Promise<SaldoAnterior> {
    if (parte.rol === RolSolicitante.INQUILINO) {
      await contratoVinculadoDelInquilino(cliente, parte.id, contratoId, {
        id: true,
      });
    } else {
      await exigirContratoDelArrendador(cliente, parte.id, contratoId);
    }
    const saldo = saldoAnteriorDe(
      await cliente.contrato.findUniqueOrThrow({
        where: { id: contratoId },
        select: SELECT_PARA_SALDO_ANTERIOR,
      }),
    );
    if (!saldo) {
      throw new NotFoundException('Este contrato no tiene un saldo de antes.');
    }
    return saldo;
  }

  async leer(
    contratoId: string,
    parte: Parte,
  ): Promise<SaldoAnteriorDetalleDto> {
    const saldo = await this.saldoDe(this.prisma, contratoId, parte);
    const ultimo = await this.prisma.desacuerdo.findFirst({
      where: { contrato_id: contratoId, pago_id: null },
      orderBy: INCLUDE_DESACUERDO.desacuerdos.orderBy,
      include: INCLUDE_DESACUERDO.desacuerdos.include,
    });
    return {
      ...saldo,
      en_desacuerdo: ultimo !== null && ultimo.resuelto_en === null,
      desacuerdo: await exponerDesacuerdo(
        ultimo ?? undefined,
        this.almacenamiento,
        this.logger,
      ),
    };
  }

  private conContratoBloqueado(
    contratoId: string,
    parte: Parte,
    cambio: (tx: ClienteDeTransaccion, saldo: SaldoAnterior) => Promise<void>,
  ): Promise<void> {
    return this.prisma.$transaction(
      async (tx) => {
        await this.saldoDe(tx, contratoId, parte);
        await bloquearContrato(tx, contratoId);
        await cambio(tx, await this.saldoDe(tx, contratoId, parte));
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  private async abierto(
    cliente: Pick<Prisma.TransactionClient, 'desacuerdo'>,
    contratoId: string,
  ) {
    const desacuerdo = await desacuerdoDeSaldoAbierto(cliente, contratoId);
    if (!desacuerdo) {
      throw errorSinDesacuerdo();
    }
    return desacuerdo;
  }

  async abrir(contratoId: string, inquilinoId: string, texto?: string) {
    const parte: Parte = { rol: RolSolicitante.INQUILINO, id: inquilinoId };
    await this.conContratoBloqueado(contratoId, parte, async (tx) => {
      if (await desacuerdoDeSaldoAbierto(tx, contratoId)) {
        throw errorDesacuerdoYaAbierto();
      }
      await abrirDesacuerdo(tx, {
        contrato_id: contratoId,
        pago_id: null,
        tipo: 'SALDO_NO_ES_ASI',
        abierto_por: RolSolicitante.INQUILINO,
        quien: elInquilino(inquilinoId),
        versiones: [{ autor: RolSolicitante.INQUILINO, texto }],
      });
      await this.avisar(
        tx,
        contratoId,
        parte.rol,
        TipoAlerta.DESACUERDO_ABIERTO,
        'En {unidad} no están de acuerdo con el saldo de antes. Mira lo que cuentan.',
      );
    });
    return this.leer(contratoId, parte);
  }

  async agregarVersion(
    contratoId: string,
    parte: Parte,
    texto: string | undefined,
    foto: Express.Multer.File | undefined,
  ) {
    this.fotos.exigirContenido(texto, foto);
    // Se comprueba antes de subir, y otra vez con el contrato bloqueado.
    await this.saldoDe(this.prisma, contratoId, parte);
    await this.abierto(this.prisma, contratoId);
    await this.fotos.conFoto(contratoId, foto, (ruta) =>
      this.conContratoBloqueado(contratoId, parte, async (tx) => {
        await agregarVersion(
          tx,
          await this.abierto(tx, contratoId),
          { autor: parte.rol, texto, foto_ruta: ruta },
          quienEs(parte.rol, parte.id),
        );
        await this.avisar(
          tx,
          contratoId,
          parte.rol,
          TipoAlerta.DESACUERDO_NUEVA_VERSION,
          'Hay algo nuevo en el desacuerdo sobre el saldo de antes ({unidad}).',
        );
      }),
    );
    return this.leer(contratoId, parte);
  }

  /** El inquilino acepta el saldo como está. */
  async aceptar(contratoId: string, inquilinoId: string) {
    const parte: Parte = { rol: RolSolicitante.INQUILINO, id: inquilinoId };
    await this.conContratoBloqueado(contratoId, parte, async (tx) => {
      await cerrarDesacuerdo(
        tx,
        await this.abierto(tx, contratoId),
        'ESTA_BIEN',
        elInquilino(inquilinoId),
      );
      await this.avisarCierre(tx, contratoId, parte.rol);
    });
    return this.leer(contratoId, parte);
  }

  /** El arrendador corrige el saldo: nunca por debajo de lo que ya se abonó. */
  async corregir(contratoId: string, arrendadorId: string, nuevo: number) {
    const parte: Parte = { rol: RolSolicitante.ARRENDADOR, id: arrendadorId };
    await this.conContratoBloqueado(contratoId, parte, async (tx, saldo) => {
      const desacuerdo = await this.abierto(tx, contratoId);
      await exigirSaldoFueraDelAcuerdo(tx, contratoId);
      if (nuevo < saldo.pagado) {
        throw new ConflictException({
          codigo: 'SALDO_MENOR_QUE_LO_ABONADO',
          mensaje: 'El saldo no puede quedar por debajo de lo que ya se abonó.',
          detalles: { pagado_centavos: saldo.pagado },
        });
      }
      const quien = elArrendador(arrendadorId);
      await cerrarDesacuerdo(tx, desacuerdo, 'SALDO_CORREGIDO', quien);
      const { count } = await tx.contrato.updateMany({
        where: { id: contratoId, saldo_anterior_centavos: saldo.inicial },
        data: { saldo_anterior_centavos: nuevo },
      });
      if (count === 1) {
        await registrarHecho(tx, {
          tipo: 'SALDO_ANTERIOR_CORREGIDO',
          contrato_id: contratoId,
          quien,
          antes: { saldo_anterior_centavos: saldo.inicial },
          despues: { saldo_anterior_centavos: nuevo },
        });
      }
      await this.avisarCierre(tx, contratoId, parte.rol);
    });
    return this.leer(contratoId, parte);
  }

  private avisarCierre(
    tx: ClienteDeTransaccion,
    contratoId: string,
    actor: RolSolicitante,
  ) {
    return this.avisar(
      tx,
      contratoId,
      actor,
      TipoAlerta.DESACUERDO_RESUELTO,
      'Se cerró el desacuerdo sobre el saldo de antes ({unidad}).',
    );
  }

  /** Aviso a la otra parte. */
  private async avisar(
    tx: ClienteDeTransaccion,
    contratoId: string,
    actor: RolSolicitante,
    tipo: TipoAlerta,
    mensaje: string,
  ): Promise<void> {
    if (actor === RolSolicitante.INQUILINO) {
      await alertarAlArrendadorDelContrato(tx, contratoId, tipo, mensaje);
      return;
    }
    await alertarAlInquilinoDelContrato(tx, contratoId, { tipo, mensaje });
  }
}
