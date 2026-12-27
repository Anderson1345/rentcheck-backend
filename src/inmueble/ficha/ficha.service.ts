import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { AdministracionUnidad, Prisma } from '@prisma/client';
import { AlmacenamientoService } from '../../almacenamiento/almacenamiento.service';
import { anotarSiBajoDePrecio } from '../../anuncio/bajo-de-precio';
import { NovedadesDeAnuncio } from '../../anuncio/novedades-anuncio';
import {
  conAlguienViviendo,
  type ContratoDelLugar,
  CONTRATOS_DEL_LUGAR,
} from '../../anuncio/visibilidad';
import { conArchivoSubido } from '../../common/con-archivo-subido';
import {
  borrarFotoPropia,
  firmarFotoOpcional,
  reemplazarFoto,
} from '../../common/foto-perfil';
import {
  calcularHuellaDeCuerpo,
  huellaDeArchivo,
} from '../../common/huella-idempotencia.util';
import { bloquearUnidad } from '../../contrato/reglas-contrato';
import {
  type ClienteDeTransaccion,
  elArrendador,
  type NuevoHecho,
  registrarHecho,
} from '../../hecho/registrar-hecho';
import {
  type AlCrear,
  IdempotenciaService,
} from '../../idempotencia/idempotencia.service';
import { bloquearQuienArrienda } from '../../mi-arriendo/bloquear-arriendo-propio';
import { PrismaService } from '../../prisma/prisma.service';
import {
  ActualizarFichaDto,
  ActualizarFotoFichaDto,
  FichaUnidadDto,
  FotoFichaDto,
  SubirFotoFichaDto,
} from './dto/ficha.dto';
import {
  CAMPOS_FICHA,
  type DatosFicha,
  datosDeFicha,
  faltanDeFicha,
  MAX_FOTOS_FICHA,
  prefijoFotoFicha,
  SELECT_DATOS_FICHA,
} from './ficha.util';
import { quitarUbicacion } from './quitar-ubicacion';

/** De quién es la unidad y por dónde se llegó a ella. */
export interface UnidadDe {
  inmuebleId: string;
  unidadId: string;
  arrendadorId: string;
}

const SELECT_FOTO = {
  id: true,
  espacio: true,
  ruta: true,
  miniatura_ruta: true,
  orden: true,
  visible: true,
  tomada_en: true,
  mostrar_habitada_en: true,
} as const satisfies Prisma.FotoUnidadSelect;
type FilaFoto = Prisma.FotoUnidadGetPayload<{ select: typeof SELECT_FOTO }>;

const EN_LA_FICHA = {
  where: { retirada_en: null },
  orderBy: [{ orden: 'asc' }, { creado_en: 'asc' }],
  select: SELECT_FOTO,
} as const satisfies Prisma.Unidad$fotos_fichaArgs;

const SELECT_FICHA = {
  id: true,
  nombre: true,
  tipo: true,
  uso_permitido: true,
  ...SELECT_DATOS_FICHA,
  fotos_ficha: EN_LA_FICHA,
  contratos: CONTRATOS_DEL_LUGAR,
} as const satisfies Prisma.UnidadSelect;

/** Lo que se mira con la unidad bloqueada: la ficha y lo demás que suma en el total al mes. */
const SELECT_BLOQUEADA = {
  ...SELECT_DATOS_FICHA,
  tipo: true,
  canon_base_centavos: true,
} as const satisfies Prisma.UnidadSelect;

const noEsta = (que: 'Unidad' | 'Foto') =>
  new NotFoundException(`${que} no encontrada`);

/** La ficha única de una unidad (BK1 F6): se llena una vez y de ahí salen la entrega y el contrato. */
@Injectable()
export class FichaService {
  private readonly logger = new Logger(FichaService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly almacenamiento: AlmacenamientoService,
    private readonly idempotencia: IdempotenciaService,
    private readonly novedades: NovedadesDeAnuncio,
  ) {}

  async ver(donde: UnidadDe): Promise<FichaUnidadDto> {
    const unidad = await this.prisma.unidad.findFirst({
      where: this.propia(donde),
      select: SELECT_FICHA,
    });
    if (!unidad) throw noEsta('Unidad');
    const datos = datosDeFicha(unidad);
    return {
      unidad_id: unidad.id,
      nombre: unidad.nombre,
      tipo: unidad.tipo,
      uso_permitido: unidad.uso_permitido,
      datos,
      fotos: await Promise.all(
        unidad.fotos_ficha.map((foto) =>
          this.conUrl(foto, donde, unidad.contratos),
        ),
      ),
      faltan: faltanDeFicha(datos, unidad, unidad.fotos_ficha.length),
    };
  }

  async actualizar(
    donde: UnidadDe,
    dto: ActualizarFichaDto,
  ): Promise<FichaUnidadDto> {
    const pedidos = CAMPOS_FICHA.filter((campo) => dto[campo] !== undefined);
    if (pedidos.length === 0) throw this.sinCampos();
    if (
      dto.disponible_desde &&
      new Date(dto.disponible_desde).toISOString().slice(0, 10) !==
        dto.disponible_desde
    ) {
      throw new BadRequestException({
        codigo: 'VALIDACION',
        mensaje: 'Los datos enviados no son válidos.',
        detalles: ['disponible_desde no es un día que exista'],
      });
    }

    const conNovedad = await this.enLaUnidad(donde, async (tx, unidad) => {
      const antes = datosDeFicha(unidad);
      const despues = {
        ...antes,
        ...Object.fromEntries(pedidos.map((campo) => [campo, dto[campo]])),
      } as DatosFicha;
      if (despues.administracion === AdministracionUnidad.NO_HAY) {
        if (dto.administracion_centavos) {
          throw new BadRequestException({
            codigo: 'ADMINISTRACION_SIN_VALOR',
            mensaje: 'Si no hay administración, no lleva valor.',
          });
        }
        despues.administracion_centavos = null;
      }
      const cambian = CAMPOS_FICHA.filter(
        (campo) => antes[campo] !== despues[campo],
      );
      if (cambian.length === 0) return null;

      const { disponible_desde, ...resto } = this.solo(despues, cambian);
      await tx.unidad.update({
        where: { id: donde.unidadId },
        data: {
          ...resto,
          ...(disponible_desde === undefined
            ? {}
            : {
                disponible_desde: disponible_desde
                  ? new Date(disponible_desde)
                  : null,
              }),
        },
        select: { id: true },
      });
      await this.anotar(tx, donde, {
        tipo: 'FICHA_CAMBIADA',
        antes: this.solo(antes, cambian),
        despues: { unidad: donde.unidadId, ...this.solo(despues, cambian) },
      });
      return anotarSiBajoDePrecio(tx, donde.unidadId, unidad, {
        tipo: unidad.tipo,
        canon_base_centavos: unidad.canon_base_centavos,
        ...despues,
      });
    });
    if (conNovedad) await this.novedades.hubo(conNovedad);
    return this.ver(donde);
  }

  subirFoto(
    donde: UnidadDe,
    dto: SubirFotoFichaDto,
    foto: Express.Multer.File,
    miniatura?: Express.Multer.File,
    clave?: string,
  ): Promise<{ valor: FotoFichaDto; repetido: boolean }> {
    return this.idempotencia.unaVez(
      clave
        ? {
            arrendadorId: donde.arrendadorId,
            endpoint: 'POST /inmuebles/:id/unidades/:id/fotos',
            clave,
            huella: calcularHuellaDeCuerpo({
              unidad: donde.unidadId,
              espacio: dto.espacio,
              visible: dto.visible,
              tomada_en: dto.tomada_en,
              foto: huellaDeArchivo(foto.buffer),
              // Sin miniatura no va: la huella de una app que no la manda es la de siempre.
              miniatura: miniatura && huellaDeArchivo(miniatura.buffer),
            }),
          }
        : undefined,
      {
        repetir: async (id) => {
          const ya = await this.prisma.fotoUnidad.findUnique({
            where: { id },
            select: SELECT_FOTO,
          });
          if (!ya) throw noEsta('Foto');
          return this.conUrlSuelta(ya, donde);
        },
        crear: (alCrear) =>
          this.subirFotoNueva(donde, dto, foto, miniatura, alCrear),
      },
    );
  }

  private async subirFotoNueva(
    donde: UnidadDe,
    dto: SubirFotoFichaDto,
    foto: Express.Multer.File,
    miniatura: Express.Multer.File | undefined,
    alCrear: AlCrear,
  ): Promise<FotoFichaDto> {
    const ahora = new Date();
    if (dto.tomada_en && dto.tomada_en > ahora) {
      throw new BadRequestException({
        codigo: 'FECHA_FUTURA',
        mensaje: 'La foto no puede ser de una fecha que no ha llegado.',
      });
    }
    // Antes de subir nada: que la unidad sea suya y le quepa otra foto.
    const unidad = await this.prisma.unidad.findFirst({
      where: this.propia(donde),
      select: { _count: { select: { fotos_ficha: this.vivas() } } },
    });
    if (!unidad) throw noEsta('Unidad');
    this.exigirCupo(unidad._count.fotos_ficha);

    // Sin los datos de ubicación desde que llega. Si no se puede, la foto queda en la ficha pero no sale en un anuncio.
    const limpia = quitarUbicacion(foto.buffer);
    const pequena = miniatura && quitarUbicacion(miniatura.buffer);
    const prefijo = prefijoFotoFicha(donde.inmuebleId, donde.unidadId);
    const creada = await conArchivoSubido(
      this.almacenamiento,
      this.logger,
      prefijo.slice(0, -1),
      pequena ? { buffer: pequena, mimetype: miniatura.mimetype } : undefined,
      (miniatura_ruta) =>
        reemplazarFoto({
          almacenamiento: this.almacenamiento,
          logger: this.logger,
          foto: { ...foto, buffer: limpia ?? foto.buffer },
          prefijo,
          nombre: 'foto',
          rutaAnterior: null,
          guardar: (ruta) =>
            this.enLaUnidad(donde, async (tx) => {
              const { _count, _max } = await tx.fotoUnidad.aggregate({
                where: { unidad_id: donde.unidadId, retirada_en: null },
                _count: true,
                _max: { orden: true },
              });
              this.exigirCupo(_count);
              const nueva = await tx.fotoUnidad.create({
                data: {
                  unidad_id: donde.unidadId,
                  espacio: dto.espacio,
                  ruta,
                  miniatura_ruta,
                  sin_ubicacion_en: limpia ? ahora : null,
                  orden: (_max.orden ?? 0) + 1,
                  visible: dto.visible ?? true,
                  tomada_en: dto.tomada_en ?? ahora,
                  creado_en: ahora,
                },
                select: SELECT_FOTO,
              });
              await alCrear(tx, nueva.id);
              await this.anotar(tx, donde, {
                tipo: 'FOTO_FICHA_AGREGADA',
                antes: null,
                despues: { unidad: donde.unidadId },
              });
              return nueva;
            }),
        }),
    );
    if (!creada) throw noEsta('Unidad');
    return this.conUrlSuelta(creada, donde);
  }

  async actualizarFoto(
    donde: UnidadDe,
    fotoId: string,
    dto: ActualizarFotoFichaDto,
  ): Promise<FotoFichaDto> {
    if (Object.values(dto).every((valor) => valor === undefined)) {
      throw this.sinCampos();
    }
    const foto = await this.enLaUnidad(donde, async (tx) => {
      const antes = await tx.fotoUnidad.findFirst({
        where: this.viva(donde, fotoId),
        select: SELECT_FOTO,
      });
      if (!antes) throw noEsta('Foto');
      const ya = {
        espacio: antes.espacio,
        visible: antes.visible,
        mostrar_habitada: antes.mostrar_habitada_en !== null,
      };
      const campos = (Object.keys(ya) as (keyof typeof ya)[]).filter(
        (campo) => dto[campo] !== undefined && dto[campo] !== ya[campo],
      );
      if (campos.length === 0) return antes;
      const cambiaMostrar = campos.includes('mostrar_habitada');
      if (
        cambiaMostrar &&
        dto.mostrar_habitada &&
        !conAlguienViviendo(
          antes.tomada_en,
          await this.contratosDe(donde.unidadId, tx),
        )
      ) {
        // Decirlo antes de tiempo dejaría salir sola una foto que después resulte ser de esas.
        throw new ConflictException({
          codigo: 'FOTO_SIN_NADIE_VIVIENDO',
          mensaje: 'Esta foto ya puede salir: no hace falta decir nada más.',
        });
      }
      await this.anotar(tx, donde, {
        tipo: 'FOTO_FICHA_CAMBIADA',
        antes: null,
        despues: { unidad: donde.unidadId, campos },
      });
      return tx.fotoUnidad.update({
        where: { id: fotoId },
        data: {
          espacio: dto.espacio,
          visible: dto.visible,
          mostrar_habitada_en: !cambiaMostrar
            ? undefined
            : dto.mostrar_habitada
              ? new Date()
              : null,
        },
        select: SELECT_FOTO,
      });
    });
    return this.conUrlSuelta(foto, donde);
  }

  async ordenar(donde: UnidadDe, ids: string[]): Promise<FichaUnidadDto> {
    await this.enLaUnidad(donde, async (tx) => {
      const hoy = await tx.fotoUnidad.findMany({
        where: { unidad_id: donde.unidadId, retirada_en: null },
        orderBy: [{ orden: 'asc' }, { creado_en: 'asc' }],
        select: { id: true },
      });
      const pedidas = new Set(ids);
      if (hoy.length !== ids.length || hoy.some(({ id }) => !pedidas.has(id))) {
        throw new ConflictException({
          codigo: 'FOTOS_DESACTUALIZADAS',
          mensaje:
            'Las fotos de la ficha cambiaron. Vuelve a abrirla y ordénalas otra vez.',
        });
      }
      if (hoy.every(({ id }, i) => id === ids[i])) return;
      for (const [i, id] of ids.entries()) {
        await tx.fotoUnidad.update({
          where: { id },
          data: { orden: i + 1 },
          select: { id: true },
        });
      }
      await this.anotar(tx, donde, {
        tipo: 'FOTO_FICHA_CAMBIADA',
        antes: null,
        despues: { unidad: donde.unidadId, campos: ['orden'] },
      });
    });
    return this.ver(donde);
  }

  /** La fila queda retirada (una entrega puede venir de ella); el archivo de la ficha se borra. */
  async retirarFoto(donde: UnidadDe, fotoId: string): Promise<FichaUnidadDto> {
    const { ruta, miniatura_ruta } = await this.enLaUnidad(
      donde,
      async (tx) => {
        const [retirada] = await tx.fotoUnidad.updateManyAndReturn({
          where: this.viva(donde, fotoId),
          data: { retirada_en: new Date() },
          select: { ruta: true, miniatura_ruta: true },
        });
        if (!retirada) throw noEsta('Foto');
        await this.anotar(tx, donde, {
          tipo: 'FOTO_FICHA_RETIRADA',
          antes: null,
          despues: { unidad: donde.unidadId },
        });
        return retirada;
      },
    );
    for (const archivo of [ruta, miniatura_ruta]) {
      await borrarFotoPropia(
        this.almacenamiento,
        archivo,
        prefijoFotoFicha(donde.inmuebleId, donde.unidadId),
        this.logger,
        `una foto de la ficha de la unidad ${donde.unidadId}`,
      );
    }
    return this.ver(donde);
  }

  private propia({ inmuebleId, unidadId, arrendadorId }: UnidadDe) {
    return {
      id: unidadId,
      inmueble_id: inmuebleId,
      inmueble: { arrendador_id: arrendadorId },
    };
  }

  private vivas() {
    return { where: { retirada_en: null } };
  }

  private viva({ unidadId }: UnidadDe, id: string) {
    return { id, unidad_id: unidadId, retirada_en: null };
  }

  /**
   * Transacción con la unidad bloqueada (el mismo bloqueo que toma crear un contrato) y comprobada como propia. Si la cuenta
   * se cerró mientras llegaba, no queda nada: la baja ya borró sus fotos.
   */
  private enLaUnidad<R>(
    donde: UnidadDe,
    hacer: (
      tx: ClienteDeTransaccion,
      unidad: Prisma.UnidadGetPayload<{ select: typeof SELECT_BLOQUEADA }>,
    ) => Promise<R>,
  ): Promise<R> {
    return this.prisma.$transaction(async (tx) => {
      await bloquearUnidad(tx, donde.unidadId);
      const unidad = await tx.unidad.findFirst({
        where: this.propia(donde),
        select: SELECT_BLOQUEADA,
      });
      if (!unidad || !(await bloquearQuienArrienda(tx, donde.arrendadorId))) {
        throw noEsta('Unidad');
      }
      return hacer(tx, unidad);
    });
  }

  private anotar(
    tx: ClienteDeTransaccion,
    { arrendadorId }: UnidadDe,
    hecho: Pick<
      Extract<
        NuevoHecho,
        {
          tipo:
            | 'FICHA_CAMBIADA'
            | 'FOTO_FICHA_AGREGADA'
            | 'FOTO_FICHA_CAMBIADA'
            | 'FOTO_FICHA_RETIRADA';
        }
      >,
      'tipo' | 'antes' | 'despues'
    >,
  ) {
    return registrarHecho(tx, {
      ...hecho,
      contrato_id: null,
      arrendador_id: arrendadorId,
      unidad_id: null,
      quien: elArrendador(arrendadorId),
    } as NuevoHecho);
  }

  private solo(datos: DatosFicha, campos: (keyof DatosFicha)[]) {
    return Object.fromEntries(
      campos.map((campo) => [campo, datos[campo]]),
    ) as Partial<DatosFicha>;
  }

  private exigirCupo(cantidad: number) {
    if (cantidad >= MAX_FOTOS_FICHA) {
      throw new ConflictException({
        codigo: 'LIMITE_DE_FOTOS',
        mensaje: `La ficha ya tiene ${MAX_FOTOS_FICHA} fotos. Quita una para agregar otra.`,
      });
    }
  }

  private sinCampos() {
    return new BadRequestException({
      codigo: 'SIN_CAMPOS',
      mensaje: 'No enviaste ningún dato para cambiar.',
    });
  }

  private contratosDe(
    unidadId: string,
    db: Pick<Prisma.TransactionClient, 'contrato'> = this.prisma,
  ): Promise<ContratoDelLugar[]> {
    return db.contrato.findMany({
      where: { ...CONTRATOS_DEL_LUGAR.where, unidad_id: unidadId },
      select: CONTRATOS_DEL_LUGAR.select,
    });
  }

  private async conUrlSuelta(foto: FilaFoto, donde: UnidadDe) {
    return this.conUrl(foto, donde, await this.contratosDe(donde.unidadId));
  }

  private async conUrl(
    { ruta, miniatura_ruta, mostrar_habitada_en, ...foto }: FilaFoto,
    { inmuebleId, unidadId }: UnidadDe,
    contratos: readonly ContratoDelLugar[],
  ): Promise<FotoFichaDto> {
    const [foto_url, miniatura_url] = await Promise.all(
      [ruta, miniatura_ruta].map((archivo) =>
        firmarFotoOpcional(
          this.almacenamiento,
          archivo,
          prefijoFotoFicha(inmuebleId, unidadId),
          this.logger,
        ),
      ),
    );
    return {
      ...foto,
      foto_url,
      miniatura_url,
      con_alguien_viviendo: conAlguienViviendo(foto.tomada_en, contratos),
      mostrar_habitada: mostrar_habitada_en !== null,
    };
  }
}
