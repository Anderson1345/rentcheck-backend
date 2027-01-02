import { ConflictException, Injectable, Logger } from '@nestjs/common';
import {
  EstadoSolicitudMantenimiento,
  Prisma,
  TipoPlantillaContrato,
} from '@prisma/client';
import { AlmacenamientoService } from '../../almacenamiento/almacenamiento.service';
import { resumirDeuda, sinPagar } from '../../common/deuda-contrato.util';
import {
  estaEnMora,
  type PeriodoEstadoCuenta,
} from '../../common/estado-cuenta.util';
import {
  firmarFotoOpcional,
  prefijoFotoUnidad,
} from '../../common/foto-perfil';
import { hoyEnBogota } from '../../common/hoy-bogota.util';
import { limiteDeAviso } from '../../common/limite-aviso.util';
import {
  contratosPorDecidir,
  ordenarPorDecidir,
} from '../../common/por-decidir.util';
import { sePagoATiempo } from '../../common/puntualidad.util';
import {
  periodosDelContrato,
  SELECT_PARA_ESTADO_CUENTA,
} from '../../common/recalcular-estado-pago';
import {
  MARCA_DE_PRUEBA,
  seHizoConPrueba,
} from '../../pagos-en-linea/de-prueba';
import { PrismaService } from '../../prisma/prisma.service';
import { ContratoService } from '../contrato.service';
import type { ContratoPorDecidirDto, MesPagadoDto } from './por-decidir.dto';

/** Lo que la ley le exige al arrendador para terminar un contrato de vivienda (`src/base-legal`). */
export const BASE_LEGAL_PARA_DECIDIR = [
  'ley820-art22-num1-6-causales-arrendador',
  'ley820-art22-num7-terminacion-prorroga',
  'ley820-art22-num8-terminacion-vencimiento',
  'ley820-art23-requisitos-preaviso-arrendador',
];

const NOTAS = {
  vigente:
    'Es el último día para avisar por escrito que no sigue. Avisar a tiempo no basta: la ley pide una causal y otras condiciones.',
  vencida:
    'La fecha para avisar ya pasó. Aun antes de esa fecha, avisar no bastaba: la ley pide una causal y otras condiciones.',
  sin_fecha:
    'La fecha para avisar depende de lo que diga el contrato. Conviene consultarlo antes de decidir.',
};

const SELECT = {
  ...SELECT_PARA_ESTADO_CUENTA,
  id: true,
  unidad_id: true,
  inquilino_id: true,
  tipo_plantilla: true,
  inquilino_nombre: true,
  unidad: {
    select: {
      nombre: true,
      inmueble_id: true,
      foto_principal_url: true,
      inmueble: { select: { direccion: true } },
    },
  },
  pagos: {
    select: {
      ...SELECT_PARA_ESTADO_CUENTA.pagos.select,
      ...MARCA_DE_PRUEBA,
      fecha_reportada: true,
      creado_en: true,
    },
  },
} as const satisfies Prisma.ContratoSelect;

type Contrato = Prisma.ContratoGetPayload<{ select: typeof SELECT }>;

/** Contratos cerca de su fin sin nada decidido (BK1 F12). Solo muestra: ni puntaje ni recomendación. */
@Injectable()
export class PorDecidirService {
  private readonly logger = new Logger(PorDecidirService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly contratos: ContratoService,
    private readonly almacenamiento: AlmacenamientoService,
  ) {}

  async listar(arrendadorId: string): Promise<ContratoPorDecidirDto[]> {
    const hoy = hoyEnBogota();
    const contratos = ordenarPorDecidir(
      await this.prisma.contrato.findMany({
        where: { arrendador_id: arrendadorId, ...contratosPorDecidir(hoy) },
        select: SELECT,
      }),
    );
    if (contratos.length === 0) return [];
    const [arreglos, desacuerdos] = await Promise.all([
      this.arreglosAbiertos(arrendadorId, contratos),
      this.desacuerdosAbiertos(contratos.map((c) => c.id)),
    ]);

    const respuesta: ContratoPorDecidirDto[] = [];
    // De a uno: el aumento de cada contrato hace sus propias lecturas.
    for (const c of contratos) {
      const limite = limiteDeAviso(c);
      const vencido = limite !== null && limite < hoy;
      const nota = !limite ? 'sin_fecha' : vencido ? 'vencida' : 'vigente';
      respuesta.push({
        contrato_id: c.id,
        foto_url: await firmarFotoOpcional(
          this.almacenamiento,
          c.unidad.foto_principal_url,
          prefijoFotoUnidad(c.unidad.inmueble_id, c.unidad_id),
          this.logger,
        ),
        unidad: c.unidad.nombre,
        inmueble: c.unidad.inmueble.direccion,
        inquilino_nombre: c.inquilino_nombre,
        tipo_plantilla: c.tipo_plantilla,
        fecha_fin: c.fecha_fin.toISOString().slice(0, 10),
        fecha_limite: limite?.toISOString().slice(0, 10) ?? null,
        limite_vencido: vencido,
        nota: NOTAS[nota],
        base_legal:
          c.tipo_plantilla === TipoPlantillaContrato.VIVIENDA_URBANA_LEY_820
            ? BASE_LEGAL_PARA_DECIDIR
            : [],
        ...comoHaPagado(c, hoy),
        ...(await this.aumento(c.id, arrendadorId)),
        arreglos_abiertos: arreglos.get(claveDeLugar(c)) ?? 0,
        desacuerdos_abiertos: desacuerdos.get(c.id) ?? 0,
      });
    }
    return respuesta;
  }

  /** La misma vista previa de siempre; si todavía no se puede, dice por qué. */
  private async aumento(
    id: string,
    arrendadorId: string,
  ): Promise<Pick<ContratoPorDecidirDto, 'aumento' | 'sin_aumento_por'>> {
    try {
      return {
        aumento: await this.contratos.vistaPreviaIncremento(
          id,
          arrendadorId,
          {},
        ),
        sin_aumento_por: null,
      };
    } catch (error) {
      if (!(error instanceof ConflictException)) throw error;
      const { codigo } = error.getResponse() as { codigo?: string };
      return { aumento: null, sin_aumento_por: codigo ?? null };
    }
  }

  private async arreglosAbiertos(
    arrendadorId: string,
    contratos: Contrato[],
  ): Promise<Map<string, number>> {
    const filas = await this.prisma.solicitudMantenimiento.groupBy({
      by: ['unidad_id', 'inquilino_id'],
      where: {
        arrendador_id: arrendadorId,
        unidad_id: { in: contratos.map((c) => c.unidad_id) },
        estado: { not: EstadoSolicitudMantenimiento.RESUELTO },
      },
      _count: { _all: true },
    });
    return new Map(filas.map((f) => [claveDeLugar(f), f._count._all]));
  }

  /** Los de pagos y saldo, y los reclamos por la parte de un recibo que sigue en pie. */
  private async desacuerdosAbiertos(
    ids: string[],
  ): Promise<Map<string, number>> {
    const abiertos = {
      contrato_id: { in: ids },
      resuelto_en: null,
    };
    const select = { contrato_id: true } as const;
    const [desacuerdos, reclamos] = await Promise.all([
      this.prisma.desacuerdo.findMany({ where: abiertos, select }),
      this.prisma.reclamoParte.findMany({
        where: { ...abiertos, factura: { anulada_en: null } },
        select,
      }),
    ]);
    const cuenta = new Map<string, number>();
    for (const { contrato_id } of [...desacuerdos, ...reclamos]) {
      cuenta.set(contrato_id, (cuenta.get(contrato_id) ?? 0) + 1);
    }
    return cuenta;
  }
}

const claveDeLugar = (c: { unidad_id: string; inquilino_id: string }) =>
  `${c.unidad_id}|${c.inquilino_id}`;

function comoHaPagado(
  contrato: Contrato,
  hoy: Date,
): Pick<ContratoPorDecidirDto, 'pagos' | 'ultimos_12_meses'> {
  const periodos = periodosDelContrato(contrato, hoy);
  const vencidos = periodos.filter((p) => p.fecha_limite < hoy);
  const aprobados = contrato.pagos.filter(
    (p) => p.estado === 'APROBADO' && p.concepto === 'CANON',
  );
  // Un mes con pagos de prueba no dice si la persona paga a tiempo: va aparte (BK4 J6).
  const conPrueba = seHizoConPrueba(contrato.pagos);
  const pagados = vencidos.filter(
    (p) => p.estado === 'PAGADO' && !conPrueba(p),
  );
  const aTiempo = pagados.filter((p) => sePagoATiempo(p, aprobados)).length;
  const deuda = resumirDeuda(vencidos);
  return {
    pagos: {
      a_tiempo: aTiempo,
      tarde: pagados.length - aTiempo,
      debe: deuda.cantidad,
      por_confirmar: vencidos.filter((p) => p.estado === 'EN_REVISION').length,
      en_acuerdo: sinPagar(vencidos).length - deuda.cantidad,
      deuda_centavos: deuda.total_pendiente_centavos,
      de_prueba: vencidos.filter(conPrueba).length,
    },
    ultimos_12_meses: periodos
      .filter((p) => p.periodo <= hoy)
      .slice(-12)
      .map((p) => ({
        mes: p.periodo.toISOString().slice(0, 7),
        como: comoSePago(p, aprobados, hoy),
        de_prueba: conPrueba(p),
      })),
  };
}

function comoSePago(
  periodo: PeriodoEstadoCuenta,
  aprobados: Parameters<typeof sePagoATiempo>[1],
  hoy: Date,
): MesPagadoDto['como'] {
  if (periodo.estado === 'PAGADO') {
    return sePagoATiempo(periodo, aprobados) ? 'A_TIEMPO' : 'TARDE';
  }
  if (periodo.estado === 'EN_REVISION') return 'POR_CONFIRMAR';
  if (periodo.fecha_limite >= hoy) return 'NO_HA_VENCIDO';
  if (!estaEnMora(periodo)) return 'EN_ACUERDO';
  return periodo.monto_aprobado_centavos > 0 ? 'EN_PARTE' : 'SIN_PAGAR';
}
