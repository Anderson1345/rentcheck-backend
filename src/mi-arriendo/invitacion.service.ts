import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  EstadoInvitacionArriendo,
  Prisma,
  TipoAlerta,
  type TipoUnidad,
  type UsoPermitido,
} from '@prisma/client';
import { crearAlerta } from '../alerta/crear-alerta';
import {
  mismoNumeroOtroTipo,
  queDocumentoEs,
} from '../common/documento-identidad.util';
import { hoyEnBogota } from '../common/hoy-bogota.util';
import { ArriendoExistenteService } from '../contrato/arriendo-existente.service';
import {
  plantillaEsperadaParaUnidad,
  usoDeLugarNuevo,
} from '../contrato/plantilla-unidad';
import { soloDia } from '../contrato/reglas-contrato';
import { generarCodigoDeEnlace, huellaDeCodigo } from '../enlace/codigo-enlace';
import { primerNombre } from '../enlace/enlace-html';
import { PrismaService } from '../prisma/prisma.service';
import { ReciboService } from '../recibo/recibo.service';
import { urlBasePublica } from '../recibo/recibo.util';
import { anularInvitaciones } from './anular-invitaciones';
import {
  bloquearArriendoPropio,
  bloquearQuienArrienda,
  bloquearSuUnidad,
  exigirMiArriendoActivo,
} from './bloquear-arriendo-propio';
import type {
  InvitacionAbiertaDto,
  InvitacionDetalleDto,
  InvitacionTomadaDto,
  InvitarDto,
  PagoCompartidoDto,
  PropuestaDeContratoDto,
  ResponderInvitacionDto,
  TomarInvitacionDto,
} from './dto/invitacion.dto';
import type {
  InvitacionArriendoDto,
  InvitacionCreadaDto,
} from './dto/mi-arriendo.dto';
import { MiArriendoService } from './mi-arriendo.service';
import { pasarAContrato } from './pasar-a-contrato';
import {
  comoExistente,
  guardarPropuesta,
  huellaDePropuesta,
  leerPropuesta,
  losAceptados,
  mesesPropuestos,
} from './propuesta';
import {
  enDia,
  ORDEN_DE_PAGOS,
  type PagoPropioLeido,
  type Respuestas,
  SELECT_INVITACION,
  SELECT_RESPUESTAS,
  vistaDeInvitacion,
  vistaDePago,
} from './vista-mi-arriendo';

const DURACION_MS = 14 * 24 * 60 * 60 * 1000;
const SIN_RESOLVER: EstadoInvitacionArriendo[] = ['ABIERTA', 'TOMADA'];

/** Vencida, anulada, inventada o tomada por otra persona: siempre lo mismo. */
const invitacionNoDisponible = () =>
  new NotFoundException({
    codigo: 'INVITACION_NO_DISPONIBLE',
    mensaje:
      'Esta invitación no está disponible. Pide una nueva a quien te la envió.',
  });

/**
 * Nadie queda en un contrato con su mismo número y otro tipo de documento (BK4 J5). Se le dice a quien vive ahí, que es su
 * propio dato, y nunca a quien tomó la invitación: así no se puede averiguar qué documento tiene una cuenta.
 */
async function exigirMiDocumento(
  tx: Prisma.TransactionClient,
  inquilinoId: string,
  guardada: Prisma.JsonValue,
): Promise<void> {
  const { cedula, tipo_documento } = leerPropuesta(guardada).inquilino_nuevo;
  const yo = await tx.inquilino.findUniqueOrThrow({
    where: { id: inquilinoId },
    select: { cedula: true, tipo_documento: true },
  });
  if (
    mismoNumeroOtroTipo(
      { numero: cedula, tipo: tipo_documento },
      { numero: yo.cedula, tipo: yo.tipo_documento },
    )
  ) {
    throw new ConflictException({
      codigo: 'DOCUMENTO_DE_OTRO_TIPO',
      mensaje:
        'Escribieron tu número con otro tipo de documento. Pide que lo corrijan y vuelve a responder.',
    });
  }
}

const yaResuelta = () =>
  new ConflictException({
    codigo: 'INVITACION_YA_RESUELTA',
    mensaje: 'Esa invitación ya no espera respuesta.',
  });

/** Sirve para deshacer lo que se ensayó. */
class Ensayo extends Error {}

const compartido = (
  p: PagoPropioLeido,
  respuestas: Respuestas,
): PagoCompartidoDto => {
  const { id, mes, valor_centavos, fecha, medio, desde_el_enlace } =
    vistaDePago(p, respuestas);
  return { id, mes, valor_centavos, fecha, medio, desde_el_enlace };
};

/**
 * De «Mi arriendo» a un contrato (BK2 G7). Es el único camino a un pago confirmado, y lo recorren las dos partes, cada una
 * con su cuenta: quien arrienda toma la invitación y quien vive ahí dice que sí es esa persona. Abrir el enlace no prueba
 * nada: pudo abrirlo cualquiera.
 */
@Injectable()
export class InvitacionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mios: MiArriendoService,
    private readonly arriendos: ArriendoExistenteService,
    private readonly recibos: ReciboService,
  ) {}

  // ---- Quien vive ahí ----

  async invitar(
    arriendoId: string,
    inquilinoId: string,
    dto: InvitarDto,
  ): Promise<InvitacionCreadaDto> {
    const codigo = generarCodigoDeEnlace();
    const ahora = new Date();
    const invitacion = await this.enTransaccion(async (tx) => {
      await exigirMiArriendoActivo(tx, arriendoId, inquilinoId);
      // Una abierta que ya venció no estorba.
      await tx.invitacionArriendo.updateMany({
        where: {
          arriendo_id: arriendoId,
          estado: 'ABIERTA',
          vence_en: { lte: ahora },
        },
        data: { estado: 'ANULADA', resuelta_en: ahora },
      });
      const abierta = await tx.invitacionArriendo.findFirst({
        where: { arriendo_id: arriendoId, estado: { in: SIN_RESOLVER } },
        select: { id: true },
      });
      if (abierta) {
        throw new ConflictException({
          codigo: 'YA_HAY_INVITACION',
          mensaje: 'Ya hay una invitación abierta. Anúlala para hacer otra.',
          detalles: { invitacion_id: abierta.id },
        });
      }
      return tx.invitacionArriendo.create({
        data: {
          arriendo_id: arriendoId,
          codigo_hash: huellaDeCodigo(codigo)!,
          con_fotos: dto.con_fotos,
          con_danos: dto.con_danos,
          creado_en: ahora,
          vence_en: new Date(ahora.getTime() + DURACION_MS),
        },
        select: SELECT_INVITACION,
      });
    });
    return {
      ...vistaDeInvitacion(invitacion, ahora),
      url: `${urlBasePublica()}/i/${codigo}`,
    };
  }

  /** También una que ya tomaron, mientras no se haya respondido: a quien la tomó se le avisa. */
  async anular(
    arriendoId: string,
    invitacionId: string,
    inquilinoId: string,
  ): Promise<InvitacionArriendoDto> {
    return this.enTransaccion(async (tx) => {
      await this.laMia(tx, arriendoId, invitacionId, inquilinoId);
      if ((await anularInvitaciones(tx, { id: invitacionId })) === 0) {
        throw yaResuelta();
      }
      return vistaDeInvitacion(
        await tx.invitacionArriendo.findUniqueOrThrow({
          where: { id: invitacionId },
          select: SELECT_INVITACION,
        }),
      );
    });
  }

  /** Con lo que propuso quien la tomó: quién es, las condiciones y cómo quedaría la cuenta. */
  async detalle(
    arriendoId: string,
    invitacionId: string,
    inquilinoId: string,
  ): Promise<InvitacionDetalleDto> {
    const invitacion = await this.prisma.invitacionArriendo.findFirst({
      where: {
        id: invitacionId,
        arriendo_id: arriendoId,
        arriendo: { inquilino_id: inquilinoId },
      },
      select: {
        ...SELECT_INVITACION,
        tomada_por: true,
        arrendador: { select: { nombre: true } },
        propuesta: true,
        pagos_aceptados: true,
        arriendo: {
          select: {
            pagos: { orderBy: ORDEN_DE_PAGOS },
            invitaciones: SELECT_RESPUESTAS,
          },
        },
      },
    });
    if (!invitacion) throw noEstaLaInvitacion();
    const { tomada_por, arrendador, propuesta, pagos_aceptados, arriendo } =
      invitacion;
    const { pagos, invitaciones } = arriendo;
    return {
      ...vistaDeInvitacion(invitacion),
      propuesta:
        invitacion.estado === 'TOMADA' && tomada_por && propuesta
          ? await this.vistaDePropuesta(
              tomada_por,
              arrendador?.nombre ?? '',
              propuesta,
              pagos,
              losAceptados(pagos, pagos_aceptados),
              invitaciones,
            )
          : null,
    };
  }

  private async vistaDePropuesta(
    arrendadorId: string,
    arrendadorNombre: string,
    guardada: Prisma.JsonValue,
    pagos: PagoPropioLeido[],
    aceptados: PagoPropioLeido[],
    respuestas: Respuestas,
  ): Promise<PropuestaDeContratoDto> {
    const dto = leerPropuesta(guardada);
    const lugar = await this.lugarDe(dto, arrendadorId);
    const inicio = soloDia(dto.fecha_inicio);
    const cuentasDesde = soloDia(dto.cuentas_desde);
    const hoy = hoyEnBogota();
    const { fin } = this.arriendos.termino(
      dto,
      { hoy, inicio, fin: dto.fecha_fin ? soloDia(dto.fecha_fin) : null },
      plantillaEsperadaParaUnidad(lugar.tipo, lugar.uso_permitido),
    );
    const ids = new Set(aceptados.map((p) => p.id));
    return {
      arrendador_nombre: arrendadorNombre,
      condiciones: {
        lugar: lugar.nombre,
        direccion: lugar.direccion,
        ciudad: lugar.ciudad,
        inquilino_nombre: dto.inquilino_nuevo.nombre,
        inquilino_telefono: dto.inquilino_nuevo.telefono,
        inquilino_cedula: dto.inquilino_nuevo.cedula ?? null,
        inquilino_tipo_documento: queDocumentoEs(
          dto.inquilino_nuevo.cedula,
          dto.inquilino_nuevo.tipo_documento,
        ),
        canon_centavos: dto.canon_centavos,
        dia_pago: dto.dia_pago,
        fecha_inicio: enDia(inicio),
        fecha_fin: enDia(fin),
        acuerdo: dto.acuerdo,
        cuentas_desde: enDia(cuentasDesde),
        saldo_anterior_centavos: dto.saldo_anterior_centavos ?? 0,
        deposito_centavos: dto.deposito_centavos ?? 0,
      },
      pagos_aceptados: aceptados.map((p) => compartido(p, respuestas)),
      pagos_no_aceptados: pagos
        .filter((p) => p.anulado_en === null && !ids.has(p.id))
        .map((p) => compartido(p, respuestas)),
      ...mesesPropuestos(dto, inicio, fin, cuentasDesde, aceptados, hoy),
      huella: huellaDePropuesta(arrendadorId, guardada, aceptados),
    };
  }

  /** El lugar nuevo que escribió, o la unidad que ya tenía. */
  private async lugarDe(
    dto: ReturnType<typeof leerPropuesta>,
    arrendadorId: string,
  ): Promise<{
    nombre: string;
    direccion: string;
    ciudad: string;
    tipo: TipoUnidad;
    uso_permitido: UsoPermitido;
  }> {
    if (dto.lugar_nuevo) {
      const { nombre, direccion, ciudad, tipo } = dto.lugar_nuevo;
      return {
        nombre,
        direccion,
        ciudad,
        tipo,
        uso_permitido: usoDeLugarNuevo(tipo),
      };
    }
    const unidad = await this.prisma.unidad.findFirst({
      where: { id: dto.unidad_id, inmueble: { arrendador_id: arrendadorId } },
      select: {
        nombre: true,
        tipo: true,
        uso_permitido: true,
        inmueble: { select: { direccion: true, ciudad: true } },
      },
    });
    if (!unidad) throw noSePuede('UNIDAD_NO_DISPONIBLE');
    const { inmueble, ...resto } = unidad;
    return { ...resto, ...inmueble };
  }

  /** «Sí, es quien me arrienda» crea el contrato; «No es» cierra la invitación y no crea nada. */
  async responder(
    arriendoId: string,
    invitacionId: string,
    inquilinoId: string,
    { respuesta, huella }: ResponderInvitacionDto,
  ): Promise<InvitacionDetalleDto> {
    const pagosNuevos = await this.enTransaccion(async (tx) => {
      const leida = await tx.invitacionArriendo.findFirst({
        where: {
          id: invitacionId,
          arriendo_id: arriendoId,
          arriendo: { inquilino_id: inquilinoId },
        },
        select: { tomada_por: true, propuesta: true },
      });
      // Si la propuesta cambia después de leerla, su huella ya no coincide y no se crea nada.
      if (leida?.tomada_por && leida.propuesta) {
        await bloquearSuUnidad(
          tx,
          leerPropuesta(leida.propuesta).unidad_id,
          leida.tomada_por,
        );
      }
      await this.laMia(tx, arriendoId, invitacionId, inquilinoId);
      const invitacion = await tx.invitacionArriendo.findUniqueOrThrow({
        where: { id: invitacionId },
        select: {
          estado: true,
          tomada_por: true,
          propuesta: true,
          pagos_aceptados: true,
          arriendo: { select: { lugar: true, pagos: true } },
        },
      });
      const { tomada_por, propuesta } = invitacion;
      if (invitacion.estado !== 'TOMADA' || !tomada_por || !propuesta) {
        throw yaResuelta();
      }
      if (!(await bloquearQuienArrienda(tx, tomada_por))) throw yaResuelta();
      const aceptados = losAceptados(
        invitacion.arriendo.pagos,
        invitacion.pagos_aceptados,
      );
      if (huellaDePropuesta(tomada_por, propuesta, aceptados) !== huella) {
        throw new ConflictException({
          codigo: 'PROPUESTA_CAMBIO',
          mensaje: 'Cambió lo que propusieron. Míralo otra vez y responde.',
        });
      }
      const si = respuesta === 'ES_QUIEN_ME_ARRIENDA';
      if (si) await exigirMiDocumento(tx, inquilinoId, propuesta);
      const ahora = new Date();
      const { count } = await tx.invitacionArriendo.updateMany({
        where: { id: invitacionId, estado: 'TOMADA' },
        data: {
          estado: si ? 'ACEPTADA' : 'NO_ES',
          resuelta_en: ahora,
          propuesta: Prisma.DbNull,
        },
      });
      if (count === 0) throw yaResuelta();
      if (!si) {
        await crearAlerta(tx, {
          arrendador_id: tomada_por,
          tipo: TipoAlerta.INVITACION_ARRIENDO_RESPONDIDA,
          mensaje: `Respondieron que no eres quien les arrienda «${invitacion.arriendo.lugar}». No se creó ningún contrato.`,
        });
        return [];
      }
      const { contratoId, pagos } = await pasarAContrato(
        tx,
        this.arriendos,
        comoExistente(leerPropuesta(propuesta)),
        aceptados,
        { arriendoId, arrendadorId: tomada_por, inquilinoId },
      ).catch((error: unknown) => {
        // Lo que se propuso valía ese día: si la unidad se ocupó o una fecha pasó, lo corrige quien lo propuso.
        if (error instanceof HttpException) {
          const cuerpo = error.getResponse() as { codigo?: string };
          throw noSePuede(cuerpo.codigo);
        }
        throw error;
      });
      await crearAlerta(tx, {
        arrendador_id: tomada_por,
        tipo: TipoAlerta.INVITACION_ARRIENDO_RESPONDIDA,
        contrato_id: contratoId,
        mensaje: `Dijeron que sí eres quien les arrienda «${invitacion.arriendo.lugar}». El arriendo ya quedó en tu cuenta.`,
      });
      return pagos;
    });
    // Como al aprobar un pago: ya quedó firme, y el recibo que falle se crea al pedirlo.
    for (const id of pagosNuevos) {
      await this.recibos.generarSinPropagarErrores(id);
    }
    return this.detalle(arriendoId, invitacionId, inquilinoId);
  }

  // ---- Quien arrienda ----

  /** Lo que se compartió. Leer no toma la invitación ni deja nada escrito. */
  async abrir(
    codigo: string,
    arrendadorId: string,
  ): Promise<InvitacionAbiertaDto> {
    const invitacion = await this.disponible(this.prisma, codigo, arrendadorId);
    const { arriendo } = invitacion;
    const pagos = arriendo.pagos.filter((p) => p.anulado_en === null);
    const nombre = primerNombre(arriendo.inquilino.nombre) ?? 'Quien vive ahí';
    const primerMes = pagos.reduce(
      (min, p) => (p.mes < min ? p.mes : min),
      arriendo.desde,
    );
    return {
      id: invitacion.id,
      inquilino: nombre,
      lugar: arriendo.lugar,
      vence_en: invitacion.vence_en,
      pagos: pagos.map((p) => compartido(p, arriendo.invitaciones)),
      fotos: invitacion.con_fotos ? await this.mios.fotosDe(arriendo.id) : null,
      danos: invitacion.con_danos ? await this.mios.danosDe(arriendo.id) : null,
      para_llenar: {
        lugar_nombre: arriendo.lugar,
        inquilino_nombre: nombre,
        canon_centavos: arriendo.valor_centavos,
        dia_pago: arriendo.dia_pago,
        cuentas_desde: enDia(primerMes),
      },
    };
  }

  /**
   * Dice que es quien arrienda, con las condiciones y los pagos que recibió. No crea nada: espera a quien vive ahí. Se puede
   * corregir tomándola otra vez mientras no respondan.
   */
  async tomar(
    invitacionId: string,
    arrendadorId: string,
    dto: TomarInvitacionDto,
  ): Promise<InvitacionTomadaDto> {
    const { id: leida, arriendo } = await this.disponible(
      this.prisma,
      dto.codigo,
      arrendadorId,
    );
    if (leida !== invitacionId) throw invitacionNoDisponible();

    // Se ensaya completo y se deshace: así lo que quien vive ahí acepte después sí se puede crear.
    await this.enTransaccion(async (tx) => {
      await bloquearSuUnidad(tx, dto.unidad_id, arrendadorId);
      const { aceptados } = await this.paraTomar(
        tx,
        arriendo.id,
        dto,
        arrendadorId,
      );
      await pasarAContrato(tx, this.arriendos, comoExistente(dto), aceptados, {
        arriendoId: arriendo.id,
        arrendadorId,
        inquilinoId: arriendo.inquilino_id,
      });
      throw new Ensayo();
    }).catch((error: unknown) => {
      if (!(error instanceof Ensayo)) throw error;
    });

    return this.enTransaccion(async (tx) => {
      await this.paraTomar(tx, arriendo.id, dto, arrendadorId);
      const { count } = await tx.invitacionArriendo.updateMany({
        where: {
          id: invitacionId,
          OR: [
            { estado: 'ABIERTA' },
            { estado: 'TOMADA', tomada_por: arrendadorId },
          ],
        },
        data: {
          estado: 'TOMADA',
          tomada_por: arrendadorId,
          tomada_en: new Date(),
          propuesta: guardarPropuesta(dto),
          pagos_aceptados: dto.pagos_recibidos,
        },
      });
      if (count === 0) throw invitacionNoDisponible();
      await crearAlerta(tx, {
        inquilino_id: arriendo.inquilino_id,
        tipo: TipoAlerta.INVITACION_ARRIENDO_TOMADA,
        mensaje: `Alguien dice que es quien te arrienda «${arriendo.lugar}». Mira quién es y responde.`,
      });
      return this.unaTomada(tx, invitacionId);
    });
  }

  /** Las que tomó, con lo que respondieron. */
  async tomadas(arrendadorId: string): Promise<InvitacionTomadaDto[]> {
    const invitaciones = await this.prisma.invitacionArriendo.findMany({
      where: { tomada_por: arrendadorId },
      orderBy: [{ tomada_en: 'desc' }, { id: 'asc' }],
      take: 100,
      select: SELECT_TOMADA,
    });
    return invitaciones.map(vistaDeTomada);
  }

  /** Con el arriendo bloqueado: sigue disponible para esta persona y los pagos son de ahí. */
  private async paraTomar(
    tx: Prisma.TransactionClient,
    arriendoId: string,
    { codigo, pagos_recibidos }: TomarInvitacionDto,
    arrendadorId: string,
  ) {
    await bloquearArriendoPropio(tx, arriendoId);
    if (!(await bloquearQuienArrienda(tx, arrendadorId))) {
      throw invitacionNoDisponible();
    }
    const { arriendo } = await this.disponible(tx, codigo, arrendadorId);
    const aceptados = losAceptados(arriendo.pagos, pagos_recibidos);
    if (aceptados.length !== pagos_recibidos.length) {
      throw new BadRequestException({
        codigo: 'PAGO_NO_COMPARTIDO',
        mensaje:
          'Uno de los pagos ya no está en la invitación. Ábrela otra vez.',
      });
    }
    return { aceptados };
  }

  private async unaTomada(
    db: Prisma.TransactionClient,
    id: string,
  ): Promise<InvitacionTomadaDto> {
    return vistaDeTomada(
      await db.invitacionArriendo.findUniqueOrThrow({
        where: { id },
        select: SELECT_TOMADA,
      }),
    );
  }

  /** Abierta o tomada por esta misma persona, sin vencer. Cualquier otra cosa es el mismo 404. */
  private async disponible(
    db: Prisma.TransactionClient,
    codigo: string,
    arrendadorId: string,
  ) {
    const huella = huellaDeCodigo(codigo);
    const invitacion =
      huella &&
      (await db.invitacionArriendo.findFirst({
        where: {
          codigo_hash: huella,
          vence_en: { gt: new Date() },
          arriendo: { estado: 'ACTIVO' },
          OR: [
            { estado: 'ABIERTA' },
            { estado: 'TOMADA', tomada_por: arrendadorId },
          ],
        },
        select: {
          id: true,
          vence_en: true,
          con_fotos: true,
          con_danos: true,
          arriendo: {
            select: {
              id: true,
              inquilino_id: true,
              lugar: true,
              valor_centavos: true,
              dia_pago: true,
              desde: true,
              inquilino: { select: { nombre: true } },
              pagos: { orderBy: ORDEN_DE_PAGOS },
              invitaciones: SELECT_RESPUESTAS,
            },
          },
        },
      }));
    if (!invitacion) throw invitacionNoDisponible();
    return invitacion;
  }

  // ---- Lo común ----

  private async laMia(
    tx: Prisma.TransactionClient,
    arriendoId: string,
    invitacionId: string,
    inquilinoId: string,
  ): Promise<void> {
    await bloquearArriendoPropio(tx, arriendoId);
    const mia = await tx.invitacionArriendo.findFirst({
      where: {
        id: invitacionId,
        arriendo_id: arriendoId,
        arriendo: { inquilino_id: inquilinoId },
      },
      select: { id: true },
    });
    if (!mia) throw noEstaLaInvitacion();
  }

  private enTransaccion<T>(
    hacer: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(hacer, {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      // Un arriendo de años puede traer cientos de pagos.
      timeout: 60_000,
    });
  }
}

const SELECT_TOMADA = {
  id: true,
  estado: true,
  tomada_en: true,
  resuelta_en: true,
  arriendo: { select: { lugar: true, contrato_id: true } },
} satisfies Prisma.InvitacionArriendoSelect;

function vistaDeTomada({
  arriendo,
  tomada_en,
  ...i
}: Prisma.InvitacionArriendoGetPayload<{
  select: typeof SELECT_TOMADA;
}>): InvitacionTomadaDto {
  return {
    ...i,
    tomada_en: tomada_en!,
    lugar: arriendo.lugar,
    contrato_id: i.estado === 'ACEPTADA' ? arriendo.contrato_id : null,
  };
}

const noEstaLaInvitacion = () =>
  new NotFoundException('Esa invitación no existe o no es tuya.');

const noSePuede = (causa?: string) =>
  new ConflictException({
    codigo: 'PROPUESTA_YA_NO_VALE',
    mensaje:
      'Lo que propusieron ya no se puede registrar así. Pídele a quien te arrienda que lo corrija.',
    ...(causa && { detalles: { causa } }),
  });
