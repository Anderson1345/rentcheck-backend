import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  EstadoContrato,
  MetodoReparto,
  ModoServicio,
  Prisma,
  TipoAlerta,
  TipoServicio,
} from '@prisma/client';
import { alertarAlInquilinoDelContrato } from '../../alerta/crear-alerta';
import { contratoVinculadoDelInquilino } from '../../common/contrato-vinculado-inquilino';
import { hoyEnBogota } from '../../common/hoy-bogota.util';
import { elArrendador, registrarHecho } from '../../hecho/registrar-hecho';
import { PrismaService } from '../../prisma/prisma.service';
import {
  filaEnMes,
  mesDeTexto,
  primerDiaDe,
  textoDelMes,
} from '../al-dia.util';
import { bloquearInmueble } from '../bloquear-inmueble';
import { SELECT_SERVICIO } from '../servicio-unidad.service';
import {
  CrearReglaDto,
  ParticipanteDto,
  QuienRepartoDto,
  ReglaDelInquilinoDto,
  ReglaRepartoDto,
} from './dto/reparto.dto';
import {
  pesoParaGuardar,
  pesoParaMostrar,
  PORCENTAJE_COMPLETO,
} from './parte.util';
import { NOMBRE_SERVICIO } from './textos-reparto';

const SELECT_REGLA = {
  id: true,
  servicio: true,
  version: true,
  metodo: true,
  vigente_desde: true,
  participantes: {
    select: {
      unidad_id: true,
      peso: true,
      unidad: { select: { nombre: true } },
    },
    orderBy: { orden: 'asc' },
  },
} as const satisfies Prisma.ReglaRepartoSelect;

type ReglaLeida = Prisma.ReglaRepartoGetPayload<{
  select: typeof SELECT_REGLA;
}>;

export interface PesoDeUnidad {
  unidad_id: string | null;
  peso: number;
}

/** Los pesos listos para guardar, ya revisados. */
export function pesosValidos(
  metodo: MetodoReparto,
  participantes: ParticipanteDto[],
): PesoDeUnidad[] {
  const pesos = participantes.map((p) => ({
    unidad_id: p.unidad_id ?? null,
    peso: pesoParaGuardar(metodo, p.peso),
  }));
  if (!pesos.some((p) => p.unidad_id)) {
    throw new BadRequestException({
      codigo: 'SIN_UNIDADES',
      mensaje: 'Escoge al menos una unidad que participe.',
    });
  }
  if (metodo === MetodoReparto.PORCENTAJE) {
    if (pesos.reduce((suma, p) => suma + p.peso, 0) !== PORCENTAJE_COMPLETO) {
      throw new BadRequestException({
        codigo: 'PORCENTAJES_NO_SUMAN_100',
        mensaje: 'Los porcentajes deben sumar 100.',
      });
    }
  } else if (pesos.some((p) => !Number.isInteger(p.peso) || p.peso < 1)) {
    throw new BadRequestException({
      codigo: 'PERSONAS_INVALIDAS',
      mensaje: 'Escribe cuántas personas viven en cada unidad: 1 o más.',
    });
  }
  return pesos;
}

/** La regla que rige en un mes: la que empieza más tarde sin pasarse, y de esas la última que se escribió. */
export async function reglaDelMes(
  cliente: Prisma.TransactionClient,
  inmuebleId: string,
  servicio: TipoServicio,
  mes: Date,
): Promise<ReglaLeida | null> {
  return cliente.reglaReparto.findFirst({
    where: { inmueble_id: inmuebleId, servicio, vigente_desde: { lte: mes } },
    orderBy: [{ vigente_desde: 'desc' }, { version: 'desc' }],
    select: SELECT_REGLA,
  });
}

/** Cómo se reparte cada servicio de un inmueble (BK1 F10). Cambiarla agrega una versión hacia adelante. */
@Injectable()
export class ReglaRepartoService {
  constructor(private readonly prisma: PrismaService) {}

  async listar(
    inmuebleId: string,
    arrendadorId: string,
  ): Promise<ReglaRepartoDto[]> {
    await this.exigirInmueble(this.prisma, inmuebleId, arrendadorId);
    const vigentes = await this.deHoyEnAdelante(inmuebleId);
    return vigentes.map(({ regla, rige_hoy }) => ({
      id: regla.id,
      servicio: regla.servicio,
      version: regla.version,
      metodo: regla.metodo,
      desde: textoDelMes(regla.vigente_desde),
      rige_hoy,
      participantes: regla.participantes.map(({ unidad_id, unidad, peso }) => ({
        unidad_id,
        unidad: unidad?.nombre ?? null,
        peso: pesoParaMostrar(regla.metodo, peso),
      })),
    }));
  }

  async delInquilino(
    contratoId: string,
    inquilinoId: string,
  ): Promise<ReglaDelInquilinoDto[]> {
    const { unidad } = await contratoVinculadoDelInquilino(
      this.prisma,
      inquilinoId,
      contratoId,
      { unidad: { select: { id: true, inmueble_id: true } } },
    );
    return (await this.deHoyEnAdelante(unidad.inmueble_id))
      .filter(({ regla }) =>
        regla.participantes.some((p) => p.unidad_id === unidad.id),
      )
      .map(({ regla, rige_hoy }) => ({
        servicio: regla.servicio,
        metodo: regla.metodo,
        desde: textoDelMes(regla.vigente_desde),
        rige_hoy,
        participantes: quienes(
          regla.metodo,
          regla.participantes.map((p) => ({
            peso: p.peso,
            quien:
              p.unidad_id === unidad.id
                ? 'TU'
                : p.unidad_id
                  ? 'OTRA_UNIDAD'
                  : 'QUIEN_ARRIENDA',
          })),
        ),
      }));
  }

  async crear(
    inmuebleId: string,
    arrendadorId: string,
    dto: CrearReglaDto,
  ): Promise<ReglaRepartoDto[]> {
    if (dto.servicio === TipoServicio.ADMINISTRACION) {
      throw new BadRequestException({
        codigo: 'ADMINISTRACION_NO_SE_REPARTE',
        mensaje: 'La administración no se reparte entre unidades.',
      });
    }
    const mesActual = primerDiaDe(hoyEnBogota());
    const desde = dto.desde ? mesDeTexto(dto.desde)! : mesActual;
    if (desde < mesActual) {
      throw new BadRequestException({
        codigo: 'MES_PASADO',
        mensaje:
          'Los meses que ya pasaron no cambian. Escoge este mes o uno que venga.',
      });
    }
    const pesos = pesosValidos(dto.metodo, dto.participantes);

    await this.prisma.$transaction(
      async (tx) => {
        await this.exigirInmueble(tx, inmuebleId, arrendadorId);
        await bloquearInmueble(tx, inmuebleId);
        const unidades = await unidadesDe(tx, inmuebleId, pesos);
        const sinRepartir = unidades.filter(
          (u) =>
            filaEnMes(u.servicios, dto.servicio, desde)?.modo !==
            ModoServicio.SE_REPARTE,
        );
        if (sinRepartir.length > 0) {
          throw new ConflictException({
            codigo: 'SERVICIO_NO_CORRESPONDE',
            mensaje:
              'Ese servicio no está para repartir en todas las unidades que escogiste.',
            detalles: { unidades: sinRepartir.map((u) => u.id) },
          });
        }

        const anterior = await reglaDelMes(tx, inmuebleId, dto.servicio, desde);
        if (anterior && this.esIgual(anterior, dto.metodo, pesos)) return;
        const { _max } = await tx.reglaReparto.aggregate({
          where: { inmueble_id: inmuebleId, servicio: dto.servicio },
          _max: { version: true },
        });
        await tx.reglaReparto.create({
          data: {
            inmueble_id: inmuebleId,
            servicio: dto.servicio,
            version: (_max.version ?? 0) + 1,
            metodo: dto.metodo,
            vigente_desde: desde,
            creado_en: new Date(),
            participantes: {
              create: pesos.map((p, orden) => ({ ...p, orden })),
            },
          },
          select: { id: true },
        });

        const contratos = unidades.flatMap((u) =>
          u.contratos.map(({ id }) => ({
            id,
            peso: pesos.find((p) => p.unidad_id === u.id)!.peso,
          })),
        );
        const hecho = {
          tipo: 'REGLA_REPARTO_CAMBIADA',
          quien: elArrendador(arrendadorId),
          antes: null,
        } as const;
        const despues = {
          servicio: dto.servicio,
          metodo: dto.metodo,
          desde: textoDelMes(desde),
        };
        for (const { id, peso } of contratos) {
          await registrarHecho(tx, {
            ...hecho,
            contrato_id: id,
            despues: { ...despues, peso },
          });
          await alertarAlInquilinoDelContrato(tx, id, {
            tipo: TipoAlerta.REGLA_REPARTO_CAMBIADA,
            mensaje: `Cambió cómo se reparte ${NOMBRE_SERVICIO[dto.servicio]} en {unidad}. Mira desde cuándo.`,
          });
        }
        if (contratos.length === 0) {
          await registrarHecho(tx, {
            ...hecho,
            contrato_id: null,
            arrendador_id: arrendadorId,
            unidad_id: null,
            despues,
          });
        }
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
    return this.listar(inmuebleId, arrendadorId);
  }

  private esIgual(
    regla: ReglaLeida,
    metodo: MetodoReparto,
    pesos: PesoDeUnidad[],
  ): boolean {
    const clave = (p: PesoDeUnidad) => `${p.unidad_id ?? ''}:${p.peso}`;
    return (
      regla.metodo === metodo &&
      regla.participantes.map(clave).sort().join() ===
        pesos.map(clave).sort().join()
    );
  }

  /** De cada servicio, la que rige este mes y las que ya están dichas para después. */
  private async deHoyEnAdelante(inmuebleId: string) {
    const mesActual = primerDiaDe(hoyEnBogota());
    const reglas = await this.prisma.reglaReparto.findMany({
      where: { inmueble_id: inmuebleId },
      orderBy: [
        { servicio: 'asc' },
        { vigente_desde: 'asc' },
        { version: 'asc' },
      ],
      select: SELECT_REGLA,
    });
    return reglas.flatMap((regla, i) => {
      const siguiente = reglas.at(i + 1);
      const reemplazada =
        siguiente?.servicio === regla.servicio &&
        (siguiente.vigente_desde <= mesActual ||
          siguiente.vigente_desde.getTime() === regla.vigente_desde.getTime());
      return reemplazada
        ? []
        : [{ regla, rige_hoy: regla.vigente_desde <= mesActual }];
    });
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
}

/** Las unidades que participan, con sus servicios y su contrato activo. 404 si alguna no es del inmueble. */
export async function unidadesDe(
  cliente: Prisma.TransactionClient,
  inmuebleId: string,
  pesos: PesoDeUnidad[],
) {
  const ids = pesos.flatMap((p) => (p.unidad_id ? [p.unidad_id] : []));
  const unidades = await cliente.unidad.findMany({
    where: { id: { in: ids }, inmueble_id: inmuebleId },
    orderBy: { id: 'asc' },
    select: {
      id: true,
      nombre: true,
      servicios: { select: SELECT_SERVICIO },
      contratos: {
        where: { estado: EstadoContrato.ACTIVO },
        select: { id: true },
      },
    },
  });
  if (unidades.length !== ids.length) {
    throw new NotFoundException('Unidad no encontrada');
  }
  return unidades;
}

/** Primero quien mira; los demás van por peso, para que el orden no diga cuál unidad es. */
export function quienes(
  metodo: MetodoReparto,
  partes: QuienRepartoDto[],
): QuienRepartoDto[] {
  const orden = { TU: 0, OTRA_UNIDAD: 1, QUIEN_ARRIENDA: 2 };
  return partes
    .filter((p) => p.peso > 0 || p.quien === 'TU')
    .sort((a, b) => orden[a.quien] - orden[b.quien] || b.peso - a.peso)
    .map(({ quien, peso }) => ({
      quien,
      peso: pesoParaMostrar(metodo, peso),
    }));
}
