import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { CategoriaGasto, type Gasto, Prisma } from '@prisma/client';
import { AlmacenamientoService } from '../almacenamiento/almacenamiento.service';
import { conArchivoSubido } from '../common/con-archivo-subido';
import { firmarTolerante } from '../common/firma-tolerante';
import { borrarFotoPropia } from '../common/foto-perfil';
import { hoyEnBogota } from '../common/hoy-bogota.util';
import {
  calcularHuellaDeCuerpo,
  huellaDeArchivo,
} from '../common/huella-idempotencia.util';
import { soloDia } from '../contrato/reglas-contrato';
import { elArrendador, registrarHecho } from '../hecho/registrar-hecho';
import { IdempotenciaService } from '../idempotencia/idempotencia.service';
import { PrismaService } from '../prisma/prisma.service';
import { diaEnTexto } from './armar-resumen';
import {
  type AnotarGastoDto,
  type CorregirGastoDto,
  type GastoDetalleDto,
  type GastosQueryDto,
  LIMITE_GASTOS_POR_DEFECTO,
  type PaginaGastosDto,
} from './dto/gasto.dto';
import { leerArreglos, resueltosEntre } from './leer-arreglos';
import { diaDelAnio } from './rango-del-anio';
import { prefijoDeGastos } from './ruta-gasto';
import {
  codificarCursor,
  decodificarCursor,
  SELECT_GASTO,
  vistaDeGasto,
} from './vista-gasto';

type Archivo = Express.Multer.File | undefined;
type LugarDelGasto = Pick<Gasto, 'inmueble_id' | 'unidad_id'>;
type DatosDelGasto = LugarDelGasto &
  Pick<Gasto, 'categoria' | 'en_que' | 'valor_centavos' | 'dia'>;

const CAMPOS_EN_HECHO = {
  inmueble_id: 'inmueble',
  unidad_id: 'unidad',
  categoria: 'categoria',
  valor_centavos: 'valor_centavos',
  dia: 'dia',
} as const;

const noEsta = (que: string) =>
  new NotFoundException({
    codigo: 'NO_ENCONTRADO',
    mensaje: `${que} no existe.`,
  });
const noEstaElGasto = () => noEsta('Ese gasto');

/** Lo que gasta quien arrienda (BK4 J2). Solo lo ve su cuenta y nunca cambia lo que alguien debe (R21). */
@Injectable()
export class GastoService {
  private readonly logger = new Logger(GastoService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly almacenamiento: AlmacenamientoService,
    private readonly idempotencia: IdempotenciaService,
  ) {}

  async listar(
    arrendadorId: string,
    { anio, inmueble_id, cursor, limite }: GastosQueryDto,
  ): Promise<PaginaGastosDto> {
    const delAnio = anio ?? hoyEnBogota().getUTCFullYear();
    const desde = cursor === undefined ? null : decodificarCursor(cursor);
    if (inmueble_id) await this.exigirInmueble(inmueble_id, arrendadorId);
    const cuantos = limite ?? LIMITE_GASTOS_POR_DEFECTO;
    const filas = await this.prisma.gasto.findMany({
      where: {
        arrendador_id: arrendadorId,
        inmueble_id,
        dia: {
          gte: diaDelAnio(delAnio, 0, 1),
          lt: diaDelAnio(delAnio + 1, 0, 1),
        },
        ...(desde && {
          OR: [
            { dia: { lt: desde.dia } },
            { dia: desde.dia, id: { lt: desde.id } },
          ],
        }),
      },
      orderBy: [{ dia: 'desc' }, { id: 'desc' }],
      take: cuantos + 1,
      select: SELECT_GASTO,
    });
    const pagina = filas.slice(0, cuantos);
    const ultimo = pagina.at(-1);
    return {
      items: pagina.map(vistaDeGasto),
      siguiente_cursor:
        filas.length > cuantos && ultimo ? codificarCursor(ultimo) : null,
    };
  }

  async ver(id: string, arrendadorId: string): Promise<GastoDetalleDto> {
    const gasto = await this.prisma.gasto.findFirst({
      where: { id, arrendador_id: arrendadorId },
      select: SELECT_GASTO,
    });
    if (!gasto) throw noEstaElGasto();
    return {
      ...vistaDeGasto(gasto),
      archivo_url: await firmarTolerante(
        this.almacenamiento,
        gasto.archivo_ruta,
        this.logger,
        `el archivo del gasto ${id}`,
      ),
    };
  }

  async anotar(
    arrendadorId: string,
    { confirmar_repetido, dia, unidad_id, ...dto }: AnotarGastoDto,
    archivo: Archivo,
    clave?: string,
  ): Promise<{ valor: GastoDetalleDto; repetido: boolean }> {
    const datos: DatosDelGasto = {
      ...dto,
      unidad_id: unidad_id ?? null,
      dia: soloDia(dia),
    };
    const archivo_huella = archivo ? huellaDeArchivo(archivo.buffer) : null;
    const { valor, repetido } = await this.idempotencia.unaVez(
      clave
        ? {
            arrendadorId,
            endpoint: 'POST /gastos',
            clave,
            huella: calcularHuellaDeCuerpo([
              datos.inmueble_id,
              datos.unidad_id,
              datos.categoria,
              datos.en_que,
              datos.valor_centavos,
              datos.dia,
              archivo_huella,
            ]),
          }
        : undefined,
      {
        repetir: (id) => Promise.resolve(id),
        crear: async (alCrear) => {
          // Antes de subir nada; se vuelve a mirar con el lugar bloqueado.
          await this.exigirInmueble(datos.inmueble_id, arrendadorId);
          return this.conArchivo(arrendadorId, archivo, (archivo_ruta) =>
            this.prisma.$transaction(async (tx) => {
              await this.bloquearCuenta(tx, arrendadorId);
              await this.bloquearLugar(tx, arrendadorId, datos);
              if (!confirmar_repetido) {
                await this.exigirQueNoSeRepita(tx, arrendadorId, datos);
              }
              const { id } = await tx.gasto.create({
                data: {
                  ...datos,
                  arrendador_id: arrendadorId,
                  archivo_ruta,
                  archivo_huella,
                },
                select: { id: true },
              });
              await registrarHecho(tx, {
                ...hechoDe(arrendadorId),
                tipo: 'GASTO_ANOTADO',
                antes: null,
                despues: {
                  gasto: id,
                  ...enHecho(datos),
                  con_archivo: archivo_ruta !== null,
                },
              });
              await alCrear(tx, id);
              return id;
            }),
          );
        },
      },
    );
    return { valor: await this.ver(valor, arrendadorId), repetido };
  }

  /** Lo que no llega queda como estaba. El archivo anterior se borra solo cuando la base ya confirmó. */
  async corregir(
    id: string,
    arrendadorId: string,
    { confirmar_repetido, quitar_archivo, ...dto }: CorregirGastoDto,
    archivo: Archivo,
  ): Promise<GastoDetalleDto> {
    if (archivo && quitar_archivo) {
      throw new BadRequestException({
        codigo: 'ARCHIVO_Y_QUITAR',
        mensaje:
          'Manda el archivo nuevo o pide quitar el que tiene, no los dos.',
      });
    }
    const llego = Object.values(dto).some((v) => v !== undefined && v !== null);
    if (!llego && dto.unidad_id !== null && !archivo && !quitar_archivo) {
      throw new BadRequestException({
        codigo: 'SIN_CAMPOS',
        mensaje: 'No enviaste nada para corregir.',
      });
    }
    await this.exigirMio(id, arrendadorId);
    const sobra = await this.conArchivo(arrendadorId, archivo, (ruta) =>
      this.prisma.$transaction(async (tx) => {
        await this.bloquearCuenta(tx, arrendadorId);
        const antes = await this.bloquearGasto(tx, id, arrendadorId);
        const despues = loQueQueda(antes, dto);
        const cambios = (
          Object.keys(despues) as (keyof DatosDelGasto)[]
        ).filter((c) => String(antes[c]) !== String(despues[c]));
        const cambiaArchivo =
          ruta !== null || (quitar_archivo && antes.archivo_ruta !== null);
        if (cambios.length === 0 && !cambiaArchivo) return null;
        if (cambios.some((c) => c === 'inmueble_id' || c === 'unidad_id')) {
          await this.bloquearLugar(tx, arrendadorId, despues);
        }
        // Cambiar solo el texto o el archivo de uno que ya se confirmó no vuelve a preguntar.
        const cambiaLoQueSuma = cambios.some(
          (c) => c !== 'en_que' && c !== 'unidad_id',
        );
        if (cambiaLoQueSuma && !confirmar_repetido) {
          await this.exigirQueNoSeRepita(tx, arrendadorId, despues);
        }
        const { count } = await tx.gasto.updateMany({
          where: { id, arrendador_id: arrendadorId, anulado_en: null },
          data: {
            ...despues,
            ...(cambiaArchivo && {
              archivo_ruta: ruta,
              archivo_huella: archivo ? huellaDeArchivo(archivo.buffer) : null,
            }),
          },
        });
        if (count === 0) throw gastoAnulado();
        const soloLoQueCambio = (datos: DatosDelGasto) => {
          const todo = enHecho(datos);
          return Object.fromEntries(
            cambios
              .filter((c) => c !== 'en_que')
              .map((c) => [CAMPOS_EN_HECHO[c], todo[CAMPOS_EN_HECHO[c]]]),
          );
        };
        await registrarHecho(tx, {
          ...hechoDe(arrendadorId),
          tipo: 'GASTO_CORREGIDO',
          antes: soloLoQueCambio(antes),
          despues: {
            gasto: id,
            ...soloLoQueCambio(despues),
            campos: [
              ...cambios.map((c) => (c === 'en_que' ? c : CAMPOS_EN_HECHO[c])),
              ...(cambiaArchivo ? (['archivo'] as const) : []),
            ],
          },
        });
        return cambiaArchivo ? antes.archivo_ruta : null;
      }),
    );
    await borrarFotoPropia(
      this.almacenamiento,
      sobra,
      prefijoDeGastos(arrendadorId),
      this.logger,
      `el archivo anterior del gasto ${id}`,
    );
    return this.ver(id, arrendadorId);
  }

  /** No se borra: deja de sumar y se sigue viendo, con su archivo. */
  async anular(
    id: string,
    arrendadorId: string,
    motivo: string,
  ): Promise<GastoDetalleDto> {
    await this.exigirMio(id, arrendadorId);
    await this.prisma.$transaction(async (tx) => {
      await this.bloquearCuenta(tx, arrendadorId);
      const { count } = await tx.gasto.updateMany({
        where: { id, arrendador_id: arrendadorId, anulado_en: null },
        data: { anulado_en: new Date(), motivo_anulacion: motivo },
      });
      if (count === 0) throw gastoAnulado();
      const { valor_centavos } = await tx.gasto.findUniqueOrThrow({
        where: { id },
        select: { valor_centavos: true },
      });
      await registrarHecho(tx, {
        ...hechoDe(arrendadorId),
        tipo: 'GASTO_ANULADO',
        antes: null,
        despues: { gasto: id, valor_centavos },
      });
    });
    return this.ver(id, arrendadorId);
  }

  // ---- Lo común ----

  private async exigirMio(id: string, arrendadorId: string): Promise<void> {
    const mio = await this.prisma.gasto.count({
      where: { id, arrendador_id: arrendadorId },
    });
    if (mio === 0) throw noEstaElGasto();
  }

  private async exigirInmueble(
    id: string,
    arrendadorId: string,
  ): Promise<void> {
    const mio = await this.prisma.inmueble.count({
      where: { id, arrendador_id: arrendadorId },
    });
    if (mio === 0) throw noEsta('Ese inmueble');
  }

  private conArchivo<T>(
    arrendadorId: string,
    archivo: Archivo,
    guardar: (ruta: string | null) => Promise<T>,
  ): Promise<T> {
    return conArchivoSubido(
      this.almacenamiento,
      this.logger,
      prefijoDeGastos(arrendadorId).slice(0, -1),
      archivo,
      guardar,
    );
  }

  /** La baja borra los gastos con la cuenta bloqueada: nada se anota ni se cambia después. */
  private async bloquearCuenta(
    tx: Prisma.TransactionClient,
    arrendadorId: string,
  ): Promise<void> {
    const abierta = await tx.$queryRaw<unknown[]>`
      SELECT id FROM "Arrendador"
      WHERE id = ${arrendadorId}::uuid AND baja_en IS NULL FOR KEY SHARE`;
    if (abierta.length === 0) throw noEsta('Esa cuenta');
  }

  /** Mientras se anota, nadie lo elimina; si ya lo eliminaron, es como si nunca hubiera existido. */
  private async bloquearLugar(
    tx: Prisma.TransactionClient,
    arrendadorId: string,
    { inmueble_id, unidad_id }: LugarDelGasto,
  ): Promise<void> {
    const inmueble = await tx.$queryRaw<unknown[]>`
      SELECT id FROM "Inmueble"
      WHERE id = ${inmueble_id}::uuid AND arrendador_id = ${arrendadorId}::uuid
      FOR KEY SHARE`;
    if (inmueble.length === 0) throw noEsta('Ese inmueble');
    if (unidad_id === null) return;
    const unidad = await tx.$queryRaw<unknown[]>`
      SELECT id FROM "Unidad"
      WHERE id = ${unidad_id}::uuid AND inmueble_id = ${inmueble_id}::uuid
      FOR KEY SHARE`;
    if (unidad.length === 0) throw noEsta('Esa unidad, en ese inmueble,');
  }

  private async bloquearGasto(
    tx: Prisma.TransactionClient,
    id: string,
    arrendadorId: string,
  ): Promise<Gasto> {
    await tx.$queryRaw`SELECT id FROM "Gasto" WHERE id = ${id}::uuid FOR UPDATE`;
    const gasto = await tx.gasto.findFirst({
      where: { id, arrendador_id: arrendadorId },
    });
    if (!gasto) throw noEstaElGasto();
    if (gasto.anulado_en) throw gastoAnulado();
    return gasto;
  }

  /** Un arreglo que ya se suma solo no se anota otra vez a mano, salvo que quien arrienda diga que es otro. */
  private async exigirQueNoSeRepita(
    tx: Prisma.TransactionClient,
    arrendadorId: string,
    { categoria, inmueble_id, valor_centavos, dia }: DatosDelGasto,
  ): Promise<void> {
    if (categoria !== CategoriaGasto.ARREGLO) return;
    const [anio, mes] = [dia.getUTCFullYear(), dia.getUTCMonth()];
    const delMes = await leerArreglos(tx, arrendadorId, {
      ...resueltosEntre(diaDelAnio(anio, mes, 1), diaDelAnio(anio, mes + 1, 1)),
      unidad: { inmueble_id },
      costo_centavos: { gt: 0 },
    });
    // Con cualquiera de sus valores: lo que costó, lo que suma o lo que le quedó costando a quien arrienda.
    const igual = delMes.find((a) =>
      [
        a.costo_centavos,
        a.gastado_centavos,
        a.gastado_centavos - a.pagado_por_inquilino_centavos,
      ].includes(valor_centavos),
    );
    if (igual) {
      throw new ConflictException({
        codigo: 'POSIBLE_GASTO_REPETIDO',
        mensaje:
          'Ese valor es el de un arreglo que ya se suma solo en ese mes. Si es otro gasto, confírmalo.',
        detalles: {
          solicitud_id: igual.id,
          dia: diaEnTexto(igual.dia),
          costo_centavos: igual.costo_centavos,
          gastado_centavos: igual.gastado_centavos,
        },
      });
    }
  }
}

const gastoAnulado = () =>
  new ConflictException({
    codigo: 'GASTO_ANULADO',
    mensaje: 'Ese gasto ya está anulado.',
  });

const hechoDe = (arrendadorId: string) => ({
  contrato_id: null,
  arrendador_id: arrendadorId,
  // Una unidad sin gastos se puede eliminar: su id va en `despues`.
  unidad_id: null,
  quien: elArrendador(arrendadorId),
});

const enHecho = (d: DatosDelGasto) => ({
  inmueble: d.inmueble_id,
  unidad: d.unidad_id,
  categoria: d.categoria,
  valor_centavos: d.valor_centavos,
  dia: diaEnTexto(d.dia),
});

/** En un PATCH, null pasa la validación como «no enviado», salvo en la unidad: ahí la quita. */
function loQueQueda(antes: Gasto, dto: CorregirGastoDto): DatosDelGasto {
  const inmueble_id = dto.inmueble_id ?? antes.inmueble_id;
  return {
    inmueble_id,
    unidad_id:
      dto.unidad_id !== undefined
        ? dto.unidad_id
        : inmueble_id === antes.inmueble_id
          ? antes.unidad_id
          : null,
    categoria: dto.categoria ?? antes.categoria,
    en_que: dto.en_que ?? antes.en_que,
    valor_centavos: dto.valor_centavos ?? antes.valor_centavos,
    dia: dto.dia ? soloDia(dto.dia) : antes.dia,
  };
}
