import { Inject, Injectable } from '@nestjs/common';
import { ProveedorPagoEnLinea } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { huellaDe } from './codigo';
import {
  CONFIGURACION_PAGO_EN_LINEA,
  type ConfiguracionPagoEnLinea,
} from './configuracion';
import { SIN_TERMINAR } from './en-curso';
import type { PagoDeLaPagina } from './pagina-de-prueba';
import { ResolverIntentoService } from './resolver-intento.service';

/** La pasarela de mentira (BK4 J6): sin sesión, la única llave es el código de un solo uso. Leer no escribe nada. */
@Injectable()
export class PaginaDePruebaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly resolver: ResolverIntentoService,
    @Inject(CONFIGURACION_PAGO_EN_LINEA)
    private readonly config: ConfiguracionPagoEnLinea,
  ) {}

  /** null, sin distinguir la causa: apagado aquí o por quien arrienda, vencido, usado, cancelado o inventado. */
  async leer(
    referencia: string,
    codigo: unknown,
  ): Promise<PagoDeLaPagina | null> {
    const codigo_hash = huellaDe(codigo);
    if (this.config.modo !== 'de_mentira' || codigo_hash === null) return null;
    const intento = await this.prisma.intentoPagoEnLinea.findFirst({
      where: {
        codigo_hash,
        referencia,
        proveedor: ProveedorPagoEnLinea.DE_MENTIRA,
        estado: { in: SIN_TERMINAR },
        vence_en: { gt: new Date() },
        contrato: {
          arrendador: { acepta_pago_en_linea: true, baja_en: null },
        },
        inquilino: { baja_en: null },
      },
      select: {
        referencia: true,
        concepto: true,
        periodo: true,
        valor_centavos: true,
        creado_en: true,
      },
    });
    if (!intento) return null;
    const { periodo, creado_en, ...resto } = intento;
    return {
      ...resto,
      codigo: codigo as string,
      // Sin mes, el texto no lo nombra.
      periodo: periodo ?? creado_en,
    };
  }

  /** Gasta el código y termina el pago en la misma transacción. Dos envíos a la vez dejan uno solo. */
  async terminar(
    pago: PagoDeLaPagina,
    resultado: 'APROBADO' | 'RECHAZADO',
  ): Promise<void> {
    await this.resolver.aplicar({
      referencia: pago.referencia,
      valor_centavos: pago.valor_centavos,
      moneda: 'COP',
      estado: resultado === 'APROBADO' ? 'APPROVED' : 'DECLINED',
      transaccion_id: null,
      codigo_hash: huellaDe(pago.codigo)!,
    });
  }
}
