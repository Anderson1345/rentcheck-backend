import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  ConceptoPago,
  EstadoIntentoPago,
  EstadoPago,
  type IntentoPagoEnLinea,
  Prisma,
  ProveedorPagoEnLinea,
} from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { exigirContratoDelArrendador } from '../common/contrato-del-arrendador';
import { contratoVinculadoDelInquilino } from '../common/contrato-vinculado-inquilino';
import { hoyEnBogota } from '../common/hoy-bogota.util';
import { calcularHuellaDeCuerpo } from '../common/huella-idempotencia.util';
import { bloquearContrato } from '../contrato/reglas-contrato';
import { diaDeHecho } from '../hecho/hecho.tipos';
import { elInquilino, registrarHecho } from '../hecho/registrar-hecho';
import {
  type AlCrear,
  IdempotenciaService,
} from '../idempotencia/idempotencia.service';
import { exigirNadaPorRevisar } from '../pago/por-revisar';
import { PrismaService } from '../prisma/prisma.service';
import { urlBasePublica } from '../recibo/recibo.util';
import { codigoNuevo, huellaDe } from './codigo';
import {
  CONFIGURACION_PAGO_EN_LINEA,
  type ConfiguracionPagoEnLinea,
} from './configuracion';
import type {
  EmpezarPagoEnLineaDto,
  PagoEnLineaDto,
  PagoEnLineaPorAclararDto,
  PagosEnLineaDelContratoDto,
  PorAclararDto,
} from './dto';
import {
  exigirSinPagosEnLinea,
  intentoEnHecho,
  noPaso,
  SIN_TERMINAR,
  vencerLosQuePasaron,
} from './en-curso';
import { loQueSeVaAPagar, SELECT_PARA_LO_QUE_FALTA } from './lo-que-falta';
import {
  consultarReferencia,
  consultarTransaccion,
  direccionDeWompi,
  PasarelaSinRespuesta,
} from './pasarela-wompi';
import { construirReferenciaPago } from './referencia-pago';
import { ResolverIntentoService } from './resolver-intento.service';
import { NO_ENTRA_PLATA, porQuePorAclarar } from './textos';

export const MINUTOS_PARA_PAGAR = 30;
/** Cada cuánto, como mucho, se le pregunta al proveedor por el mismo pago cuando la app consulta. */
const SEGUNDOS_ENTRE_CONSULTAS = 10;
/** Lo que terminó aquí puede cambiar allá (se aprueba tarde o lo devuelven): se sigue preguntando por él estos días. */
const DIAS_DESPUES = 3;
/** Terminó sin pago, pero todavía puede aprobarse. */
const SIN_PAGO: EstadoIntentoPago[] = [
  EstadoIntentoPago.VENCIDO,
  EstadoIntentoPago.RECHAZADO,
];
const MAXIMO_POR_TAREA = 300;
/** Si el proveedor no contesta tantas veces seguidas, la tarea no le pregunta más ese día. */
const FALLOS_SEGUIDOS = 3;
const EN_LA_LISTA = 50;

const CON_PAGO = {
  include: { pago: { select: { estado: true } } },
} as const satisfies Prisma.IntentoPagoEnLineaDefaultArgs;
type Intento = Prisma.IntentoPagoEnLineaGetPayload<typeof CON_PAGO>;

const noEsta = () => new NotFoundException('Pago en línea no encontrado.');

/** Con el pago ya anulado no queda nada que aclarar. */
function porAclararDe(intento: Intento): PorAclararDto | null {
  const { por_aclarar_en, motivo_por_aclarar, pago } = intento;
  return por_aclarar_en &&
    motivo_por_aclarar &&
    pago?.estado !== EstadoPago.ANULADO
    ? {
        en: por_aclarar_en,
        motivo: motivo_por_aclarar,
        mensaje: porQuePorAclarar(motivo_por_aclarar),
      }
    : null;
}

const loQueVenLosDos = (intento: Intento) => ({
  concepto: intento.concepto,
  periodo: intento.periodo && diaDeHecho(intento.periodo),
  cobro_arreglo_id: intento.cobro_arreglo_id,
  cuota_id: intento.cuota_id,
  valor_centavos: intento.valor_centavos,
  de_prueba: true as const,
  pago_id: intento.pago_id,
  devuelto_en: intento.devuelto_en,
});

/** Empezar, ver y cancelar un pago en línea de prueba (BK4 J6). Aquí no se aprueba nada: eso es de `ResolverIntentoService`. */
@Injectable()
export class PagosEnLineaService {
  private readonly logger = new Logger(PagosEnLineaService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly idempotencia: IdempotenciaService,
    private readonly resolver: ResolverIntentoService,
    @Inject(CONFIGURACION_PAGO_EN_LINEA)
    private readonly config: ConfiguracionPagoEnLinea,
  ) {}

  async empezar(
    contratoId: string,
    inquilinoId: string,
    dto: EmpezarPagoEnLineaDto,
    clave?: string,
  ): Promise<{ valor: PagoEnLineaDto; repetido: boolean }> {
    return this.idempotencia.unaVez(
      clave === undefined
        ? undefined
        : {
            inquilinoId,
            endpoint: 'POST /inquilino/contratos/:id/pago-en-linea',
            clave,
            huella: calcularHuellaDeCuerpo({
              contratoId,
              concepto: dto.concepto ?? ConceptoPago.CANON,
              periodo: dto.periodo?.toISOString().slice(0, 7),
              cobro_arreglo_id: dto.cobro_arreglo_id,
              cuota_id: dto.cuota_id,
            }),
          },
      {
        repetir: (id) => this.repetir(id, inquilinoId),
        crear: (alCrear) => this.crear(contratoId, inquilinoId, dto, alCrear),
      },
    );
  }

  private async crear(
    contratoId: string,
    inquilinoId: string,
    dto: EmpezarPagoEnLineaDto,
    alCrear: AlCrear,
  ): Promise<PagoEnLineaDto> {
    const id = randomUUID();
    const codigo = codigoNuevo();
    const intento = await this.prisma.$transaction(
      async (tx) => {
        await bloquearContrato(tx, contratoId);
        const contrato = await contratoVinculadoDelInquilino(
          tx,
          inquilinoId,
          contratoId,
          {
            ...SELECT_PARA_LO_QUE_FALTA,
            id: true,
            arrendador: { select: { acepta_pago_en_linea: true } },
          },
        );
        const { proveedor } = this.config;
        if (!proveedor || !contrato.arrendador.acepta_pago_en_linea) {
          throw new ConflictException({
            codigo: 'PAGO_EN_LINEA_NO_DISPONIBLE',
            mensaje: 'En este arriendo no se puede pagar en línea.',
          });
        }
        const ahora = new Date();
        await vencerLosQuePasaron(tx, { contrato_id: contratoId }, ahora);
        const { periodo_del_pago, valor_centavos } = loQueSeVaAPagar(
          contrato,
          dto,
          hoyEnBogota(ahora),
        );
        const concepto = dto.concepto ?? ConceptoPago.CANON;
        const quePaga = {
          concepto,
          cobro_arreglo_id: dto.cobro_arreglo_id ?? null,
          cuota_id: dto.cuota_id ?? null,
        };
        const deLoMismo = { ...quePaga, periodo: periodo_del_pago };
        await exigirSinPagosEnLinea(tx, contratoId, [deLoMismo], { ahora });
        // `POST /pagos` cambia un reporte sin revisar por el nuevo. Aquí no: el comprobante puede ser de plata de verdad.
        await exigirNadaPorRevisar(
          tx,
          { contrato_id: contratoId, ...deLoMismo },
          'Espera a que lo revisen.',
        );
        const creado = await tx.intentoPagoEnLinea.create({
          data: {
            id,
            contrato_id: contratoId,
            inquilino_id: inquilinoId,
            ...quePaga,
            periodo: concepto === ConceptoPago.CANON ? periodo_del_pago : null,
            valor_centavos,
            referencia: construirReferenciaPago(id, 1),
            proveedor,
            codigo_hash:
              proveedor === ProveedorPagoEnLinea.DE_MENTIRA
                ? huellaDe(codigo)
                : null,
            creado_en: ahora,
            vence_en: new Date(ahora.getTime() + MINUTOS_PARA_PAGAR * 60_000),
          },
          ...CON_PAGO,
        });
        await registrarHecho(tx, {
          tipo: 'PAGO_EN_LINEA_EMPEZADO',
          contrato_id: contratoId,
          quien: elInquilino(inquilinoId),
          antes: null,
          despues: intentoEnHecho(creado),
        });
        await alCrear(tx, creado.id);
        return creado;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
    return this.vista(intento, codigo);
  }

  /**
   * La misma petición otra vez: el mismo pago. Del código solo se guarda su huella, así que la página de prueba recibe uno
   * nuevo y la dirección anterior deja de servir.
   */
  private async repetir(
    id: string,
    inquilinoId: string,
  ): Promise<PagoEnLineaDto> {
    const codigo = codigoNuevo();
    const { count } = await this.prisma.intentoPagoEnLinea.updateMany({
      where: {
        id,
        inquilino_id: inquilinoId,
        proveedor: ProveedorPagoEnLinea.DE_MENTIRA,
        estado: EstadoIntentoPago.CREADO,
        vence_en: { gt: new Date() },
      },
      data: { codigo_hash: huellaDe(codigo) },
    });
    return this.vista(
      await this.suyo(id, inquilinoId),
      count === 1 ? codigo : undefined,
    );
  }

  /** Si no ha terminado, le pregunta primero al proveedor: no hay que esperar a que avise. */
  async ver(id: string, inquilinoId: string): Promise<PagoEnLineaDto> {
    const intento = await this.suyo(id, inquilinoId);
    await this.ponerAlDia(intento).catch((error: unknown) => {
      if (!(error instanceof PasarelaSinRespuesta)) throw error;
      // No contestó: se muestra lo que se sabe. La app vuelve a preguntar.
    });
    return this.vista(await this.suyo(id, inquilinoId));
  }

  /** 409 si ya empezó. Con Wompi se comprueba antes de cancelar: la persona pudo pagar hace un momento. */
  async cancelar(id: string, inquilinoId: string): Promise<PagoEnLineaDto> {
    const intento = await this.suyo(id, inquilinoId);
    try {
      await this.ponerAlDia(intento, true);
    } catch (error) {
      if (!(error instanceof PasarelaSinRespuesta)) throw error;
      throw new ServiceUnavailableException({
        codigo: 'PASARELA_SIN_RESPUESTA',
        mensaje:
          'No pudimos comprobar si el pago ya empezó. Intenta otra vez en un momento.',
      });
    }
    await this.prisma.$transaction(
      async (tx) => {
        await bloquearContrato(tx, intento.contrato_id);
        const actual = await tx.intentoPagoEnLinea.findUniqueOrThrow({
          where: { id },
        });
        // Repetirlo no cambia nada.
        if (actual.cancelado_en) return;
        if (actual.estado !== EstadoIntentoPago.CREADO) {
          throw new ConflictException({
            codigo: 'PAGO_EN_LINEA_NO_SE_CANCELA',
            mensaje: SIN_TERMINAR.includes(actual.estado)
              ? 'El pago ya empezó: espera a que termine.'
              : 'Este pago ya terminó.',
          });
        }
        await noPaso(tx, actual, 'VENCIDO', {
          quien: elInquilino(inquilinoId),
          cancelado: true,
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
    return this.vista(await this.suyo(id, inquilinoId));
  }

  async delContrato(
    contratoId: string,
    inquilinoId: string,
  ): Promise<PagosEnLineaDelContratoDto> {
    const { arrendador } = await contratoVinculadoDelInquilino(
      this.prisma,
      inquilinoId,
      contratoId,
      { arrendador: { select: { acepta_pago_en_linea: true } } },
    );
    const intentos = await this.prisma.intentoPagoEnLinea.findMany({
      where: { contrato_id: contratoId, inquilino_id: inquilinoId },
      orderBy: [{ creado_en: 'desc' }, { id: 'asc' }],
      take: EN_LA_LISTA,
      ...CON_PAGO,
    });
    return {
      disponible:
        this.config.proveedor !== null && arrendador.acepta_pago_en_linea,
      de_prueba: true,
      explicacion: NO_ENTRA_PLATA,
      pagos: intentos.map((i) => this.vista(i)),
    };
  }

  /** Lo que quedó por aclarar en un contrato de quien arrienda. Los demás intentos no le incumben. */
  async porAclarar(
    contratoId: string,
    arrendadorId: string,
  ): Promise<PagoEnLineaPorAclararDto[]> {
    await exigirContratoDelArrendador(this.prisma, arrendadorId, contratoId);
    const intentos = await this.prisma.intentoPagoEnLinea.findMany({
      where: { contrato_id: contratoId, por_aclarar_en: { not: null } },
      orderBy: [{ por_aclarar_en: 'desc' }, { id: 'asc' }],
      ...CON_PAGO,
    });
    return intentos.flatMap((intento) => {
      const por_aclarar = porAclararDe(intento);
      return por_aclarar ? [{ ...loQueVenLosDos(intento), por_aclarar }] : [];
    });
  }

  /**
   * Para la tarea diaria: pregunta por lo que no terminó y por lo que terminó hace poco, y marca lo que se pasó de hora. Con los pagos apagados no pregunta
   * ni aprueba nada; solo vence. Uno que falle no detiene a los demás.
   */
  async revisar(
    ahora = new Date(),
  ): Promise<{ revisados: number; vencidos: number; errores: number }> {
    const desde = new Date(ahora.getTime() - DIAS_DESPUES * 86_400_000);
    const intentos = await this.prisma.intentoPagoEnLinea.findMany({
      where: {
        OR: [
          { estado: { in: SIN_TERMINAR } },
          {
            estado: { in: [...SIN_PAGO, EstadoIntentoPago.APROBADO] },
            devuelto_en: null,
            proveedor: ProveedorPagoEnLinea.WOMPI_PRUEBAS,
            resuelto_en: { gte: desde },
          },
        ],
      },
      // Primero lo que no ha terminado: así está en la lista de estados.
      orderBy: [{ estado: 'asc' }, { creado_en: 'asc' }, { id: 'asc' }],
      take: MAXIMO_POR_TAREA,
    });
    const cuenta = { revisados: 0, vencidos: 0, errores: 0 };
    let seguidos = 0;
    for (const intento of intentos) {
      try {
        if (seguidos < FALLOS_SEGUIDOS) {
          await this.consultar(intento);
          seguidos = 0;
          cuenta.revisados += 1;
        }
      } catch (error) {
        seguidos += 1;
        cuenta.errores += 1;
        if (!(error instanceof PasarelaSinRespuesta)) {
          this.logger.error(
            `No se pudo revisar un pago en línea: ${error instanceof Error ? error.name : 'Error'}`,
          );
        }
      }
      if (SIN_TERMINAR.includes(intento.estado)) {
        cuenta.vencidos += await this.vencer(intento, ahora);
      }
    }
    return cuenta;
  }

  private vencer(
    { id, contrato_id }: Pick<IntentoPagoEnLinea, 'id' | 'contrato_id'>,
    ahora: Date,
  ): Promise<number> {
    return this.prisma.$transaction(
      async (tx) => {
        await bloquearContrato(tx, contrato_id);
        return vencerLosQuePasaron(tx, { contrato_id, id }, ahora);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  /** Uno que no terminó: le pregunta al proveedor, con pausa entre preguntas, y lo vence si pasó su hora. */
  private async ponerAlDia(
    intento: IntentoPagoEnLinea,
    sinPausa = false,
  ): Promise<void> {
    const reciente =
      SIN_PAGO.includes(intento.estado) &&
      intento.resuelto_en !== null &&
      Date.now() - intento.resuelto_en.getTime() < DIAS_DESPUES * 86_400_000;
    const sinTerminar = SIN_TERMINAR.includes(intento.estado);
    if (!sinTerminar && !reciente) return;
    try {
      if (sinPausa || (await this.tocaPreguntar(intento))) {
        await this.consultar(intento);
      }
    } finally {
      if (sinTerminar && intento.vence_en <= new Date()) {
        await this.vencer(intento, new Date());
      }
    }
  }

  /** De varias consultas a la vez, solo una le pregunta al proveedor. */
  private async tocaPreguntar({ id }: IntentoPagoEnLinea): Promise<boolean> {
    if (this.config.modo !== 'wompi_pruebas') return false;
    const ahora = new Date();
    const { count } = await this.prisma.intentoPagoEnLinea.updateMany({
      where: {
        id,
        OR: [
          { consultado_en: null },
          {
            consultado_en: {
              lte: new Date(ahora.getTime() - SEGUNDOS_ENTRE_CONSULTAS * 1000),
            },
          },
        ],
      },
      data: { consultado_en: ahora },
    });
    return count === 1;
  }

  /** Le pregunta al proveedor cómo va y aplica lo que diga. No hace nada si es de otro proveedor o si está apagado. */
  private async consultar(intento: IntentoPagoEnLinea): Promise<void> {
    if (
      this.config.modo !== 'wompi_pruebas' ||
      intento.proveedor !== this.config.proveedor
    ) {
      return;
    }
    const { llaves } = this.config;
    // Si una no pasó, en la misma página se pudo intentar otra vez: se pregunta por todas las de esa referencia.
    const dicho =
      intento.transaccion_id && !SIN_PAGO.includes(intento.estado)
        ? await consultarTransaccion(intento.transaccion_id, llaves)
        : await consultarReferencia(intento.referencia, llaves);
    if (dicho?.referencia === intento.referencia) {
      await this.resolver.aplicar(dicho);
    }
  }

  private async suyo(id: string, inquilinoId: string): Promise<Intento> {
    const intento = await this.prisma.intentoPagoEnLinea.findFirst({
      where: { id, inquilino_id: inquilinoId },
      ...CON_PAGO,
    });
    if (!intento) throw noEsta();
    return intento;
  }

  private direccion(intento: Intento, codigo?: string): string | null {
    const abierto =
      intento.estado === EstadoIntentoPago.CREADO &&
      intento.vence_en > new Date() &&
      intento.proveedor === this.config.proveedor;
    if (!abierto) return null;
    if (this.config.modo === 'wompi_pruebas') {
      return direccionDeWompi(
        intento,
        this.config.llaves,
        `${urlBasePublica()}/pago-de-prueba`,
      );
    }
    return codigo === undefined
      ? null
      : `${urlBasePublica()}/pago-de-prueba/${intento.referencia}?codigo=${codigo}`;
  }

  private vista(intento: Intento, codigo?: string): PagoEnLineaDto {
    return {
      id: intento.id,
      contrato_id: intento.contrato_id,
      ...loQueVenLosDos(intento),
      estado: intento.estado,
      cancelado: intento.cancelado_en !== null,
      se_puede_cancelar: intento.estado === EstadoIntentoPago.CREADO,
      direccion_para_pagar: this.direccion(intento, codigo),
      creado_en: intento.creado_en,
      vence_en: intento.vence_en,
      resuelto_en: intento.resuelto_en,
      por_aclarar: porAclararDe(intento),
    };
  }
}
