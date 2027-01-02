import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  EstadoAnuncio,
  EstadoContrato,
  EstadoConversacion,
  EstadoReporteAnuncio,
  MotivoCierreAnuncio,
  Prisma,
  RolSolicitante,
  TipoPlantillaContrato,
} from '@prisma/client';
import { randomInt } from 'crypto';
import { AlmacenamientoService } from '../almacenamiento/almacenamiento.service';
import { firmarTolerante } from '../common/firma-tolerante';
import { hoyEnBogota } from '../common/hoy-bogota.util';
import { calcularHuellaDeCuerpo } from '../common/huella-idempotencia.util';
import { ALFABETO_CODIGO } from '../common/utils/codigo-acceso';
import { bloquearUnidad } from '../contrato/reglas-contrato';
import {
  type ClienteDeTransaccion,
  elArrendador,
  type NuevoHecho,
  registrarHecho,
} from '../hecho/registrar-hecho';
import {
  type AlCrear,
  IdempotenciaService,
} from '../idempotencia/idempotencia.service';
import type { UnidadDe } from '../inmueble/ficha/ficha.service';
import { unidadesConHistoria } from '../portal/busqueda-sql';
import { PrismaService } from '../prisma/prisma.service';
import {
  armarAnuncioPublico,
  type DatosDelAnuncio,
  esVivienda,
  type OpcionesDelCuerpo,
  rutasDelAnuncio,
  SELECT_ANUNCIO_PUBLICO,
} from './anuncio-publico';
import { bloquearAnuncio } from './bloquear-anuncio';
import { cerrarAnuncio } from './cerrar-anuncio';
import type {
  AnuncioDeUnidadDto,
  AnuncioPropioDto,
  FaltaParaPublicar,
  FotoQueNoSaleDto,
} from './dto/anuncio-propio.dto';
import type { AnuncioPublicoDto } from './dto/anuncio-publico.dto';
import type { TextosDelAnuncioDto } from './dto/publicar-anuncio.dto';
import { limpiarFotosDeLaFicha } from './limpiar-fotos';
import { NovedadesDeAnuncio } from './novedades-anuncio';
import { datosEnTexto } from './texto-con-datos';
import {
  faltanDelLugar,
  fotosQueSalen,
  libreDesde,
  type Lugar,
  razonDeFoto,
  SELECT_LUGAR,
  venceEn,
  visibilidadDe,
} from './visibilidad';

const LARGO_DEL_CODIGO = 8;
const INTENTOS_DE_CODIGO = 5;
const MAXIMO_LISTADOS = 200;
/** Ley 820 de 2003, art. 28: la matrícula se pide a quien pasa de cinco contratos de vivienda. */
const CONTRATOS_SIN_MATRICULA = 5;

const AVISO_MATRICULA =
  'Con este arriendo pasas de cinco viviendas arrendadas. Desde ahí la ley (Ley 820 de 2003, art. 28) pide una matrícula de arrendador. Consúltalo en la alcaldía de tu municipio y escribe el número en tu perfil. RentCheck no lo comprueba.';

const SELECT_FOTO_PROPIA = {
  ...SELECT_LUGAR.fotos_ficha,
  select: { ...SELECT_LUGAR.fotos_ficha.select, espacio: true },
} as const;
const SELECT_UNIDAD_PROPIA = {
  ...SELECT_LUGAR,
  nombre: true,
  fotos_ficha: SELECT_FOTO_PROPIA,
} as const satisfies Prisma.UnidadSelect;
type UnidadPropia = Prisma.UnidadGetPayload<{
  select: typeof SELECT_UNIDAD_PROPIA;
}>;

const SELECT_PROPIO = {
  ...SELECT_ANUNCIO_PUBLICO,
  id: true,
  creado_en: true,
  cerrado_en: true,
  motivo_cierre: true,
  recordado_en: true,
  explicacion: true,
  explicado_en: true,
  arrendador: { select: { nombre: true, matricula_arrendador: true } },
  unidad: { select: SELECT_UNIDAD_PROPIA },
} as const satisfies Prisma.AnuncioSelect;
type FilaPropia = Prisma.AnuncioGetPayload<{ select: typeof SELECT_PROPIO }>;

interface Conteo {
  preguntaron: number;
  esperan_respuesta: number;
}
type Hechos = Extract<
  NuevoHecho,
  {
    tipo: `ANUNCIO_${'PUBLICADO' | 'CAMBIADO' | 'PAUSADO' | 'ACTIVADO' | 'CONFIRMADO'}`;
  }
>;

const noEsta = (que: 'Unidad' | 'Anuncio') =>
  new NotFoundException(`${que} no encontrad${que === 'Unidad' ? 'a' : 'o'}`);

/** Publicar una unidad y manejar su anuncio (BK3 H2). El anuncio no guarda copia de la ficha: todo se lee cada vez (R15). */
@Injectable()
export class AnuncioService {
  private readonly logger = new Logger(AnuncioService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly almacenamiento: AlmacenamientoService,
    private readonly idempotencia: IdempotenciaService,
    private readonly novedades: NovedadesDeAnuncio,
  ) {}

  async deUnidad(donde: UnidadDe): Promise<AnuncioDeUnidadDto> {
    const { unidad, matricula, anuncio } = await this.leerUnidad(
      this.prisma,
      donde,
    );
    const faltan = await this.faltanParaPublicar(
      this.prisma,
      donde.arrendadorId,
      unidad,
      matricula,
      // Lo que todavía trae la ubicación se limpia al publicar: no falta.
      { conUbicacion: anuncio === null },
    );
    return {
      anuncio: anuncio && (await this.propio(anuncio.id)),
      faltan,
      ...libreDesde(unidad, hoyEnBogota()),
      aviso_matricula: faltan.includes('matricula_arrendador')
        ? AVISO_MATRICULA
        : null,
      fotos_que_no_salen: this.fotosQueNoSalen(unidad),
    };
  }

  /** El mismo cuerpo que ve quien busca, con lo que haya hoy en la ficha, esté publicado o no. */
  async vistaPrevia(donde: UnidadDe): Promise<AnuncioPublicoDto> {
    const { unidad, nombre, anuncio } = await this.leerUnidad(
      this.prisma,
      donde,
    );
    return this.publico(
      {
        codigo: anuncio?.codigo ?? '',
        titulo: anuncio?.titulo ?? null,
        descripcion: anuncio?.descripcion ?? null,
        arrendador: { nombre },
        unidad,
        creado_en: anuncio?.creado_en ?? null,
      },
      {
        ahora: new Date(),
        conUbicacion: anuncio === null,
        conHistoria: await unidadesConHistoria(this.prisma, [unidad.id]),
      },
    );
  }

  publicar(
    donde: UnidadDe,
    textos: TextosDelAnuncioDto,
    clave?: string,
  ): Promise<{ valor: AnuncioPropioDto; repetido: boolean }> {
    this.exigirSinDatos(textos);
    return this.idempotencia.unaVez(
      clave
        ? {
            arrendadorId: donde.arrendadorId,
            endpoint: 'POST /inmuebles/:id/unidades/:id/anuncio',
            clave,
            huella: calcularHuellaDeCuerpo({
              unidad: donde.unidadId,
              titulo: textos.titulo ?? null,
              descripcion: textos.descripcion ?? null,
            }),
          }
        : undefined,
      {
        repetir: (id) => this.propio(id),
        crear: (alCrear) => this.publicarNuevo(donde, textos, alCrear),
      },
    );
  }

  private async publicarNuevo(
    donde: UnidadDe,
    textos: TextosDelAnuncioDto,
    alCrear: AlCrear,
  ): Promise<AnuncioPropioDto> {
    // Antes de descargar ninguna foto: que se pueda. Las que faltan por limpiar todavía no cuentan en contra.
    await this.exigirQueSePuedaPublicar(this.prisma, donde, {
      conUbicacion: true,
    });
    await this.limpiarFotos(donde);
    const id = await this.prisma.$transaction(async (tx) => {
      await this.exigirCuentaAbierta(tx, donde.arrendadorId);
      // El mismo bloqueo que toma crear un contrato: con la unidad quieta se vuelve a mirar todo.
      await bloquearUnidad(tx, donde.unidadId);
      await this.exigirQueSePuedaPublicar(tx, donde);
      const nuevo = await this.crearConCodigo(tx, donde, textos);
      await alCrear(tx, nuevo);
      await this.anotar(tx, donde.arrendadorId, {
        tipo: 'ANUNCIO_PUBLICADO',
        antes: null,
        despues: { anuncio: nuevo, unidad: donde.unidadId },
      });
      return nuevo;
    });
    await this.novedades.hubo(id);
    return this.propio(id);
  }

  async listar(arrendadorId: string): Promise<AnuncioPropioDto[]> {
    const filas = await this.prisma.anuncio.findMany({
      where: { arrendador_id: arrendadorId },
      orderBy: [
        { cerrado_en: { sort: 'desc', nulls: 'first' } },
        { creado_en: 'desc' },
      ],
      take: MAXIMO_LISTADOS,
      select: SELECT_PROPIO,
    });
    const conteos = await this.contarPreguntas(filas.map(({ id }) => id));
    return Promise.all(
      filas.map((fila) => this.aPropio(fila, conteos.get(fila.id))),
    );
  }

  async cambiarTextos(
    id: string,
    arrendadorId: string,
    dto: TextosDelAnuncioDto,
  ): Promise<AnuncioPropioDto> {
    const pedidos = (['titulo', 'descripcion'] as const).filter(
      (campo) => dto[campo] !== undefined,
    );
    if (pedidos.length === 0) {
      throw new BadRequestException({
        codigo: 'SIN_CAMPOS',
        mensaje: 'No enviaste ningún dato para cambiar.',
      });
    }
    this.exigirSinDatos(dto);
    return this.enElAnuncio(id, arrendadorId, async (tx, anuncio) => {
      const campos = pedidos.filter((campo) => dto[campo] !== anuncio[campo]);
      if (campos.length === 0) return;
      await tx.anuncio.updateMany({
        where: { id, cerrado_en: null },
        data: { titulo: dto.titulo, descripcion: dto.descripcion },
      });
      await this.anotar(tx, arrendadorId, {
        tipo: 'ANUNCIO_CAMBIADO',
        antes: null,
        despues: { anuncio: id, campos },
      });
    });
  }

  /** Pausar uno que ya está pausado no hace nada: un doble toque no es un error. */
  pausar(id: string, arrendadorId: string): Promise<AnuncioPropioDto> {
    return this.enElAnuncio(id, arrendadorId, async (tx) => {
      const { count } = await tx.anuncio.updateMany({
        where: { id, estado: EstadoAnuncio.PUBLICADO },
        data: { estado: EstadoAnuncio.PAUSADO },
      });
      if (count === 0) return;
      await this.anotar(tx, arrendadorId, {
        tipo: 'ANUNCIO_PAUSADO',
        antes: null,
        despues: { anuncio: id },
      });
    });
  }

  /** Con las mismas condiciones de publicar. Activarlo también dice que sigue libre. */
  async activar(id: string, arrendadorId: string): Promise<AnuncioPropioDto> {
    const donde = await this.dondeEsta(id, arrendadorId);
    await this.limpiarFotos(donde);
    let activado = false;
    const propio = await this.enElAnuncio(
      id,
      arrendadorId,
      async (tx, anuncio) => {
        if (anuncio.estado !== EstadoAnuncio.PAUSADO) return;
        await this.exigirLugarListo(
          tx,
          arrendadorId,
          anuncio.unidad,
          anuncio.arrendador.matricula_arrendador,
        );
        const ahora = new Date();
        const { count } = await tx.anuncio.updateMany({
          where: { id, estado: EstadoAnuncio.PAUSADO },
          data: {
            estado: EstadoAnuncio.PUBLICADO,
            confirmado_en: ahora,
            recordado_en: null,
            novedad_en: ahora,
          },
        });
        if (count === 0) return;
        await this.anotar(tx, arrendadorId, {
          tipo: 'ANUNCIO_ACTIVADO',
          antes: null,
          despues: { anuncio: id },
        });
        activado = true;
      },
    );
    if (activado) await this.novedades.hubo(id);
    return propio;
  }

  /** Empieza otra vez los 15 días. Decirlo dos veces el mismo día cuenta una. */
  sigueLibre(id: string, arrendadorId: string): Promise<AnuncioPropioDto> {
    return this.enElAnuncio(id, arrendadorId, async (tx, anuncio) => {
      if (anuncio.estado === EstadoAnuncio.PAUSADO) {
        throw new ConflictException({
          codigo: 'ANUNCIO_PAUSADO',
          mensaje:
            'El anuncio está pausado. Actívalo para que se vuelva a ver.',
        });
      }
      const hoy = hoyEnBogota();
      this.exigirLibre(anuncio.unidad, hoy);
      if (hoyEnBogota(anuncio.confirmado_en).getTime() === hoy.getTime()) {
        return;
      }
      const { count } = await tx.anuncio.updateMany({
        where: { id, estado: EstadoAnuncio.PUBLICADO },
        data: { confirmado_en: new Date(), recordado_en: null },
      });
      if (count === 0) return;
      await this.anotar(tx, arrendadorId, {
        tipo: 'ANUNCIO_CONFIRMADO',
        antes: null,
        despues: { anuncio: id },
      });
    });
  }

  /** No se puede deshacer: para volver a verlo se publica otro. Quitar uno ya cerrado no hace nada. */
  async quitar(id: string, arrendadorId: string): Promise<AnuncioPropioDto> {
    const { unidadId } = await this.dondeEsta(id, arrendadorId);
    await this.prisma.$transaction(async (tx) => {
      await bloquearUnidad(tx, unidadId);
      await cerrarAnuncio(tx, id, {
        motivo: MotivoCierreAnuncio.LO_QUITO,
        quien: elArrendador(arrendadorId),
      });
    });
    return this.propio(id);
  }

  // ---- Reglas ----

  private async exigirQueSePuedaPublicar(
    db: Prisma.TransactionClient,
    donde: UnidadDe,
    opciones?: { conUbicacion: boolean },
  ): Promise<void> {
    const { unidad, matricula, anuncio } = await this.leerUnidad(db, donde);
    if (anuncio) {
      throw new ConflictException({
        codigo: 'ANUNCIO_YA_PUBLICADO',
        mensaje: 'Esta unidad ya tiene un anuncio.',
        detalles: { anuncio_id: anuncio.id },
      });
    }
    // Quitarlo y publicarlo de nuevo no puede servir para saltarse una revisión.
    const enRevision = await db.anuncio.count({
      where: {
        unidad_id: donde.unidadId,
        oculto_en: { not: null },
        reportes: { some: { estado: EstadoReporteAnuncio.POR_REVISAR } },
      },
    });
    if (enRevision > 0) {
      throw new ConflictException({
        codigo: 'ANUNCIO_EN_REVISION',
        mensaje:
          'Todavía estamos revisando el anuncio anterior de esta unidad. Puedes publicar otra vez cuando terminemos.',
      });
    }
    await this.exigirLugarListo(
      db,
      donde.arrendadorId,
      unidad,
      matricula,
      opciones,
    );
  }

  /** Libre y con todo lo que hace falta. Se llama también con la unidad bloqueada. */
  private async exigirLugarListo(
    db: Prisma.TransactionClient,
    arrendadorId: string,
    unidad: UnidadPropia,
    matricula: string | null,
    opciones?: { conUbicacion: boolean },
  ): Promise<void> {
    this.exigirLibre(unidad, hoyEnBogota());
    const faltan = await this.faltanParaPublicar(
      db,
      arrendadorId,
      unidad,
      matricula,
      opciones,
    );
    if (faltan.length === 0) return;
    throw new ConflictException({
      codigo: 'ANUNCIO_INCOMPLETO',
      mensaje: 'Falta algo para publicar el anuncio.',
      detalles: {
        faltan,
        aviso_matricula: faltan.includes('matricula_arrendador')
          ? AVISO_MATRICULA
          : null,
        fotos_que_no_salen: this.fotosQueNoSalen(unidad),
      },
    });
  }

  private exigirLibre(unidad: Lugar, hoy: Date): void {
    if (!libreDesde(unidad, hoy).ocupada) return;
    throw new ConflictException({
      codigo: 'UNIDAD_OCUPADA',
      mensaje:
        'Esta unidad tiene un contrato en curso o por empezar. Se puede publicar cuando ya se sepa la fecha de salida.',
    });
  }

  private exigirSinDatos(textos: TextosDelAnuncioDto): void {
    const campos = (['titulo', 'descripcion'] as const)
      .map((campo) => ({ campo, trae: datosEnTexto(textos[campo] ?? '') }))
      .filter(({ trae }) => trae.length > 0);
    if (campos.length === 0) return;
    throw new BadRequestException({
      codigo: 'TEXTO_CON_DATOS',
      mensaje:
        'Quita del texto el celular, el correo, la página web o la dirección. Quien busca te escribe por la app, y la dirección se la das al confirmar una visita.',
      detalles: { campos },
    });
  }

  private async faltanParaPublicar(
    db: Prisma.TransactionClient,
    arrendadorId: string,
    unidad: UnidadPropia,
    matricula: string | null,
    { conUbicacion } = { conUbicacion: false },
  ): Promise<FaltaParaPublicar[]> {
    const faltan: FaltaParaPublicar[] = faltanDelLugar(unidad);
    if (unidad.fotos_ficha.length === 0) {
      faltan.push('fotos');
    } else if (fotosQueSalen(unidad, { conUbicacion }).length === 0) {
      faltan.push('foto_para_mostrar');
    }
    if (matricula === null && esVivienda(unidad)) {
      // Las demás viviendas arrendadas; esta es la que se suma.
      const otras = await db.unidad.count({
        where: {
          id: { not: unidad.id },
          contratos: {
            some: {
              arrendador_id: arrendadorId,
              tipo_plantilla: TipoPlantillaContrato.VIVIENDA_URBANA_LEY_820,
              estado: {
                in: [EstadoContrato.ACTIVO, EstadoContrato.PROGRAMADO],
              },
            },
          },
        },
      });
      if (otras + 1 > CONTRATOS_SIN_MATRICULA) {
        faltan.push('matricula_arrendador');
      }
    }
    return faltan;
  }

  private fotosQueNoSalen({
    fotos_ficha,
    contratos,
  }: UnidadPropia): FotoQueNoSaleDto[] {
    return fotos_ficha.flatMap((foto) => {
      const razon = razonDeFoto(foto, contratos);
      return razon ? [{ id: foto.id, espacio: foto.espacio, razon }] : [];
    });
  }

  // ---- Base ----

  private async leerUnidad(
    db: Prisma.TransactionClient,
    { inmuebleId, unidadId, arrendadorId }: UnidadDe,
  ) {
    const fila = await db.unidad.findFirst({
      where: {
        id: unidadId,
        inmueble_id: inmuebleId,
        inmueble: { arrendador_id: arrendadorId },
      },
      select: {
        ...SELECT_UNIDAD_PROPIA,
        anuncios: {
          where: { cerrado_en: null },
          select: {
            id: true,
            codigo: true,
            titulo: true,
            descripcion: true,
            creado_en: true,
          },
        },
      },
    });
    if (!fila) throw noEsta('Unidad');
    const { nombre, matricula_arrendador } =
      await db.arrendador.findUniqueOrThrow({
        where: { id: arrendadorId },
        select: { nombre: true, matricula_arrendador: true },
      });
    const { anuncios, ...unidad } = fila;
    return {
      unidad,
      nombre,
      matricula: matricula_arrendador,
      anuncio: anuncios[0] ?? null,
    };
  }

  /** Cerrar la cuenta bloquea esta fila: el que llega segundo espera y ve cómo quedó. */
  private async exigirCuentaAbierta(
    tx: Prisma.TransactionClient,
    arrendadorId: string,
  ): Promise<void> {
    const [cuenta] = await tx.$queryRaw<{ baja_en: Date | null }[]>`
      SELECT baja_en FROM "Arrendador" WHERE id = ${arrendadorId}::uuid FOR KEY SHARE`;
    if (!cuenta || cuenta.baja_en !== null) throw noEsta('Unidad');
  }

  /** `skipDuplicates`: un código repetido no puede dañar la transacción. Uno ya abierto se miró con la unidad bloqueada. */
  private async crearConCodigo(
    tx: Prisma.TransactionClient,
    { unidadId, arrendadorId }: UnidadDe,
    { titulo, descripcion }: TextosDelAnuncioDto,
  ): Promise<string> {
    const ahora = new Date();
    for (let intento = 0; intento < INTENTOS_DE_CODIGO; intento += 1) {
      const [nuevo] = await tx.anuncio.createManyAndReturn({
        data: [
          {
            unidad_id: unidadId,
            arrendador_id: arrendadorId,
            codigo: Array.from(
              { length: LARGO_DEL_CODIGO },
              () => ALFABETO_CODIGO[randomInt(ALFABETO_CODIGO.length)],
            ).join(''),
            titulo,
            descripcion,
            confirmado_en: ahora,
            novedad_en: ahora,
            creado_en: ahora,
          },
        ],
        skipDuplicates: true,
        select: { id: true },
      });
      if (nuevo) return nuevo.id;
    }
    throw new InternalServerErrorException(
      'No fue posible generar un código único para el anuncio.',
    );
  }

  private async dondeEsta(id: string, arrendadorId: string): Promise<UnidadDe> {
    const anuncio = await this.prisma.anuncio.findFirst({
      where: { id, arrendador_id: arrendadorId },
      select: { unidad: { select: { id: true, inmueble_id: true } } },
    });
    if (!anuncio) throw noEsta('Anuncio');
    return {
      unidadId: anuncio.unidad.id,
      inmuebleId: anuncio.unidad.inmueble_id,
      arrendadorId,
    };
  }

  /** Un cambio en un anuncio sin cerrar, con su unidad y su fila bloqueadas. Devuelve cómo quedó. */
  private async enElAnuncio(
    id: string,
    arrendadorId: string,
    cambiar: (tx: ClienteDeTransaccion, anuncio: FilaPropia) => Promise<void>,
  ): Promise<AnuncioPropioDto> {
    const { unidadId } = await this.dondeEsta(id, arrendadorId);
    await this.prisma.$transaction(async (tx) => {
      await bloquearUnidad(tx, unidadId);
      await bloquearAnuncio(tx, id);
      const anuncio = await tx.anuncio.findUnique({
        where: { id },
        select: SELECT_PROPIO,
      });
      if (!anuncio) throw noEsta('Anuncio');
      if (anuncio.cerrado_en !== null) {
        throw new ConflictException({
          codigo: 'ANUNCIO_CERRADO',
          mensaje:
            'Este anuncio ya se cerró. Puedes publicar la unidad otra vez.',
        });
      }
      await cambiar(tx, anuncio);
    });
    return this.propio(id);
  }

  private limpiarFotos(donde: UnidadDe): Promise<void> {
    return limpiarFotosDeLaFicha(
      {
        prisma: this.prisma,
        almacenamiento: this.almacenamiento,
        logger: this.logger,
      },
      donde,
    );
  }

  private anotar(
    tx: ClienteDeTransaccion,
    arrendadorId: string,
    hecho: Pick<Hechos, 'tipo' | 'antes' | 'despues'>,
  ): Promise<void> {
    return registrarHecho(tx, {
      ...hecho,
      contrato_id: null,
      arrendador_id: arrendadorId,
      unidad_id: null,
      quien: elArrendador(arrendadorId),
    } as NuevoHecho);
  }

  // ---- Respuestas ----

  private async propio(id: string): Promise<AnuncioPropioDto> {
    const fila = await this.prisma.anuncio.findUnique({
      where: { id },
      select: SELECT_PROPIO,
    });
    if (!fila) throw noEsta('Anuncio');
    return this.aPropio(fila, (await this.contarPreguntas([id])).get(id));
  }

  private async aPropio(
    fila: FilaPropia,
    conteo: Conteo = { preguntaron: 0, esperan_respuesta: 0 },
  ): Promise<AnuncioPropioDto> {
    const ahora = new Date();
    const visibilidad = visibilidadDe(fila, ahora);
    const { fotos, titulo, al_mes, libre_desde } = await this.publico(fila, {
      ahora,
      maximoDeFotos: 1,
    });
    return {
      id: fila.id,
      codigo: fila.codigo,
      inmueble_id: fila.unidad.inmueble_id,
      unidad_id: fila.unidad.id,
      unidad_nombre: fila.unidad.nombre,
      ...visibilidad,
      titulo,
      titulo_escrito: fila.titulo,
      descripcion: fila.descripcion,
      foto: fotos[0] ?? null,
      fotos_que_no_salen: this.fotosQueNoSalen(fila.unidad),
      al_mes,
      libre_desde,
      publicado_en: fila.creado_en,
      confirmado_en: fila.confirmado_en,
      vence_en:
        fila.estado === EstadoAnuncio.PUBLICADO
          ? venceEn(fila.confirmado_en)
          : null,
      cerrado_en: fila.cerrado_en,
      motivo_cierre: fila.motivo_cierre,
      revision:
        fila.oculto_en && visibilidad.situacion === 'EN_REVISION'
          ? {
              desde: fila.oculto_en,
              explicacion: fila.explicacion,
              puede_explicar: fila.explicado_en === null,
            }
          : null,
      ...conteo,
    };
  }

  private async publico(
    fila: DatosDelAnuncio,
    opciones: OpcionesDelCuerpo,
  ): Promise<AnuncioPublicoDto> {
    const urls = new Map(
      await Promise.all(
        rutasDelAnuncio(fila, opciones).map(
          async (ruta) =>
            [
              ruta,
              await firmarTolerante(
                this.almacenamiento,
                ruta,
                this.logger,
                `una foto del anuncio de la unidad ${fila.unidad.id}`,
              ),
            ] as const,
        ),
      ),
    );
    return armarAnuncioPublico(
      fila,
      (ruta) => urls.get(ruta) ?? null,
      opciones,
    );
  }

  /** Cuántas personas preguntaron por cada anuncio y cuántas escribieron de últimas. Una sola consulta. */
  private async contarPreguntas(ids: string[]): Promise<Map<string, Conteo>> {
    if (ids.length === 0) return new Map();
    const filas = await this.prisma.$queryRaw<
      ({ anuncio_id: string } & Conteo)[]
    >`
      SELECT c.anuncio_id,
             count(*)::int AS preguntaron,
             (count(*) FILTER (
               WHERE c.estado = ${EstadoConversacion.ABIERTA}::"EstadoConversacion"
                 AND ultimo.autor = ${RolSolicitante.INQUILINO}::"RolSolicitante"
             ))::int AS esperan_respuesta
      FROM "Conversacion" c
      LEFT JOIN LATERAL (
        SELECT m.autor FROM "MensajeConversacion" m
        WHERE m.conversacion_id = c.id
        ORDER BY m.secuencia DESC LIMIT 1
      ) ultimo ON true
      WHERE c.anuncio_id = ANY(${ids}::uuid[])
      GROUP BY c.anuncio_id`;
    return new Map(
      filas.map(({ anuncio_id, ...conteo }) => [anuncio_id, conteo]),
    );
  }
}
