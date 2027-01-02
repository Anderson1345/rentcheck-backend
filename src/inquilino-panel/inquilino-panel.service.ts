import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  conDesacuerdos,
  mesesEnDesacuerdo,
} from '../common/meses-en-desacuerdo';
import { firmarTolerante } from '../common/firma-tolerante';
import {
  ConceptoPago,
  EstadoContrato,
  EstadoPago,
  Momento,
  Prisma,
  RolSolicitante,
} from '@prisma/client';
import { AlmacenamientoService } from '../almacenamiento/almacenamiento.service';
import { contratoVinculadoDelInquilino } from '../common/contrato-vinculado-inquilino';
import {
  type ContratoConExtras,
  periodosDeContrato,
  recaudoVisible,
  resumirDeuda,
  sinPagar,
} from '../common/deuda-contrato.util';
import {
  construirRespuestaEstadoCuenta,
  PeriodoEstadoCuenta,
} from '../common/estado-cuenta.util';
import { diasEntreUTC } from '../common/fechas-contrato.util';
import { firmarFotoOpcional, prefijoFotoUnidad } from '../common/foto-perfil';
import { hoyEnBogota } from '../common/hoy-bogota.util';
import { porResponder } from '../common/por-responder';
import { compararContratosDelInquilino } from '../common/orden-contratos-inquilino';
import { Puntualidad, puntualidad } from '../common/puntualidad.util';
import {
  resumenSaldoAnterior,
  SELECT_RESUMEN_SALDO_ANTERIOR,
} from '../common/saldo-anterior.util';
import { referenciaPago } from '../common/referencia-pago.util';
import { resolverIdContratoDelInquilino } from '../common/resolver-contrato-inquilino';
import { resumenTerminacion } from '../common/terminacion.util';
import { resumenAvisoNoRenovacion } from '../common/aviso-no-renovacion.util';
import { AvisoNoRenovacionService } from '../contrato/aviso-no-renovacion.service';
import { DocumentoContratoService } from '../contrato/documento-contrato.service';
import { TerminacionAnticipadaService } from '../contrato/terminacion-anticipada.service';
import { VinculacionContratoService } from '../contrato/vinculacion-contrato.service';
import { SELECT_EXTRAS_DE_CUENTA } from '../common/estado-cuenta.util';
import {
  loAparteDeLaCuenta,
  SELECT_OTROS_COBROS,
} from '../common/otros-cobros.util';
import { aPagarDelMes } from '../common/valor-del-mes.util';
import { sePagaDirecto } from '../pago/resolver-periodo-pago';
import { MARCA_DE_PRUEBA, seHizoConPrueba } from '../pagos-en-linea/de-prueba';
import { PrismaService } from '../prisma/prisma.service';
import type { ContratoDeListaInquilinoDto } from './dto/contrato-lista-inquilino.dto';
import {
  pendientesDelContrato,
  SELECT_PAGO_POR_RESPONDER,
  SELECT_PENDIENTES_DEL_CONTRATO,
} from './pendientes-contrato';

const SELECT_CONTRATO_PORTAL = {
  id: true,
  // B-66: la app necesita el id de la unidad para crear solicitudes de mantenimiento.
  unidad_id: true,
  estado: true,
  canon_centavos: true,
  ...SELECT_RESUMEN_SALDO_ANTERIOR,
  ...SELECT_EXTRAS_DE_CUENTA,
  ...SELECT_OTROS_COBROS,
  cuentas_desde: true,
  dia_pago: true,
  forma_pago: true,
  deposito_centavos: true,
  datos_recaudo: true,
  fecha_inicio: true,
  fecha_fin: true,
  pdf_contrato_ruta: true,
  terminacionAnticipadaSolicitada: true,
  terminacionAnticipadaSolicitadaPor: true,
  terminacionAnticipadaSolicitadaEn: true,
  terminacionAnticipadaMotivo: true,
  terminacionAnticipadaConfirmadaEn: true,
  terminacion_fecha_efectiva: true,
  terminacion_confirmada_por: true,
  incrementos_ipc: { orderBy: { fecha_aplicacion: 'asc' } },
  fotos_inventario: true,
  aviso_no_renovacion: true,
  // fecha_reportada y creado_en: la puntualidad (B-87) necesita la fecha del pago que completa el canon.
  pagos: {
    select: {
      ...MARCA_DE_PRUEBA,
      estado: true,
      medio: true,
      fecha_reportada: true,
      creado_en: true,
    },
  },
} as const satisfies Prisma.ContratoSelect;

/**
 * Detalle del contrato (`GET /inquilino/contratos/:id`): lo del portal más el arrendador, solo con
 * nombre, teléfono y llave Bre-B (select explícito: nunca correo, cédula, hash ni rutas).
 */
const SELECT_DETALLE_CONTRATO = {
  ...SELECT_CONTRATO_PORTAL,
  origen: true,
  arrendador: { select: { nombre: true, telefono: true, llave_breb: true } },
  unidad: {
    select: {
      nombre: true,
      tipo: true,
      inmueble_id: true,
      foto_principal_url: true,
    },
  },
} as const satisfies Prisma.ContratoSelect;

const SELECT_CONTRATO_LISTA = {
  ...SELECT_EXTRAS_DE_CUENTA,
  id: true,
  estado: true,
  canon_centavos: true,
  cuentas_desde: true,
  dia_pago: true,
  fecha_inicio: true,
  fecha_fin: true,
  creado_en: true,
  terminacionAnticipadaConfirmadaEn: true,
  terminacion_fecha_efectiva: true,
  incrementos_ipc: { orderBy: { fecha_aplicacion: 'asc' } },
  ...SELECT_PENDIENTES_DEL_CONTRATO,
  pagos: {
    select: {
      ...SELECT_PAGO_POR_RESPONDER,
      periodo: true,
      estado: true,
      monto_centavos: true,
      medio: true,
      concepto: true,
    },
  },
  unidad: {
    select: {
      id: true,
      nombre: true,
      tipo: true,
      inmueble: { select: { direccion: true, ciudad: true } },
    },
  },
} as const satisfies Prisma.ContratoSelect;

/** `de_prueba`: los que se pagaron con pagos en línea de prueba. No suman en los otros dos. */
type PuntualidadDelPanel = Puntualidad & { de_prueba: number };

type EstadoPagoPortal = 'al_dia' | 'en_mora' | 'pendiente';

/** Un período del panel, con la referencia de pago que el inquilino escribe en su transferencia. */
export interface PeriodoPanel {
  periodo: Date;
  fecha_limite: Date;
  monto_centavos: number;
  estado: PeriodoEstadoCuenta['estado'];
  referencia: string;
}

/** La deuda vencida del contrato (períodos VENCIDO o PARCIAL): cantidad, total y el detalle. */
export interface DeudaVencidaPanel {
  cantidad: number;
  total_pendiente_centavos: number;
  periodos: PeriodoPanel[];
}

export interface PanelContratoActivo {
  contrato_id: string;
  estado: EstadoContrato;
  fecha_fin: Date;
  dias_restantes: number;
  canon_vigente_centavos: number;
  estado_pago: EstadoPagoPortal;
  proximo_periodo: PeriodoPanel | null;
  periodos_vencidos: DeudaVencidaPanel;
  puntualidad: PuntualidadDelPanel;
}

export type PanelContrato =
  | PanelContratoActivo
  | {
      contratoFinalizado: false;
      programado: true;
      estado: EstadoContrato;
      fecha_inicio: Date;
      fecha_fin: Date;
    }
  | {
      contratoFinalizado: true;
      estado: EstadoContrato;
      periodos_vencidos: DeudaVencidaPanel;
      puntualidad: PuntualidadDelPanel;
    };

@Injectable()
export class InquilinoPanelService {
  private readonly logger = new Logger(InquilinoPanelService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly almacenamiento: AlmacenamientoService,
    private readonly terminacion: TerminacionAnticipadaService,
    private readonly aviso: AvisoNoRenovacionService,
    private readonly vinculacion: VinculacionContratoService,
    private readonly documentos: DocumentoContratoService,
    private readonly config: ConfigService,
  ) {}

  // ------------------------------------------------------------------
  // Rutas por id de contrato
  // ------------------------------------------------------------------

  /**
   * Contratos vinculados y no cancelados del inquilino: primero el ACTIVO,
   * luego los PROGRAMADOS por fecha de inicio y al final el resto, del más
   * reciente al más antiguo.
   */
  async listarContratos(
    inquilinoId: string,
  ): Promise<ContratoDeListaInquilinoDto[]> {
    const suyos = {
      inquilino_id: inquilinoId,
      vinculado_en: { not: null },
      estado: { not: EstadoContrato.CANCELADO },
    } satisfies Prisma.ContratoWhereInput;
    const hoy = hoyEnBogota();
    const contratos = await this.prisma.contrato.findMany({
      where: suyos,
      select: SELECT_CONTRATO_LISTA,
    });
    const espera = await porResponder(
      this.prisma,
      RolSolicitante.INQUILINO,
      suyos,
      hoy,
    );

    const ordenados = [...contratos].sort(compararContratosDelInquilino);

    return ordenados.map((contrato) => ({
      id: contrato.id,
      estado: contrato.estado,
      fecha_inicio: contrato.fecha_inicio,
      fecha_fin: contrato.fecha_fin,
      unidad: {
        id: contrato.unidad.id,
        nombre: contrato.unidad.nombre,
        tipo: contrato.unidad.tipo,
      },
      inmueble: {
        direccion: contrato.unidad.inmueble.direccion,
        ciudad: contrato.unidad.inmueble.ciudad,
      },
      estado_pago:
        contrato.estado === EstadoContrato.ACTIVO
          ? construirRespuestaEstadoCuenta(
              this.periodosDe(contrato as ContratoConCuenta, hoy),
            ).estadoPago
          : null,
      pendientes: pendientesDelContrato(contrato, espera),
    }));
  }

  async obtenerPanel(
    inquilinoId: string,
    contratoId: string,
  ): Promise<PanelContrato> {
    const contrato = await contratoVinculadoDelInquilino(
      this.prisma,
      inquilinoId,
      contratoId,
      SELECT_CONTRATO_PORTAL,
    );

    // Un contrato PROGRAMADO aún no empieza: no está finalizado ni muestra
    // datos de recaudo.
    if (contrato.estado === EstadoContrato.PROGRAMADO) {
      return {
        contratoFinalizado: false,
        programado: true,
        estado: contrato.estado,
        fecha_inicio: contrato.fecha_inicio,
        fecha_fin: contrato.fecha_fin,
      };
    }

    const hoy = hoyEnBogota();
    const periodos = this.periodosDe(contrato, hoy);
    const deuda = this.deudaVencida(contrato.id, periodos);
    // B-87: cuántos períodos ya vencidos se pagaron a tiempo (solo cuentan los pagos aprobados).
    // Uno con pagos de prueba va aparte: no dice si se pagó a tiempo (BK4 J6).
    const conPrueba = seHizoConPrueba(contrato.pagos);
    const cuenta = puntualidad(
      periodos.filter((p) => !conPrueba(p)),
      contrato.pagos.filter(
        (pago) =>
          pago.estado === EstadoPago.APROBADO &&
          pago.concepto === ConceptoPago.CANON,
      ),
      hoy,
    );
    const puntual = {
      ...cuenta,
      de_prueba: periodos.filter((p) => p.fecha_limite < hoy && conPrueba(p))
        .length,
    };

    // VENCIDO o TERMINADO (B-88): sigue siendo "finalizado", pero con lo que quedó debiendo, para
    // poder pagarlo (B-38). La fecha de terminación efectiva ya la respeta `periodosDe`.
    if (contrato.estado !== EstadoContrato.ACTIVO) {
      return {
        contratoFinalizado: true,
        estado: contrato.estado,
        periodos_vencidos: deuda,
        puntualidad: puntual,
      };
    }

    const proximo = periodos.find(sePagaDirecto);

    return {
      contrato_id: contrato.id,
      estado: contrato.estado,
      fecha_fin: contrato.fecha_fin,
      dias_restantes: Math.max(0, diasEntreUTC(hoy, contrato.fecha_fin)),
      canon_vigente_centavos: contrato.canon_centavos,
      estado_pago: construirRespuestaEstadoCuenta(periodos).estadoPago,
      proximo_periodo: proximo
        ? this.periodoDelPanel(contrato.id, proximo)
        : null,
      periodos_vencidos: deuda,
      puntualidad: puntual,
    };
  }

  async obtenerContrato(inquilinoId: string, contratoId: string) {
    const contrato = await contratoVinculadoDelInquilino(
      this.prisma,
      inquilinoId,
      contratoId,
      SELECT_DETALLE_CONTRATO,
    );
    const mostrarRecaudo = recaudoVisible(
      contrato.estado,
      this.cantidadVencidosDeCerrado(contrato),
    );

    const fotosEntrega = contrato.fotos_inventario.filter(
      (f) => f.momento === Momento.ENTREGA,
    );
    const fotosDevolucion = contrato.fotos_inventario.filter(
      (f) => f.momento === Momento.DEVOLUCION,
    );

    return {
      contratoId: contrato.id,
      // Solo el id (B-66), la foto firmada (IA2-BV5, G-2), el nombre y el tipo (PS-B2): nada más de la unidad.
      unidad: {
        id: contrato.unidad_id,
        nombre: contrato.unidad.nombre,
        tipo: contrato.unidad.tipo,
        foto_principal_url: await firmarFotoOpcional(
          this.almacenamiento,
          contrato.unidad.foto_principal_url,
          prefijoFotoUnidad(contrato.unidad.inmueble_id, contrato.unidad_id),
          this.logger,
        ),
      },
      estado: contrato.estado,
      programado: contrato.estado === EstadoContrato.PROGRAMADO,
      canon_centavos: contrato.canon_centavos,
      origen: contrato.origen,
      cuentas_desde: contrato.cuentas_desde,
      saldo_anterior: resumenSaldoAnterior(contrato),
      dia_pago: contrato.dia_pago,
      forma_pago: contrato.forma_pago,
      deposito_centavos: contrato.deposito_centavos,
      // Regla 11 (ampliada en P1-B1): con el contrato ACTIVO o, cerrado, mientras quede deuda vencida.
      datos_recaudo: mostrarRecaudo ? contrato.datos_recaudo : null,
      // Solo estos tres campos del arrendador: nunca su correo, cédula, hash ni rutas (B-89).
      arrendador: {
        nombre: contrato.arrendador.nombre,
        telefono: contrato.arrendador.telefono,
        llave_breb: mostrarRecaudo ? contrato.arrendador.llave_breb : null,
      },
      fecha_inicio: contrato.fecha_inicio,
      fecha_fin: contrato.fecha_fin,
      // OBSOLETO: usar `documentos` (CONTRATO_ORIGINAL v1 + otrosíes).
      pdf_contrato_url: await firmarTolerante(
        this.almacenamiento,
        contrato.pdf_contrato_ruta,
        this.logger,
        `el PDF heredado del contrato ${contrato.id}`,
      ),
      documentos: await this.documentos.listarDeContrato(contrato.id),
      incrementos_ipc: contrato.incrementos_ipc,
      terminacion_anticipada: resumenTerminacion(
        contrato,
        RolSolicitante.INQUILINO,
      ),
      aviso_no_renovacion: resumenAvisoNoRenovacion(
        contrato.aviso_no_renovacion,
        contrato,
        RolSolicitante.INQUILINO,
      ),
      fotos_entrega: await Promise.all(
        fotosEntrega.map((f) => this.exponerUrlFirmada(f)),
      ),
      fotos_devolucion: await Promise.all(
        fotosDevolucion.map((f) => this.exponerUrlFirmada(f)),
      ),
    };
  }

  async obtenerEstadoCuenta(inquilinoId: string, contratoId: string) {
    const contrato = await contratoVinculadoDelInquilino(
      this.prisma,
      inquilinoId,
      contratoId,
      SELECT_CONTRATO_PORTAL,
    );
    const hoy = hoyEnBogota();
    const periodos = this.periodosDe(contrato, hoy);
    return {
      ...conDesacuerdos(
        construirRespuestaEstadoCuenta(periodos, (periodo) =>
          this.referencia(contrato.id, periodo),
        ),
        await mesesEnDesacuerdo(this.prisma, contrato.id),
      ),
      saldo_anterior: resumenSaldoAnterior(contrato),
      ...loAparteDeLaCuenta(contrato, periodos, hoy),
    };
  }

  async listarDocumentos(inquilinoId: string, contratoId: string) {
    await contratoVinculadoDelInquilino(this.prisma, inquilinoId, contratoId, {
      id: true,
    });
    return this.documentos.listarDeContrato(contratoId);
  }

  async solicitarTerminacionAnticipada(
    inquilinoId: string,
    contratoId: string,
    motivo: string,
    fechaEfectiva: Date,
  ) {
    await this.exigirContrato(inquilinoId, contratoId);
    return this.terminacion.solicitar(
      contratoId,
      { inquilino_id: inquilinoId },
      RolSolicitante.INQUILINO,
      inquilinoId,
      motivo,
      fechaEfectiva,
    );
  }

  async confirmarTerminacionAnticipada(
    inquilinoId: string,
    contratoId: string,
  ) {
    await this.exigirContrato(inquilinoId, contratoId);
    return this.terminacion.confirmar(
      contratoId,
      { inquilino_id: inquilinoId },
      RolSolicitante.INQUILINO,
      inquilinoId,
    );
  }

  async cancelarTerminacionAnticipada(inquilinoId: string, contratoId: string) {
    await this.exigirContrato(inquilinoId, contratoId);
    return this.terminacion.cancelar(
      contratoId,
      { inquilino_id: inquilinoId },
      RolSolicitante.INQUILINO,
      inquilinoId,
    );
  }

  async darAvisoNoRenovacion(
    inquilinoId: string,
    contratoId: string,
    motivo?: string,
  ) {
    await this.exigirContrato(inquilinoId, contratoId);
    return this.aviso.dar(
      contratoId,
      { inquilino_id: inquilinoId },
      RolSolicitante.INQUILINO,
      inquilinoId,
      motivo,
    );
  }

  async cancelarAvisoNoRenovacion(inquilinoId: string, contratoId: string) {
    await this.exigirContrato(inquilinoId, contratoId);
    return this.aviso.cancelar(
      contratoId,
      { inquilino_id: inquilinoId },
      RolSolicitante.INQUILINO,
      inquilinoId,
    );
  }

  vincularContrato(inquilinoId: string, codigo: string) {
    return this.vinculacion.vincular(inquilinoId, codigo);
  }

  // ------------------------------------------------------------------
  // Alias OBSOLETOS `mi-*` (se retiran en B0.5): el contrato "actual" del
  // inquilino y el mismo servicio de las rutas por id.
  // ------------------------------------------------------------------

  /** Conserva la forma antigua del panel (`proximoPago`, `estadoPago`, `diasRestantes`). */
  async obtenerMiPanel(inquilinoId: string) {
    const panel = await this.obtenerPanel(
      inquilinoId,
      await this.resolverContratoActual(inquilinoId),
    );
    if (!('proximo_periodo' in panel)) {
      return panel;
    }
    return {
      proximoPago: panel.proximo_periodo
        ? {
            monto_centavos: panel.proximo_periodo.monto_centavos,
            fecha: panel.proximo_periodo.fecha_limite,
          }
        : null,
      estadoPago: panel.estado_pago,
      diasRestantes: panel.dias_restantes,
    };
  }

  async obtenerMiContrato(inquilinoId: string) {
    return this.obtenerContrato(
      inquilinoId,
      await this.resolverContratoActual(inquilinoId),
    );
  }

  async obtenerMiEstadoCuenta(inquilinoId: string) {
    return this.obtenerEstadoCuenta(
      inquilinoId,
      await this.resolverContratoActual(inquilinoId),
    );
  }

  async solicitarTerminacionMiContrato(
    inquilinoId: string,
    motivo: string,
    fechaEfectiva: Date,
  ) {
    return this.solicitarTerminacionAnticipada(
      inquilinoId,
      await this.resolverContratoActual(inquilinoId),
      motivo,
      fechaEfectiva,
    );
  }

  async confirmarTerminacionMiContrato(inquilinoId: string) {
    return this.confirmarTerminacionAnticipada(
      inquilinoId,
      await this.resolverContratoActual(inquilinoId),
    );
  }

  async cancelarTerminacionMiContrato(inquilinoId: string) {
    return this.cancelarTerminacionAnticipada(
      inquilinoId,
      await this.resolverContratoActual(inquilinoId),
    );
  }

  async darAvisoMiContrato(inquilinoId: string, motivo?: string) {
    return this.darAvisoNoRenovacion(
      inquilinoId,
      await this.resolverContratoActual(inquilinoId),
      motivo,
    );
  }

  async cancelarAvisoMiContrato(inquilinoId: string) {
    return this.cancelarAvisoNoRenovacion(
      inquilinoId,
      await this.resolverContratoActual(inquilinoId),
    );
  }

  // ------------------------------------------------------------------

  private async resolverContratoActual(inquilinoId: string): Promise<string> {
    const id = await resolverIdContratoDelInquilino(this.prisma, {
      inquilino_id: inquilinoId,
    });
    if (!id) {
      throw new NotFoundException(
        'El inquilino autenticado no tiene ningún contrato.',
      );
    }
    return id;
  }

  private async exigirContrato(inquilinoId: string, contratoId: string) {
    await contratoVinculadoDelInquilino(this.prisma, inquilinoId, contratoId, {
      id: true,
    });
  }

  private periodosDe(
    contrato: ContratoConCuenta,
    hoy: Date,
  ): PeriodoEstadoCuenta[] {
    return periodosDeContrato(contrato, hoy);
  }

  /** Referencia de pago del período (P1-B1): determinista, con la clave derivada del secreto JWT. */
  private referencia(contratoId: string, periodo: Date): string {
    return referenciaPago(
      this.config.getOrThrow<string>('JWT_SECRET'),
      contratoId,
      periodo,
    );
  }

  private periodoDelPanel(
    contratoId: string,
    periodo: PeriodoEstadoCuenta,
  ): PeriodoPanel {
    return {
      periodo: periodo.periodo,
      fecha_limite: periodo.fecha_limite,
      monto_centavos: aPagarDelMes(periodo),
      estado: periodo.estado,
      referencia: this.referencia(contratoId, periodo.periodo),
    };
  }

  /** Cantidad, total y detalle de los períodos en mora (la fórmula de siempre del panel). */
  private deudaVencida(
    contratoId: string,
    periodos: PeriodoEstadoCuenta[],
  ): DeudaVencidaPanel {
    const deuda = resumirDeuda(periodos);
    return {
      cantidad: deuda.cantidad,
      total_pendiente_centavos: deuda.total_pendiente_centavos,
      periodos: deuda.vencidos.map((p) => this.periodoDelPanel(contratoId, p)),
    };
  }

  /**
   * Períodos vencidos de un contrato VENCIDO o TERMINADO (0 en cualquier otro estado, donde no se
   * necesita): decide si el recaudo sigue visible.
   */
  private cantidadVencidosDeCerrado(contrato: ContratoConCuenta): number {
    if (
      contrato.estado !== EstadoContrato.VENCIDO &&
      contrato.estado !== EstadoContrato.TERMINADO_ANTICIPADAMENTE
    ) {
      return 0;
    }
    return sinPagar(this.periodosDe(contrato, hoyEnBogota())).length;
  }

  private async exponerUrlFirmada<
    T extends { id: string; foto_ruta: string | null },
  >(foto: T): Promise<Omit<T, 'foto_ruta'> & { foto_url: string | null }> {
    const { foto_ruta, ...resto } = foto;
    return {
      ...resto,
      foto_url: await firmarTolerante(
        this.almacenamiento,
        foto_ruta,
        this.logger,
        `la foto de inventario ${foto.id}`,
      ),
    };
  }
}

/** Lo que `calcularEstadoCuenta` necesita de un contrato del portal. */
type ContratoConCuenta = ContratoConExtras;
