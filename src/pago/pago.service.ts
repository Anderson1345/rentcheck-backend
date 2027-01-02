import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { firmarTolerante } from '../common/firma-tolerante';
import {
  ConceptoPago,
  Desacuerdo,
  EstadoPago,
  MotivoRechazoPago,
  Prisma,
  RolSolicitante,
  TipoAlerta,
  VersionDesacuerdo,
} from '@prisma/client';
import { randomUUID } from 'node:crypto';
import {
  alertarAlArrendadorDelContrato,
  alertarAlInquilinoDelContrato,
  vinculosDelPago,
} from '../alerta/crear-alerta';
import {
  textoPagoAprobado,
  textoPagoRechazado,
  textoPagoReportado,
} from '../alerta/textos-alerta';
import { basename, extname } from 'path';
import { soloElDueno } from '../ayudante/acceso-vivo';
import { ayudaEnCurso } from '../ayudante/contexto';
import { quienAnotoPagos } from '../ayudante/lo-anoto';
import { AlmacenamientoService } from '../almacenamiento/almacenamiento.service';
import { PrismaService } from '../prisma/prisma.service';
import { PeriodoEstadoCuenta } from '../common/estado-cuenta.util';
import { conFotoDeUnidadAnidada } from '../common/foto-perfil';
import { exigirContratoDelArrendador } from '../common/contrato-del-arrendador';
import { contratoVinculadoDelInquilino } from '../common/contrato-vinculado-inquilino';
import { hoyEnBogota } from '../common/hoy-bogota.util';
import {
  conInquilinoDeLaCopia,
  CopiaInquilino,
  SELECT_COPIA_INQUILINO,
} from '../common/inquilino-copia';
import {
  periodosDelContrato,
  periodosPorContrato,
  recalcularEstadoPagoContrato,
  SELECT_PARA_ESTADO_CUENTA,
} from '../common/recalcular-estado-pago';
import { bloquearContrato } from '../contrato/reglas-contrato';
import {
  extensionDeComprobante,
  tipoDeComprobante,
} from '../common/comprobante-tipo.util';
import { calcularHuellaPago } from '../common/huella-idempotencia.util';
import { referenciaPago } from '../common/referencia-pago.util';
import {
  IdempotenciaService,
  ParametrosClave,
} from '../idempotencia/idempotencia.service';
import { CrearPagoDto } from './dto/crear-pago.dto';
import { ReciboService } from '../recibo/recibo.service';
import { pagoEnHecho } from '../hecho/hecho.tipos';
import {
  elArrendador,
  elInquilino,
  registrarHecho,
} from '../hecho/registrar-hecho';
import { loDeSuMes } from './periodo-cuenta.util';
import { SELECT_OTROS_COBROS } from '../common/otros-cobros.util';
import { revisarAcuerdoDeCuota } from '../acuerdo/revisar-acuerdo';
import { exigirAbonoPosible } from './abono-saldo';
import {
  abrirDesacuerdo,
  exponerDesacuerdo,
  INCLUDE_DESACUERDO,
} from './desacuerdo/desacuerdo';
import { DesacuerdoDto } from './desacuerdo/dto';
import { SituacionPago, situacionDelPago } from './desacuerdo/situacion-pago';
import { exigirSinPagoEnLinea } from '../pagos-en-linea/en-curso';
import { periodoParaPago } from './resolver-periodo-pago';
import {
  exigirMotivoCorresponde,
  RechazarPagoDto,
  validarReglasMotivoRechazo,
} from './dto/rechazar-pago.dto';

/** Lo que necesita la respuesta de un pago además de sus columnas simples. */
interface PagoPorResponder {
  id: string;
  contrato_id: string;
  periodo: Date;
  comprobante_ruta: string | null;
  estado: EstadoPago;
  registrado_por: RolSolicitante;
  desacuerdos: (Desacuerdo & { versiones: VersionDesacuerdo[] })[];
}

@Injectable()
export class PagoService {
  private readonly logger = new Logger(PagoService.name);
  private get INCLUDE_PAGO() {
    return {
      ...INCLUDE_DESACUERDO,
      contrato: {
        select: {
          id: true,
          tipo_plantilla: true,
          canon_centavos: true,
          dia_pago: true,
          forma_pago: true,
          deposito_centavos: true,
          fecha_inicio: true,
          fecha_fin: true,
          estado: true,
          unidad: {
            include: {
              inmueble: {
                select: { id: true, direccion: true, ciudad: true },
              },
            },
          },
          // Nombre, cédula y teléfono del inquilino: la copia del contrato.
          ...SELECT_COPIA_INQUILINO,
          inquilino_cedula: !ayudaEnCurso(),
        },
      },
    } as const satisfies Prisma.PagoInclude;
  }

  /** Arma `contrato.inquilino` con la copia del contrato (sin `inquilino_id` suelto). */
  private conInquilinoDeLaCopia<T extends { contrato: CopiaInquilino }>(
    pago: T,
  ) {
    const { inquilino_id, ...contrato } = conInquilinoDeLaCopia(pago.contrato);
    void inquilino_id;
    return { ...pago, contrato };
  }

  constructor(
    private readonly prisma: PrismaService,
    private readonly almacenamiento: AlmacenamientoService,
    private readonly idempotencia: IdempotenciaService,
    private readonly config: ConfigService,
    private readonly recibos: ReciboService,
  ) {}

  async crear(
    dto: CrearPagoDto,
    inquilinoId: string,
    comprobante: Express.Multer.File | undefined,
    claveIdempotencia?: string,
  ) {
    let parametrosClave: ParametrosClave | undefined;
    if (claveIdempotencia) {
      parametrosClave = {
        inquilinoId,
        endpoint: 'POST /pagos',
        clave: claveIdempotencia,
        huella: calcularHuellaPago({
          contratoId: dto.contratoId,
          monto_centavos: dto.monto_centavos,
          fecha_reportada: dto.fecha_reportada,
          periodo: dto.periodo,
          comprobante: comprobante?.buffer ?? null,
          medio: dto.medio,
          entregado_por: dto.entregado_por,
          recibido_por: dto.recibido_por,
          concepto: dto.concepto,
          cobro_arreglo_id: dto.cobro_arreglo_id,
          cuota_id: dto.cuota_id,
        }),
      };
      const recursoId =
        await this.idempotencia.buscarRecursoExistente(parametrosClave);
      if (recursoId) {
        return this.reproducirPago(recursoId);
      }
    }

    const { contrato, periodo } = await this.validarReporte(
      this.prisma,
      dto,
      inquilinoId,
    );

    let reclamoId: string | undefined;
    if (parametrosClave) {
      const reclamo = await this.idempotencia.reclamar(parametrosClave);
      if ('recursoId' in reclamo) {
        return this.reproducirPago(reclamo.recursoId);
      }
      reclamoId = reclamo.reclamoId;
    }

    // Dos reportes con el mismo nombre pueden subir su archivo en el mismo instante.
    const rutaDestino = comprobante
      ? `pagos/${contrato.id}/${randomUUID()}-${this.nombreDeComprobante(comprobante.originalname, comprobante.mimetype)}`
      : null;
    let archivoSubido = false;
    let nuevoPago: Awaited<ReturnType<PagoService['crearRegistroPago']>>;

    try {
      if (comprobante && rutaDestino) {
        await this.almacenamiento.subirArchivo(
          comprobante.buffer,
          rutaDestino,
          comprobante.mimetype,
        );
        archivoSubido = true;
      }

      nuevoPago = await this.crearRegistroPago({
        dto,
        contratoId: contrato.id,
        inquilinoId,
        periodoElegido: periodo,
        rutaDestino,
        reclamoId,
      });
    } catch (error) {
      if (reclamoId) {
        await this.idempotencia.liberarReclamo(reclamoId);
      }
      if (archivoSubido && rutaDestino) {
        await this.eliminarArchivoHuérfano(rutaDestino);
      }
      throw error;
    }

    // Los períodos salen del recálculo de la propia transacción: ya incluyen el pago nuevo.
    return {
      pago: await this.exponerUrlFirmada({
        ...nuevoPago.pago,
        ...loDeSuMes(nuevoPago.periodos, nuevoPago.pago.periodo),
      }),
      reproducido: false,
    };
  }

  private async validarReporte(
    cliente: Prisma.TransactionClient,
    dto: CrearPagoDto,
    inquilinoId: string,
    periodoElegido?: Date,
  ) {
    const contrato = await cliente.contrato.findFirst({
      where: {
        id: dto.contratoId,
        inquilino_id: inquilinoId,
        vinculado_en: { not: null },
      },
      select: {
        ...SELECT_PARA_ESTADO_CUENTA,
        ...SELECT_OTROS_COBROS,
        id: true,
        unidad: { select: { inmueble: { select: { arrendador_id: true } } } },
      },
    });
    if (!contrato) {
      throw new NotFoundException(
        'Contrato no encontrado o no pertenece al inquilino autenticado.',
      );
    }

    const periodo = periodoParaPago(
      contrato,
      periodosDelContrato(contrato),
      {
        fecha: dto.fecha_reportada,
        periodo: dto.periodo,
        concepto: dto.concepto,
        cobro_arreglo_id: dto.cobro_arreglo_id,
        cuota_id: dto.cuota_id,
        monto_centavos: dto.monto_centavos,
      },
      RolSolicitante.INQUILINO,
      periodoElegido,
    );
    await exigirSinPagoEnLinea(cliente, contrato.id, {
      ...dto,
      concepto: dto.concepto ?? ConceptoPago.CANON,
      periodo,
    });
    return { contrato, periodo };
  }

  private crearRegistroPago(datos: {
    dto: CrearPagoDto;
    contratoId: string;
    inquilinoId: string;
    periodoElegido: Date;
    rutaDestino: string | null;
    reclamoId?: string;
  }) {
    return this.prisma.$transaction(
      async (tx) => {
        await bloquearContrato(tx, datos.contratoId);
        const { contrato, periodo } = await this.validarReporte(
          tx,
          datos.dto,
          datos.inquilinoId,
          datos.periodoElegido,
        );

        const loQuePaga = {
          periodo,
          concepto: datos.dto.concepto ?? ConceptoPago.CANON,
          cobro_arreglo_id: datos.dto.cobro_arreglo_id ?? null,
          cuota_id: datos.dto.cuota_id ?? null,
        };
        const datosNuevoPago: Prisma.PagoUncheckedCreateInput = {
          arrendador_id: contrato.unidad.inmueble.arrendador_id,
          contrato_id: contrato.id,
          monto_centavos: datos.dto.monto_centavos,
          fecha_reportada: datos.dto.fecha_reportada,
          ...loQuePaga,
          comprobante_ruta: datos.rutaDestino,
          estado: EstadoPago.PENDIENTE,
          medio: datos.dto.medio,
          entregado_por: datos.dto.entregado_por,
          recibido_por: datos.dto.recibido_por,
        };

        const pendientes = await tx.pago.findMany({
          where: {
            contrato_id: contrato.id,
            ...loQuePaga,
            estado: EstadoPago.PENDIENTE,
          },
          select: { id: true },
        });
        if (pendientes.length > 0) {
          const reemplazados = await tx.pago.updateMany({
            where: {
              id: { in: pendientes.map((p) => p.id) },
              estado: EstadoPago.PENDIENTE,
            },
            data: { estado: EstadoPago.REEMPLAZADO },
          });
          if (reemplazados.count !== pendientes.length) {
            throw new ConflictException({
              codigo: 'PAGO_YA_PROCESADO',
              mensaje:
                'El pago anterior ya fue procesado. Vuelve a intentar el reporte.',
            });
          }
        }

        const quien = elInquilino(datos.inquilinoId);
        for (const { id } of pendientes) {
          await registrarHecho(tx, {
            tipo: 'PAGO_REEMPLAZADO',
            contrato_id: contrato.id,
            pago_id: id,
            quien,
            antes: { estado: EstadoPago.PENDIENTE },
            despues: { estado: EstadoPago.REEMPLAZADO },
          });
        }

        const creado = await tx.pago.create({
          data: datosNuevoPago,
          include: INCLUDE_DESACUERDO,
        });
        await registrarHecho(tx, {
          tipo: 'PAGO_REPORTADO',
          contrato_id: contrato.id,
          pago_id: creado.id,
          quien,
          antes: null,
          despues: pagoEnHecho(creado),
        });
        await alertarAlArrendadorDelContrato(
          tx,
          contrato.id,
          TipoAlerta.PAGO_REPORTADO,
          textoPagoReportado(creado),
          vinculosDelPago(creado),
        );

        if (datos.reclamoId) {
          await this.idempotencia.asociarRecurso(
            tx,
            datos.reclamoId,
            creado.id,
          );
        }

        const { periodos } = await recalcularEstadoPagoContrato(
          tx,
          datos.contratoId,
        );

        return { pago: creado, periodos };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  private async reproducirPago(pagoId: string) {
    const pago = await this.prisma.pago.findUniqueOrThrow({
      where: { id: pagoId },
      include: INCLUDE_DESACUERDO,
    });
    const [conPeriodo] = await this.conPeriodoCuenta([pago]);
    return {
      pago: await this.exponerUrlFirmada(conPeriodo),
      reproducido: true,
    };
  }

  /** Con `contratoId`, solo los pagos de ese contrato (404 si no es del arrendador). */
  async listar(arrendadorId: string, estado?: EstadoPago, contratoId?: string) {
    if (contratoId) {
      await exigirContratoDelArrendador(this.prisma, arrendadorId, contratoId);
    }
    const pagos = await this.prisma.pago.findMany({
      where: {
        arrendador_id: arrendadorId,
        ...(estado ? { estado } : {}),
        ...(contratoId ? { contrato_id: contratoId } : {}),
      },
      include: this.INCLUDE_PAGO,
      orderBy: { fecha_reportada: 'desc' },
    });

    return this.responder(pagos);
  }

  /** Con `contratoId`, solo los pagos de ese contrato (debe ser suyo, vinculado y no cancelado). */
  async listarMios(inquilinoId: string, contratoId?: string) {
    if (contratoId) {
      await contratoVinculadoDelInquilino(
        this.prisma,
        inquilinoId,
        contratoId,
        {
          id: true,
        },
      );
    }
    const pagos = await this.prisma.pago.findMany({
      where: {
        contrato: { inquilino_id: inquilinoId, vinculado_en: { not: null } },
        ...(contratoId ? { contrato_id: contratoId } : {}),
      },
      include: this.INCLUDE_PAGO,
      orderBy: { fecha_reportada: 'desc' },
    });

    return this.responder(pagos);
  }

  async encontrarUno(id: string, arrendadorId: string) {
    const pago = await this.prisma.pago.findFirst({
      where: { id, arrendador_id: arrendadorId },
      include: this.INCLUDE_PAGO,
    });

    if (!pago) {
      throw new NotFoundException(
        'Pago no encontrado o no pertenece al arrendador autenticado.',
      );
    }

    const [respuesta] = await this.responder([pago]);
    return respuesta;
  }

  /** El pago como lo ve el inquilino en `GET /pagos/mios`. Quien llama ya comprobó que es suyo. */
  async encontrarDelInquilino(id: string, inquilinoId: string) {
    const pago = await this.prisma.pago.findFirstOrThrow({
      where: { id, contrato: { inquilino_id: inquilinoId } },
      include: this.INCLUDE_PAGO,
    });
    const [respuesta] = await this.responder([pago]);
    return respuesta;
  }

  async aprobar(id: string, arrendadorId: string) {
    const transicion = await this.ejecutarTransicionPago(
      id,
      arrendadorId,
      EstadoPago.APROBADO,
    );
    // El recibo se emite DESPUÉS del commit (los archivos van fuera de transacciones) y sin propagar
    // errores: la aprobación ya quedó firme; si la generación falla, se crea al pedir el recibo (N1-B1).
    await this.recibos.generarSinPropagarErrores(id);
    return this.responderTransicion(transicion);
  }

  /**
   * Rechaza un pago PENDIENTE. El motivo y el mensaje (opcionales) se escriben en el MISMO
   * `updateMany` condicionado a PENDIENTE: nunca se lee y luego se escribe, así dos rechazos
   * simultáneos dejan un solo ganador con su propio motivo.
   */
  async rechazar(id: string, arrendadorId: string, dto: RechazarPagoDto) {
    // Reglas entre campos: antes de tocar la base, para no escribir nada si fallan.
    validarReglasMotivoRechazo(dto);
    const transicion = await this.ejecutarTransicionPago(
      id,
      arrendadorId,
      EstadoPago.RECHAZADO,
      { motivo: dto.motivo ?? null, mensaje: dto.mensaje ?? null },
    );
    return this.responderTransicion(transicion);
  }

  private async ejecutarTransicionPago(
    id: string,
    arrendadorId: string,
    nuevoEstado: Extract<EstadoPago, 'APROBADO' | 'RECHAZADO'>,
    rechazo?: { motivo: MotivoRechazoPago | null; mensaje: string | null },
  ) {
    return this.prisma.$transaction(
      async (tx) => {
        const pagoExistente = await tx.pago.findFirst({
          where: { id, arrendador_id: arrendadorId },
          select: {
            id: true,
            contrato_id: true,
            periodo: true,
            medio: true,
            concepto: true,
            cobro_arreglo_id: true,
            cuota_id: true,
            monto_centavos: true,
          },
        });

        if (!pagoExistente) {
          throw new NotFoundException(
            'Pago no encontrado o no pertenece al arrendador autenticado.',
          );
        }

        // Una cuota hace parte de un acuerdo, y los acuerdos son del dueño.
        soloElDueno(pagoExistente.cuota_id !== null);
        exigirMotivoCorresponde(rechazo?.motivo ?? null, pagoExistente.medio);

        await bloquearContrato(tx, pagoExistente.contrato_id);
        if (!rechazo) {
          await exigirAbonoPosible(tx, pagoExistente);
        }
        const resultado = await tx.pago.updateMany({
          where: {
            id,
            arrendador_id: arrendadorId,
            estado: EstadoPago.PENDIENTE,
          },
          data: {
            estado: nuevoEstado,
            resuelto_en: new Date(),
            // Solo el rechazo escribe el motivo; aprobar nunca toca estos campos.
            ...(rechazo
              ? {
                  motivo_rechazo: rechazo.motivo,
                  mensaje_rechazo: rechazo.mensaje,
                }
              : {}),
          },
        });

        if (resultado.count === 0) {
          throw new ConflictException({
            codigo: 'PAGO_YA_PROCESADO',
            mensaje:
              'El pago ya fue procesado y no puede aprobarse ni rechazarse nuevamente.',
          });
        }

        await revisarAcuerdoDeCuota(tx, pagoExistente.cuota_id);
        // El recálculo ya devuelve los períodos con el pago actualizado: de ahí sale `periodo_cuenta`
        // (mismo cálculo, sin otra lectura y sin alargar la transacción).
        const { periodos } = await recalcularEstadoPagoContrato(
          tx,
          pagoExistente.contrato_id,
        );

        // Alerta al inquilino: dentro de la transacción y solo porque el `updateMany` condicionado aplicó
        // (count 0 ya lanzó 409 arriba).
        await alertarAlInquilinoDelContrato(tx, pagoExistente.contrato_id, {
          tipo: rechazo ? TipoAlerta.PAGO_RECHAZADO : TipoAlerta.PAGO_APROBADO,
          mensaje: rechazo
            ? textoPagoRechazado(pagoExistente, rechazo.motivo, rechazo.mensaje)
            : textoPagoAprobado(pagoExistente),
          ...vinculosDelPago(pagoExistente),
        });

        const resuelto = await tx.pago.findUniqueOrThrow({ where: { id } });
        const quien = elArrendador(arrendadorId);
        await registrarHecho(tx, {
          contrato_id: resuelto.contrato_id,
          pago_id: id,
          quien,
          antes: { estado: EstadoPago.PENDIENTE },
          ...(rechazo
            ? {
                tipo: 'PAGO_NO_APROBADO',
                despues: { ...pagoEnHecho(resuelto), motivo: rechazo.motivo },
              }
            : { tipo: 'PAGO_APROBADO', despues: pagoEnHecho(resuelto) }),
        });

        // El inquilino dijo que lo entregó y el arrendador dice que no lo recibió: quedan las dos versiones y el
        // mes sigue sin pagar hasta que alguien ceda.
        if (rechazo?.motivo === MotivoRechazoPago.EFECTIVO_NO_RECIBIDO) {
          await abrirDesacuerdo(tx, {
            contrato_id: resuelto.contrato_id,
            pago_id: id,
            tipo: 'NO_LO_RECIBI',
            abierto_por: RolSolicitante.ARRENDADOR,
            quien,
            versiones: [
              { autor: RolSolicitante.INQUILINO },
              { autor: RolSolicitante.ARRENDADOR, texto: rechazo.mensaje },
            ],
          });
        }

        const pago = await tx.pago.findUniqueOrThrow({
          where: { id },
          include: this.INCLUDE_PAGO,
        });
        return { pago, periodos };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  private async exponerUrlFirmada<T extends PagoPorResponder>(
    pago: T,
    loAnoto: string | null = null,
  ): Promise<
    Omit<T, 'comprobante_ruta' | 'registrado_por' | 'desacuerdos'> & {
      comprobante_url: string | null;
      comprobante_tipo: 'IMAGEN' | 'PDF' | null;
      referencia: string;
      situacion: SituacionPago;
      quien_anoto: RolSolicitante;
      lo_anoto: string | null;
      desacuerdo: DesacuerdoDto | null;
    }
  > {
    const { comprobante_ruta, registrado_por, desacuerdos, ...sinRuta } = pago;
    // La unidad del contrato trae `foto_principal_url`: siempre firmada, nunca la ruta.
    const contrato = (sinRuta as { contrato?: object }).contrato;
    const resto = contrato
      ? {
          ...sinRuta,
          contrato: await conFotoDeUnidadAnidada(
            contrato,
            this.almacenamiento,
            this.logger,
          ),
        }
      : sinRuta;
    const desacuerdo = await exponerDesacuerdo(
      desacuerdos[0],
      this.almacenamiento,
      this.logger,
    );
    return {
      ...resto,
      situacion: situacionDelPago(
        pago.estado,
        desacuerdo !== null && desacuerdo.resuelto_en === null,
      ),
      quien_anoto: registrado_por,
      lo_anoto: loAnoto,
      desacuerdo,
      // P1-B1: la referencia del período que cubre el pago, la misma que ve el inquilino en su cuenta.
      referencia: referenciaPago(
        this.config.getOrThrow<string>('JWT_SECRET'),
        pago.contrato_id,
        pago.periodo,
      ),
      comprobante_tipo: tipoDeComprobante(comprobante_ruta),
      comprobante_url: await firmarTolerante(
        this.almacenamiento,
        comprobante_ruta,
        this.logger,
        `el comprobante del pago ${pago.id}`,
      ),
    };
  }

  /**
   * Nombre del archivo guardado: el nombre base del cliente, saneado, y una extensión que sale del
   * mimetype ya validado por el contenido real (el validador de B0.5-C comprueba los bytes antes de
   * llegar aquí), nunca de la extensión que mande el cliente.
   */
  private nombreDeComprobante(nombre: string, mimetype: string): string {
    const base = basename(nombre, extname(nombre));
    const baseLimpia = base.replace(/[^a-zA-Z0-9_-]/g, '_');
    return `${baseLimpia}${extensionDeComprobante(mimetype) ?? ''}`;
  }

  /**
   * Agrega `periodo_cuenta` a cada pago con UNA lectura para todos (contratos, sus incrementos y sus
   * pagos, por lote): el costo no crece con el número de pagos, solo con el de contratos distintos.
   */
  private async conPeriodoCuenta<
    T extends { contrato_id: string; periodo: Date },
  >(pagos: T[]): Promise<(T & ReturnType<typeof loDeSuMes>)[]> {
    const periodos = await periodosPorContrato(
      this.prisma,
      [...new Set(pagos.map((p) => p.contrato_id))],
      hoyEnBogota(),
    );
    return pagos.map((pago) => ({
      ...pago,
      ...loDeSuMes(periodos.get(pago.contrato_id) ?? [], pago.periodo),
    }));
  }

  /** Forma final de una lista de pagos con INCLUDE_PAGO. */
  private async responder<
    T extends PagoPorResponder & { contrato: CopiaInquilino },
  >(pagos: T[]) {
    const conPeriodo = await this.conPeriodoCuenta(pagos);
    const anotados = await quienAnotoPagos(this.prisma, pagos);
    return Promise.all(
      conPeriodo.map((p) =>
        this.exponerUrlFirmada(
          this.conInquilinoDeLaCopia(p),
          anotados.get(p.id) ?? null,
        ),
      ),
    );
  }

  private responderTransicion<
    T extends PagoPorResponder & { contrato: CopiaInquilino },
  >(transicion: { pago: T; periodos: PeriodoEstadoCuenta[] }) {
    return this.exponerUrlFirmada(
      this.conInquilinoDeLaCopia({
        ...transicion.pago,
        ...loDeSuMes(transicion.periodos, transicion.pago.periodo),
      }),
    );
  }

  private async eliminarArchivoHuérfano(ruta: string): Promise<void> {
    try {
      await this.almacenamiento.eliminarArchivo(ruta);
    } catch {
      this.logger.warn(
        `No se pudo eliminar el archivo huérfano '${ruta}' del bucket.`,
      );
    }
  }
}
