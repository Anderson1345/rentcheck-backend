import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  EstadoContrato,
  MedioPago,
  MetodoReparto,
  ModoServicio,
  MotivoReclamoParte,
  ParteFactura,
  Prisma,
  ResolucionReclamo,
  TipoAlerta,
} from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import {
  alertarAlArrendadorDelContrato,
  alertarAlInquilinoDelContrato,
} from '../../alerta/crear-alerta';
import { AlmacenamientoService } from '../../almacenamiento/almacenamiento.service';
import { extensionDeComprobante } from '../../common/comprobante-tipo.util';
import { contratoVinculadoDelInquilino } from '../../common/contrato-vinculado-inquilino';
import { firmarTolerante } from '../../common/firma-tolerante';
import { sumar } from '../../common/sumar';
import { fechaFinParaEstadoCuenta } from '../../common/terminacion.util';
import { bloquearContrato } from '../../contrato/reglas-contrato';
import {
  ClienteDeTransaccion,
  elArrendador,
  elInquilino,
  registrarHecho,
} from '../../hecho/registrar-hecho';
import { PrismaService } from '../../prisma/prisma.service';
import { filaEnMes, textoDelMes } from '../al-dia.util';
import { bloquearInmueble } from '../bloquear-inmueble';
import {
  FacturaLeida,
  FacturaServicioService,
  SELECT_FACTURA,
} from '../factura-servicio.service';
import { exigirSinPazYSalvoCompleto } from '../factura-cubierta';
import {
  AjusteRepartoDto,
  ConfirmarRepartoDto,
  MiParteDto,
  NoParticipaDto,
  ParteDto,
  RechazarReclamoDto,
  ReclamarParteDto,
  ReclamoDto,
  RepartoDto,
  VistaPreviaRepartoDto,
} from './dto/reparto.dto';
import {
  asumeQuienArrienda,
  CLAVE_ARRENDADOR,
  conLoAsumido,
  contratoDelMes,
  estadoDeParte,
  Participante,
  pesoParaMostrar,
} from './parte.util';
import {
  PesoDeUnidad,
  pesosValidos,
  quienes,
  reglaDelMes,
  unidadesDe,
} from './regla-reparto.service';
import { repartir } from './repartir.util';
import {
  calculoDeLaParte,
  textoParteCambio,
  textoParteDicha,
  textoParteEnviada,
  textoParteNoRecibida,
  textoParteRecibida,
  textoReclamo,
  textoReclamoResuelto,
} from './textos-reparto';

const SELECT_RECLAMO = {
  id: true,
  contrato_id: true,
  motivo: true,
  texto: true,
  foto_ruta: true,
  creado_en: true,
  resuelto_en: true,
  resolucion: true,
  explicacion: true,
} as const satisfies Prisma.ReclamoParteSelect;

const SELECT_PARTE = {
  id: true,
  contrato_id: true,
  peso: true,
  valor_centavos: true,
  estado: true,
  entregado_centavos: true,
  dicho_centavos: true,
  medio: true,
  dicha_en: true,
  recibida_en: true,
  contrato: { select: { unidad: { select: { nombre: true } } } },
} as const satisfies Prisma.ParteFacturaSelect;

const SELECT_REPARTO = {
  id: true,
  version: true,
  metodo: true,
  huella: true,
  creado_en: true,
  partes: { select: SELECT_PARTE, orderBy: { orden: 'asc' } },
} as const satisfies Prisma.RepartoFacturaSelect;

/** Los dos últimos: el que vale y el anterior, para decir qué cambió. */
const ULTIMOS_REPARTOS = {
  orderBy: { version: 'desc' },
  take: 2,
  select: SELECT_REPARTO,
} as const satisfies Prisma.FacturaServicio$repartosArgs;

type ParteLeida = Prisma.ParteFacturaGetPayload<{
  select: typeof SELECT_PARTE;
}>;
type RepartoLeido = Prisma.RepartoFacturaGetPayload<{
  select: typeof SELECT_REPARTO;
}>;
type ReclamoLeido = Prisma.ReclamoParteGetPayload<{
  select: typeof SELECT_RECLAMO;
}>;

interface ParteCalculada {
  contrato_id: string | null;
  unidad: string | null;
  peso: number;
  valor_centavos: number;
  anterior: ParteLeida | null;
}

interface Calculo {
  valor_centavos: number;
  metodo: MetodoReparto;
  regla_id: string | null;
  partes: ParteCalculada[];
  no_participan: NoParticipaDto[];
  huella: string;
  actual: RepartoLeido | null;
}

const cambio = () =>
  new ConflictException({
    codigo: 'REPARTO_CAMBIO',
    mensaje: 'El reparto cambió desde que lo viste. Revísalo otra vez.',
  });
const noEsta = (que: string) => new NotFoundException(`${que} no encontrado.`);

/**
 * El reparto de una factura compartida (BK1 F10). Cada vez que cambia se guarda una versión nueva y la anterior queda.
 * Lo que alguien ya entregó pasa a la versión nueva tal cual: solo cambia la diferencia.
 */
@Injectable()
export class RepartoService {
  private readonly logger = new Logger(RepartoService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly almacenamiento: AlmacenamientoService,
    private readonly facturas: FacturaServicioService,
  ) {}

  // ---- Quien arrienda ----

  async vistaPrevia(
    facturaId: string,
    arrendadorId: string,
    ajuste: AjusteRepartoDto,
  ): Promise<VistaPreviaRepartoDto> {
    const factura = await this.compartida(this.prisma, facturaId, arrendadorId);
    const calculo = await this.calcular(this.prisma, factura, ajuste);
    return {
      factura_id: facturaId,
      valor_centavos: calculo.valor_centavos,
      deuda_anterior_centavos: factura.deuda_anterior_centavos,
      metodo: calculo.metodo,
      cambia: calculo.actual?.huella !== calculo.huella,
      huella: calculo.huella,
      partes: calculo.partes.map((parte) => {
        const entregado = parte.anterior?.entregado_centavos ?? 0;
        return {
          contrato_id: parte.contrato_id,
          unidad: parte.unidad,
          peso: pesoParaMostrar(calculo.metodo, parte.peso),
          valor_centavos: parte.valor_centavos,
          valor_anterior_centavos: parte.anterior?.valor_centavos ?? null,
          entregado_centavos: entregado,
          diferencia_centavos: parte.contrato_id
            ? parte.valor_centavos - entregado
            : 0,
        };
      }),
      no_participan: calculo.no_participan,
    };
  }

  /** Repetir el mismo reparto no crea otro ni vuelve a avisar: la factura no se cobra dos veces. */
  async enviar(
    facturaId: string,
    arrendadorId: string,
    dto: ConfirmarRepartoDto,
  ): Promise<RepartoDto> {
    await this.enFactura(facturaId, arrendadorId, (tx, factura) =>
      this.guardarVersion(tx, factura, arrendadorId, dto),
    );
    return this.ver(facturaId, arrendadorId);
  }

  async ver(facturaId: string, arrendadorId: string): Promise<RepartoDto> {
    const factura = await this.prisma.facturaServicio.findFirst({
      where: {
        id: facturaId,
        contrato_id: null,
        inmueble: { arrendador_id: arrendadorId },
      },
      select: {
        ...SELECT_FACTURA,
        repartos: ULTIMOS_REPARTOS,
        reclamos: { select: SELECT_RECLAMO, orderBy: { creado_en: 'asc' } },
      },
    });
    const actual = factura?.repartos.at(0);
    if (!factura || !actual) throw noEsta('Reparto');
    const { repartos, reclamos, ...datos } = factura;
    const anterior = repartos.at(1);
    const deOtros = actual.partes.filter((p) => p.contrato_id !== null);
    const recibido = sumar(deOtros.map((p) => p.entregado_centavos));
    return {
      factura: await this.facturas.vista(datos),
      version: actual.version,
      metodo: actual.metodo,
      enviado_en: actual.creado_en,
      total_recibido_centavos: recibido,
      // Lo que alguien dio de más no baja lo que falta por recibir de otra persona.
      total_por_recibir_centavos: sumar(
        deOtros.map((p) =>
          Math.max(0, p.valor_centavos - p.entregado_centavos),
        ),
      ),
      partes: await Promise.all(
        actual.partes.map(async (parte): Promise<ParteDto> => ({
          ...this.cuentas(parte),
          contrato_id: parte.contrato_id,
          unidad: parte.contrato?.unidad.nombre ?? null,
          peso: pesoParaMostrar(actual.metodo, parte.peso),
          valor_anterior_centavos:
            anterior?.partes.find((p) => p.contrato_id === parte.contrato_id)
              ?.valor_centavos ?? null,
          reclamos: await this.vistaReclamos(
            reclamos.filter(
              (r) => parte.contrato_id && r.contrato_id === parte.contrato_id,
            ),
          ),
        })),
      ),
    };
  }

  async recibida(
    parteId: string,
    arrendadorId: string,
    medio: MedioPago | undefined,
  ): Promise<RepartoDto> {
    return this.marcar(parteId, arrendadorId, async (tx, parte) => {
      if (parte.estado === 'EN_RECLAMO') throw this.enReclamo();
      if (parte.estado === 'RECIBIDA') {
        throw new ConflictException({
          codigo: 'PARTE_YA_RECIBIDA',
          mensaje: 'Esa parte ya está recibida.',
        });
      }
      const entregado =
        parte.estado === 'DICE_QUE_DIO'
          ? parte.entregado_centavos + parte.dicho_centavos
          : parte.valor_centavos;
      await this.cambiarParte(tx, parte, {
        entregado_centavos: entregado,
        dicho_centavos: 0,
        medio: medio ?? parte.medio,
        recibida_en: new Date(),
      });
      return {
        tipo: 'PARTE_RECIBIDA',
        valor_centavos: entregado - parte.entregado_centavos,
      };
    });
  }

  async noRecibida(parteId: string, arrendadorId: string): Promise<RepartoDto> {
    return this.marcar(parteId, arrendadorId, async (tx, parte) => {
      if (parte.estado === 'EN_RECLAMO') throw this.enReclamo();
      if (parte.estado !== 'DICE_QUE_DIO') {
        throw new ConflictException({
          codigo: 'PARTE_SIN_CONFIRMAR',
          mensaje: 'Nadie ha dicho que dio esa parte.',
        });
      }
      await this.cambiarParte(tx, parte, { dicho_centavos: 0, dicha_en: null });
      return {
        tipo: 'PARTE_NO_RECIBIDA',
        valor_centavos: parte.dicho_centavos,
      };
    });
  }

  /** Aceptar un reclamo es mandar un reparto nuevo, ya visto en la vista previa. */
  async aceptarReclamo(
    reclamoId: string,
    arrendadorId: string,
    dto: ConfirmarRepartoDto,
  ): Promise<RepartoDto> {
    const facturaId = await this.facturaDelReclamo(reclamoId, arrendadorId);
    await this.enFactura(facturaId, arrendadorId, async (tx, factura) => {
      const reclamo = await this.cerrarReclamo(tx, reclamoId, {
        resolucion: ResolucionReclamo.ACEPTADO,
      });
      const nuevo = await this.guardarVersion(tx, factura, arrendadorId, dto);
      if (!nuevo) {
        throw new ConflictException({
          codigo: 'REPARTO_SIN_CAMBIOS',
          mensaje:
            'Para aceptar el reclamo, cambia el reparto. Si queda igual, responde con una explicación.',
        });
      }
      await this.contarResolucion(tx, factura, arrendadorId, reclamo, true);
    });
    return this.ver(facturaId, arrendadorId);
  }

  async rechazarReclamo(
    reclamoId: string,
    arrendadorId: string,
    { explicacion }: RechazarReclamoDto,
  ): Promise<RepartoDto> {
    if (explicacion === undefined) {
      throw new BadRequestException({
        codigo: 'EXPLICACION_REQUERIDA',
        mensaje: 'Explica por qué la parte queda igual.',
      });
    }
    const facturaId = await this.facturaDelReclamo(reclamoId, arrendadorId);
    await this.enFactura(facturaId, arrendadorId, async (tx, factura) => {
      const reclamo = await this.cerrarReclamo(tx, reclamoId, {
        resolucion: ResolucionReclamo.RECHAZADO,
        explicacion,
      });
      const parte = await tx.parteFactura.findFirst({
        where: {
          contrato_id: reclamo.contrato_id,
          reparto: { factura_id: factura.id },
        },
        orderBy: { reparto: { version: 'desc' } },
        select: SELECT_PARTE,
      });
      if (parte) await this.cambiarParte(tx, parte, {});
      await this.contarResolucion(tx, factura, arrendadorId, reclamo, false);
    });
    return this.ver(facturaId, arrendadorId);
  }

  // ---- Quien vive ahí ----

  async misPartes(
    contratoId: string,
    inquilinoId: string,
    mes?: Date,
  ): Promise<MiParteDto[]> {
    await contratoVinculadoDelInquilino(this.prisma, inquilinoId, contratoId, {
      id: true,
    });
    const facturas = await this.prisma.facturaServicio.findMany({
      where: {
        ...(mes ? { mes } : {}),
        contrato_id: null,
        repartos: { some: { partes: { some: { contrato_id: contratoId } } } },
      },
      orderBy: [{ mes: 'desc' }, { creado_en: 'desc' }, { id: 'asc' }],
      select: {
        ...SELECT_FACTURA,
        repartos: ULTIMOS_REPARTOS,
        reclamos: {
          where: { contrato_id: contratoId },
          select: SELECT_RECLAMO,
          orderBy: { creado_en: 'asc' },
        },
      },
    });
    const vistas = await Promise.all(
      facturas.map(async ({ repartos, reclamos, ...factura }) => {
        const [actual, anterior] = repartos;
        const mia = actual.partes.find((p) => p.contrato_id === contratoId);
        if (!mia) return null;
        const total = actual.partes.reduce((suma, p) => suma + p.peso, 0);
        const vista: MiParteDto = {
          ...this.cuentas(mia),
          // Lo que se escribe al anularla puede nombrar a otra persona.
          factura: {
            ...(await this.facturas.vista(factura)),
            mensaje_anulacion: null,
          },
          metodo: actual.metodo,
          version: actual.version,
          valor_anterior_centavos:
            anterior?.partes.find((p) => p.contrato_id === contratoId)
              ?.valor_centavos ?? null,
          participantes: quienes(
            actual.metodo,
            actual.partes.map((p) => ({
              peso: p.peso,
              quien:
                p === mia
                  ? 'TU'
                  : p.contrato_id
                    ? 'OTRA_UNIDAD'
                    : 'QUIEN_ARRIENDA',
            })),
          ),
          peso: pesoParaMostrar(actual.metodo, mia.peso),
          calculo: calculoDeLaParte(
            actual.metodo,
            mia.peso,
            total,
            factura.valor_centavos,
            mia.valor_centavos,
          ),
          reclamos: await this.vistaReclamos(reclamos),
        };
        return vista;
      }),
    );
    return vistas.filter((vista) => vista !== null);
  }

  async dada(
    contratoId: string,
    parteId: string,
    inquilinoId: string,
    medio: MedioPago | undefined,
  ): Promise<MiParteDto> {
    return this.enMiParte(
      contratoId,
      parteId,
      inquilinoId,
      async (tx, factura, parte) => {
        if (parte.estado !== 'POR_DAR') {
          throw new ConflictException({
            codigo: 'PARTE_NO_ESTA_POR_DAR',
            mensaje: 'Esa parte ya se dio, está por confirmar o en reclamo.',
          });
        }
        const dicho = parte.valor_centavos - parte.entregado_centavos;
        await this.cambiarParte(tx, parte, {
          dicho_centavos: dicho,
          dicha_en: new Date(),
          medio: medio ?? null,
        });
        await registrarHecho(tx, {
          tipo: 'PARTE_DADA',
          contrato_id: contratoId,
          quien: elInquilino(inquilinoId),
          antes: null,
          despues: { ...this.enHecho(factura), valor_centavos: dicho },
        });
        await alertarAlArrendadorDelContrato(
          tx,
          contratoId,
          TipoAlerta.PARTE_DICHA,
          textoParteDicha(factura.servicio, factura.mes),
          { factura_id: factura.id },
        );
      },
    );
  }

  async reclamar(
    contratoId: string,
    parteId: string,
    inquilinoId: string,
    dto: ReclamarParteDto,
    foto: Express.Multer.File | undefined,
  ): Promise<MiParteDto> {
    if (dto.motivo === MotivoReclamoParte.OTRO && dto.texto === undefined) {
      throw new BadRequestException({
        codigo: 'MENSAJE_REQUERIDO',
        mensaje: 'Con el motivo OTRO debes contar qué pasa.',
      });
    }
    await this.miParte(this.prisma, contratoId, parteId, inquilinoId);
    const ruta = foto
      ? `reclamos-parte/${contratoId}/${randomUUID()}${extensionDeComprobante(foto.mimetype) ?? ''}`
      : null;
    if (foto && ruta) {
      await this.almacenamiento.subirArchivo(foto.buffer, ruta, foto.mimetype);
    }
    try {
      return await this.enMiParte(
        contratoId,
        parteId,
        inquilinoId,
        async (tx, factura, parte) => {
          if (parte.estado === 'EN_RECLAMO') throw this.enReclamo();
          await tx.reclamoParte.create({
            data: {
              factura_id: factura.id,
              contrato_id: contratoId,
              parte_id: parte.id,
              motivo: dto.motivo,
              texto: dto.texto,
              foto_ruta: ruta,
              creado_en: new Date(),
            },
            select: { id: true },
          });
          await this.cambiarParte(tx, parte, {}, true);
          await registrarHecho(tx, {
            tipo: 'PARTE_RECLAMADA',
            contrato_id: contratoId,
            quien: elInquilino(inquilinoId),
            antes: null,
            despues: { ...this.enHecho(factura), motivo: dto.motivo },
          });
          await alertarAlArrendadorDelContrato(
            tx,
            contratoId,
            TipoAlerta.PARTE_RECLAMADA,
            textoReclamo(factura.servicio, factura.mes),
            { factura_id: factura.id },
          );
        },
      );
    } catch (error) {
      if (ruta) {
        await this.almacenamiento
          .eliminarArchivo(ruta)
          .catch(() =>
            this.logger.warn('No se pudo eliminar una foto huérfana.'),
          );
      }
      throw error;
    }
  }

  // ---- Adentro ----

  private async compartida(
    cliente: Prisma.TransactionClient,
    facturaId: string,
    arrendadorId: string,
  ): Promise<FacturaLeida> {
    const factura = await cliente.facturaServicio.findFirst({
      where: {
        id: facturaId,
        contrato_id: null,
        inmueble: { arrendador_id: arrendadorId },
      },
      select: SELECT_FACTURA,
    });
    if (!factura) throw noEsta('Recibo compartido');
    if (factura.anulada_en) throw this.anulada();
    return factura;
  }

  private anulada() {
    return new ConflictException({
      codigo: 'FACTURA_ANULADA',
      mensaje: 'Esa factura está anulada.',
    });
  }

  private enReclamo() {
    return new ConflictException({
      codigo: 'PARTE_EN_RECLAMO',
      mensaje: 'Esa parte está en reclamo. Primero hay que responderlo.',
    });
  }

  private enFactura<R>(
    facturaId: string,
    arrendadorId: string,
    hacer: (tx: ClienteDeTransaccion, factura: FacturaLeida) => Promise<R>,
  ): Promise<R> {
    return this.prisma.$transaction(
      async (tx) => {
        const { inmueble_id } = await this.compartida(
          tx,
          facturaId,
          arrendadorId,
        );
        await bloquearInmueble(tx, inmueble_id);
        return hacer(tx, await this.compartida(tx, facturaId, arrendadorId));
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  private async calcular(
    cliente: Prisma.TransactionClient,
    factura: FacturaLeida,
    ajuste: AjusteRepartoDto,
  ): Promise<Calculo> {
    const { metodo, regla_id, pesos } = await this.comoSeReparte(
      cliente,
      factura,
      ajuste,
    );
    const valor = ajuste.valor_centavos ?? factura.valor_centavos;
    const unidades = await unidadesDe(cliente, factura.inmueble_id, pesos);
    const contratos = await cliente.contrato.findMany({
      where: {
        unidad_id: { in: unidades.map((u) => u.id) },
        estado: {
          notIn: [EstadoContrato.CANCELADO, EstadoContrato.PROGRAMADO],
        },
      },
      select: {
        id: true,
        unidad_id: true,
        estado: true,
        fecha_inicio: true,
        fecha_fin: true,
        terminacionAnticipadaConfirmadaEn: true,
        terminacion_fecha_efectiva: true,
      },
    });
    const no_participan: NoParticipaDto[] = [];
    const conArriendo: Participante[] = [];
    let asumido = 0;
    for (const { unidad_id, peso } of pesos) {
      if (unidad_id === null) {
        conArriendo.push({
          clave: CLAVE_ARRENDADOR,
          contrato_id: null,
          unidad: null,
          peso,
        });
        continue;
      }
      const unidad = unidades.find((u) => u.id === unidad_id)!;
      const contrato = contratoDelMes(
        contratos
          .filter((c) => c.unidad_id === unidad_id)
          .map((c) => ({ ...c, fin: fechaFinParaEstadoCuenta(c) })),
        factura.mes,
      );
      const seReparte =
        filaEnMes(unidad.servicios, factura.servicio, factura.mes)?.modo ===
        ModoServicio.SE_REPARTE;
      if (!contrato || !seReparte) {
        const asume = !contrato && asumeQuienArrienda(metodo, peso);
        if (asume) asumido += peso;
        no_participan.push({
          unidad: unidad.nombre,
          motivo: contrato ? 'NO_SE_REPARTE' : 'SIN_ARRIENDO',
          la_asume_quien_arrienda: asume,
        });
        continue;
      }
      conArriendo.push({
        clave: unidad_id,
        contrato_id: contrato.id,
        unidad: unidad.nombre,
        peso,
      });
    }
    const participan = conLoAsumido(conArriendo, asumido);
    if (!participan.some((p) => p.contrato_id && p.peso > 0)) {
      throw new ConflictException({
        codigo: 'SIN_PARTICIPANTES',
        mensaje: 'Ese mes nadie vivía en las unidades que reparten el recibo.',
      });
    }

    const actual = await cliente.repartoFactura.findFirst({
      where: { factura_id: factura.id },
      orderBy: { version: 'desc' },
      select: SELECT_REPARTO,
    });
    const valores = repartir(valor, participan);
    const anteriorDe = (contratoId: string | null) =>
      actual?.partes.find((p) => p.contrato_id === contratoId) ?? null;
    const partes: ParteCalculada[] = participan.map(({ clave, ...parte }) => ({
      ...parte,
      valor_centavos: valores.get(clave)!,
      anterior: anteriorDe(parte.contrato_id),
    }));
    // Quien ya no participa pero dio algo, o tiene un reclamo, sigue en la lista con cero: no se pierde lo que entregó.
    for (const vieja of actual?.partes ?? []) {
      const sigue = partes.some((p) => p.contrato_id === vieja.contrato_id);
      const tieneAlgo =
        vieja.entregado_centavos > 0 ||
        vieja.dicho_centavos > 0 ||
        vieja.estado === 'EN_RECLAMO';
      if (sigue || !vieja.contrato_id || !tieneAlgo) continue;
      partes.push({
        contrato_id: vieja.contrato_id,
        unidad: vieja.contrato?.unidad.nombre ?? null,
        peso: 0,
        valor_centavos: 0,
        anterior: vieja,
      });
    }
    return {
      valor_centavos: valor,
      metodo,
      regla_id,
      partes,
      no_participan,
      actual,
      huella: createHash('sha256')
        .update(
          JSON.stringify([
            factura.id,
            valor,
            metodo,
            partes
              .map((p) => [p.contrato_id ?? '', p.peso, p.valor_centavos])
              .sort(([a], [b]) => (a < b ? -1 : 1)),
          ]),
        )
        .digest('hex'),
    };
  }

  private async comoSeReparte(
    cliente: Prisma.TransactionClient,
    factura: FacturaLeida,
    { metodo, participantes }: AjusteRepartoDto,
  ): Promise<{
    metodo: MetodoReparto;
    regla_id: string | null;
    pesos: PesoDeUnidad[];
  }> {
    if ((metodo === undefined) !== (participantes === undefined)) {
      throw new BadRequestException({
        codigo: 'AJUSTE_INCOMPLETO',
        mensaje: 'Para cambiar solo esta factura, di el método y quiénes.',
      });
    }
    if (metodo && participantes) {
      return {
        metodo,
        regla_id: null,
        pesos: pesosValidos(metodo, participantes),
      };
    }
    const regla = await reglaDelMes(
      cliente,
      factura.inmueble_id,
      factura.servicio,
      factura.mes,
    );
    if (!regla) {
      throw new ConflictException({
        codigo: 'SIN_REGLA',
        mensaje: 'Primero di cómo se reparte ese servicio.',
      });
    }
    return {
      metodo: regla.metodo,
      regla_id: regla.id,
      pesos: regla.participantes.map(({ unidad_id, peso }) => ({
        unidad_id,
        peso,
      })),
    };
  }

  /** `false` si es el mismo reparto que ya se mandó. */
  private async guardarVersion(
    tx: ClienteDeTransaccion,
    factura: FacturaLeida,
    arrendadorId: string,
    dto: ConfirmarRepartoDto,
  ): Promise<boolean> {
    const calculo = await this.calcular(tx, factura, dto);
    if (calculo.huella !== dto.huella) throw cambio();
    const { actual } = calculo;
    if (actual?.huella === calculo.huella) return false;
    if (actual) {
      await exigirSinPazYSalvoCompleto(tx, factura, {
        contratos: calculo.partes.flatMap((p) => p.contrato_id ?? []),
      });
    }

    if (calculo.valor_centavos !== factura.valor_centavos) {
      await tx.facturaServicio.update({
        where: { id: factura.id },
        data: { valor_centavos: calculo.valor_centavos },
        select: { id: true },
      });
      await registrarHecho(tx, {
        tipo: 'FACTURA_VALOR_CORREGIDO',
        contrato_id: null,
        arrendador_id: arrendadorId,
        unidad_id: null,
        quien: elArrendador(arrendadorId),
        antes: { valor_centavos: factura.valor_centavos },
        despues: {
          ...this.enHecho(factura),
          valor_centavos: calculo.valor_centavos,
        },
      });
    }
    const enReclamo = new Set(
      (
        await tx.reclamoParte.findMany({
          where: { factura_id: factura.id, resuelto_en: null },
          select: { contrato_id: true },
        })
      ).map((r) => r.contrato_id),
    );
    const version = (actual?.version ?? 0) + 1;
    await tx.repartoFactura.create({
      data: {
        factura_id: factura.id,
        version,
        metodo: calculo.metodo,
        regla_id: calculo.regla_id,
        huella: calculo.huella,
        creado_en: new Date(),
        partes: {
          create: calculo.partes.map(
            ({ contrato_id, peso, valor_centavos, anterior }, orden) => {
              const cuentas = {
                valor_centavos,
                entregado_centavos: anterior?.entregado_centavos ?? 0,
                dicho_centavos: anterior?.dicho_centavos ?? 0,
              };
              return {
                ...cuentas,
                contrato_id,
                peso,
                orden,
                // Lo de quien arrienda no se le da a nadie.
                estado: contrato_id
                  ? estadoDeParte(cuentas, enReclamo.has(contrato_id))
                  : 'RECIBIDA',
                medio: anterior?.medio ?? null,
                dicha_en: anterior?.dicha_en ?? null,
                recibida_en: anterior?.recibida_en ?? null,
              };
            },
          ),
        },
      },
      select: { id: true },
    });

    // También a quien estaba antes y ya no: su parte pasó a cero.
    const salieron = (actual?.partes ?? [])
      .filter(
        (v) =>
          v.contrato_id &&
          !calculo.partes.some((p) => p.contrato_id === v.contrato_id),
      )
      .map((v) => ({
        contrato_id: v.contrato_id,
        valor_centavos: 0,
        anterior: v,
      }));
    for (const parte of [...calculo.partes, ...salieron]) {
      const antes = parte.anterior?.valor_centavos ?? null;
      if (!parte.contrato_id || antes === parte.valor_centavos) continue;
      await registrarHecho(tx, {
        tipo: 'PARTE_ENVIADA',
        contrato_id: parte.contrato_id,
        quien: elArrendador(arrendadorId),
        antes: antes === null ? null : { valor_centavos: antes },
        despues: {
          ...this.enHecho(factura),
          version,
          valor_centavos: parte.valor_centavos,
        },
      });
      await alertarAlInquilinoDelContrato(tx, parte.contrato_id, {
        factura_id: factura.id,
        tipo:
          antes === null ? TipoAlerta.PARTE_ENVIADA : TipoAlerta.PARTE_CAMBIO,
        mensaje:
          antes === null
            ? textoParteEnviada(
                factura.servicio,
                factura.mes,
                parte.valor_centavos,
              )
            : textoParteCambio(
                factura.servicio,
                factura.mes,
                antes,
                parte.valor_centavos,
              ),
      });
    }
    return true;
  }

  private enHecho(factura: FacturaLeida) {
    return {
      factura: factura.id,
      servicio: factura.servicio,
      mes: textoDelMes(factura.mes),
    };
  }

  /** Cambia una parte y vuelve a sacar su estado. El inmueble ya está bloqueado: nadie más la está cambiando. */
  private async cambiarParte(
    tx: ClienteDeTransaccion,
    parte: ParteLeida,
    datos: Partial<
      Pick<
        ParteFactura,
        | 'entregado_centavos'
        | 'dicho_centavos'
        | 'medio'
        | 'dicha_en'
        | 'recibida_en'
      >
    >,
    enReclamo = false,
  ): Promise<void> {
    const estado = estadoDeParte({ ...parte, ...datos }, enReclamo);
    const { count } = await tx.parteFactura.updateMany({
      where: { id: parte.id, estado: parte.estado },
      data: { ...datos, estado },
    });
    if (count === 0) throw cambio();
  }

  private async marcar(
    parteId: string,
    arrendadorId: string,
    hacer: (
      tx: ClienteDeTransaccion,
      parte: ParteLeida,
    ) => Promise<{
      tipo: 'PARTE_RECIBIDA' | 'PARTE_NO_RECIBIDA';
      valor_centavos: number;
    }>,
  ): Promise<RepartoDto> {
    const suya = await this.prisma.parteFactura.findFirst({
      where: {
        id: parteId,
        contrato: { arrendador_id: arrendadorId },
      },
      select: { reparto: { select: { factura_id: true } } },
    });
    if (!suya) throw noEsta('Reparto');
    const facturaId = suya.reparto.factura_id;
    await this.enFactura(facturaId, arrendadorId, async (tx, factura) => {
      const parte = await this.parteActual(tx, facturaId, parteId);
      await bloquearContrato(tx, parte.contrato_id!);
      const hecho = await hacer(tx, parte);
      await registrarHecho(tx, {
        tipo: hecho.tipo,
        contrato_id: parte.contrato_id!,
        quien: elArrendador(arrendadorId),
        antes: null,
        despues: {
          ...this.enHecho(factura),
          valor_centavos: hecho.valor_centavos,
        },
      });
      await alertarAlInquilinoDelContrato(tx, parte.contrato_id!, {
        factura_id: factura.id,
        tipo: TipoAlerta.PARTE_RESPONDIDA,
        mensaje:
          hecho.tipo === 'PARTE_RECIBIDA'
            ? textoParteRecibida(factura.servicio, factura.mes)
            : textoParteNoRecibida(factura.servicio, factura.mes),
      });
    });
    return this.ver(facturaId, arrendadorId);
  }

  /** La parte, solo si es de la última versión: sobre un reparto viejo no se hace nada. */
  private async parteActual(
    tx: Prisma.TransactionClient,
    facturaId: string,
    parteId: string,
  ): Promise<ParteLeida> {
    const actual = await tx.repartoFactura.findFirstOrThrow({
      where: { factura_id: facturaId },
      orderBy: { version: 'desc' },
      select: SELECT_REPARTO,
    });
    const parte = actual.partes.find((p) => p.id === parteId);
    if (!parte) throw cambio();
    return parte;
  }

  private async miParte(
    cliente: Prisma.TransactionClient,
    contratoId: string,
    parteId: string,
    inquilinoId: string,
  ): Promise<FacturaLeida> {
    await contratoVinculadoDelInquilino(cliente, inquilinoId, contratoId, {
      id: true,
    });
    const parte = await cliente.parteFactura.findFirst({
      where: { id: parteId, contrato_id: contratoId },
      select: { reparto: { select: { factura: { select: SELECT_FACTURA } } } },
    });
    if (!parte) throw noEsta('Reparto');
    if (parte.reparto.factura.anulada_en) throw this.anulada();
    return parte.reparto.factura;
  }

  private async enMiParte(
    contratoId: string,
    parteId: string,
    inquilinoId: string,
    hacer: (
      tx: ClienteDeTransaccion,
      factura: FacturaLeida,
      parte: ParteLeida,
    ) => Promise<void>,
  ): Promise<MiParteDto> {
    const { id } = await this.prisma.$transaction(
      async (tx) => {
        const donde = [tx, contratoId, parteId, inquilinoId] as const;
        await bloquearInmueble(tx, (await this.miParte(...donde)).inmueble_id);
        await bloquearContrato(tx, contratoId);
        const factura = await this.miParte(...donde);
        await hacer(
          tx,
          factura,
          await this.parteActual(tx, factura.id, parteId),
        );
        return factura;
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
    return (await this.misPartes(contratoId, inquilinoId)).find(
      (parte) => parte.factura.id === id,
    )!;
  }

  private async facturaDelReclamo(
    reclamoId: string,
    arrendadorId: string,
  ): Promise<string> {
    const reclamo = await this.prisma.reclamoParte.findFirst({
      where: { id: reclamoId, contrato: { arrendador_id: arrendadorId } },
      select: { factura_id: true },
    });
    if (!reclamo) throw noEsta('Reclamo');
    return reclamo.factura_id;
  }

  private async cerrarReclamo(
    tx: ClienteDeTransaccion,
    reclamoId: string,
    datos: { resolucion: ResolucionReclamo; explicacion?: string },
  ): Promise<{ contrato_id: string }> {
    const { count } = await tx.reclamoParte.updateMany({
      where: { id: reclamoId, resuelto_en: null },
      data: {
        ...datos,
        resuelto_en: new Date(),
      },
    });
    if (count === 0) {
      throw new ConflictException({
        codigo: 'RECLAMO_YA_RESUELTO',
        mensaje: 'Ese reclamo ya tiene respuesta.',
      });
    }
    return tx.reclamoParte.findUniqueOrThrow({
      where: { id: reclamoId },
      select: { contrato_id: true },
    });
  }

  private async contarResolucion(
    tx: ClienteDeTransaccion,
    factura: FacturaLeida,
    arrendadorId: string,
    { contrato_id }: { contrato_id: string },
    aceptado: boolean,
  ): Promise<void> {
    await registrarHecho(tx, {
      tipo: 'RECLAMO_RESUELTO',
      contrato_id,
      quien: elArrendador(arrendadorId),
      antes: null,
      despues: {
        ...this.enHecho(factura),
        resolucion: aceptado ? 'ACEPTADO' : 'RECHAZADO',
      },
    });
    await alertarAlInquilinoDelContrato(tx, contrato_id, {
      tipo: TipoAlerta.RECLAMO_RESPONDIDO,
      factura_id: factura.id,
      mensaje: textoReclamoResuelto(factura.servicio, factura.mes, aceptado),
    });
  }

  private cuentas(parte: ParteLeida) {
    return {
      id: parte.id,
      valor_centavos: parte.valor_centavos,
      estado: parte.estado,
      entregado_centavos: parte.entregado_centavos,
      diferencia_centavos: parte.contrato_id
        ? parte.valor_centavos - parte.entregado_centavos
        : 0,
      medio: parte.medio,
      dicha_en: parte.dicha_en,
      recibida_en: parte.recibida_en,
    };
  }

  private vistaReclamos(reclamos: ReclamoLeido[]): Promise<ReclamoDto[]> {
    return Promise.all(
      reclamos.map(async ({ foto_ruta, contrato_id, ...reclamo }) => {
        void contrato_id;
        return {
          ...reclamo,
          foto_url: await firmarTolerante(
            this.almacenamiento,
            foto_ruta,
            this.logger,
            `la foto del reclamo ${reclamo.id}`,
          ),
        };
      }),
    );
  }
}
