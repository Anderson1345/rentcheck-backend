import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  EstadoContrato,
  ModoServicio,
  Prisma,
  TipoServicio,
} from '@prisma/client';
import { contratoVinculadoDelInquilino } from '../common/contrato-vinculado-inquilino';
import { hoyEnBogota } from '../common/hoy-bogota.util';
import { bloquearUnidad } from '../contrato/reglas-contrato';
import { elArrendador, registrarHecho } from '../hecho/registrar-hecho';
import { PrismaService } from '../prisma/prisma.service';
import {
  FilaServicio,
  filaEnMes,
  mesDeTexto,
  normalizarNumero,
  primerDiaDe,
  SERVICIOS,
  textoDelMes,
} from './al-dia.util';
import {
  ConfigurarServiciosDto,
  ReglaServicioDto,
  ServiciosDeUnidadDto,
} from './dto/servicio.dto';

interface UnidadDe {
  inmuebleId: string;
  unidadId: string;
  arrendadorId: string;
}

export const SELECT_SERVICIO = {
  servicio: true,
  modo: true,
  numero_cuenta: true,
  vigente_desde: true,
  creado_en: true,
} as const satisfies Prisma.ServicioUnidadSelect;

/** Quién paga cada servicio de una unidad (BK1 F9). Cambiarlo agrega una fila hacia adelante; ninguna se toca. */
@Injectable()
export class ServicioUnidadService {
  constructor(private readonly prisma: PrismaService) {}

  async ver({
    inmuebleId,
    unidadId,
    arrendadorId,
  }: UnidadDe): Promise<ServiciosDeUnidadDto> {
    const unidad = await this.prisma.unidad.findFirst({
      where: {
        id: unidadId,
        inmueble_id: inmuebleId,
        inmueble: { arrendador_id: arrendadorId },
      },
      select: { servicios: { select: SELECT_SERVICIO } },
    });
    if (!unidad) throw new NotFoundException('Unidad no encontrada');
    return this.vista(unidadId, unidad.servicios);
  }

  /** Las de todas sus unidades, con una sola lectura (BK4 J1). */
  async delInmueble(
    inmuebleId: string,
    arrendadorId: string,
  ): Promise<ServiciosDeUnidadDto[]> {
    const inmueble = await this.prisma.inmueble.findFirst({
      where: { id: inmuebleId, arrendador_id: arrendadorId },
      select: {
        unidades: {
          orderBy: [{ creado_en: 'asc' }, { id: 'asc' }],
          select: { id: true, servicios: { select: SELECT_SERVICIO } },
        },
      },
    });
    if (!inmueble) throw new NotFoundException('Inmueble no encontrado');
    return inmueble.unidades.map(({ id, servicios }) =>
      this.vista(id, servicios),
    );
  }

  async verDelInquilino(
    contratoId: string,
    inquilinoId: string,
  ): Promise<ServiciosDeUnidadDto> {
    const { unidad } = await contratoVinculadoDelInquilino(
      this.prisma,
      inquilinoId,
      contratoId,
      {
        unidad: {
          select: { id: true, servicios: { select: SELECT_SERVICIO } },
        },
      },
    );
    return this.vista(
      unidad.id,
      unidad.servicios.map((fila) => ({
        ...fila,
        numero_cuenta:
          fila.modo === ModoServicio.QUIEN_VIVE_AHI ? fila.numero_cuenta : null,
      })),
    );
  }

  async configurar(
    donde: UnidadDe,
    dto: ConfigurarServiciosDto,
  ): Promise<ServiciosDeUnidadDto> {
    const mesActual = primerDiaDe(hoyEnBogota());
    const desde = dto.desde ? mesDeTexto(dto.desde)! : mesActual;
    if (desde.getTime() < mesActual.getTime()) {
      throw new BadRequestException({
        codigo: 'MES_PASADO',
        mensaje:
          'Los meses que ya pasaron no cambian. Escoge este mes o uno que venga.',
      });
    }
    if (
      dto.servicios.some(
        (s) =>
          s.servicio === TipoServicio.ADMINISTRACION &&
          s.modo === ModoServicio.SE_REPARTE,
      )
    ) {
      throw new BadRequestException({
        codigo: 'ADMINISTRACION_NO_SE_REPARTE',
        mensaje: 'La administración no se reparte entre unidades.',
      });
    }

    await this.prisma.$transaction(
      async (tx) => {
        await bloquearUnidad(tx, donde.unidadId);
        const unidad = await tx.unidad.findFirst({
          where: {
            id: donde.unidadId,
            inmueble_id: donde.inmuebleId,
            inmueble: { arrendador_id: donde.arrendadorId },
          },
          select: {
            servicios: { select: SELECT_SERVICIO },
            contratos: {
              where: { estado: EstadoContrato.ACTIVO },
              select: { id: true },
            },
          },
        });
        if (!unidad) throw new NotFoundException('Unidad no encontrada');
        const ahora = new Date();
        for (const pedido of dto.servicios) {
          const antes = filaEnMes(unidad.servicios, pedido.servicio, desde);
          const numero =
            pedido.numero_cuenta === undefined ||
            pedido.modo === ModoServicio.NO_HAY
              ? null
              : normalizarNumero(pedido.numero_cuenta) || null;
          if (antes?.modo === pedido.modo && antes.numero_cuenta === numero) {
            continue;
          }
          await tx.servicioUnidad.create({
            data: {
              unidad_id: donde.unidadId,
              servicio: pedido.servicio,
              modo: pedido.modo,
              numero_cuenta: numero,
              vigente_desde: desde,
              creado_en: ahora,
            },
            select: { id: true },
          });
          const contrato = unidad.contratos.at(0);
          await registrarHecho(tx, {
            tipo: 'SERVICIO_CONFIGURADO',
            ...(contrato
              ? { contrato_id: contrato.id }
              : {
                  contrato_id: null,
                  arrendador_id: donde.arrendadorId,
                  unidad_id: null,
                }),
            quien: elArrendador(donde.arrendadorId),
            antes: antes ? { modo: antes.modo } : null,
            despues: {
              unidad: donde.unidadId,
              servicio: pedido.servicio,
              modo: pedido.modo,
              desde: textoDelMes(desde),
            },
          });
        }
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
    return this.ver(donde);
  }

  private vista(unidadId: string, filas: FilaServicio[]): ServiciosDeUnidadDto {
    const mesActual = primerDiaDe(hoyEnBogota());
    const regla = (fila: FilaServicio): ReglaServicioDto => ({
      modo: fila.modo,
      numero_cuenta: fila.numero_cuenta,
      desde: textoDelMes(fila.vigente_desde),
    });
    return {
      unidad_id: unidadId,
      servicios: SERVICIOS.map((servicio) => {
        const actual = filaEnMes(filas, servicio, mesActual);
        const meses = new Set(
          filas
            .filter(
              (f) =>
                f.servicio === servicio &&
                f.vigente_desde.getTime() > mesActual.getTime(),
            )
            .map((f) => f.vigente_desde.getTime()),
        );
        return {
          servicio,
          actual: actual && regla(actual),
          proximos: [...meses]
            .sort((a, b) => a - b)
            .map((mes) => regla(filaEnMes(filas, servicio, new Date(mes))!)),
        };
      }),
    };
  }
}
