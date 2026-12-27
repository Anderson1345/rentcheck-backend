import { BadRequestException, Injectable } from '@nestjs/common';
import {
  EstadoContrato,
  EstadoVisita,
  Prisma,
  RolSolicitante,
} from '@prisma/client';
import {
  armarAnuncioPublico,
  SELECT_ANUNCIO_PUBLICO,
  tituloArmado,
} from '../anuncio/anuncio-publico';
import { CuerpoDelAnuncio } from '../anuncio/publico/cuerpo-del-anuncio.service';
import { datosEnTexto } from '../anuncio/texto-con-datos';
import { visibilidadDe } from '../anuncio/visibilidad';
import {
  deArrendador,
  deInquilino,
  type QuienMira,
} from '../common/quien-mira';
import { primerNombre } from '../enlace/enlace-html';
import {
  NO_DISPONIBLE,
  YA_SE_ARRENDO,
  yaSeArrendo,
} from '../portal/ya-no-se-ve';
import { PrismaService } from '../prisma/prisma.service';
import {
  loVeQuienPregunto,
  resumenDelUnido,
  SELECT_CONTRATO_QUE_VE,
  SELECT_CONTRATO_UNIDO,
  sigueEnPie,
} from './contrato/contrato-unido';
import { hablaDePagarAntes } from './aviso-no-pagues';
import {
  conversacionNoEsta,
  conversacionPropia,
  deQuien,
  laOtraParte,
} from './conversacion-propia';
import {
  type AnuncioDeQuienBuscaDto,
  type ConversacionDeQuienArriendaDto,
  type ConversacionDeQuienBuscaDto,
  type DetalleDeQuienArriendaDto,
  type DetalleDeQuienBuscaDto,
  type LosMensajes,
  MENSAJE_BORRADO,
  type MensajeDto,
  type PaginaDeQuienArriendaDto,
  type PaginaDeQuienBuscaDto,
  type PresentacionDto,
} from './dto/conversacion.dto';
import type {
  DetalleQueryDto,
  ListaDeQuienArriendaQueryDto,
  ListaDeQuienBuscaQueryDto,
} from './dto/entrada.dto';
import { queToca } from './que-toca';

const { ARRENDADOR, INQUILINO } = RolSolicitante;

const POR_PAGINA = 30;
const MENSAJES_POR_PAGINA = 30;
const MENSAJES_NUEVOS = 100;
/** En cuántos de los últimos mensajes se busca si hablaron de pagar antes. */
const MENSAJES_PARA_EL_AVISO = 500;
const CUENTA_CERRADA = 'Cuenta cerrada';

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export const SELECT_MENSAJE = {
  id: true,
  autor: true,
  texto: true,
  creado_en: true,
} as const satisfies Prisma.MensajeConversacionSelect;
type FilaMensaje = Prisma.MensajeConversacionGetPayload<{
  select: typeof SELECT_MENSAJE;
}>;

const SELECT_VISITA = {
  id: true,
  estado: true,
  horarios: true,
  escogido: true,
  recibe: true,
  cancelada_por: true,
} as const satisfies Prisma.VisitaSelect;
type FilaVisita = Prisma.VisitaGetPayload<{ select: typeof SELECT_VISITA }>;

const SELECT_CONVERSACION = {
  id: true,
  estado: true,
  motivo_cierre: true,
  cerrada_en: true,
  creado_en: true,
  personas: true,
  mascota: true,
  codeudor: true,
  mudanza_desde: true,
  whatsapp_arrendador_en: true,
  whatsapp_inquilino_en: true,
  contrato: { select: SELECT_CONTRATO_UNIDO },
} as const satisfies Prisma.ConversacionSelect;
type FilaConversacion = Prisma.ConversacionGetPayload<{
  select: typeof SELECT_CONVERSACION;
}>;

interface Resumen {
  id: string;
  sin_leer: number;
  visita_id: string | null;
  mensaje_id: string | null;
  autor: RolSolicitante | null;
  texto: string | null;
  mensaje_en: Date | null;
}

const cursorInvalido = () =>
  new BadRequestException({
    codigo: 'CURSOR_INVALIDO',
    mensaje: 'Esta lista ya cambió. Búscala otra vez desde el principio.',
  });

export const aMensaje = (
  { id, autor, texto, creado_en }: FilaMensaje,
  rol: RolSolicitante,
): MensajeDto => ({
  id,
  mio: autor === rol,
  texto: texto ?? MENSAJE_BORRADO,
  borrado: texto === null,
  creado_en,
});

/** De la otra persona, solo el primer nombre, y solo si lo que escribió es un nombre (R16 y R18). */
export function nombreQueSeVe({ nombre }: { nombre: string }): string | null {
  const primero = primerNombre(nombre);
  return primero && datosEnTexto(primero).length === 0 ? primero : null;
}

const nombreVisible = (
  persona: { nombre: string; baja_en: Date | null },
  sinNombre: string,
): string =>
  persona.baja_en === null
    ? (nombreQueSeVe(persona) ?? sinNombre)
    : CUENTA_CERRADA;

const presentacion = ({
  personas,
  mascota,
  codeudor,
  mudanza_desde,
}: FilaConversacion): PresentacionDto => ({
  personas,
  mascota,
  codeudor,
  mudanza_desde: mudanza_desde?.toISOString().slice(0, 10) ?? null,
});

const deLaVisita = (
  { id, estado, horarios, escogido, cancelada_por }: FilaVisita,
  rol: RolSolicitante,
) => ({
  id,
  estado,
  horarios,
  escogido,
  cancelada_por_ti:
    estado === EstadoVisita.CANCELADA ? cancelada_por === rol : null,
});

/** El celular de hoy de la otra persona, solo si lo compartió en esta conversación. */
export const siLoCompartio = (
  compartido: Date | null,
  { telefono }: { telefono: string | null },
): string | null => (compartido === null ? null : telefono?.trim() || null);

const porId = <T extends { id: string }>(filas: T[]) =>
  new Map(filas.map((fila) => [fila.id, fila]));

/**
 * Todo lo que se lee de las conversaciones (BK3 H5), con las mismas consultas para una que para treinta. A quien bloquearon
 * se le ve todo igual que antes: aquí solo se mira el bloqueo propio.
 */
@Injectable()
export class LeerConversacionesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cuerpos: CuerpoDelAnuncio,
  ) {}

  // ---- Quien arrienda ----

  /** Por anuncio, el más nuevo primero, y en cada uno por orden de llegada: nunca por ningún otro dato de la persona (R18). */
  async listaDeQuienArrienda(
    arrendadorId: string,
    { anuncio_id, estado, cursor }: ListaDeQuienArriendaQueryDto,
  ): Promise<PaginaDeQuienArriendaDto> {
    let despues = Prisma.empty;
    if (cursor !== undefined) {
      const ultima = UUID.test(cursor)
        ? await this.prisma.conversacion.findFirst({
            where: { id: cursor, ...deQuien(deArrendador(arrendadorId)) },
            select: {
              id: true,
              creado_en: true,
              anuncio: { select: { id: true, creado_en: true } },
            },
          })
        : null;
      if (!ultima) throw cursorInvalido();
      const { anuncio } = ultima;
      despues = Prisma.sql`
        AND (a.creado_en < ${anuncio.creado_en}
          OR (a.creado_en = ${anuncio.creado_en}
            AND (a.id, c.creado_en, c.id) >
              (${anuncio.id}::uuid, ${ultima.creado_en}::timestamptz, ${ultima.id}::uuid)))`;
    }
    const filas = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT c.id
      FROM "Conversacion" c JOIN "Anuncio" a ON a.id = c.anuncio_id
      WHERE a.arrendador_id = ${arrendadorId}::uuid
        ${anuncio_id ? Prisma.sql`AND a.id = ${anuncio_id}::uuid` : Prisma.empty}
        ${estado ? Prisma.sql`AND c.estado = ${estado}::"EstadoConversacion"` : Prisma.empty}
        ${despues}
      ORDER BY a.creado_en DESC, a.id, c.creado_en, c.id
      LIMIT ${POR_PAGINA + 1}`;
    const pagina = filas.slice(0, POR_PAGINA).map(({ id }) => id);
    return {
      items: await this.deQuienArrienda(pagina, arrendadorId),
      siguiente_cursor:
        filas.length > POR_PAGINA ? (pagina.at(-1) ?? null) : null,
    };
  }

  async unaDeQuienArrienda(
    id: string,
    arrendadorId: string,
  ): Promise<ConversacionDeQuienArriendaDto> {
    await conversacionPropia(this.prisma, id, deArrendador(arrendadorId));
    const [conversacion] = await this.deQuienArrienda([id], arrendadorId);
    if (!conversacion) throw conversacionNoEsta();
    return conversacion;
  }

  async detalleDeQuienArrienda(
    id: string,
    arrendadorId: string,
    query: DetalleQueryDto,
  ): Promise<DetalleDeQuienArriendaDto> {
    const conversacion = await this.unaDeQuienArrienda(id, arrendadorId);
    return { ...conversacion, ...(await this.mensajes(id, ARRENDADOR, query)) };
  }

  /** En el mismo orden de `ids`, que ya son suyas. */
  private async deQuienArrienda(
    ids: string[],
    arrendadorId: string,
  ): Promise<ConversacionDeQuienArriendaDto[]> {
    if (ids.length === 0) return [];
    const ahora = new Date();
    const yo = deArrendador(arrendadorId);
    const [filas, resumenes] = await Promise.all([
      this.prisma.conversacion.findMany({
        where: { id: { in: ids }, ...deQuien(yo) },
        select: {
          ...SELECT_CONVERSACION,
          inquilino: {
            select: { id: true, nombre: true, telefono: true, baja_en: true },
          },
          anuncio: {
            select: {
              id: true,
              codigo: true,
              titulo: true,
              unidad: {
                select: {
                  id: true,
                  nombre: true,
                  tipo: true,
                  numero_habitaciones: true,
                },
              },
            },
          },
        },
      }),
      this.resumir(ids, ARRENDADOR),
    ]);
    const [visitas, bloqueados] = await Promise.all([
      this.visitas(resumenes),
      this.prisma.bloqueo.findMany({
        where: {
          arrendador_id: arrendadorId,
          bloqueado_por: ARRENDADOR,
          inquilino_id: { in: filas.map(({ inquilino }) => inquilino.id) },
        },
        select: { inquilino_id: true },
      }),
    ]);
    const ocupados = await this.horasConVisita(arrendadorId, visitas);
    const conBloqueo = new Set(bloqueados.map((b) => b.inquilino_id));
    const conversaciones = porId(filas);
    return ids.flatMap((id) => {
      const fila = conversaciones.get(id);
      const resumen = resumenes.get(id);
      if (!fila || !resumen) return [];
      const { anuncio, inquilino } = fila;
      const visita = visitas.get(resumen.visita_id ?? '') ?? null;
      return [
        {
          ...this.loComun(fila, resumen, ARRENDADOR, {
            contrato: sigueEnPie(fila.contrato) ? fila.contrato : null,
            visita,
            la_bloqueaste: conBloqueo.has(inquilino.id),
            ahora,
          }),
          compartiste_whatsapp: fila.whatsapp_arrendador_en !== null,
          whatsapp: siLoCompartio(fila.whatsapp_inquilino_en, inquilino),
          anuncio: {
            id: anuncio.id,
            codigo: anuncio.codigo,
            titulo:
              anuncio.titulo ??
              tituloArmado(
                anuncio.unidad.tipo,
                anuncio.unidad.numero_habitaciones,
              ),
            unidad_id: anuncio.unidad.id,
            unidad: anuncio.unidad.nombre,
          },
          quien_busca: {
            nombre: nombreVisible(inquilino, 'Quien busca'),
            ...presentacion(fila),
          },
          visita: visita && {
            ...deLaVisita(visita, ARRENDADOR),
            recibe: visita.recibe,
            con_otra_visita: horariosQueCuentan(visita).filter((horario) =>
              ocupados.some(
                (otra) =>
                  otra.id !== visita.id &&
                  otra.escogido?.getTime() === horario.getTime(),
              ),
            ),
          },
        },
      ];
    });
  }

  /** Las visitas confirmadas que caen en alguno de los horarios de estas. */
  private async horasConVisita(
    arrendadorId: string,
    visitas: Map<string, FilaVisita>,
  ): Promise<{ id: string; escogido: Date | null }[]> {
    const horarios = [...visitas.values()].flatMap(horariosQueCuentan);
    if (horarios.length === 0) return [];
    return this.prisma.visita.findMany({
      where: {
        estado: EstadoVisita.CONFIRMADA,
        escogido: { in: horarios },
        conversacion: { anuncio: { arrendador_id: arrendadorId } },
      },
      select: { id: true, escogido: true },
    });
  }

  // ---- Quien busca ----

  /** La del último mensaje, primero. El cursor es ese mensaje: no se mueve aunque lleguen otros. */
  async listaDeQuienBusca(
    inquilinoId: string,
    { estado, cursor }: ListaDeQuienBuscaQueryDto,
  ): Promise<PaginaDeQuienBuscaDto> {
    const hasta =
      cursor === undefined
        ? null
        : await this.secuenciaDe(cursor, {
            conversacion: { inquilino_id: inquilinoId },
          });
    // Toda conversación nace con un mensaje, y los mensajes no se borran: solo su texto.
    const filas = await this.prisma.$queryRaw<
      { id: string; mensaje_id: string }[]
    >`
      SELECT c.id, ultimo.id AS mensaje_id
      FROM "Conversacion" c
      JOIN LATERAL (
        SELECT m.id, m.secuencia FROM "MensajeConversacion" m
        WHERE m.conversacion_id = c.id
        ORDER BY m.secuencia DESC LIMIT 1
      ) ultimo ON true
      WHERE c.inquilino_id = ${inquilinoId}::uuid
        ${estado ? Prisma.sql`AND c.estado = ${estado}::"EstadoConversacion"` : Prisma.empty}
        ${hasta === null ? Prisma.empty : Prisma.sql`AND ultimo.secuencia < ${hasta}`}
      ORDER BY ultimo.secuencia DESC
      LIMIT ${POR_PAGINA + 1}`;
    const pagina = filas.slice(0, POR_PAGINA);
    return {
      items: await this.deQuienBusca(
        pagina.map(({ id }) => id),
        inquilinoId,
      ),
      siguiente_cursor:
        filas.length > POR_PAGINA ? (pagina.at(-1)?.mensaje_id ?? null) : null,
    };
  }

  async unaDeQuienBusca(
    id: string,
    inquilinoId: string,
  ): Promise<ConversacionDeQuienBuscaDto> {
    await conversacionPropia(this.prisma, id, deInquilino(inquilinoId));
    const [conversacion] = await this.deQuienBusca([id], inquilinoId);
    if (!conversacion) throw conversacionNoEsta();
    return conversacion;
  }

  async detalleDeQuienBusca(
    id: string,
    inquilinoId: string,
    query: DetalleQueryDto,
  ): Promise<DetalleDeQuienBuscaDto> {
    const conversacion = await this.unaDeQuienBusca(id, inquilinoId);
    return { ...conversacion, ...(await this.mensajes(id, INQUILINO, query)) };
  }

  /** En el mismo orden de `ids`, que ya son suyas. */
  private async deQuienBusca(
    ids: string[],
    inquilinoId: string,
  ): Promise<ConversacionDeQuienBuscaDto[]> {
    if (ids.length === 0) return [];
    const ahora = new Date();
    const [filas, resumenes] = await Promise.all([
      this.prisma.conversacion.findMany({
        where: { id: { in: ids }, ...deQuien(deInquilino(inquilinoId)) },
        select: {
          ...SELECT_CONVERSACION,
          contrato: { select: SELECT_CONTRATO_QUE_VE },
          inquilino: { select: { id: true, cedula: true } },
          anuncio: {
            select: {
              ...SELECT_ANUNCIO_PUBLICO,
              motivo_cierre: true,
              arrendador: {
                select: {
                  id: true,
                  nombre: true,
                  telefono: true,
                  baja_en: true,
                },
              },
            },
          },
        },
      }),
      this.resumir(ids, INQUILINO),
    ]);
    const [visitas, bloqueados] = await Promise.all([
      this.visitas(resumenes),
      this.prisma.bloqueo.findMany({
        where: {
          inquilino_id: inquilinoId,
          bloqueado_por: INQUILINO,
          arrendador_id: {
            in: filas.map(({ anuncio }) => anuncio.arrendador.id),
          },
        },
        select: { arrendador_id: true },
      }),
    ]);
    const [lugares, anuncios] = await Promise.all([
      this.lugares(visitas),
      this.anunciosDeQuienBusca(
        filas.map(({ anuncio }) => anuncio),
        ahora,
      ),
    ]);
    const conBloqueo = new Set(bloqueados.map((b) => b.arrendador_id));
    const conversaciones = porId(filas);
    return ids.flatMap((id) => {
      const fila = conversaciones.get(id);
      const resumen = resumenes.get(id);
      if (!fila || !resumen) return [];
      const { arrendador, codigo } = fila.anuncio;
      const visita = visitas.get(resumen.visita_id ?? '') ?? null;
      return [
        {
          ...this.loComun(fila, resumen, INQUILINO, {
            contrato: loVeQuienPregunto(fila.contrato, fila.inquilino)
              ? fila.contrato
              : null,
            visita,
            la_bloqueaste: conBloqueo.has(arrendador.id),
            ahora,
          }),
          compartiste_whatsapp: fila.whatsapp_inquilino_en !== null,
          whatsapp: siLoCompartio(fila.whatsapp_arrendador_en, arrendador),
          anuncio: {
            ...anuncios.get(codigo)!,
            arrienda: nombreVisible(arrendador, 'Quien arrienda'),
          },
          presentacion: presentacion(fila),
          visita: visita && {
            ...deLaVisita(visita, INQUILINO),
            lugar: lugares.get(visita.id) ?? null,
          },
        },
      ];
    });
  }

  /** ÚNICO lugar donde quien busca recibe la dirección (R16): ni se lee si la visita no está confirmada. */
  private async lugares(visitas: Map<string, FilaVisita>) {
    const ids = [...visitas.values()]
      .filter(({ estado }) => estado === EstadoVisita.CONFIRMADA)
      .map(({ id }) => id);
    if (ids.length === 0) return new Map<string, never>();
    const filas = await this.prisma.visita.findMany({
      where: { id: { in: ids }, estado: EstadoVisita.CONFIRMADA },
      select: {
        id: true,
        recibe: true,
        conversacion: {
          select: {
            anuncio: {
              select: {
                unidad: {
                  select: {
                    nombre: true,
                    inmueble: { select: { direccion: true, ciudad: true } },
                  },
                },
              },
            },
          },
        },
      },
    });
    return new Map(
      filas.map(({ id, recibe, conversacion }) => {
        const { nombre, inmueble } = conversacion.anuncio.unidad;
        return [id, { ...inmueble, nombre, recibe }] as const;
      }),
    );
  }

  /** Lo mismo que vería buscando. De uno que ya no se ve, solo lo que sirve para reconocerlo. */
  private async anunciosDeQuienBusca(
    filas: Prisma.AnuncioGetPayload<{
      select: typeof SELECT_ANUNCIO_PUBLICO & { motivo_cierre: true };
    }>[],
    ahora: Date,
  ): Promise<Map<string, Omit<AnuncioDeQuienBuscaDto, 'arrienda'>>> {
    const visibles = filas.filter((fila) => visibilidadDe(fila, ahora).se_ve);
    const cuerpos = new Map(
      (await this.cuerpos.armar(visibles, { ahora, maximoDeFotos: 1 })).map(
        (cuerpo) => [cuerpo.codigo, cuerpo],
      ),
    );
    return new Map(
      filas.map((fila) => {
        const cuerpo = cuerpos.get(fila.codigo);
        const arrendado = yaSeArrendo(fila);
        const { codigo, titulo, tipo, ciudad, localidad, barrio } =
          cuerpo ?? armarAnuncioPublico(fila, () => null, { ahora });
        return [
          codigo,
          {
            codigo,
            estado: cuerpo
              ? 'VISIBLE'
              : arrendado
                ? 'YA_SE_ARRENDO'
                : 'NO_DISPONIBLE',
            aviso: cuerpo ? null : arrendado ? YA_SE_ARRENDO : NO_DISPONIBLE,
            titulo,
            tipo,
            ciudad,
            localidad,
            barrio,
            foto_url: cuerpo?.fotos[0]?.miniatura_url ?? null,
            total_centavos: cuerpo?.al_mes.total_centavos ?? null,
          },
        ] as const;
      }),
    );
  }

  // ---- Los dos ----

  private loComun(
    fila: FilaConversacion,
    { sin_leer, mensaje_id, autor, texto, mensaje_en }: Resumen,
    rol: RolSolicitante,
    {
      contrato,
      visita,
      la_bloqueaste,
      ahora,
    }: {
      contrato: FilaConversacion['contrato'];
      visita: FilaVisita | null;
      la_bloqueaste: boolean;
      ahora: Date;
    },
  ) {
    const { id, estado, motivo_cierre, cerrada_en, creado_en } = fila;
    return {
      id,
      estado,
      motivo_cierre,
      cerrada_en,
      creado_en,
      ultimo_mensaje:
        mensaje_id && autor && mensaje_en
          ? aMensaje(
              { id: mensaje_id, autor, texto, creado_en: mensaje_en },
              rol,
            )
          : null,
      sin_leer,
      toca: queToca(
        rol,
        {
          estado,
          la_bloqueaste,
          ultimo_autor: autor,
          visita,
          contrato_por_aceptar: contrato?.vinculado_en === null,
        },
        ahora,
      ),
      contrato: contrato && resumenDelUnido(contrato),
      la_bloqueaste,
    };
  }

  /** El último mensaje, cuántos sin leer y cuál es la última visita de cada una. */
  private async resumir(
    ids: string[],
    rol: RolSolicitante,
  ): Promise<Map<string, Resumen>> {
    const leida =
      rol === ARRENDADOR
        ? Prisma.sql`c.leida_arrendador_en`
        : Prisma.sql`c.leida_inquilino_en`;
    const filas = await this.prisma.$queryRaw<Resumen[]>`
      SELECT c.id,
             ultimo.id AS mensaje_id, ultimo.autor, ultimo.texto, ultimo.creado_en AS mensaje_en,
             (SELECT count(*)::int FROM "MensajeConversacion" m
              WHERE m.conversacion_id = c.id
                AND m.autor = ${laOtraParte(rol)}::"RolSolicitante"
                AND (${leida} IS NULL OR m.creado_en > ${leida})) AS sin_leer,
             (SELECT v.id FROM "Visita" v
              WHERE v.conversacion_id = c.id
              ORDER BY v.propuesta_en DESC, v.id LIMIT 1) AS visita_id
      FROM "Conversacion" c
      LEFT JOIN LATERAL (
        SELECT m.id, m.autor, m.texto, m.creado_en FROM "MensajeConversacion" m
        WHERE m.conversacion_id = c.id
        ORDER BY m.secuencia DESC LIMIT 1
      ) ultimo ON true
      WHERE c.id = ANY(${ids}::uuid[])`;
    return porId(filas);
  }

  private async visitas(
    resumenes: Map<string, Resumen>,
  ): Promise<Map<string, FilaVisita>> {
    const ids = [...resumenes.values()].flatMap(({ visita_id }) =>
      visita_id ? [visita_id] : [],
    );
    if (ids.length === 0) return new Map();
    return porId(
      await this.prisma.visita.findMany({
        where: { id: { in: ids } },
        select: SELECT_VISITA,
      }),
    );
  }

  /** La posición de un mensaje propio. Dañado, ajeno o inexistente es el mismo 400. */
  private async secuenciaDe(
    mensajeId: string,
    donde: Prisma.MensajeConversacionWhereInput,
  ): Promise<bigint> {
    const mensaje = UUID.test(mensajeId)
      ? await this.prisma.mensajeConversacion.findFirst({
          where: { id: mensajeId, ...donde },
          select: { secuencia: true },
        })
      : null;
    if (!mensaje) throw cursorInvalido();
    return mensaje.secuencia;
  }

  private async mensajes(
    conversacionId: string,
    rol: QuienMira['rol'],
    { cursor, despues_de }: DetalleQueryDto,
  ): Promise<LosMensajes> {
    if (cursor !== undefined && despues_de !== undefined) {
      throw new BadRequestException({
        codigo: 'VALIDACION',
        mensaje: 'Los datos enviados no son válidos.',
        detalles: ['cursor y despues_de no van juntos'],
      });
    }
    const soloNuevos = despues_de !== undefined;
    const desde = despues_de ?? cursor;
    const posicion =
      desde === undefined
        ? undefined
        : await this.secuenciaDe(desde, { conversacion_id: conversacionId });
    const limite = soloNuevos ? MENSAJES_NUEVOS : MENSAJES_POR_PAGINA;
    const [filas, aviso_no_pagues] = await Promise.all([
      this.prisma.mensajeConversacion.findMany({
        where: {
          conversacion_id: conversacionId,
          secuencia: soloNuevos ? { gt: posicion } : { lt: posicion },
        },
        orderBy: { secuencia: soloNuevos ? 'asc' : 'desc' },
        take: limite + 1,
        select: SELECT_MENSAJE,
      }),
      this.hablanDePagarAntes(conversacionId),
    ]);
    const hayMas = filas.length > limite;
    const pagina = filas.slice(0, limite);
    if (!soloNuevos) pagina.reverse();
    return {
      mensajes: pagina.map((fila) => aMensaje(fila, rol)),
      siguiente_cursor: hayMas && !soloNuevos ? pagina[0].id : null,
      hay_mas_nuevos: hayMas && soloNuevos,
      aviso_no_pagues,
    };
  }

  /** En toda la conversación, no solo en la página. Con contrato ya hay que pagar, y no se avisa. */
  private async hablanDePagarAntes(conversacionId: string): Promise<boolean> {
    const mensajes = await this.prisma.mensajeConversacion.findMany({
      where: {
        conversacion_id: conversacionId,
        texto: { not: null },
        conversacion: {
          OR: [
            { contrato_id: null },
            { contrato: { estado: EstadoContrato.CANCELADO } },
          ],
        },
      },
      orderBy: { secuencia: 'desc' },
      take: MENSAJES_PARA_EL_AVISO,
      select: { texto: true },
    });
    return mensajes.some(({ texto }) => hablaDePagarAntes(texto ?? ''));
  }
}

/** Confirmada, solo cuenta el escogido. De una que ya no está en pie, ninguno. */
function horariosQueCuentan({
  estado,
  horarios,
  escogido,
}: FilaVisita): Date[] {
  if (estado === EstadoVisita.PROPUESTA) return horarios;
  return estado === EstadoVisita.CONFIRMADA && escogido ? [escogido] : [];
}
