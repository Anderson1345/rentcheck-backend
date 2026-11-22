import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

export type ResultadoUsoIa = 'OK' | 'CACHE' | 'ERROR' | 'CUOTA' | 'TIEMPO';

/** Resultados que cuentan para la cuota: intentos que llegaron al proveedor. */
export const RESULTADOS_QUE_CUENTAN: readonly ResultadoUsoIa[] = [
  'OK',
  'ERROR',
  'TIEMPO',
];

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
  /** Intentos que llegaron al proveedor en [desde, hasta); de un usuario o de todos. */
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
        resultado: { in: [...RESULTADOS_QUE_CUENTAN] },
        creado_en: { gte: filtro.desde, lt: filtro.hasta },
        ...(filtro.usuarioId !== undefined
          ? { usuario_id: filtro.usuarioId }
          : {}),
      },
    });
  }
}
