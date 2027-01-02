import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { EstadoEnvioPush, Prisma, RolSolicitante } from '@prisma/client';
import { DE_ACCESOS_VIVOS } from '../ayudante/copiar-alerta';
import { PrismaService } from '../prisma/prisma.service';
import {
  CANAL_PUSH,
  type CanalPush,
  type ErrorDeMensaje,
  FalloPush,
  MAXIMO_POR_GRUPO,
  type MensajePush,
} from './canal-push.interface';
import { AVISOS, esDeNoche, puedeSalirDeNoche } from './reglas-aviso';

const MINUTO_MS = 60_000;
/** Un aviso de hace más de un día ya no sirve en el celular: sigue en la app. */
const VIGENCIA_MS = 24 * 60 * MINUTO_MS;
const MAX_INTENTOS = 3;
const ESPERA_PARA_REPETIR_MS = MINUTO_MS;
/** El proveedor pide esperar antes de preguntar si llegó. */
const ESPERA_DEL_RECIBO_MS = 15 * MINUTO_MS;
const ALERTAS_POR_PAGINA = 200;
const RECIBOS_POR_PETICION = 300;

const SELECT_DUENO = {
  select: {
    dispositivos_push: {
      where: { activo: true },
      select: { id: true, codigo: true, registrado_en: true },
    },
    preferencias_aviso: { where: { activo: false }, select: { grupo: true } },
  },
} as const;

const SELECT_ALERTA = {
  id: true,
  tipo: true,
  creado_en: true,
  arrendador: SELECT_DUENO,
  inquilino: SELECT_DUENO,
  solicitud_mantenimiento: { select: { urgencia: true } },
  envios_push: {
    select: {
      id: true,
      dispositivo_id: true,
      estado: true,
      intentos: true,
      actualizado_en: true,
    },
  },
} as const satisfies Prisma.AlertaSelect;

type AlertaPorAvisar = Prisma.AlertaGetPayload<{
  select: typeof SELECT_ALERTA;
}>;

interface Pendiente {
  dispositivo_id: string;
  /** El envío que falló antes; sin él es el primero. */
  anterior?: string;
  mensaje: MensajePush;
}

interface EnMano {
  envio_id: string;
  dispositivo_id: string;
  intentos: number;
  mensaje: MensajePush;
}

export interface ResultadoDespacho {
  enviados: number;
  fallidos: number;
  por_repetir: number;
}

/**
 * Manda al celular las alertas que ya existen en la app (BK1 F7). El envío se aparta en la base ANTES de salir: si dos
 * despachos compiten, solo uno se queda con cada pareja de alerta y celular. Nunca corre dentro de una transacción.
 */
@Injectable()
export class DespachoService implements OnModuleDestroy {
  private readonly logger = new Logger(DespachoService.name);
  private corriendo: Promise<void> | null = null;
  private otraVuelta = false;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(CANAL_PUSH) private readonly canal: CanalPush,
  ) {}

  disponible(): boolean {
    return this.canal.disponible();
  }

  /** En segundo plano y de a uno por proceso: lo que llega mientras corre se atiende en otra vuelta. */
  despacharLuego(): void {
    if (!this.disponible()) return;
    if (this.corriendo) {
      this.otraVuelta = true;
      return;
    }
    this.corriendo = this.vueltas().finally(() => {
      this.corriendo = null;
    });
  }

  /** Espera a que termine lo que esté en segundo plano. */
  async enReposo(): Promise<void> {
    while (this.corriendo) await this.corriendo;
  }

  onModuleDestroy() {
    return this.enReposo();
  }

  private async vueltas() {
    do {
      this.otraVuelta = false;
      try {
        await this.despachar(new Date());
      } catch (error) {
        this.logger.error(
          'No se pudieron despachar los avisos al celular.',
          error instanceof Error ? error.stack : String(error),
        );
      }
    } while (this.otraVuelta);
  }

  async despachar(ahora: Date): Promise<ResultadoDespacho> {
    const resultado = { enviados: 0, fallidos: 0, por_repetir: 0 };
    if (!this.disponible()) return resultado;
    await this.revisarRecibos(ahora);

    let cursor: string | undefined;
    for (;;) {
      const alertas = await this.alertasDesde(ahora, cursor);
      const pendientes = alertas.flatMap((a) => this.pendientesDe(a, ahora));
      for (let i = 0; i < pendientes.length; i += MAXIMO_POR_GRUPO) {
        const grupo = await this.apartar(
          pendientes.slice(i, i + MAXIMO_POR_GRUPO),
          ahora,
        );
        if (grupo.length > 0) await this.enviar(grupo, ahora, resultado);
      }
      if (alertas.length < ALERTAS_POR_PAGINA) return resultado;
      cursor = alertas[alertas.length - 1].id;
    }
  }

  private alertasDesde(ahora: Date, cursor?: string) {
    const conCelular = { dispositivos_push: { some: { activo: true } } };
    return this.prisma.alerta.findMany({
      where: {
        creado_en: { gt: new Date(ahora.getTime() - VIGENCIA_MS) },
        leida: false,
        OR: [{ arrendador: conCelular }, { inquilino: conCelular }],
        AND: DE_ACCESOS_VIVOS,
      },
      orderBy: [{ creado_en: 'asc' }, { id: 'asc' }],
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      take: ALERTAS_POR_PAGINA,
      select: SELECT_ALERTA,
    });
  }

  private pendientesDe(alerta: AlertaPorAvisar, ahora: Date): Pendiente[] {
    const rol = alerta.arrendador
      ? RolSolicitante.ARRENDADOR
      : RolSolicitante.INQUILINO;
    const dueno = alerta.arrendador ?? alerta.inquilino;
    const aviso = AVISOS[alerta.tipo];
    if (
      !dueno ||
      dueno.preferencias_aviso.some(({ grupo }) => grupo === aviso[rol]) ||
      (esDeNoche(ahora) &&
        !puedeSalirDeNoche(
          rol,
          alerta.tipo,
          alerta.solicitud_mantenimiento?.urgencia,
        ))
    ) {
      return [];
    }
    const repetibleHasta = new Date(ahora.getTime() - ESPERA_PARA_REPETIR_MS);
    return dueno.dispositivos_push.flatMap((dispositivo) => {
      const anterior = alerta.envios_push.find(
        ({ dispositivo_id }) => dispositivo_id === dispositivo.id,
      );
      const espera =
        anterior &&
        (anterior.estado !== EstadoEnvioPush.POR_REPETIR ||
          anterior.actualizado_en > repetibleHasta);
      if (espera || alerta.creado_en < dispositivo.registrado_en) return [];
      return [
        {
          dispositivo_id: dispositivo.id,
          anterior: anterior?.id,
          mensaje: {
            para: dispositivo.codigo,
            titulo: aviso.titulo,
            cuerpo: aviso.cuerpo,
            alerta_id: alerta.id,
          },
        },
      ];
    });
  }

  /** Se queda solo con los que este despacho logró apartar; los demás ya los tiene otro. */
  private async apartar(
    pendientes: Pendiente[],
    ahora: Date,
  ): Promise<EnMano[]> {
    const nuevos = await this.prisma.envioPush.createManyAndReturn({
      data: pendientes
        .filter(({ anterior }) => !anterior)
        .map(({ dispositivo_id, mensaje }) => ({
          alerta_id: mensaje.alerta_id,
          dispositivo_id,
          estado: EstadoEnvioPush.ENVIANDO,
          creado_en: ahora,
          actualizado_en: ahora,
        })),
      skipDuplicates: true,
    });
    const repetidos = await this.prisma.envioPush.updateManyAndReturn({
      where: {
        id: { in: pendientes.flatMap(({ anterior }) => anterior ?? []) },
        estado: EstadoEnvioPush.POR_REPETIR,
      },
      data: {
        estado: EstadoEnvioPush.ENVIANDO,
        intentos: { increment: 1 },
        actualizado_en: ahora,
      },
    });
    const clave = (alerta: string, dispositivo: string) =>
      `${alerta}:${dispositivo}`;
    const mios = new Map(
      [...nuevos, ...repetidos].map((envio) => [
        clave(envio.alerta_id, envio.dispositivo_id),
        envio,
      ]),
    );
    return pendientes.flatMap(({ dispositivo_id, mensaje }) => {
      const envio = mios.get(clave(mensaje.alerta_id, dispositivo_id));
      return envio
        ? [
            {
              envio_id: envio.id,
              dispositivo_id,
              intentos: envio.intentos,
              mensaje,
            },
          ]
        : [];
    });
  }

  private async enviar(
    grupo: EnMano[],
    ahora: Date,
    resultado: ResultadoDespacho,
  ) {
    let respuestas: ({ ticket: string } | { error: ErrorDeMensaje })[];
    try {
      const recibidas = await this.canal.enviar(
        grupo.map(({ mensaje }) => mensaje),
      );
      respuestas = grupo.map((_envio, i) => recibidas[i]);
    } catch (error) {
      const repetir = error instanceof FalloPush && error.reintentable;
      this.logger.warn(
        `No salió un grupo de ${grupo.length} aviso(s): ${
          error instanceof FalloPush ? error.message : 'error inesperado'
        }${repetir ? ' Se repetirá.' : ''}`,
      );
      respuestas = grupo.map(() => ({
        error: repetir ? 'DEMASIADOS' : 'RECHAZADO',
      }));
    }

    for (const [i, envio] of grupo.entries()) {
      const respuesta = respuestas[i];
      if ('ticket' in respuesta) {
        resultado.enviados += 1;
        await this.marcar(envio.envio_id, ahora, {
          estado: EstadoEnvioPush.ENVIADO,
          ticket: respuesta.ticket,
        });
        continue;
      }
      const repetir =
        respuesta.error === 'DEMASIADOS' && envio.intentos < MAX_INTENTOS;
      resultado[repetir ? 'por_repetir' : 'fallidos'] += 1;
      await this.marcar(envio.envio_id, ahora, {
        estado: repetir ? EstadoEnvioPush.POR_REPETIR : EstadoEnvioPush.FALLIDO,
      });
      if (respuesta.error === 'SIN_DISPOSITIVO') {
        await this.apagar(envio.dispositivo_id, ahora);
      }
    }
  }

  private async revisarRecibos(ahora: Date) {
    const envios = await this.prisma.envioPush.findMany({
      where: {
        estado: EstadoEnvioPush.ENVIADO,
        ticket: { not: null },
        actualizado_en: {
          gt: new Date(ahora.getTime() - VIGENCIA_MS),
          lte: new Date(ahora.getTime() - ESPERA_DEL_RECIBO_MS),
        },
      },
      orderBy: { actualizado_en: 'asc' },
      take: RECIBOS_POR_PETICION,
      select: {
        id: true,
        ticket: true,
        dispositivo_id: true,
        actualizado_en: true,
      },
    });
    if (envios.length === 0) return;
    try {
      const recibos = await this.canal.recibos(
        envios.flatMap(({ ticket }) => ticket ?? []),
      );
      for (const envio of envios) {
        const recibo = recibos.get(envio.ticket ?? '');
        if (!recibo) continue;
        await this.marcar(envio.id, ahora, {
          estado: recibo.ok
            ? EstadoEnvioPush.ENTREGADO
            : EstadoEnvioPush.FALLIDO,
        });
        if (!recibo.ok && recibo.error === 'SIN_DISPOSITIVO') {
          await this.apagar(envio.dispositivo_id, envio.actualizado_en);
        }
      }
    } catch (error) {
      this.logger.warn(
        `No se pudieron leer los recibos de los avisos: ${
          error instanceof FalloPush ? error.message : 'error inesperado'
        }`,
      );
    }
  }

  /** `updateMany`: si mientras tanto la persona quitó el celular, no hay nada que marcar. */
  private marcar(
    id: string,
    ahora: Date,
    data: { estado: EstadoEnvioPush; ticket?: string },
  ) {
    return this.prisma.envioPush.updateMany({
      where: { id },
      data: { ...data, actualizado_en: ahora },
    });
  }

  /** Un recibo atrasado no apaga un celular que se volvió a registrar después de ese envío. */
  private apagar(id: string, enviadoEn: Date) {
    return this.prisma.dispositivoPush.updateMany({
      where: { id, registrado_en: { lte: enviadoEn } },
      data: { activo: false },
    });
  }
}
