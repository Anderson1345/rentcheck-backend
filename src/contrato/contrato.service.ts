import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  conDesacuerdos,
  mesesEnDesacuerdo,
} from '../common/meses-en-desacuerdo';
import { firmarTolerante } from '../common/firma-tolerante';
import {
  EstadoContrato,
  Prisma,
  RolSolicitante,
  TipoAlerta,
  TipoPlantillaContrato,
  TipoProrroga,
} from '@prisma/client';
import { alertarAlInquilinoDelContrato } from '../alerta/crear-alerta';
import { fechaDeAlerta } from '../alerta/textos-alerta';
import { AlmacenamientoService } from '../almacenamiento/almacenamiento.service';
import { soloElDueno } from '../ayudante/acceso-vivo';
import { ayudaEnCurso } from '../ayudante/contexto';
import { sinRecaudoNiFiador } from '../ayudante/lo-que-no-ve';
import { diaDeHecho } from '../hecho/hecho.tipos';
import { alCrearContrato } from '../conversacion/contrato/al-crear-contrato';
import { elArrendador, registrarHecho } from '../hecho/registrar-hecho';
import { fichaAlCrear } from '../inmueble/ficha/ficha.util';
import { PrismaService } from '../prisma/prisma.service';
import {
  AVISO_TOPE_A_QUIEN_AYUDA,
  exigirConfirmacionSiSuperaTope,
  supera,
} from '../tope-canon/exigir-confirmacion-tope';
import { TopeCanonService } from '../tope-canon/tope-canon.service';
import {
  calcularCuenta,
  calcularEstadoCuenta,
  SELECT_EXTRAS_DE_CUENTA,
  construirRespuestaEstadoCuenta,
} from '../common/estado-cuenta.util';
import { conFotoDeUnidadAnidada } from '../common/foto-perfil';
import { resumenAvisoNoRenovacion } from '../common/aviso-no-renovacion.util';
import { hoyEnBogota } from '../common/hoy-bogota.util';
import {
  conInquilinoDeLaCopia,
  conInquilinoResumido,
  OMITIR_COPIA_INQUILINO,
} from '../common/inquilino-copia';
import {
  fechaExpiracionCodigo,
  generarCodigoAcceso,
} from '../common/utils/codigo-acceso';
import { normalizarYValidarDatosInquilino } from '../common/utils/normalizar-cedula';
import { aplicarProrroga } from './aplicar-prorroga';
import {
  evaluarIncremento,
  evaluarProrroga,
  SELECT_CONTRATO_PARA_INCREMENTO,
  SELECT_CONTRATO_PARA_PRORROGA,
} from './reglas-incremento-prorroga';
import { formatearCentavosAPesos } from './plantillas-contrato';
import {
  fechaFinParaEstadoCuenta,
  resumenTerminacion,
} from '../common/terminacion.util';
import {
  resumenSaldoAnterior,
  SELECT_PARA_SALDO_ANTERIOR,
  SELECT_RESUMEN_SALDO_ANTERIOR,
} from '../common/saldo-anterior.util';
import {
  loAparteDeLaCuenta,
  SELECT_OTROS_COBROS,
} from '../common/otros-cobros.util';
import { recalcularEstadoPagoContrato } from '../common/recalcular-estado-pago';
import { AplicarIncrementoDto } from './dto/aplicar-incremento.dto';
import { CrearContratoDto } from './dto/crear-contrato.dto';
import { ProrrogarContratoDto } from './dto/prorrogar-contrato.dto';
import {
  VistaPreviaIncrementoDto,
  VistaPreviaIncrementoQueryDto,
  VistaPreviaPrimerCobroDto,
  VistaPreviaPrimerCobroQueryDto,
  VistaPreviaProrrogaDto,
  VistaPreviaProrrogaQueryDto,
} from './dto/vista-previa.dto';
import { DocumentoContratoService } from './documento-contrato.service';
import {
  avisoSinOtrosi,
  bloquearUnidad,
  esColisionDeCodigoAcceso,
  estadoInicialSegunFecha,
  identidadPorCedula,
  normalizarDeposito,
  validarDepositoSegunPlantilla,
  validarFinFuturo,
  validarPlantillaParaUnidad,
  verificarTraslapeEnUnidad,
} from './reglas-contrato';

const SELECT_CONTRATO_PARA_ESTADO_CUENTA = {
  estado: true,
  terminacionAnticipadaConfirmadaEn: true,
  terminacion_fecha_efectiva: true,
  fecha_inicio: true,
  fecha_fin: true,
  dia_pago: true,
  canon_centavos: true,
  cuentas_desde: true,
  ...SELECT_RESUMEN_SALDO_ANTERIOR,
  ...SELECT_EXTRAS_DE_CUENTA,
  ...SELECT_OTROS_COBROS,
  incrementos_ipc: {
    select: {
      fecha_aplicacion: true,
      canon_anterior_centavos: true,
      canon_nuevo_centavos: true,
    },
  },
  pagos: {
    select: {
      periodo: true,
      estado: true,
      monto_centavos: true,
      medio: true,
      concepto: true,
    },
  },
} as const satisfies Prisma.ContratoSelect;

const selectInmuebleResumen = () =>
  ({
    id: true,
    direccion: true,
    ciudad: true,
    estrato: true,
    matricula_inmobiliaria: !ayudaEnCurso(),
    creado_en: true,
  }) as const satisfies Prisma.InmuebleSelect;

/** Columnas del contrato que son solo para adentro y, si pide quien ayuda, las que no puede ver: ni siquiera se leen. */
const noSale = () =>
  ({
    ficha_al_crear: true,
    // Sale con el documento de la persona, no suelto.
    inquilino_tipo_documento: true,
    inquilino_cedula: ayudaEnCurso() !== null,
    ...sinRecaudoNiFiador(),
  }) as const satisfies Prisma.ContratoOmit;

@Injectable()
export class ContratoService {
  private readonly logger = new Logger(ContratoService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly almacenamiento: AlmacenamientoService,
    private readonly documentos: DocumentoContratoService,
    private readonly topeCanon: TopeCanonService,
  ) {}

  private async exponerUrlFirmada<
    T extends { id: string; pdf_contrato_ruta: string | null },
  >(
    contrato: T,
  ): Promise<
    Omit<T, 'pdf_contrato_ruta'> & { pdf_contrato_url: string | null }
  > {
    const { pdf_contrato_ruta, ...sinRuta } = contrato;
    // La unidad anidada trae `foto_principal_url`: siempre firmada, nunca la ruta.
    const resto = await conFotoDeUnidadAnidada(
      sinRuta,
      this.almacenamiento,
      this.logger,
    );
    return {
      ...resto,
      pdf_contrato_url: ayudaEnCurso()
        ? null
        : await firmarTolerante(
            this.almacenamiento,
            pdf_contrato_ruta,
            this.logger,
            `el PDF heredado del contrato ${contrato.id}`,
          ),
    };
  }

  /** `RC-XXXX-XXXX` con `crypto.randomInt` (ver `common/utils/codigo-acceso`). */
  private generarCodigoAcceso(): string {
    return generarCodigoAcceso();
  }

  private esColisionDeCodigoAcceso(error: unknown): boolean {
    return esColisionDeCodigoAcceso(error);
  }

  async listar(arrendadorId: string) {
    const contratos = await this.prisma.contrato.findMany({
      where: {
        unidad: {
          inmueble: { arrendador_id: arrendadorId },
        },
      },
      omit: noSale(),
      include: {
        unidad: {
          select: {
            id: true,
            nombre: true,
            tipo: true,
          },
        },
        codigo_acceso: {
          select: { codigo: true, expira_en: true },
        },
      },
      orderBy: { fecha_inicio: 'desc' },
    });

    return Promise.all(
      contratos.map(async (c) => ({
        ...(await this.exponerUrlFirmada(conInquilinoResumido(c))),
        vinculado: c.vinculado_en !== null,
      })),
    );
  }

  /**
   * El primer período de un contrato que todavía no existe. "Hoy" es su fecha de inicio: con eso
   * `calcularEstadoCuenta` genera exactamente el primero, sea futura o pasada.
   */
  vistaPreviaPrimerCobro(
    datos: VistaPreviaPrimerCobroQueryDto,
  ): VistaPreviaPrimerCobroDto {
    // Como quedarían en la base (`@db.Date`): solo el día.
    const fecha_inicio = new Date(datos.fecha_inicio);
    fecha_inicio.setUTCHours(0, 0, 0, 0);
    const fecha_fin = new Date(datos.fecha_fin);
    fecha_fin.setUTCHours(0, 0, 0, 0);
    const [primero] = calcularEstadoCuenta(
      {
        fecha_inicio,
        fecha_fin,
        dia_pago: datos.dia_pago,
        canon_centavos: datos.canon_centavos,
        cuentas_desde: null,
      },
      [],
      [],
      fecha_inicio,
    );
    return {
      periodo: primero.periodo,
      fecha_limite: primero.fecha_limite,
      monto_centavos: primero.canon_vigente_centavos,
    };
  }

  async encontrarUno(id: string, arrendadorId: string) {
    const encontrado = await this.prisma.contrato.findFirst({
      where: {
        id,
        unidad: {
          inmueble: { arrendador_id: arrendadorId },
        },
      },
      omit: noSale(),
      include: {
        unidad: true,
        incrementos_ipc: true,
        aviso_no_renovacion: true,
        codigo_acceso: {
          select: { codigo: true, expira_en: true },
        },
        pagos: SELECT_PARA_SALDO_ANTERIOR.pagos,
        acuerdos_pago: SELECT_PARA_SALDO_ANTERIOR.acuerdos_pago,
        desacuerdos: SELECT_RESUMEN_SALDO_ANTERIOR.desacuerdos,
      },
    });

    if (!encontrado) {
      return null;
    }
    const { pagos, acuerdos_pago, desacuerdos, ...contrato } = encontrado;
    return {
      ...(await this.exponerUrlFirmada(conInquilinoDeLaCopia(contrato))),
      saldo_anterior: resumenSaldoAnterior({
        saldo_anterior_centavos: contrato.saldo_anterior_centavos,
        pagos,
        acuerdos_pago,
        desacuerdos,
      }),
      vinculado: contrato.vinculado_en !== null,
      aviso_no_renovacion: resumenAvisoNoRenovacion(
        contrato.aviso_no_renovacion,
        contrato,
        RolSolicitante.ARRENDADOR,
      ),
      terminacion_anticipada: resumenTerminacion(
        contrato,
        RolSolicitante.ARRENDADOR,
      ),
    };
  }

  async obtenerEstadoCuenta(id: string, arrendadorId: string) {
    const contrato = await this.prisma.contrato.findFirst({
      where: {
        id,
        unidad: {
          inmueble: { arrendador_id: arrendadorId },
        },
      },
      select: SELECT_CONTRATO_PARA_ESTADO_CUENTA,
    });

    if (!contrato) {
      return null;
    }

    const periodos = calcularCuenta(
      {
        fecha_inicio: contrato.fecha_inicio,
        fecha_fin: fechaFinParaEstadoCuenta(contrato),
        dia_pago: contrato.dia_pago,
        canon_centavos: contrato.canon_centavos,
        cuentas_desde: contrato.cuentas_desde,
      },
      contrato.incrementos_ipc,
      contrato.pagos,
      contrato,
      hoyEnBogota(),
    );

    return {
      ...conDesacuerdos(
        construirRespuestaEstadoCuenta(periodos),
        await mesesEnDesacuerdo(this.prisma, id),
      ),
      saldo_anterior: resumenSaldoAnterior(contrato),
      ...loAparteDeLaCuenta(contrato, periodos, hoyEnBogota()),
    };
  }

  /**
   * Aplica un incremento de canon (Ley 820, art. 20): solo cada 12 meses, con
   * el IPC del año calendario anterior. No cambia `fecha_fin`. Una vez
   * confirmado, genera el otrosí de incremento (si falla, el incremento queda
   * aplicado y el documento pendiente de regeneración).
   */
  async aplicarIncremento(
    id: string,
    arrendadorId: string,
    dto: AplicarIncrementoDto,
  ) {
    const hoy = hoyEnBogota();

    const resultado = await this.prisma.$transaction(async (tx) => {
      const contrato = await tx.contrato.findFirst({
        where: { id, unidad: { inmueble: { arrendador_id: arrendadorId } } },
        select: { ...SELECT_CONTRATO_PARA_INCREMENTO, unidad_id: true },
      });

      if (!contrato) {
        throw new NotFoundException('Contrato no encontrado.');
      }

      // Las reglas y el cálculo son los mismos de la vista previa (reglas-incremento-prorroga.ts).
      const {
        canon_nuevo_centavos: canonNuevo,
        porcentaje,
        anio_ipc: anioIpc,
        ipc,
      } = await evaluarIncremento(contrato, hoy, dto.porcentaje, (anio) =>
        tx.configuracionIpc.findUnique({ where: { anio } }),
      );

      // RP06-A (D-23): si el canon nuevo supera el tope legal de la vivienda se pide confirmación
      // explícita. Va DESPUÉS de las reglas del incremento y ANTES de escribir nada.
      if (
        contrato.tipo_plantilla ===
        TipoPlantillaContrato.VIVIENDA_URBANA_LEY_820
      ) {
        exigirConfirmacionSiSuperaTope(
          canonNuevo,
          await this.topeCanon.obtenerTopeUnidad(
            arrendadorId,
            contrato.unidad_id,
            new Date(),
            tx,
          ),
          dto.confirmar_supera_tope,
        );
      }

      const resultado = await tx.contrato.updateMany({
        where: {
          id,
          estado: EstadoContrato.ACTIVO,
          canon_centavos: contrato.canon_centavos,
        },
        data: { canon_centavos: canonNuevo },
      });
      if (resultado.count === 0) {
        throw new ConflictException({
          codigo: 'INCREMENTO_YA_APLICADO',
          mensaje: 'Otra petición ya aplicó un incremento a este contrato.',
        });
      }

      const incremento = await tx.incrementoIPC.create({
        data: {
          contrato_id: id,
          fecha_aplicacion: hoy,
          canon_anterior_centavos: contrato.canon_centavos,
          canon_nuevo_centavos: canonNuevo,
          porcentaje_ipc_aplicado: porcentaje,
          ipc_referencia_anio: anioIpc,
          ipc_referencia_porcentaje: ipc.porcentaje,
        },
      });

      await registrarHecho(tx, {
        tipo: 'INCREMENTO_APLICADO',
        contrato_id: id,
        incremento_id: incremento.id,
        quien: elArrendador(arrendadorId),
        antes: { canon_centavos: contrato.canon_centavos },
        despues: {
          canon_centavos: canonNuevo,
          porcentaje,
          desde: diaDeHecho(hoy),
        },
      });

      // B-50: el estado de pago se recalcula con el canon nuevo, en la misma
      // transacción y antes de leer el contrato para la respuesta.
      await recalcularEstadoPagoContrato(tx, id, hoy);

      // Alerta al inquilino (omitida si aún no vinculó su cuenta), dentro de la transacción.
      await alertarAlInquilinoDelContrato(tx, id, {
        tipo: TipoAlerta.INCREMENTO_APLICADO,
        mensaje: `El canon de tu contrato de la unidad {unidad} se incrementó a ${formatearCentavosAPesos(canonNuevo)} mensuales.`,
      });

      return {
        contrato: await tx.contrato.findUniqueOrThrow({
          where: { id },
          omit: {
            pdf_contrato_ruta: true,
            ...OMITIR_COPIA_INQUILINO,
            ...sinRecaudoNiFiador(),
          },
        }),
        incremento_ipc: incremento,
      };
    });

    await this.documentos.generarSinPropagarErrores(id);
    return {
      ...resultado,
      ...avisoSinOtrosi(resultado.contrato.origen),
    };
  }

  /**
   * Vista previa de un incremento (B-90): cómo quedaría el canon si se aplicara hoy, con las MISMAS
   * reglas y errores que `aplicarIncremento` (`evaluarIncremento`). Solo lee: sin transacción de
   * escritura, sin otrosí, sin alerta.
   */
  async vistaPreviaIncremento(
    id: string,
    arrendadorId: string,
    dto: VistaPreviaIncrementoQueryDto,
  ): Promise<VistaPreviaIncrementoDto> {
    const hoy = hoyEnBogota();
    const contrato = await this.prisma.contrato.findFirst({
      where: { id, unidad: { inmueble: { arrendador_id: arrendadorId } } },
      select: { ...SELECT_CONTRATO_PARA_INCREMENTO, unidad_id: true },
    });
    if (!contrato) {
      throw new NotFoundException('Contrato no encontrado.');
    }
    const evaluacion = await evaluarIncremento(
      contrato,
      hoy,
      dto.porcentaje,
      (anio) => this.prisma.configuracionIpc.findUnique({ where: { anio } }),
    );

    // RP06-A: el tope se calcula con el canon NUEVO (solo vivienda; para las demás plantillas no hay).
    const esVivienda =
      contrato.tipo_plantilla === TipoPlantillaContrato.VIVIENDA_URBANA_LEY_820;
    const tope =
      esVivienda && !ayudaEnCurso()
        ? await this.topeCanon.obtenerTopeUnidad(
            arrendadorId,
            contrato.unidad_id,
          )
        : null;
    return {
      canon_actual_centavos: evaluacion.canon_actual_centavos,
      canon_nuevo_centavos: evaluacion.canon_nuevo_centavos,
      porcentaje: evaluacion.porcentaje,
      fecha_efectiva: evaluacion.fecha_efectiva,
      ...(ayudaEnCurso() && esVivienda
        ? {
            tope_canon_centavos: null,
            supera_tope_legal: false,
            advertencias_tope: [AVISO_TOPE_A_QUIEN_AYUDA],
          }
        : {
            tope_canon_centavos: tope?.tope_centavos ?? null,
            supera_tope_legal:
              tope !== null && supera(evaluacion.canon_nuevo_centavos, tope),
            advertencias_tope: tope?.advertencias ?? [],
          }),
    };
  }

  /**
   * Vista previa de una prórroga manual (B-90): la nueva fecha de fin, con las MISMAS reglas y errores
   * que `prorrogar` (`evaluarProrroga`). Solo lee.
   */
  async vistaPreviaProrroga(
    id: string,
    arrendadorId: string,
    dto: VistaPreviaProrrogaQueryDto,
  ): Promise<VistaPreviaProrrogaDto> {
    const hoy = hoyEnBogota();
    const contrato = await this.prisma.contrato.findFirst({
      where: { id, unidad: { inmueble: { arrendador_id: arrendadorId } } },
      select: SELECT_CONTRATO_PARA_PRORROGA,
    });
    if (!contrato) {
      throw new NotFoundException('Contrato no encontrado.');
    }
    return evaluarProrroga(contrato, hoy, dto.meses);
  }

  /**
   * Prórroga manual (Ley 820, art. 6): solo dentro de los 90 días previos al
   * vencimiento. Alarga `fecha_fin` y no cambia el canon. Una vez confirmada,
   * genera el otrosí de prórroga (si falla, la prórroga queda aplicada y el
   * documento pendiente de regeneración).
   */
  async prorrogar(id: string, arrendadorId: string, dto: ProrrogarContratoDto) {
    const hoy = hoyEnBogota();

    const resultado = await this.prisma.$transaction(async (tx) => {
      const contrato = await tx.contrato.findFirst({
        where: { id, unidad: { inmueble: { arrendador_id: arrendadorId } } },
        select: SELECT_CONTRATO_PARA_PRORROGA,
      });

      if (!contrato) {
        throw new NotFoundException('Contrato no encontrado.');
      }

      // Las reglas y el cálculo son los mismos de la vista previa (reglas-incremento-prorroga.ts).
      const { meses } = evaluarProrroga(contrato, hoy, dto.meses);

      // Escritura condicional, fila Prorroga y recálculo de estado_pago (B-50)
      // en la misma transacción, antes de leer el contrato para la respuesta.
      const prorroga = await aplicarProrroga(tx, id, {
        fechaFinActual: contrato.fecha_fin,
        meses,
        tipo: TipoProrroga.MANUAL,
        fechaAplicacion: hoy,
        hoy,
        quien: elArrendador(arrendadorId),
      });
      if (!prorroga) {
        throw new ConflictException({
          codigo: 'PRORROGA_YA_APLICADA',
          mensaje: 'Otra petición ya prorrogó este contrato.',
        });
      }

      // Alerta al inquilino (omitida si aún no vinculó su cuenta), dentro de la transacción.
      await alertarAlInquilinoDelContrato(tx, id, {
        tipo: TipoAlerta.PRORROGA_APLICADA,
        mensaje: `Tu contrato de la unidad {unidad} fue prorrogado hasta el ${fechaDeAlerta(prorroga.fecha_fin_nueva)}.`,
      });

      return {
        contrato: await tx.contrato.findUniqueOrThrow({
          where: { id },
          omit: {
            pdf_contrato_ruta: true,
            ...OMITIR_COPIA_INQUILINO,
            ...sinRecaudoNiFiador(),
          },
        }),
        prorroga,
      };
    });

    await this.documentos.generarSinPropagarErrores(id);
    return {
      ...resultado,
      ...avisoSinOtrosi(resultado.contrato.origen),
    };
  }

  /**
   * Cancela un contrato PROGRAMADO (creado por error) sin borrar nada: el
   * contrato, su código de acceso y sus documentos se conservan. Un contrato
   * CANCELADO no cuenta para el traslape ni se activa.
   */
  async cancelarProgramado(id: string, arrendadorId: string) {
    return this.prisma.$transaction(async (tx) => {
      const existente = await tx.contrato.findFirst({
        where: { id, unidad: { inmueble: { arrendador_id: arrendadorId } } },
        select: { id: true },
      });
      if (!existente) {
        throw new NotFoundException('Contrato no encontrado.');
      }

      const resultado = await tx.contrato.updateMany({
        where: { id, estado: EstadoContrato.PROGRAMADO },
        data: { estado: EstadoContrato.CANCELADO, cancelado_en: new Date() },
      });
      if (resultado.count === 0) {
        const actual = await tx.contrato.findUniqueOrThrow({
          where: { id },
          select: { estado: true },
        });
        throw new ConflictException({
          codigo: 'CONTRATO_NO_PROGRAMADO',
          mensaje:
            actual.estado === EstadoContrato.CANCELADO
              ? 'El contrato ya está cancelado.'
              : 'Solo un contrato programado se puede cancelar por aquí; un contrato activo termina por terminación anticipada o al vencer.',
        });
      }

      await registrarHecho(tx, {
        tipo: 'CONTRATO_CANCELADO',
        contrato_id: id,
        quien: elArrendador(arrendadorId),
        antes: { estado: EstadoContrato.PROGRAMADO },
        despues: { estado: EstadoContrato.CANCELADO },
      });

      return tx.contrato.findUniqueOrThrow({
        where: { id },
        omit: {
          pdf_contrato_ruta: true,
          ...OMITIR_COPIA_INQUILINO,
          ...sinRecaudoNiFiador(),
        },
      });
    });
  }

  async regenerarCodigo(id: string, arrendadorId: string) {
    const contrato = await this.prisma.contrato.findFirst({
      where: {
        id,
        unidad: {
          inmueble: { arrendador_id: arrendadorId },
        },
      },
      include: { codigo_acceso: true },
    });

    if (!contrato) {
      throw new NotFoundException('Contrato no encontrado.');
    }
    const actual = contrato.codigo_acceso;
    if (!actual) {
      throw new NotFoundException(
        'El contrato no tiene un código de acceso asociado.',
      );
    }

    for (let intento = 1; intento <= 5; intento += 1) {
      try {
        const codigoAcceso = await this.prisma.$transaction(async (tx) => {
          const nuevo = await tx.codigoAcceso.update({
            where: { id: actual.id },
            // El código nuevo invalida el anterior y vive 7 días desde ahora.
            data: {
              codigo: this.generarCodigoAcceso(),
              expira_en: fechaExpiracionCodigo(),
            },
          });
          await registrarHecho(tx, {
            tipo: 'CODIGO_ACCESO_REGENERADO',
            contrato_id: id,
            quien: elArrendador(arrendadorId),
            antes: null,
            despues: null,
          });
          return nuevo;
        });
        return {
          codigo: codigoAcceso.codigo,
          expira_en: codigoAcceso.expira_en,
        };
      } catch (error) {
        if (this.esColisionDeCodigoAcceso(error) && intento < 5) {
          continue;
        }
        if (this.esColisionDeCodigoAcceso(error)) {
          throw new InternalServerErrorException(
            'No fue posible generar un código de acceso único.',
          );
        }
        throw error;
      }
    }

    throw new InternalServerErrorException(
      'No fue posible generar un código de acceso único.',
    );
  }

  /**
   * Datos del inquilino que el arrendador escribió para `inquilino_id`: la
   * copia de su contrato más reciente con esa persona o, si solo hay una ficha
   * legada de `POST /inquilinos` (`arrendador_id` = él), los de la ficha.
   * Cualquier otro caso es "no encontrado" (igual que un id inexistente).
   */
  async resolverInquilinoPorId(inquilinoId: string, arrendadorId: string) {
    const anterior = await this.prisma.contrato.findFirst({
      where: { arrendador_id: arrendadorId, inquilino_id: inquilinoId },
      orderBy: { creado_en: 'desc' },
      select: {
        inquilino_nombre: true,
        inquilino_cedula: true,
        inquilino_telefono: true,
      },
    });
    if (anterior) {
      return {
        nombre: anterior.inquilino_nombre,
        cedula: anterior.inquilino_cedula,
        telefono: anterior.inquilino_telefono,
      };
    }
    const ficha = await this.prisma.inquilino.findFirst({
      where: { id: inquilinoId, arrendador_id: arrendadorId, baja_en: null },
      select: { nombre: true, cedula: true, telefono: true },
    });
    if (!ficha) {
      throw new NotFoundException('Inquilino no encontrado');
    }
    return { ...ficha, telefono: ficha.telefono ?? '' };
  }

  /**
   * A dónde se paga. Quien ayuda no lo escribe ni lo ve (BK4 J3): sale de lo que el dueño puso en su contrato más reciente,
   * mejor si es de la misma unidad, o de su llave.
   */
  private async datosDeRecaudo(
    dto: CrearContratoDto,
    arrendadorId: string,
  ): Promise<string> {
    if (!ayudaEnCurso()) return dto.datos_recaudo;
    for (const donde of [{ unidad_id: dto.unidad_id }, {}]) {
      const anterior = await this.prisma.contrato.findFirst({
        where: {
          arrendador_id: arrendadorId,
          datos_recaudo: { not: '' },
          ...donde,
        },
        orderBy: { creado_en: 'desc' },
        select: { datos_recaudo: true },
      });
      if (anterior) return anterior.datos_recaudo;
    }
    const dueno = await this.prisma.arrendador.findUniqueOrThrow({
      where: { id: arrendadorId },
      select: { llave_breb: true },
    });
    if (dueno.llave_breb) return `Llave Bre-B ${dueno.llave_breb}`;
    throw new ConflictException({
      codigo: 'FALTAN_DATOS_DE_RECAUDO',
      mensaje:
        'Falta decir a dónde se paga el arriendo. Pídele a quien arrienda que ponga su llave en el perfil.',
    });
  }

  async crear(dto: CrearContratoDto, arrendadorId: string) {
    soloElDueno(
      dto.datos_recaudo !== undefined || dto.conversacion_id !== undefined,
    );
    if (dto.inquilino_id && dto.inquilino_nuevo) {
      throw new BadRequestException({
        codigo: 'INQUILINO_AMBIGUO',
        mensaje: 'Envía inquilino_id o inquilino_nuevo, no los dos.',
      });
    }
    if (!dto.inquilino_id && !dto.inquilino_nuevo) {
      throw new BadRequestException({
        codigo: 'INQUILINO_REQUERIDO',
        mensaje: 'Debes indicar inquilino_id o inquilino_nuevo.',
      });
    }
    const depositoCentavos = normalizarDeposito(dto.deposito_centavos);
    validarDepositoSegunPlantilla(dto.tipo_plantilla, depositoCentavos);
    // B-55 (después de fin > inicio, que valida el DTO): sin fecha de fin pasada.
    validarFinFuturo(dto.fecha_fin, hoyEnBogota());

    const arrendador = await this.prisma.arrendador.findUnique({
      where: { id: arrendadorId },
      select: { cedula: true },
    });
    if (!arrendador?.cedula?.trim()) {
      throw new ConflictException({
        codigo: 'CEDULA_ARRENDADOR_REQUERIDA',
        mensaje:
          'Debes registrar tu cédula en tu perfil (PATCH /arrendadores/perfil) antes de crear un contrato.',
      });
    }

    const unidad = await this.prisma.unidad.findFirst({
      where: {
        id: dto.unidad_id,
        inmueble: { arrendador_id: arrendadorId },
      },
    });
    if (!unidad) {
      throw new NotFoundException('Unidad no encontrada');
    }

    // B-47: la plantilla debe corresponder al tipo y uso de la unidad.
    validarPlantillaParaUnidad(dto.tipo_plantilla, unidad);

    // RP06-A (D-23): si el canon supera el tope legal de la vivienda (calculado con el avalúo del
    // inmueble) se pide confirmación explícita. Sin avalúo no hay tope y nada cambia.
    if (dto.tipo_plantilla === TipoPlantillaContrato.VIVIENDA_URBANA_LEY_820) {
      exigirConfirmacionSiSuperaTope(
        dto.canon_centavos,
        await this.topeCanon.obtenerTopeUnidad(arrendadorId, dto.unidad_id),
        dto.confirmar_supera_tope,
      );
    }

    // Datos que escribió el arrendador: se guardan como copia en el contrato.
    let datosInquilino: { nombre: string; cedula: string; telefono: string };
    let cedulaNueva: string | null = null;
    if (dto.inquilino_nuevo) {
      datosInquilino = normalizarYValidarDatosInquilino(dto.inquilino_nuevo);
      cedulaNueva = datosInquilino.cedula;
    } else {
      const { cedula, ...anterior } = await this.resolverInquilinoPorId(
        dto.inquilino_id ?? '',
        arrendadorId,
      );
      // El contrato que hace RentCheck lleva la cédula de las dos partes.
      if (cedula === null) {
        throw new ConflictException({
          codigo: 'CEDULA_INQUILINO_REQUERIDA',
          mensaje:
            'Falta la cédula de esta persona. Agrégala antes de hacer el contrato.',
        });
      }
      datosInquilino = { ...anterior, cedula };
    }

    const datosRecaudo = await this.datosDeRecaudo(dto, arrendadorId);

    // B-41: con fecha de inicio futura el contrato nace PROGRAMADO y no
    // bloquea la unidad; el cron diario lo activa cuando llega su fecha.
    const estadoInicial = estadoInicialSegunFecha(
      dto.fecha_inicio,
      hoyEnBogota(),
    );

    let contratoCreado: Prisma.ContratoGetPayload<object> | undefined;

    try {
      for (let intento = 1; intento <= 5; intento += 1) {
        try {
          contratoCreado = await this.prisma.$transaction(async (tx) => {
            // Bloquea la fila de la unidad y valida el traslape (reglas
            // compartidas con la corrección del contrato).
            await bloquearUnidad(tx, dto.unidad_id);
            // B-48: con la unidad bloqueada se revalida la plantilla con su tipo y
            // uso ACTUALES (un cambio de tipo pudo confirmarse tras la lectura inicial).
            const unidadBloqueada = await tx.unidad.findUnique({
              where: { id: dto.unidad_id },
              select: { tipo: true, uso_permitido: true },
            });
            if (!unidadBloqueada) {
              throw new NotFoundException('Unidad no encontrada');
            }
            validarPlantillaParaUnidad(dto.tipo_plantilla, unidadBloqueada);
            await verificarTraslapeEnUnidad(tx, {
              unidadId: dto.unidad_id,
              inicio: dto.fecha_inicio,
              fin: dto.fecha_fin,
              estado: estadoInicial,
            });

            // Identidad global de la persona: con inquilino_nuevo se busca por
            // cédula normalizada y, si no existe, se crea con skipDuplicates
            // (un create directo con P2002 dejaría inservible la transacción).
            // Si existe se reutiliza SIN modificar su nombre ni su teléfono.
            let inquilinoId = dto.inquilino_id ?? '';
            if (cedulaNueva !== null) {
              inquilinoId = await identidadPorCedula(tx, {
                nombre: datosInquilino.nombre,
                cedula: cedulaNueva,
                telefono: datosInquilino.telefono,
              });
            }

            const contrato = await tx.contrato.create({
              data: {
                arrendador_id: arrendadorId,
                unidad_id: dto.unidad_id,
                inquilino_id: inquilinoId,
                inquilino_nombre: datosInquilino.nombre,
                inquilino_cedula: datosInquilino.cedula,
                inquilino_telefono: datosInquilino.telefono,
                tipo_plantilla: dto.tipo_plantilla,
                canon_centavos: dto.canon_centavos,
                dia_pago: dto.dia_pago,
                forma_pago: dto.forma_pago,
                deposito_centavos: depositoCentavos,
                datos_recaudo: datosRecaudo,
                datos_fiador_o_poliza: dto.datos_fiador_o_poliza,
                condicionesParticularesTexto: dto.condicionesParticularesTexto,
                fecha_inicio: dto.fecha_inicio,
                fecha_fin: dto.fecha_fin,
                estado: estadoInicial,
                ficha_al_crear: await fichaAlCrear(tx, dto.unidad_id),
              },
            });

            await tx.codigoAcceso.create({
              data: {
                codigo: this.generarCodigoAcceso(),
                expira_en: fechaExpiracionCodigo(),
                contrato_id: contrato.id,
                unidad_id: dto.unidad_id,
                inquilino_id: inquilinoId,
              },
            });

            await registrarHecho(tx, {
              tipo: 'CONTRATO_CREADO',
              contrato_id: contrato.id,
              quien: elArrendador(arrendadorId),
              antes: null,
              despues: {
                estado: contrato.estado,
                canon_centavos: contrato.canon_centavos,
                dia_pago: contrato.dia_pago,
                deposito_centavos: contrato.deposito_centavos,
                fecha_inicio: diaDeHecho(contrato.fecha_inicio),
                fecha_fin: diaDeHecho(contrato.fecha_fin),
              },
            });
            await alCrearContrato(tx, contrato, dto.conversacion_id);

            return contrato;
          });
          break;
        } catch (error) {
          if (this.esColisionDeCodigoAcceso(error)) {
            if (intento === 5) {
              throw new InternalServerErrorException(
                'No fue posible generar el código de acceso',
              );
            }
            continue;
          }
          throw error;
        }
      }

      if (!contratoCreado) {
        throw new InternalServerErrorException(
          'No fue posible generar el código de acceso',
        );
      }
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Esta unidad ya tiene un contrato activo');
      }
      throw error;
    }

    const contratoConfirmado = contratoCreado;
    if (!contratoConfirmado) {
      throw new InternalServerErrorException(
        'No fue posible crear el contrato',
      );
    }

    // El contrato ya está confirmado: si el PDF falla no se pierde el contrato
    // y el original se puede generar luego con POST /contratos/:id/documentos/regenerar.
    await this.documentos.generarSinPropagarErrores(contratoConfirmado.id);

    const creado = await this.prisma.contrato.findUniqueOrThrow({
      where: { id: contratoConfirmado.id },
      omit: noSale(),
      include: {
        codigo_acceso: true,
        unidad: {
          include: { inmueble: { select: selectInmuebleResumen() } },
        },
      },
    });
    return {
      ...(await this.exponerUrlFirmada(conInquilinoDeLaCopia(creado))),
      vinculado: creado.vinculado_en !== null,
    };
  }
}
