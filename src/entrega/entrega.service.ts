import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  EstadoActaEntrega,
  EstadoContrato,
  Momento,
  Prisma,
  RolSolicitante,
  TipoAlerta,
} from '@prisma/client';
import {
  alertarAlArrendadorDelContrato,
  alertarAlInquilinoDelContrato,
} from '../alerta/crear-alerta';
import { AlmacenamientoService } from '../almacenamiento/almacenamiento.service';
import { conArchivoSubido } from '../common/con-archivo-subido';
import { firmarTolerante } from '../common/firma-tolerante';
import {
  calcularHuellaDeCuerpo,
  huellaDeArchivo,
} from '../common/huella-idempotencia.util';
import {
  deArrendador,
  deInquilino,
  exigirContratoDe,
  type QuienMira,
} from '../common/quien-mira';
import { bloquearContrato } from '../contrato/reglas-contrato';
import {
  elArrendador,
  elInquilino,
  registrarHecho,
} from '../hecho/registrar-hecho';
import { IdempotenciaService } from '../idempotencia/idempotencia.service';
import { PrismaService } from '../prisma/prisma.service';
import { pdfDelActa } from './acta-entrega-pdf';
import type {
  ActaEntregaDto,
  ActasEntregaDto,
  AgregarFotoEntregaDto,
  CompararEntregaDto,
  FotoEntregaDto,
  GuardarActaDto,
  NotaNuevaDto,
  ResumenActaDto,
  ZonaComparadaDto,
} from './dto/entrega.dto';
import {
  comentarioDe,
  type FotoLeida,
  fotosPorEnviar,
  idsDeLasUltimas,
  SELECT_ACTA,
  SELECT_FOTO,
  SELECT_RESUMEN,
} from './vista-entrega';

export const MAXIMO_FOTOS_INQUILINO = 40;

const CAMPOS_DEL_ACTA = [
  'juegos_de_llaves',
  'lectura_agua',
  'lectura_luz',
  'lectura_gas',
  'observacion',
] as const;

/** Cuándo se puede armar cada una. La devolución, también antes del último día. */
const ESTADOS_PARA: Record<Momento, EstadoContrato[]> = {
  ENTREGA: [EstadoContrato.PROGRAMADO, EstadoContrato.ACTIVO],
  DEVOLUCION: [
    EstadoContrato.ACTIVO,
    EstadoContrato.VENCIDO,
    EstadoContrato.TERMINADO_ANTICIPADAMENTE,
  ],
};

/**
 * La entrega y la devolución del lugar, aceptadas por los dos (BK2 G4). Quien arrienda arma y envía; lo enviado no
 * cambia nunca: una foto o un dato nuevo va en otra versión. Solo quien vive ahí acepta, desde su cuenta y solo la
 * última. No responder no es aceptar. RentCheck no dice qué está bien ni quién responde por un daño.
 */
@Injectable()
export class EntregaService {
  private readonly logger = new Logger(EntregaService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly almacenamiento: AlmacenamientoService,
    private readonly idempotencia: IdempotenciaService,
  ) {}

  async listar(contratoId: string, quien: QuienMira): Promise<ActasEntregaDto> {
    await exigirContratoDe(this.prisma, contratoId, quien);
    return { actas: await this.resumenes(contratoId, quien) };
  }

  async leer(
    contratoId: string,
    actaId: string,
    quien: QuienMira,
  ): Promise<ActaEntregaDto> {
    await exigirContratoDe(this.prisma, contratoId, quien);
    const { es_la_ultima, ...acta } = await this.leerActa(
      contratoId,
      actaId,
      quien,
    );
    const firmar = (foto: FotoLeida) => this.firmar(foto, acta.id);
    const { fotos, fotos_inquilino, notas, huella, ...resto } = acta;
    return {
      ...resto,
      es_la_ultima,
      fotos: await Promise.all(
        fotos.map(async (foto) => {
          const firmada = await firmar(foto);
          return {
            ...firmada,
            comentario: comentarioDe(acta.estado, firmada.notas),
          };
        }),
      ),
      fotos_del_inquilino: await Promise.all(fotos_inquilino.map(firmar)),
      notas_generales: notas,
      huella,
    };
  }

  /** Cambia la versión EN_ARMADO; si no hay, empieza otra con lo que decía la última. */
  async guardar(
    contratoId: string,
    arrendadorId: string,
    momento: Momento,
    dto: GuardarActaDto,
  ): Promise<ActaEntregaDto> {
    const quien = deArrendador(arrendadorId);
    await exigirContratoDe(this.prisma, contratoId, quien);
    const id = await this.conContrato(contratoId, async (tx) => {
      const acta = await this.enArmado(tx, contratoId, momento);
      const datos = Object.fromEntries(
        CAMPOS_DEL_ACTA.map((campo) => [campo, dto[campo]]),
      );
      await tx.actaEntrega.update({
        where: { id: acta.id },
        data: datos,
        select: { id: true },
      });
      return acta.id;
    });
    return this.leer(contratoId, id, quien);
  }

  /** Congela la versión con las fotos que haya. */
  async enviar(
    contratoId: string,
    arrendadorId: string,
    momento: Momento,
  ): Promise<ActaEntregaDto> {
    const quien = deArrendador(arrendadorId);
    await exigirContratoDe(this.prisma, contratoId, quien);
    const id = await this.conContrato(contratoId, async (tx) => {
      const acta = await this.enArmado(tx, contratoId, momento);
      const fotos = await tx.fotoInventario.findMany({
        ...fotosPorEnviar(contratoId, momento),
        select: { id: true, zona: true, foto_ruta: true, tomada_en: true },
      });
      const contenido = {
        ...Object.fromEntries(CAMPOS_DEL_ACTA.map((c) => [c, acta[c]])),
        fotos,
      };
      const vacia =
        fotos.length === 0 && CAMPOS_DEL_ACTA.every((c) => acta[c] === null);
      if (vacia) {
        throw new ConflictException({
          codigo: 'ENTREGA_VACIA',
          mensaje: 'Agrega fotos, llaves o lecturas antes de enviarla.',
        });
      }
      const loQueDice = calcularHuellaDeCuerpo({
        contrato_id: contratoId,
        momento,
        ...contenido,
      });
      const previa = await tx.actaEntrega.findFirst({
        where: {
          contrato_id: contratoId,
          momento,
          estado: { not: EstadoActaEntrega.EN_ARMADO },
        },
        orderBy: { version: 'desc' },
        select: { huella: true },
      });
      if (previa?.huella === loQueDice) {
        throw new ConflictException({
          codigo: 'ENTREGA_SIN_CAMBIOS',
          mensaje: 'Es igual a la que ya enviaste.',
        });
      }
      const { count } = await tx.actaEntrega.updateMany({
        where: { id: acta.id, estado: EstadoActaEntrega.EN_ARMADO },
        data: {
          estado: EstadoActaEntrega.ENVIADA,
          huella: loQueDice,
          enviada_en: new Date(),
        },
      });
      if (count === 0) throw entregaCambio();
      await tx.fotoDeActa.createMany({
        data: fotos.map((foto, orden) => ({
          acta_id: acta.id,
          foto_id: foto.id,
          orden,
        })),
      });
      await registrarHecho(tx, {
        tipo: 'ENTREGA_ENVIADA',
        contrato_id: contratoId,
        quien: elArrendador(arrendadorId),
        antes: null,
        despues: { momento, version: acta.version, fotos: fotos.length },
      });
      await alertarAlInquilinoDelContrato(tx, contratoId, {
        tipo: TipoAlerta.ENTREGA_ENVIADA,
        mensaje: `Te enviaron las fotos y los datos de la ${NOMBRE_DEL_MOMENTO[momento]} de {unidad}. Míralos y responde.`,
      });
      return acta.id;
    });
    return this.leer(contratoId, id, quien);
  }

  /** Quien vive ahí agrega una foto suya mientras no haya respondido. */
  async agregarFoto(
    contratoId: string,
    actaId: string,
    inquilinoId: string,
    { zona }: AgregarFotoEntregaDto,
    foto: Express.Multer.File | undefined,
    clave: string | undefined,
  ): Promise<{ acta: ActaEntregaDto; repetido: boolean }> {
    if (!foto) {
      throw new BadRequestException({
        codigo: 'FALTA_LA_FOTO',
        mensaje: 'Adjunta la foto.',
      });
    }
    const quien = deInquilino(inquilinoId);
    await exigirContratoDe(this.prisma, contratoId, quien);
    const { repetido } = await this.idempotencia.unaVez(
      clave
        ? {
            inquilinoId,
            endpoint: 'POST /inquilino/contratos/:id/entrega/actas/:id/fotos',
            clave,
            huella: calcularHuellaDeCuerpo({
              actaId,
              zona,
              foto: huellaDeArchivo(foto.buffer),
            }),
          }
        : undefined,
      {
        repetir: () => Promise.resolve(),
        crear: (alCrear) =>
          conArchivoSubido(
            this.almacenamiento,
            this.logger,
            `fotos-inventario/${contratoId}`,
            foto,
            (foto_ruta) =>
              this.conContrato(contratoId, async (tx) => {
                const acta = await this.porResponder(tx, contratoId, actaId);
                const cuantas = await tx.fotoInventario.count({
                  where: { acta_id: actaId },
                });
                if (cuantas >= MAXIMO_FOTOS_INQUILINO) {
                  throw new ConflictException({
                    codigo: 'DEMASIADAS_FOTOS',
                    mensaje: `Puedes agregar hasta ${MAXIMO_FOTOS_INQUILINO} fotos.`,
                  });
                }
                const { unidad_id } = await tx.contrato.findUniqueOrThrow({
                  where: { id: contratoId },
                  select: { unidad_id: true },
                });
                const creada = await tx.fotoInventario.create({
                  data: {
                    contrato_id: contratoId,
                    unidad_id,
                    momento: acta.momento,
                    zona,
                    foto_ruta,
                    subida_por: RolSolicitante.INQUILINO,
                    acta_id: actaId,
                  },
                  select: { id: true },
                });
                await registrarHecho(tx, {
                  tipo: 'FOTO_INVENTARIO_AGREGADA',
                  contrato_id: contratoId,
                  quien: elInquilino(inquilinoId),
                  antes: null,
                  despues: { momento: acta.momento },
                });
                await alCrear(tx, creada.id);
              }),
          ),
      },
    );
    return { acta: await this.leer(contratoId, actaId, quien), repetido };
  }

  /** Con notas o sin ellas. Solo la última que se envió, y una sola vez. */
  async aceptar(
    contratoId: string,
    actaId: string,
    inquilinoId: string,
    notas: NotaNuevaDto[],
  ): Promise<ActaEntregaDto> {
    const quien = deInquilino(inquilinoId);
    await exigirContratoDe(this.prisma, contratoId, quien);
    await this.conContrato(contratoId, async (tx) => {
      const acta = await this.porResponder(tx, contratoId, actaId);
      await exigirNotasDeEsteActa(tx, actaId, notas);
      const estado =
        notas.length > 0
          ? EstadoActaEntrega.ACEPTADA_CON_NOTAS
          : EstadoActaEntrega.ACEPTADA;
      const { count } = await tx.actaEntrega.updateMany({
        where: { id: actaId, estado: EstadoActaEntrega.ENVIADA },
        data: { estado, respondida_en: new Date() },
      });
      if (count === 0) throw yaRespondida();
      await tx.notaEntrega.createMany({
        data: notas.map(({ foto_id, texto, foto_propia_id }, orden) => ({
          acta_id: actaId,
          foto_id,
          texto,
          foto_propia_id,
          orden,
        })),
      });
      await registrarHecho(tx, {
        tipo: 'ENTREGA_RESPONDIDA',
        contrato_id: contratoId,
        quien: elInquilino(inquilinoId),
        antes: null,
        despues: {
          momento: acta.momento,
          version: acta.version,
          notas: notas.length,
        },
      });
      await alertarAlArrendadorDelContrato(
        tx,
        contratoId,
        TipoAlerta.ENTREGA_RESPONDIDA,
        notas.length > 0
          ? `Aceptaron la ${NOMBRE_DEL_MOMENTO[acta.momento]} de {unidad} y dejaron notas.`
          : `Aceptaron la ${NOMBRE_DEL_MOMENTO[acta.momento]} de {unidad}.`,
      );
    });
    return this.leer(contratoId, actaId, quien);
  }

  /** Las fotos de los dos momentos, por zona. Cada quien saca sus conclusiones. */
  async comparar(
    contratoId: string,
    quien: QuienMira,
  ): Promise<CompararEntregaDto> {
    await exigirContratoDe(this.prisma, contratoId, quien);
    const actas = await this.resumenes(contratoId, quien);
    const ultima = (momento: Momento) =>
      actas.find((a) => a.momento === momento && a.es_la_ultima) ?? null;
    const fotos = await this.prisma.fotoInventario.findMany({
      where: { contrato_id: contratoId },
      orderBy: [{ zona: 'asc' }, { creado_en: 'asc' }, { id: 'asc' }],
      select: SELECT_FOTO,
    });
    const zonas = new Map<string, ZonaComparadaDto>();
    for (const foto of fotos) {
      const clave = foto.zona.trim().toLocaleLowerCase('es');
      const zona = zonas.get(clave) ?? {
        zona: foto.zona.trim(),
        entrega: [],
        devolucion: [],
      };
      zonas.set(clave, zona);
      (foto.momento === Momento.ENTREGA ? zona.entrega : zona.devolucion).push(
        await this.firmar(foto),
      );
    }
    return {
      entrega: ultima(Momento.ENTREGA),
      devolucion: ultima(Momento.DEVOLUCION),
      zonas: [...zonas.values()],
    };
  }

  /** Se hace al pedirlo, por flujo, y no se guarda. */
  async pdf(contratoId: string, actaId: string, quien: QuienMira) {
    await exigirContratoDe(this.prisma, contratoId, quien);
    const acta = await this.leerActa(contratoId, actaId, quien);
    if (acta.estado === EstadoActaEntrega.EN_ARMADO) {
      throw new ConflictException({
        codigo: 'ENTREGA_SIN_ENVIAR',
        mensaje: 'El acta se puede descargar después de enviarla.',
      });
    }
    const contrato = await this.prisma.contrato.findUniqueOrThrow({
      where: { id: contratoId },
      select: {
        inquilino_nombre: true,
        unidad: {
          select: {
            nombre: true,
            inmueble: {
              select: {
                direccion: true,
                arrendador: { select: { nombre: true } },
              },
            },
          },
        },
      },
    });
    return {
      nombre: `acta-${NOMBRE_DEL_MOMENTO[acta.momento].replace('ó', 'o')}-v${acta.version}.pdf`,
      pdf: pdfDelActa(acta, contrato, (ruta) =>
        this.almacenamiento.descargarArchivo(ruta),
      ),
    };
  }

  private async resumenes(
    contratoId: string,
    { rol }: QuienMira,
  ): Promise<ResumenActaDto[]> {
    const actas = await this.prisma.actaEntrega.findMany({
      where: { contrato_id: contratoId, ...loQueVe(rol) },
      orderBy: [{ momento: 'asc' }, { version: 'asc' }],
      select: SELECT_RESUMEN,
    });
    const ultimas = idsDeLasUltimas(actas);
    return actas.map((a) => ({ ...a, es_la_ultima: ultimas.has(a.id) }));
  }

  private async leerActa(contratoId: string, id: string, { rol }: QuienMira) {
    const acta = await this.prisma.actaEntrega.findFirst({
      where: { id, contrato_id: contratoId, ...loQueVe(rol) },
      select: SELECT_ACTA,
    });
    if (!acta) throw noEsta();
    const { contrato_id, fotos, ...resto } = acta;
    const posterior = await this.prisma.actaEntrega.count({
      where: masNueva(contrato_id, acta),
    });
    return {
      ...resto,
      es_la_ultima:
        acta.estado !== EstadoActaEntrega.EN_ARMADO && posterior === 0,
      fotos:
        acta.estado === EstadoActaEntrega.EN_ARMADO
          ? await this.prisma.fotoInventario.findMany({
              ...fotosPorEnviar(contrato_id, acta.momento),
              select: SELECT_FOTO,
            })
          : fotos.map(({ foto }) => foto),
    };
  }

  /** Con el contrato ya bloqueado: la versión que se está armando, o una nueva que parte de la última. */
  private async enArmado(
    tx: Prisma.TransactionClient,
    contratoId: string,
    momento: Momento,
  ) {
    const { estado } = await tx.contrato.findUniqueOrThrow({
      where: { id: contratoId },
      select: { estado: true },
    });
    if (!ESTADOS_PARA[momento].includes(estado)) {
      throw new ConflictException({
        codigo: 'CONTRATO_NO_ACTIVO',
        mensaje:
          momento === Momento.ENTREGA
            ? 'La entrega se hace en un arriendo en curso o que está por empezar.'
            : 'La devolución se hace en un arriendo en curso o que ya terminó.',
      });
    }
    const ultima = await tx.actaEntrega.findFirst({
      where: { contrato_id: contratoId, momento },
      orderBy: { version: 'desc' },
    });
    if (ultima?.estado === EstadoActaEntrega.EN_ARMADO) return ultima;
    return tx.actaEntrega.create({
      data: {
        contrato_id: contratoId,
        momento,
        version: (ultima?.version ?? 0) + 1,
        ...Object.fromEntries(CAMPOS_DEL_ACTA.map((c) => [c, ultima?.[c]])),
      },
    });
  }

  /** Con el contrato ya bloqueado: solo la última enviada y sin responder. */
  private async porResponder(
    tx: Prisma.TransactionClient,
    contratoId: string,
    id: string,
  ) {
    const acta = await tx.actaEntrega.findFirst({
      where: {
        id,
        contrato_id: contratoId,
        ...loQueVe(RolSolicitante.INQUILINO),
      },
      select: { momento: true, version: true, estado: true },
    });
    if (!acta) throw noEsta();
    if (await tx.actaEntrega.count({ where: masNueva(contratoId, acta) })) {
      throw entregaCambio();
    }
    if (acta.estado !== EstadoActaEntrega.ENVIADA) throw yaRespondida();
    return acta;
  }

  private async firmar(
    foto: FotoLeida,
    actaId?: string,
  ): Promise<FotoEntregaDto> {
    return {
      id: foto.id,
      zona: foto.zona,
      subida_por: foto.subida_por,
      tomada_en: foto.tomada_en,
      creado_en: foto.creado_en,
      foto_url: await firmarTolerante(
        this.almacenamiento,
        foto.foto_ruta,
        this.logger,
        `la foto de inventario ${foto.id}`,
      ),
      notas: foto.notas
        .filter((n) => !actaId || n.acta_id === actaId)
        .map(({ texto, foto_propia_id, creada_en }) => ({
          texto,
          foto_propia_id,
          creada_en,
        })),
    };
  }

  private conContrato<T>(
    contratoId: string,
    hacer: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(
      async (tx) => {
        await bloquearContrato(tx, contratoId);
        return hacer(tx);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }
}

export const NOMBRE_DEL_MOMENTO: Record<Momento, string> = {
  ENTREGA: 'entrega',
  DEVOLUCION: 'devolución',
};

/** Quien vive ahí no ve lo que todavía no le han enviado. */
const loQueVe = (rol: RolSolicitante): Prisma.ActaEntregaWhereInput =>
  rol === RolSolicitante.INQUILINO
    ? { estado: { not: EstadoActaEntrega.EN_ARMADO } }
    : {};

/** Otra enviada después: la de antes ya no se puede aceptar. */
const masNueva = (
  contrato_id: string,
  { momento, version }: { momento: Momento; version: number },
): Prisma.ActaEntregaWhereInput => ({
  contrato_id,
  momento,
  version: { gt: version },
  estado: { not: EstadoActaEntrega.EN_ARMADO },
});

const noEsta = () => new NotFoundException('Esa entrega no existe.');
const entregaCambio = () =>
  new ConflictException({
    codigo: 'ENTREGA_CAMBIO',
    mensaje: 'Hay una versión más nueva. Mírala antes de responder.',
  });
const yaRespondida = () =>
  new ConflictException({
    codigo: 'ENTREGA_YA_RESPONDIDA',
    mensaje: 'Esta entrega ya se respondió.',
  });

async function exigirNotasDeEsteActa(
  tx: Prisma.TransactionClient,
  actaId: string,
  notas: NotaNuevaDto[],
): Promise<void> {
  const distintas = (campo: 'foto_id' | 'foto_propia_id') => [
    ...new Set(notas.flatMap((n) => n[campo] ?? [])),
  ];
  const sobre = distintas('foto_id');
  const propias = distintas('foto_propia_id');
  const [delActa, suyas] = [
    await tx.fotoDeActa.count({
      where: { acta_id: actaId, foto_id: { in: sobre } },
    }),
    await tx.fotoInventario.count({
      where: { acta_id: actaId, id: { in: propias } },
    }),
  ];
  if (delActa !== sobre.length || suyas !== propias.length) {
    throw new BadRequestException({
      codigo: 'FOTO_DE_OTRA_ENTREGA',
      mensaje: 'Una de las notas habla de una foto que no es de esta entrega.',
    });
  }
}
