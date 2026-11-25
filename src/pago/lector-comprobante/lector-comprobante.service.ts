import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { contratoVinculadoDelInquilino } from '../../common/contrato-vinculado-inquilino';
import {
  periodosDelContrato,
  SELECT_PARA_ESTADO_CUENTA,
} from '../../common/recalcular-estado-pago';
import { referenciaPago } from '../../common/referencia-pago.util';
import { IaService } from '../../ia/ia.service';
import { PrismaService } from '../../prisma/prisma.service';
import {
  exigirContratoAdmitePagos,
  resolverPeriodoDePago,
} from '../resolver-periodo-pago';
import {
  armarRespuestaLectura,
  type RespuestaLecturaComprobante,
} from './armar-respuesta-lectura';
import { TAREA_LEER_COMPROBANTE, TIEMPO_MAXIMO_LECTURA_MS } from './constantes';
import type { LeerComprobanteDto } from './dto/leer-comprobante.dto';
import {
  INSTRUCCION_LEER_COMPROBANTE,
  LecturaCrudaIa,
  TEXTO_LEER_COMPROBANTE,
} from './instruccion-lectura';

const SELECT_CONTRATO_PARA_LECTURA = {
  ...SELECT_PARA_ESTADO_CUENTA,
  id: true,
} as const satisfies Prisma.ContratoSelect;

function diaIso(fecha: Date): string {
  return fecha.toISOString().slice(0, 10);
}

/**
 * Lector de comprobantes (RP19-A): el inquilino sube la foto ANTES de reportar el pago y la IA solo
 * transcribe lo que ve. No guarda nada (ni la imagen ni la lectura), no toca ningún pago y no decide: el
 * semáforo es informativo. Si la IA falla (apagada, cuota, proveedor ocupado), el error de `IaService`
 * sube tal cual y la app sigue en modo manual; `POST /pagos` no cambia.
 *
 * Ni la imagen ni lo que el modelo devolvió llegan a logs, errores o `UsoIa` (esta clase no registra
 * nada: `IaService` solo guarda metadatos).
 */
@Injectable()
export class LectorComprobanteService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ia: IaService,
    private readonly config: ConfigService,
  ) {}

  async leer(
    inquilinoId: string,
    dto: LeerComprobanteDto,
    comprobante: Express.Multer.File,
  ): Promise<RespuestaLecturaComprobante> {
    // Pertenencia (404 sin distinguir la causa) y período: ANTES de gastar una llamada a la IA.
    const contrato = await contratoVinculadoDelInquilino(
      this.prisma,
      inquilinoId,
      dto.contratoId,
      SELECT_CONTRATO_PARA_LECTURA,
    );
    exigirContratoAdmitePagos(contrato);
    const periodo = resolverPeriodoDePago(
      periodosDelContrato(contrato),
      dto.periodo,
      contrato.estado,
    );

    const resultado = await this.ia.generarJson({
      tarea: TAREA_LEER_COMPROBANTE,
      usuarioId: inquilinoId,
      instruccionSistema: INSTRUCCION_LEER_COMPROBANTE,
      texto: TEXTO_LEER_COMPROBANTE,
      imagen: { datos: comprobante.buffer, tipoMime: comprobante.mimetype },
      esquema: LecturaCrudaIa,
      tiempoMaximoMs: TIEMPO_MAXIMO_LECTURA_MS,
    });

    const reportado =
      dto.monto_centavos !== undefined || dto.fecha_reportada !== undefined
        ? {
            monto_centavos: dto.monto_centavos ?? null,
            fecha: dto.fecha_reportada ? diaIso(dto.fecha_reportada) : null,
          }
        : null;

    return armarRespuestaLectura({
      crudo: { ...resultado.datos },
      reportado,
      esperado: {
        periodo: diaIso(periodo.periodo),
        // Saldo pendiente: el canon del período menos lo ya aprobado (el canon completo sin parciales).
        monto_centavos:
          periodo.canon_vigente_centavos - periodo.monto_aprobado_centavos,
        referencia: referenciaPago(
          this.config.getOrThrow<string>('JWT_SECRET'),
          contrato.id,
          periodo.periodo,
        ),
        fecha: null,
      },
      desdeCache: resultado.desdeCache,
    });
  }
}
