import { Inject, Injectable, Logger } from '@nestjs/common';
import { ResultadoEventoPago } from '@prisma/client';
import { createHash } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service';
import {
  CONFIGURACION_PAGO_EN_LINEA,
  type ConfiguracionPagoEnLinea,
} from './configuracion';
import { extraerTransaccionDeEvento } from './evento-wompi';
import { verificarChecksumEvento } from './firma-wompi';
import { consultarTransaccion, PasarelaSinRespuesta } from './pasarela-wompi';
import { leerReferenciaPago } from './referencia-pago';
import { ResolverIntentoService } from './resolver-intento.service';

const huella = (texto: string) =>
  createHash('sha256').update(texto).digest('hex');

/**
 * Los avisos de la pasarela de prueba (BK4 J6). El aviso solo dice «mira esta transacción»: la verdad es lo que contesta el
 * proveedor al preguntarle. Nada de aquí le cuenta a quien llama qué pasó, y en los registros no queda ni el cuerpo ni la firma.
 */
@Injectable()
export class EventoPagoService {
  private readonly logger = new Logger(EventoPagoService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly resolver: ResolverIntentoService,
    @Inject(CONFIGURACION_PAGO_EN_LINEA)
    private readonly config: ConfiguracionPagoEnLinea,
  ) {}

  /** Falso solo si el aviso es bueno y no se pudo procesar: que lo repitan. No lanza ni dice por qué. */
  async recibir(cuerpo: unknown, firma: unknown): Promise<boolean> {
    try {
      await this.procesar(cuerpo, firma);
      return true;
    } catch (error) {
      if (error instanceof PasarelaSinRespuesta) {
        this.logger.warn(
          'La pasarela de prueba no contestó; el pago se vuelve a revisar después.',
        );
        return false;
      }
      this.logger.error(
        `No se pudo procesar un aviso de la pasarela de prueba: ${error instanceof Error ? error.name : 'Error'}`,
      );
      return false;
    }
  }

  private async procesar(cuerpo: unknown, firma: unknown): Promise<void> {
    if (this.config.modo !== 'wompi_pruebas') return;
    const { llaves } = this.config;
    if (firma !== undefined && typeof firma !== 'string') return;
    const firmado = verificarChecksumEvento({
      evento: cuerpo,
      checksumEncabezado: firma,
      secretoEventos: llaves.eventos,
    });
    if (!firmado) return;
    const leido = extraerTransaccionDeEvento(cuerpo);
    if (!leido.ok) return;
    const { datos } = leido;

    // Con todo lo que dice, también lo que la firma no cubre: uno alterado no ocupa el lugar del bueno.
    const { timestamp } = cuerpo as { timestamp: number };
    const evento_id = huella(JSON.stringify([datos, timestamp]));
    const { count } = await this.prisma.eventoPagoEnLinea.createMany({
      data: [
        {
          evento_id,
          huella: huella(JSON.stringify(cuerpo)),
          resultado: ResultadoEventoPago.SIN_EFECTO,
        },
      ],
      skipDuplicates: true,
    });
    if (count === 0) return;
    try {
      const intento = leerReferenciaPago(datos.referencia)
        ? await this.prisma.intentoPagoEnLinea.findUnique({
            where: { referencia: datos.referencia },
            select: { id: true, valor_centavos: true, referencia: true },
          })
        : null;
      const resultado = await this.segunElProveedor(intento, datos);
      await this.prisma.eventoPagoEnLinea.update({
        where: { evento_id },
        data: { resultado, intento_id: intento?.id },
      });
    } catch (error) {
      // Quedó sin procesar: si lo repiten, se intenta otra vez.
      await this.prisma.eventoPagoEnLinea.deleteMany({ where: { evento_id } });
      throw error;
    }
  }

  /** El aviso y el proveedor tienen que decir lo mismo de un pago nuestro: la firma no cubre todos los campos del aviso. */
  private async segunElProveedor(
    intento: { valor_centavos: number; referencia: string } | null,
    datos: { transaccionId: string; montoCentavos: number },
  ): Promise<ResultadoEventoPago> {
    if (
      this.config.modo !== 'wompi_pruebas' ||
      intento?.valor_centavos !== datos.montoCentavos
    ) {
      return ResultadoEventoPago.NO_COINCIDE;
    }
    const dicho = await consultarTransaccion(
      datos.transaccionId,
      this.config.llaves,
    );
    return dicho?.referencia === intento.referencia
      ? this.resolver.aplicar(dicho)
      : ResultadoEventoPago.NO_COINCIDE;
  }
}
