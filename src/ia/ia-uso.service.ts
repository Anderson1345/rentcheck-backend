import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export type ResultadoUsoIa = 'OK' | 'CACHE' | 'ERROR' | 'CUOTA' | 'TIEMPO';

/**
 * Qué intentos consumen la cuota diaria (RP10-A): solo los que el proveedor RESPONDIÓ.
 *  - `OK`: respondió y la respuesta sirvió.
 *  - `ERROR` CON tokens: respondió, pero con un JSON que no validó (el servicio anota tokens, 0 si el proveedor
 *    no los reporta). Gastó una llamada real.
 * NO cuentan: `CACHE`, `CUOTA` (se bloqueó por la cuota propia), `TIEMPO` y los `ERROR` SIN tokens (429 del
 * proveedor, 5xx, solicitud rechazada, respuesta ilegible): no hubo respuesta, así que el fallo del
 * proveedor no le gasta al usuario su cuota.
 *
 * LÍMITE: sin cambiar el esquema no hay un valor propio para "fallo del proveedor"; la ausencia de tokens en
 * un `ERROR` es lo que lo marca. Lo limpio sería un valor nuevo en `ResultadoUsoIa` (migración): ver RP10-A.
 */
export const FILTRO_INTENTOS_QUE_CUENTAN = [
  { resultado: 'OK' },
  { resultado: 'ERROR', tokens_entrada: { not: null } },
] as const;

/**
 * Lo único que se guarda de una llamada: metadatos. NUNCA el texto, la imagen ni la respuesta.
 */
export interface RegistroUso {
  usuarioId?: string;
  tarea: string;
  proveedor: string;
  modelo: string;
  resultado: ResultadoUsoIa;
  duracionMs: number;
  tokensEntrada?: number;
  tokensSalida?: number;
}

export interface AlmacenUsoIa {
  registrar(registro: RegistroUso): Promise<void>;
  /** Intentos que el proveedor respondió en [desde, hasta) (ver FILTRO_INTENTOS_QUE_CUENTAN); de un usuario o de todos. */
  contarIntentos(filtro: {
    usuarioId?: string;
    desde: Date;
    hasta: Date;
  }): Promise<number>;
}

@Injectable()
export class UsoIaService implements AlmacenUsoIa {
  constructor(private readonly prisma: PrismaService) {}

  async registrar(registro: RegistroUso): Promise<void> {
    await this.prisma.usoIa.create({
      data: {
        usuario_id: registro.usuarioId ?? null,
        tarea: registro.tarea,
        proveedor: registro.proveedor,
        modelo: registro.modelo,
        resultado: registro.resultado,
        duracion_ms: Math.max(0, Math.round(registro.duracionMs)),
        tokens_entrada: registro.tokensEntrada ?? null,
        tokens_salida: registro.tokensSalida ?? null,
        // Desde el servidor (no con el now() de la base): la cuota se mide con el mismo reloj.
        creado_en: new Date(),
      },
    });
  }

  contarIntentos(filtro: {
    usuarioId?: string;
    desde: Date;
    hasta: Date;
  }): Promise<number> {
    return this.prisma.usoIa.count({
      where: {
        OR: FILTRO_INTENTOS_QUE_CUENTAN.map((condicion) => ({ ...condicion })),
        creado_en: { gte: filtro.desde, lt: filtro.hasta },
        ...(filtro.usuarioId !== undefined
          ? { usuario_id: filtro.usuarioId }
          : {}),
      },
    });
  }
}
