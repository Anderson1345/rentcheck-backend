import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { type BusquedaGuardada, Prisma } from '@prisma/client';
import type { FiltrosPortal } from '../../anuncio/tipos';
import { PrismaService } from '../../prisma/prisma.service';
import {
  busquedasActivasSql,
  CONDICIONES_DE_GUARDADA,
  sePuedeBuscar,
  TABLAS_DEL_ANUNCIO,
} from '../busqueda-sql';
import { claveDeCiudad, claveDeLugar } from '../lugares';
import type {
  BusquedaGuardadaDto,
  CambiarBusquedaDto,
  DemandaDto,
  FiltrosGuardadosDto,
  GuardarBusquedaDto,
} from './dto';

export const MAXIMO_BUSQUEDAS = 5;
/** Con menos, quien publicó podría adivinar de quién se trata. */
const MINIMO_PARA_DECIR = 3;
const ULTIMOS_AVISADOS = 20;

const SIN_FILTROS: FiltrosGuardadosDto = {
  tipo: null,
  ciudad: null,
  zonas: [],
  maximo_centavos: null,
  mascotas: null,
  amoblado: null,
  parqueadero: null,
  sin_codeudor: null,
  ascensor: null,
  con_historia: null,
  habitaciones_minimas: null,
};
const CAMPOS = Object.keys(SIN_FILTROS) as (keyof FiltrosPortal)[];

const SELECT = {
  id: true,
  ...(Object.fromEntries(CAMPOS.map((campo) => [campo, true])) as Record<
    keyof FiltrosPortal,
    true
  >),
  frecuencia: true,
  activa: true,
  desde: true,
  creado_en: true,
  coincidencias: {
    orderBy: [{ creado_en: 'desc' }, { id: 'asc' }],
    take: ULTIMOS_AVISADOS,
    select: {
      anuncio_id: true,
      creado_en: true,
      anuncio: { select: { codigo: true } },
    },
  },
} as const satisfies Prisma.BusquedaGuardadaSelect;
type Fila = Prisma.BusquedaGuardadaGetPayload<{ select: typeof SELECT }>;

const filtrosDe = (
  fila: Pick<BusquedaGuardada, keyof FiltrosPortal>,
): FiltrosGuardadosDto => ({
  tipo: fila.tipo,
  ciudad: fila.ciudad,
  zonas: fila.zonas,
  // Cabe: lo máximo que se recibe es un billón.
  maximo_centavos:
    fila.maximo_centavos === null ? null : Number(fila.maximo_centavos),
  mascotas: fila.mascotas,
  amoblado: fila.amoblado,
  parqueadero: fila.parqueadero,
  sin_codeudor: fila.sin_codeudor,
  ascensor: fila.ascensor,
  con_historia: fila.con_historia,
  habitaciones_minimas: fila.habitaciones_minimas,
});

/** Lo que no llega queda como estaba y `null` lo quita. Una zona repetida va una sola vez. */
function conCambios(
  antes: FiltrosGuardadosDto,
  cambios: FiltrosPortal,
): FiltrosGuardadosDto {
  const queda = { ...antes };
  for (const campo of CAMPOS) {
    if (cambios[campo] !== undefined) {
      Object.assign(queda, {
        [campo]: cambios[campo] ?? SIN_FILTROS[campo],
      });
    }
  }
  const vistas = new Set<string>();
  queda.zonas = queda.zonas.filter((zona) => {
    const clave = claveDeLugar(zona);
    return !vistas.has(clave) && vistas.add(clave);
  });
  return queda;
}

/** Dos búsquedas con la misma huella piden lo mismo, aunque se escriban distinto. */
const huella = (filtros: FiltrosGuardadosDto): string =>
  JSON.stringify({
    ...filtros,
    ciudad: filtros.ciudad && claveDeCiudad(filtros.ciudad),
    zonas: filtros.zonas.map(claveDeLugar).sort(),
  });
const NADA = huella(SIN_FILTROS);

function exigirQueSirva(filtros: FiltrosGuardadosDto): void {
  if (huella(filtros) === NADA) {
    throw new BadRequestException({
      codigo: 'BUSQUEDA_SIN_FILTROS',
      mensaje: 'Escoge al menos una cosa de lo que buscas.',
    });
  }
  const lugares = [filtros.ciudad ?? '', ...filtros.zonas].filter(
    (lugar) => lugar !== '',
  );
  if (!lugares.every(sePuedeBuscar)) {
    throw new BadRequestException({
      codigo: 'LUGAR_CON_DATOS',
      mensaje:
        'Escribe solo el nombre de la ciudad, la localidad o el barrio, sin direcciones ni celulares.',
    });
  }
}

const paraGuardar = (filtros: FiltrosGuardadosDto) => ({
  ...filtros,
  maximo_centavos:
    filtros.maximo_centavos === null ? null : BigInt(filtros.maximo_centavos),
});

const noEsta = () => new NotFoundException('Búsqueda no encontrada');

/** «Avísame»: las búsquedas que alguien guarda (BK3 H6). */
@Injectable()
export class BusquedasService {
  constructor(private readonly prisma: PrismaService) {}

  /** En el orden en que se guardaron. */
  async listar(inquilinoId: string): Promise<BusquedaGuardadaDto[]> {
    const filas = await this.prisma.busquedaGuardada.findMany({
      where: { inquilino_id: inquilinoId },
      orderBy: [{ creado_en: 'asc' }, { id: 'asc' }],
      select: SELECT,
    });
    return filas.map((fila) => this.cuerpo(fila));
  }

  /** Guardar otra vez lo mismo no gasta un cupo: es la misma, encendida y con la frecuencia que se pida ahora. */
  guardar(
    inquilinoId: string,
    { frecuencia, ...pedidos }: GuardarBusquedaDto,
  ): Promise<BusquedaGuardadaDto> {
    const filtros = conCambios(SIN_FILTROS, pedidos);
    exigirQueSirva(filtros);
    return this.deAUna(inquilinoId, async (tx) => {
      const suyas = await tx.busquedaGuardada.findMany({
        where: { inquilino_id: inquilinoId },
        select: SELECT,
      });
      const igual = suyas.find((b) => huella(filtrosDe(b)) === huella(filtros));
      if (igual) {
        return this.aplicar(tx, igual, { frecuencia, activa: true });
      }
      if (suyas.length >= MAXIMO_BUSQUEDAS) {
        throw new ConflictException({
          codigo: 'MAXIMO_DE_BUSQUEDAS',
          mensaje: `Puedes guardar hasta ${MAXIMO_BUSQUEDAS} búsquedas. Borra o cambia una para guardar esta.`,
          detalles: { maximo: MAXIMO_BUSQUEDAS },
        });
      }
      const ahora = new Date();
      const nueva = await tx.busquedaGuardada.create({
        data: {
          inquilino_id: inquilinoId,
          ...paraGuardar(filtros),
          frecuencia,
          desde: ahora,
          creado_en: ahora,
        },
        select: SELECT,
      });
      return this.cuerpo(nueva);
    });
  }

  cambiar(
    inquilinoId: string,
    id: string,
    cambios: CambiarBusquedaDto,
  ): Promise<BusquedaGuardadaDto> {
    if (Object.values(cambios).every((valor) => valor === undefined)) {
      throw new BadRequestException({
        codigo: 'SIN_CAMPOS',
        mensaje: 'No enviaste ningún dato para cambiar.',
      });
    }
    return this.deAUna(inquilinoId, async (tx) => {
      const antes = await tx.busquedaGuardada.findFirst({
        where: { id, inquilino_id: inquilinoId },
        select: SELECT,
      });
      if (!antes) throw noEsta();
      return this.aplicar(tx, antes, cambios);
    });
  }

  async borrar(inquilinoId: string, id: string): Promise<void> {
    const { count } = await this.prisma.busquedaGuardada.deleteMany({
      where: { id, inquilino_id: inquilinoId },
    });
    if (count === 0) throw noEsta();
  }

  /**
   * Cuántas personas distintas tienen encendida una búsqueda a la que este anuncio le sirve. Cuentan TODOS los filtros, con
   * la misma regla con que se avisa: el número son personas a las que de verdad les saldría. No mira si el anuncio se ve
   * ahora: pausado también sirve saberlo.
   */
  async demanda(anuncioId: string, arrendadorId: string): Promise<DemandaDto> {
    const suyo = await this.prisma.anuncio.count({
      where: { id: anuncioId, arrendador_id: arrendadorId },
    });
    if (suyo === 0) throw new NotFoundException('Anuncio no encontrado');
    const [{ personas }] = await this.prisma.$queryRaw<{ personas: number }[]>`
      WITH b AS MATERIALIZED (${busquedasActivasSql(Prisma.sql`true`)})
      SELECT count(DISTINCT b.inquilino_id)::int AS personas
      FROM ${TABLAS_DEL_ANUNCIO}
      JOIN b ON ${CONDICIONES_DE_GUARDADA}
      WHERE a.id = ${anuncioId}::uuid`;
    return personas < MINIMO_PARA_DECIR
      ? {
          sin_datos: true,
          personas: null,
          texto: 'Todavía no hay datos de cuántas personas buscan algo así.',
        }
      : {
          sin_datos: false,
          personas,
          texto: `${personas} personas buscan algo así.`,
        };
  }

  /**
   * De a una petición por persona, con su fila bloqueada: así el máximo es de verdad y un aviso que esté saliendo no se
   * cruza con el cambio. Si cierra la cuenta a la vez, no queda nada suelto.
   */
  private deAUna<T>(
    inquilinoId: string,
    hacer: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      const [cuenta] = await tx.$queryRaw<{ baja_en: Date | null }[]>`
        SELECT baja_en FROM "Inquilino" WHERE id = ${inquilinoId}::uuid FOR NO KEY UPDATE`;
      if (!cuenta || cuenta.baja_en !== null) throw noEsta();
      return hacer(tx);
    });
  }

  /** Cambiar lo que se busca, o volver a encenderla, empieza de nuevo: no avisa lo que ya estaba. */
  private async aplicar(
    tx: Prisma.TransactionClient,
    antes: Fila,
    { frecuencia, activa, ...pedidos }: CambiarBusquedaDto,
  ): Promise<BusquedaGuardadaDto> {
    const filtros = conCambios(filtrosDe(antes), pedidos);
    exigirQueSirva(filtros);
    const empieza =
      huella(filtros) !== huella(filtrosDe(antes)) ||
      (activa === true && !antes.activa);
    return this.cuerpo(
      await tx.busquedaGuardada.update({
        where: { id: antes.id },
        data: {
          ...paraGuardar(filtros),
          frecuencia,
          activa,
          ...(empieza ? { desde: new Date() } : {}),
        },
        select: SELECT,
      }),
    );
  }

  private cuerpo(fila: Fila): BusquedaGuardadaDto {
    const { id, frecuencia, activa, desde, creado_en, coincidencias } = fila;
    return {
      id,
      filtros: filtrosDe(fila),
      frecuencia,
      activa,
      desde,
      creado_en,
      avisados: coincidencias.map(({ anuncio_id, anuncio, ...c }) => ({
        anuncio_id,
        codigo: anuncio.codigo,
        avisado_en: c.creado_en,
      })),
    };
  }
}
