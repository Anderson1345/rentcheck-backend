import { Injectable } from '@nestjs/common';
import {
  EstadoContrato,
  EstadoPago,
  EstadoSolicitudMantenimiento,
  Prisma,
} from '@prisma/client';
import { contratoVinculadoDelInquilino } from '../../common/contrato-vinculado-inquilino';
import { SELECT_PARA_CUENTA } from '../../common/deuda-contrato.util';
import {
  ESTADOS_QUE_OCUPAN,
  SELECT_PARA_TRASLAPE,
} from '../../contrato/reglas-contrato';
import { sumar } from '../../common/sumar';
import { PrismaService } from '../../prisma/prisma.service';

/** De quién y de qué es un contrato, para la etiqueta de un botón. */
export interface ReferenciaContrato {
  inquilino?: string;
  unidad: string;
  direccion: string;
  /** Cuánto de lo pagado en ese contrato es de prueba (BK4 J6): el estado de cuenta lo suma sin decirlo. */
  de_prueba_centavos?: number;
}

/** Cuántas solicitudes se le entregan al modelo (los totales son siempre los reales). */
export const MAXIMO_SOLICITUDES = 10;

const ABIERTAS: EstadoSolicitudMantenimiento[] = [
  EstadoSolicitudMantenimiento.PENDIENTE,
  EstadoSolicitudMantenimiento.EN_PROCESO,
];

const SELECT_LUGAR = {
  select: { nombre: true, inmueble: { select: { direccion: true } } },
} as const;

const PAGOS_DE_PRUEBA = {
  where: { es_de_prueba: true, estado: EstadoPago.APROBADO },
  select: { monto_centavos: true },
} as const;
const sumaDe = (pagos: { monto_centavos: number }[]) =>
  sumar(pagos.map((p) => p.monto_centavos));

/**
 * Lecturas propias del asistente (IA2-BV5), con `select` explícito: solo lo que se le muestra a la persona, sin
 * cédula, teléfono, correo ni rutas, y sin firmar archivos. El dueño es SIEMPRE el id del token.
 */
@Injectable()
export class LecturasAsistenteService {
  constructor(private readonly prisma: PrismaService) {}

  /** El nombre sale de la copia del contrato, nunca del perfil global. Lo ajeno es null. */
  async contratoDelArrendador(
    arrendadorId: string,
    contratoId: string,
  ): Promise<ReferenciaContrato | null> {
    const c = await this.prisma.contrato.findFirst({
      where: {
        id: contratoId,
        unidad: { inmueble: { arrendador_id: arrendadorId } },
      },
      select: {
        inquilino_nombre: true,
        unidad: SELECT_LUGAR,
        pagos: PAGOS_DE_PRUEBA,
      },
    });
    return c
      ? {
          inquilino: c.inquilino_nombre,
          unidad: c.unidad.nombre,
          direccion: c.unidad.inmueble.direccion,
          de_prueba_centavos: sumaDe(c.pagos),
        }
      : null;
  }

  /** Solo un contrato suyo, vinculado y no cancelado (404 en cualquier otro caso). */
  async contratoDelInquilino(
    inquilinoId: string,
    contratoId: string,
  ): Promise<ReferenciaContrato> {
    const c = await contratoVinculadoDelInquilino(
      this.prisma,
      inquilinoId,
      contratoId,
      { unidad: SELECT_LUGAR, pagos: PAGOS_DE_PRUEBA },
    );
    return {
      unidad: c.unidad.nombre,
      direccion: c.unidad.inmueble.direccion,
      de_prueba_centavos: sumaDe(c.pagos),
    };
  }

  /** Todos sus contratos vinculados y no cancelados, con lo justo para su cuenta. Una sola consulta. */
  contratosDelInquilino(inquilinoId: string) {
    return this.prisma.contrato.findMany({
      where: {
        inquilino_id: inquilinoId,
        vinculado_en: { not: null },
        estado: { not: EstadoContrato.CANCELADO },
      },
      select: {
        ...SELECT_PARA_CUENTA,
        id: true,
        creado_en: true,
        saldo_anterior_centavos: true,
        unidad: SELECT_LUGAR,
        pagos: {
          select: {
            periodo: true,
            estado: true,
            monto_centavos: true,
            medio: true,
            concepto: true,
            fecha_reportada: true,
            creado_en: true,
          },
        },
      },
    });
  }

  /** Hasta cuándo va cada contrato vigente suyo. */
  plazosDelInquilino(inquilinoId: string) {
    return this.prisma.contrato.findMany({
      where: {
        inquilino_id: inquilinoId,
        vinculado_en: { not: null },
        estado: EstadoContrato.ACTIVO,
      },
      orderBy: [{ fecha_fin: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        fecha_fin: true,
        tipo_plantilla: true,
        unidad: SELECT_LUGAR,
      },
    });
  }

  solicitudesDelArrendador(
    arrendadorId: string,
    estado?: EstadoSolicitudMantenimiento,
  ) {
    return this.solicitudes({
      arrendador_id: arrendadorId,
      ...(estado ? { estado } : {}),
    });
  }

  /**
   * Las mismas de `GET /inquilino/solicitudes`: suyas y de unidades con un contrato suyo vinculado. Con
   * `contratoId`, las de la unidad de ese contrato (404 si no es suyo).
   */
  async solicitudesDelInquilino(inquilinoId: string, contratoId?: string) {
    const contrato = contratoId
      ? await contratoVinculadoDelInquilino(
          this.prisma,
          inquilinoId,
          contratoId,
          { unidad_id: true },
        )
      : null;
    return this.solicitudes({
      inquilino_id: inquilinoId,
      ...(contrato ? { unidad_id: contrato.unidad_id } : {}),
      unidad: {
        contratos: {
          some: { inquilino_id: inquilinoId, vinculado_en: { not: null } },
        },
      },
    });
  }

  /** Abiertas primero y, dentro de cada grupo, las más urgentes y recientes arriba. */
  private async solicitudes(where: Prisma.SolicitudMantenimientoWhereInput) {
    const leer = (estados: EstadoSolicitudMantenimiento[]) =>
      this.prisma.solicitudMantenimiento.findMany({
        where: { AND: [where, { estado: { in: estados } }] },
        select: {
          descripcion: true,
          urgencia: true,
          estado: true,
          creado_en: true,
          unidad: SELECT_LUGAR,
        },
        // El orden del enum en la base es BAJO, MEDIO, ALTO.
        orderBy: [{ urgencia: 'desc' }, { creado_en: 'desc' }],
        take: MAXIMO_SOLICITUDES,
      });
    const [abiertas, resueltas, conteos] = await Promise.all([
      leer(ABIERTAS),
      leer([EstadoSolicitudMantenimiento.RESUELTO]),
      this.prisma.solicitudMantenimiento.groupBy({
        by: ['estado', 'urgencia'],
        where,
        _count: { _all: true },
      }),
    ]);
    const contar = (filas: typeof conteos) =>
      filas.reduce((suma, f) => suma + f._count._all, 0);
    const filasAbiertas = conteos.filter((f) => ABIERTAS.includes(f.estado));
    return {
      total: contar(conteos),
      abiertas: contar(filasAbiertas),
      urgentes: contar(filasAbiertas.filter((f) => f.urgencia === 'ALTO')),
      solicitudes: [...abiertas, ...resueltas].slice(0, MAXIMO_SOLICITUDES),
    };
  }

  /** Sus unidades con lo justo para un borrador de contrato y los contratos que las ocupan. */
  unidadesParaContrato(arrendadorId: string) {
    return this.prisma.unidad.findMany({
      where: { inmueble: { arrendador_id: arrendadorId } },
      select: {
        id: true,
        nombre: true,
        tipo: true,
        uso_permitido: true,
        inmueble: { select: { id: true, direccion: true } },
        contratos: {
          where: { estado: { in: ESTADOS_QUE_OCUPAN } },
          select: SELECT_PARA_TRASLAPE,
        },
      },
      orderBy: [{ inmueble: { direccion: 'asc' } }, { nombre: 'asc' }],
    });
  }

  /** Donde puede pedir un arreglo: contratos suyos, vinculados y ACTIVOS (la misma regla de crear la solicitud). */
  contratosActivosDelInquilino(inquilinoId: string) {
    return this.prisma.contrato.findMany({
      where: {
        inquilino_id: inquilinoId,
        vinculado_en: { not: null },
        estado: EstadoContrato.ACTIVO,
      },
      select: {
        id: true,
        unidad: {
          select: {
            id: true,
            nombre: true,
            inmueble: { select: { direccion: true } },
          },
        },
      },
      orderBy: { creado_en: 'desc' },
    });
  }

  inmueblesDelArrendador(arrendadorId: string) {
    return this.prisma.inmueble.findMany({
      where: { arrendador_id: arrendadorId },
      select: {
        direccion: true,
        ciudad: true,
        unidades: {
          select: {
            id: true,
            nombre: true,
            tipo: true,
            canon_base_centavos: true,
          },
          orderBy: { nombre: 'asc' },
        },
      },
      orderBy: { direccion: 'asc' },
    });
  }
}
