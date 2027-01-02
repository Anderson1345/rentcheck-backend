import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  ModoServicio,
  MotivoAnulacionFactura,
  Prisma,
  RolSolicitante,
  TipoAlerta,
  TipoServicio,
} from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import { alertarAlInquilinoDelContrato } from '../alerta/crear-alerta';
import { AlmacenamientoService } from '../almacenamiento/almacenamiento.service';
import { extensionDeComprobante } from '../common/comprobante-tipo.util';
import { contratoVinculadoDelInquilino } from '../common/contrato-vinculado-inquilino';
import { tipoDeComprobante } from '../common/comprobante-tipo.util';
import { firmarTolerante } from '../common/firma-tolerante';
import { calcularHuellaDeCuerpo } from '../common/huella-idempotencia.util';
import { bloquearContrato } from '../contrato/reglas-contrato';
import { diaDeHecho } from '../hecho/hecho.tipos';
import {
  ClienteDeTransaccion,
  quienEs,
  registrarHecho,
} from '../hecho/registrar-hecho';
import {
  IdempotenciaService,
  ParametrosClave,
} from '../idempotencia/idempotencia.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  estadoDeFactura,
  filaEnMes,
  mesDeTexto,
  normalizarNumero,
  textoDelMes,
} from './al-dia.util';
import {
  AnularFacturaDto,
  FacturaServicioDto,
  PagarFacturaDto,
  SubirFacturaDto,
} from './dto/servicio.dto';
import { exigirMesNoFuturo, mesDelContrato } from './mes-del-contrato';
import { bloquearInmueble } from './bloquear-inmueble';
import { exigirSinPazYSalvoCompleto } from './factura-cubierta';
import { textoFacturaAnulada } from './reparto/textos-reparto';
import { SELECT_SERVICIO } from './servicio-unidad.service';

export const SELECT_FACTURA = {
  id: true,
  inmueble_id: true,
  contrato_id: true,
  servicio: true,
  mes: true,
  consumo_desde: true,
  consumo_hasta: true,
  numero_cuenta: true,
  numero_factura: true,
  numero_factura_escrito: true,
  valor_centavos: true,
  deuda_anterior_centavos: true,
  vence: true,
  foto_ruta: true,
  subida_por: true,
  creado_en: true,
  pagada_en: true,
  comprobante_ruta: true,
  pago_anotado_por: true,
  pago_confirmado_en: true,
  anulada_en: true,
  motivo_anulacion: true,
  mensaje_anulacion: true,
} as const satisfies Prisma.FacturaServicioSelect;

export type FacturaLeida = Prisma.FacturaServicioGetPayload<{
  select: typeof SELECT_FACTURA;
}>;

export const CAMPOS_ARCHIVO_FACTURA = ['foto', 'comprobante'] as const;
export type ArchivosFactura = Partial<
  Record<(typeof CAMPOS_ARCHIVO_FACTURA)[number], Express.Multer.File>
>;

export interface Quien {
  rol: RolSolicitante;
  id: string;
}

/** De quién es la factura: de un arriendo (su unidad) o de todo el inmueble, si es compartida. */
export type FacturaPara = { contratoId: string } | { inmuebleId: string };

interface Lugar {
  arrendador_id: string;
  inmueble_id: string;
  unidad_id: string | null;
  contrato_id: string | null;
  mes: Date;
  numero_cuenta: string | null;
}

const noEsta = () => new NotFoundException('Factura no encontrada.');

const noCorresponde = (mensaje: string) =>
  new ConflictException({ codigo: 'SERVICIO_NO_CORRESPONDE', mensaje });

/**
 * Las facturas de servicios (BK1 F9). Tres cosas que nunca se mezclan: la empresa emitió la factura, alguien dio su parte
 * y la factura se le pagó a la empresa. Aquí van la primera y la tercera. RentCheck no paga ni recauda.
 */
@Injectable()
export class FacturaServicioService {
  private readonly logger = new Logger(FacturaServicioService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly almacenamiento: AlmacenamientoService,
    private readonly idempotencia: IdempotenciaService,
  ) {}

  async subir(
    quien: Quien,
    para: FacturaPara,
    dto: SubirFacturaDto,
    archivos: ArchivosFactura,
    clave?: string,
  ): Promise<{ factura: FacturaServicioDto; reproducido: boolean }> {
    if (archivos.comprobante && !dto.pagada_en) throw this.faltaFecha();
    if (
      dto.consumo_desde &&
      dto.consumo_hasta &&
      dto.consumo_hasta < dto.consumo_desde
    ) {
      throw new BadRequestException({
        codigo: 'CONSUMO_INVALIDO',
        mensaje: 'El último día del consumo no puede ser antes del primero.',
      });
    }

    const parametros = clave
      ? this.parametros(quien, para, dto, archivos, clave)
      : undefined;
    const reproducir = async (id: string) => ({
      factura: await this.vista(await this.leer(id)),
      reproducido: true,
    });
    if (parametros) {
      const existente =
        await this.idempotencia.buscarRecursoExistente(parametros);
      if (existente) return reproducir(existente);
    }
    // Antes de subir nada: que el lugar sea suyo y la factura se pueda recibir.
    await this.validar(this.prisma, quien, para, dto);

    let reclamoId: string | undefined;
    if (parametros) {
      const reclamo = await this.idempotencia.reclamar(parametros);
      if ('recursoId' in reclamo) return reproducir(reclamo.recursoId);
      reclamoId = reclamo.reclamoId;
    }
    try {
      const factura = await this.conArchivos(archivos, (rutas) =>
        this.guardar(quien, para, dto, rutas, reclamoId),
      );
      return { factura: await this.vista(factura), reproducido: false };
    } catch (error) {
      if (reclamoId) await this.idempotencia.liberarReclamo(reclamoId);
      throw this.traducir(error);
    }
  }

  /**
   * Anota que la factura se le pagó a la empresa. Lo que dice quien vive ahí sin comprobante queda por confirmar: lo
   * confirma quien arrienda, o el comprobante.
   */
  async pagar(
    quien: Quien,
    facturaId: string,
    dto: PagarFacturaDto,
    comprobante: Express.Multer.File | undefined,
    contratoId?: string,
  ): Promise<FacturaServicioDto> {
    await this.exigirSuya(this.prisma, quien, facturaId, contratoId);
    const factura = await this.conArchivos({ comprobante }, (rutas) =>
      this.enLaFactura(quien, facturaId, contratoId, async (tx, antes) => {
        const estado = estadoDeFactura(antes);
        const esArrendador = quien.rol === RolSolicitante.ARRENDADOR;
        const completa = esArrendador || rutas.comprobante !== null;
        if (estado === 'PAGADO' || (estado !== 'FALTA' && !completa)) {
          throw new ConflictException({
            codigo: 'FACTURA_YA_PAGADA',
            mensaje:
              estado === 'PAGADO'
                ? 'El pago de esta factura ya está anotado.'
                : 'El pago ya está anotado y falta confirmarlo. Puedes agregar el comprobante.',
          });
        }
        if (estado === 'FALTA' && !dto.pagada_en) throw this.faltaFecha();
        const ahora = new Date();
        const data: Prisma.FacturaServicioUncheckedUpdateManyInput = {
          ...(estado === 'FALTA'
            ? {
                pagada_en: dto.pagada_en,
                pago_anotado_por: quien.rol,
                pago_anotado_en: ahora,
              }
            : {}),
          ...(rutas.comprobante ? { comprobante_ruta: rutas.comprobante } : {}),
          ...(esArrendador ? { pago_confirmado_en: ahora } : {}),
        };
        await this.cambiar(tx, antes, data);
        await this.anotar(tx, quien, antes, {
          tipo:
            estado === 'FALTA'
              ? 'FACTURA_PAGO_ANOTADO'
              : 'FACTURA_PAGO_CONFIRMADO',
          antes: null,
          despues: {
            ...this.enHecho(antes),
            con_comprobante: rutas.comprobante !== null,
          },
        });
      }),
    );
    return this.vista(factura);
  }

  /** No se borra: queda anulada, con su motivo. Quien vive ahí solo anula las que subió y nadie ha confirmado. */
  async anular(
    quien: Quien,
    facturaId: string,
    dto: AnularFacturaDto,
    contratoId?: string,
  ): Promise<FacturaServicioDto> {
    if (
      dto.motivo === MotivoAnulacionFactura.OTRO &&
      dto.mensaje === undefined
    ) {
      throw new BadRequestException({
        codigo: 'MENSAJE_REQUERIDO',
        mensaje: 'Con el motivo OTRO debes escribir por qué la anulas.',
      });
    }
    const factura = await this.enLaFactura(
      quien,
      facturaId,
      contratoId,
      async (tx, antes) => {
        if (
          quien.rol === RolSolicitante.INQUILINO &&
          (antes.subida_por !== RolSolicitante.INQUILINO ||
            antes.pago_confirmado_en)
        ) {
          throw new ConflictException({
            codigo: 'FACTURA_NO_SE_PUEDE_ANULAR',
            mensaje:
              'Solo puedes anular una factura que subiste y que no se ha confirmado.',
          });
        }
        await exigirSinPazYSalvoCompleto(tx, antes);
        await this.cambiar(tx, antes, {
          anulada_en: new Date(),
          motivo_anulacion: dto.motivo,
          mensaje_anulacion: dto.mensaje,
        });
        await this.anotar(tx, quien, antes, {
          tipo: 'FACTURA_ANULADA',
          antes: null,
          despues: { ...this.enHecho(antes), motivo: dto.motivo },
        });
        if (!antes.contrato_id) {
          await this.avisarQueYaNoSeReparte(tx, quien, antes, dto.motivo);
        }
      },
    );
    return this.vista(factura);
  }

  private async avisarQueYaNoSeReparte(
    tx: ClienteDeTransaccion,
    quien: Quien,
    factura: FacturaLeida,
    motivo: MotivoAnulacionFactura,
  ): Promise<void> {
    const reparto = await tx.repartoFactura.findFirst({
      where: { factura_id: factura.id },
      orderBy: { version: 'desc' },
      select: { partes: { select: { contrato_id: true } } },
    });
    for (const { contrato_id } of reparto?.partes ?? []) {
      if (!contrato_id) continue;
      await registrarHecho(tx, {
        tipo: 'FACTURA_ANULADA',
        contrato_id,
        quien: quienEs(quien.rol, quien.id),
        antes: null,
        despues: { ...this.enHecho(factura), motivo },
      });
      await alertarAlInquilinoDelContrato(tx, contrato_id, {
        tipo: TipoAlerta.PARTE_CAMBIO,
        factura_id: factura.id,
        mensaje: textoFacturaAnulada(factura.servicio, factura.mes),
      });
    }
  }

  /** Todas las del inmueble en un mes, compartidas o no, con las anuladas al final. */
  async delInmueble(
    inmuebleId: string,
    arrendadorId: string,
    mes: Date,
  ): Promise<FacturaServicioDto[]> {
    await this.exigirInmueble(this.prisma, inmuebleId, arrendadorId);
    const facturas = await this.prisma.facturaServicio.findMany({
      where: { inmueble_id: inmuebleId, mes },
      orderBy: [{ creado_en: 'asc' }, { id: 'asc' }],
      select: SELECT_FACTURA,
    });
    return Promise.all(
      [
        ...facturas.filter((f) => !f.anulada_en),
        ...facturas.filter((f) => f.anulada_en),
      ].map((factura) => this.vista(factura)),
    );
  }

  /** Lo que se ve de una factura, sin firmar sus archivos: no sale a la red, así que sirve con una transacción abierta. */
  vistaSinEnlaces(factura: FacturaLeida): FacturaServicioDto {
    const {
      foto_ruta,
      comprobante_ruta,
      pago_confirmado_en,
      inmueble_id,
      contrato_id,
      creado_en,
      mes,
      numero_factura_escrito,
      ...resto
    } = factura;
    return {
      ...resto,
      // Encima del que ya trae `resto`: si cambiara de lugar, cambiaría la huella de los meses ya aceptados.
      numero_factura: numero_factura_escrito ?? factura.numero_factura,
      inmueble_id,
      mes: textoDelMes(mes),
      compartida: contrato_id === null,
      subida_en: creado_en,
      estado: estadoDeFactura({
        pagada_en: factura.pagada_en,
        comprobante_ruta,
        pago_confirmado_en,
      }),
      pago_confirmado: pago_confirmado_en !== null,
      con_comprobante: comprobante_ruta !== null,
      foto_tipo: tipoDeComprobante(foto_ruta),
      comprobante_tipo: tipoDeComprobante(comprobante_ruta),
      foto_url: null,
      comprobante_url: null,
    };
  }

  async vista(factura: FacturaLeida): Promise<FacturaServicioDto> {
    const firmar = (ruta: string | null, que: string) =>
      firmarTolerante(
        this.almacenamiento,
        ruta,
        this.logger,
        `${que} de la factura ${factura.id}`,
      );
    return {
      ...this.vistaSinEnlaces(factura),
      foto_url: await firmar(factura.foto_ruta, 'la foto'),
      comprobante_url: await firmar(factura.comprobante_ruta, 'el comprobante'),
    };
  }

  // ---- Adentro ----

  private async validar(
    cliente: Prisma.TransactionClient,
    quien: Quien,
    para: FacturaPara,
    dto: SubirFacturaDto,
  ): Promise<Lugar> {
    const lugar =
      'contratoId' in para
        ? await this.lugarDelContrato(cliente, quien, para.contratoId, dto)
        : await this.lugarCompartido(cliente, quien, para.inmuebleId, dto);
    await this.exigirQueNoSeRepita(cliente, quien, lugar, dto);
    return lugar;
  }

  private async lugarDelContrato(
    cliente: Prisma.TransactionClient,
    quien: Quien,
    contratoId: string,
    dto: SubirFacturaDto,
  ): Promise<Lugar> {
    const contrato = await this.contratoSuyo(cliente, quien, contratoId);
    const mes = mesDelContrato(contrato, dto.mes);
    const regla = filaEnMes(contrato.unidad.servicios, dto.servicio, mes);
    this.exigirQueLeToque(quien, regla?.modo);
    return {
      arrendador_id: contrato.arrendador_id,
      inmueble_id: contrato.unidad.inmueble_id,
      unidad_id: contrato.unidad.id,
      contrato_id: contratoId,
      mes,
      numero_cuenta: regla?.numero_cuenta ?? null,
    };
  }

  private exigirQueLeToque(quien: Quien, modo: ModoServicio | undefined): void {
    if (modo === ModoServicio.QUIEN_VIVE_AHI) return;
    if (quien.rol === RolSolicitante.INQUILINO) {
      throw noCorresponde('Ese servicio no te toca pagarlo en ese mes.');
    }
    if (modo === ModoServicio.VA_EN_EL_ARRIENDO) return;
    throw noCorresponde(
      modo === ModoServicio.SE_REPARTE
        ? 'Ese servicio se reparte: sube la factura en el inmueble.'
        : 'Primero di quién paga ese servicio en ese mes.',
    );
  }

  private contratoSuyo(
    cliente: Prisma.TransactionClient,
    quien: Quien,
    contratoId: string,
  ) {
    const select = {
      arrendador_id: true,
      estado: true,
      fecha_inicio: true,
      fecha_fin: true,
      cuentas_desde: true,
      terminacionAnticipadaConfirmadaEn: true,
      terminacion_fecha_efectiva: true,
      unidad: {
        select: {
          id: true,
          inmueble_id: true,
          servicios: { select: SELECT_SERVICIO },
        },
      },
    } as const satisfies Prisma.ContratoSelect;
    if (quien.rol === RolSolicitante.INQUILINO) {
      return contratoVinculadoDelInquilino(
        cliente,
        quien.id,
        contratoId,
        select,
      );
    }
    return cliente.contrato
      .findFirst({
        where: { id: contratoId, arrendador_id: quien.id },
        select,
      })
      .then((contrato) => {
        if (!contrato) throw new NotFoundException('Contrato no encontrado.');
        return contrato;
      });
  }

  private async lugarCompartido(
    cliente: Prisma.TransactionClient,
    quien: Quien,
    inmuebleId: string,
    dto: SubirFacturaDto,
  ): Promise<Lugar> {
    await this.exigirInmueble(cliente, inmuebleId, quien.id);
    const mes = mesDeTexto(dto.mes)!;
    exigirMesNoFuturo(mes);
    if (dto.servicio === TipoServicio.ADMINISTRACION) {
      throw noCorresponde('La administración no se reparte entre unidades.');
    }
    const unidades = await cliente.unidad.findMany({
      where: { inmueble_id: inmuebleId },
      orderBy: [{ creado_en: 'asc' }, { id: 'asc' }],
      select: { servicios: { select: SELECT_SERVICIO } },
    });
    const reglas = unidades
      .map(({ servicios }) => filaEnMes(servicios, dto.servicio, mes))
      .filter((regla) => regla?.modo === ModoServicio.SE_REPARTE);
    if (reglas.length === 0) {
      throw noCorresponde(
        'Ninguna unidad tiene ese servicio para repartir en ese mes.',
      );
    }
    return {
      arrendador_id: quien.id,
      inmueble_id: inmuebleId,
      unidad_id: null,
      contrato_id: null,
      mes,
      numero_cuenta:
        reglas.find((regla) => regla?.numero_cuenta)?.numero_cuenta ?? null,
    };
  }

  private async exigirInmueble(
    cliente: Prisma.TransactionClient,
    inmuebleId: string,
    arrendadorId: string,
  ): Promise<void> {
    const suyo = await cliente.inmueble.count({
      where: { id: inmuebleId, arrendador_id: arrendadorId },
    });
    if (suyo === 0) throw new NotFoundException('Inmueble no encontrado');
  }

  /** Se comparan sin guiones; el de la factura se guarda también como se escribió, para mostrarlo. */
  private numeros(lugar: Lugar, dto: SubirFacturaDto) {
    const limpio = (valor: string | undefined) =>
      valor === undefined ? null : normalizarNumero(valor) || null;
    const numero_factura = limpio(dto.numero_factura);
    return {
      numero_cuenta: limpio(dto.numero_cuenta) ?? lugar.numero_cuenta,
      numero_factura,
      numero_factura_escrito: numero_factura && dto.numero_factura,
    };
  }

  private async exigirQueNoSeRepita(
    cliente: Prisma.TransactionClient,
    quien: Quien,
    lugar: Lugar,
    dto: SubirFacturaDto,
  ): Promise<void> {
    const { numero_cuenta, numero_factura } = this.numeros(lugar, dto);
    const base = {
      inmueble_id: lugar.inmueble_id,
      servicio: dto.servicio,
      anulada_en: null,
    };
    if (numero_factura) {
      const misma = await cliente.facturaServicio.findFirst({
        where: { ...base, numero_cuenta, numero_factura },
        select: { id: true, contrato_id: true },
      });
      if (misma) {
        // De la factura de otra unidad, quien vive ahí no recibe ni el id.
        const laVe =
          quien.rol === RolSolicitante.ARRENDADOR ||
          misma.contrato_id === lugar.contrato_id;
        throw this.repetida(laVe ? misma.id : undefined);
      }
    }
    if (dto.confirmar_repetida) return;
    const parecida = await cliente.facturaServicio.findFirst({
      where: {
        ...base,
        contrato_id: lugar.contrato_id,
        mes: lugar.mes,
        valor_centavos: dto.valor_centavos,
        // Con número en las dos, y distinto, son dos facturas.
        ...(numero_factura ? { numero_factura: null } : {}),
      },
      select: { id: true },
    });
    if (parecida) {
      throw new ConflictException({
        codigo: 'POSIBLE_FACTURA_REPETIDA',
        mensaje:
          'Ya hay una factura de ese servicio, ese mes y ese valor. Si es otra, confírmalo.',
        detalles: { factura_id: parecida.id },
      });
    }
  }

  private repetida(facturaId?: string) {
    return new ConflictException({
      codigo: 'FACTURA_REPETIDA',
      mensaje: 'Esa factura ya está en RentCheck.',
      ...(facturaId ? { detalles: { factura_id: facturaId } } : {}),
    });
  }

  /** El índice único es la última defensa si dos personas suben la misma al tiempo. */
  private traducir(error: unknown): unknown {
    return error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
      ? this.repetida()
      : error;
  }

  private guardar(
    quien: Quien,
    para: FacturaPara,
    dto: SubirFacturaDto,
    rutas: Record<(typeof CAMPOS_ARCHIVO_FACTURA)[number], string | null>,
    reclamoId?: string,
  ): Promise<FacturaLeida> {
    return this.prisma.$transaction(
      async (tx) => {
        if ('contratoId' in para) await bloquearContrato(tx, para.contratoId);
        else await bloquearInmueble(tx, para.inmuebleId);
        const lugar = await this.validar(tx, quien, para, dto);
        const ahora = new Date();
        const factura = await tx.facturaServicio.create({
          data: {
            inmueble_id: lugar.inmueble_id,
            unidad_id: lugar.unidad_id,
            contrato_id: lugar.contrato_id,
            servicio: dto.servicio,
            mes: lugar.mes,
            consumo_desde: dto.consumo_desde,
            consumo_hasta: dto.consumo_hasta,
            ...this.numeros(lugar, dto),
            valor_centavos: dto.valor_centavos,
            deuda_anterior_centavos: dto.deuda_anterior_centavos ?? 0,
            vence: dto.vence,
            foto_ruta: rutas.foto,
            subida_por: quien.rol,
            creado_en: ahora,
            ...(dto.pagada_en
              ? {
                  pagada_en: dto.pagada_en,
                  comprobante_ruta: rutas.comprobante,
                  pago_anotado_por: quien.rol,
                  pago_anotado_en: ahora,
                  pago_confirmado_en:
                    quien.rol === RolSolicitante.ARRENDADOR ? ahora : null,
                }
              : {}),
          },
          select: SELECT_FACTURA,
        });
        const hecho = this.enHecho(factura);
        await this.anotar(tx, quien, factura, {
          tipo: 'FACTURA_SUBIDA',
          antes: null,
          despues: { ...hecho, compartida: lugar.contrato_id === null },
        });
        if (dto.pagada_en) {
          await this.anotar(tx, quien, factura, {
            tipo: 'FACTURA_PAGO_ANOTADO',
            antes: null,
            despues: { ...hecho, con_comprobante: rutas.comprobante !== null },
          });
        }
        if (reclamoId) {
          await this.idempotencia.asociarRecurso(tx, reclamoId, factura.id);
        }
        return factura;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  private enHecho(factura: FacturaLeida) {
    return {
      factura: factura.id,
      servicio: factura.servicio,
      mes: textoDelMes(factura.mes),
      valor_centavos: factura.valor_centavos,
      ...(factura.vence ? { vence: diaDeHecho(factura.vence) } : {}),
    };
  }

  /** Una factura compartida no es de ningún contrato: su hecho es del arrendador. */
  private anotar(
    tx: ClienteDeTransaccion,
    quien: Quien,
    factura: FacturaLeida,
    hecho: HechoDeFactura,
  ): Promise<void> {
    if (factura.contrato_id) {
      return registrarHecho(tx, {
        ...hecho,
        contrato_id: factura.contrato_id,
        quien: quienEs(quien.rol, quien.id),
      });
    }
    return registrarHecho(tx, {
      ...hecho,
      contrato_id: null,
      arrendador_id: quien.id,
      unidad_id: null,
      quien: quienEs(quien.rol, quien.id),
    });
  }

  private suya(quien: Quien, facturaId: string, contratoId?: string) {
    return quien.rol === RolSolicitante.ARRENDADOR
      ? { id: facturaId, inmueble: { arrendador_id: quien.id } }
      : { id: facturaId, contrato_id: contratoId ?? '' };
  }

  private async exigirSuya(
    cliente: Prisma.TransactionClient,
    quien: Quien,
    facturaId: string,
    contratoId?: string,
  ): Promise<FacturaLeida> {
    if (quien.rol === RolSolicitante.INQUILINO) {
      await contratoVinculadoDelInquilino(cliente, quien.id, contratoId ?? '', {
        id: true,
      });
    }
    const factura = await cliente.facturaServicio.findFirst({
      where: this.suya(quien, facturaId, contratoId),
      select: SELECT_FACTURA,
    });
    if (!factura) throw noEsta();
    return factura;
  }

  private async enLaFactura(
    quien: Quien,
    facturaId: string,
    contratoId: string | undefined,
    hacer: (tx: ClienteDeTransaccion, antes: FacturaLeida) => Promise<void>,
  ): Promise<FacturaLeida> {
    return this.prisma.$transaction(
      async (tx) => {
        const { contrato_id, inmueble_id } = await this.exigirSuya(
          tx,
          quien,
          facturaId,
          contratoId,
        );
        if (contrato_id) await bloquearContrato(tx, contrato_id);
        else await bloquearInmueble(tx, inmueble_id);
        const antes = await this.exigirSuya(tx, quien, facturaId, contratoId);
        if (antes.anulada_en) {
          throw new ConflictException({
            codigo: 'FACTURA_ANULADA',
            mensaje: 'Esa factura está anulada.',
          });
        }
        if (contrato_id && quien.rol === RolSolicitante.INQUILINO) {
          const contrato = await this.contratoSuyo(tx, quien, contrato_id);
          this.exigirQueLeToque(
            quien,
            filaEnMes(contrato.unidad.servicios, antes.servicio, antes.mes)
              ?.modo,
          );
        }
        await hacer(tx, antes);
        return tx.facturaServicio.findUniqueOrThrow({
          where: { id: facturaId },
          select: SELECT_FACTURA,
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  private async cambiar(
    tx: ClienteDeTransaccion,
    antes: FacturaLeida,
    data: Prisma.FacturaServicioUncheckedUpdateManyInput,
  ): Promise<void> {
    const { count } = await tx.facturaServicio.updateMany({
      where: {
        id: antes.id,
        anulada_en: null,
        pagada_en: antes.pagada_en,
        pago_confirmado_en: antes.pago_confirmado_en,
      },
      data,
    });
    if (count === 0) {
      throw new ConflictException({
        codigo: 'FACTURA_CAMBIO',
        mensaje: 'La factura cambió mientras tanto. Vuelve a abrirla.',
      });
    }
  }

  private leer(id: string): Promise<FacturaLeida> {
    return this.prisma.facturaServicio.findUniqueOrThrow({
      where: { id },
      select: SELECT_FACTURA,
    });
  }

  private faltaFecha() {
    return new BadRequestException({
      codigo: 'FECHA_DE_PAGO_REQUERIDA',
      mensaje: 'Escribe qué día se pagó la factura.',
    });
  }

  private parametros(
    quien: Quien,
    para: FacturaPara,
    dto: SubirFacturaDto,
    archivos: ArchivosFactura,
    clave: string,
  ): ParametrosClave {
    const huellaDe = (archivo?: Express.Multer.File) =>
      archivo
        ? createHash('sha256').update(archivo.buffer).digest('hex')
        : null;
    const { confirmar_repetida, ...datos } = dto;
    void confirmar_repetida;
    return {
      ...(quien.rol === RolSolicitante.ARRENDADOR
        ? { arrendadorId: quien.id }
        : { inquilinoId: quien.id }),
      endpoint:
        'contratoId' in para
          ? 'POST /contratos/:id/facturas-servicio'
          : 'POST /inmuebles/:id/facturas-servicio',
      clave,
      huella: calcularHuellaDeCuerpo([
        para,
        Object.entries(datos)
          .filter(([, valor]) => valor !== undefined)
          .sort(([a], [b]) => (a < b ? -1 : 1)),
        huellaDe(archivos.foto),
        huellaDe(archivos.comprobante),
      ]),
    };
  }

  /** Sube fuera de la transacción y, si la base no acepta el cambio, borra lo que subió. */
  private async conArchivos<R>(
    archivos: ArchivosFactura,
    guardar: (
      rutas: Record<(typeof CAMPOS_ARCHIVO_FACTURA)[number], string | null>,
    ) => Promise<R>,
  ): Promise<R> {
    const rutas = { foto: null, comprobante: null } as Record<
      (typeof CAMPOS_ARCHIVO_FACTURA)[number],
      string | null
    >;
    try {
      for (const campo of CAMPOS_ARCHIVO_FACTURA) {
        const archivo = archivos[campo];
        if (!archivo) continue;
        const ruta = `facturas-servicio/${randomUUID()}/${campo}${extensionDeComprobante(archivo.mimetype) ?? ''}`;
        await this.almacenamiento.subirArchivo(
          archivo.buffer,
          ruta,
          archivo.mimetype,
        );
        rutas[campo] = ruta;
      }
      return await guardar(rutas);
    } catch (error) {
      for (const ruta of Object.values(rutas)) {
        if (!ruta) continue;
        try {
          await this.almacenamiento.eliminarArchivo(ruta);
        } catch {
          this.logger.warn('No se pudo eliminar un archivo huérfano.');
        }
      }
      throw error;
    }
  }
}

type HechoDeFactura =
  Extract<
    Parameters<typeof registrarHecho>[1],
    {
      tipo:
        | 'FACTURA_SUBIDA'
        | 'FACTURA_PAGO_ANOTADO'
        | 'FACTURA_PAGO_CONFIRMADO'
        | 'FACTURA_ANULADA';
    }
  > extends infer H
    ? H extends { tipo: infer T; antes: infer A; despues: infer D }
      ? { tipo: T; antes: A; despues: D }
      : never
    : never;
