import {
  applyDecorators,
  HttpCode,
  HttpStatus,
  UseInterceptors,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBody,
  ApiConflictResponse,
  ApiConsumes,
  ApiCreatedResponse,
  ApiExtraModels,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiPayloadTooLargeResponse,
  ApiUnprocessableEntityResponse,
  ApiUnsupportedMediaTypeResponse,
  getSchemaPath,
} from '@nestjs/swagger';
import {
  type ArchivosPorCampo,
  interceptorArchivosValidados,
} from '../common/interceptor-archivos';
import {
  TAMANO_MAXIMO_COMPROBANTE,
  TIPOS_ARCHIVO_COMPROBANTE,
} from '../common/limites-archivo.constants';
import {
  FacturaServicioDto,
  PagarFacturaDto,
  SubirFacturaDto,
} from './dto/servicio.dto';
import {
  type ArchivosFactura,
  CAMPOS_ARCHIVO_FACTURA,
} from './factura-servicio.service';

const archivo = (description: string) =>
  `${description} JPEG, PNG o PDF, hasta 10 MB.`;

/** El cuerpo con sus archivos: los campos salen del DTO, así Swagger no se queda atrás. */
export function ApiCuerpoConArchivos(
  dto: new () => object,
  archivos: Record<string, string>,
) {
  return applyDecorators(
    ApiConsumes('multipart/form-data'),
    ApiExtraModels(dto),
    ApiBody({
      schema: {
        allOf: [
          { $ref: getSchemaPath(dto) },
          {
            type: 'object',
            properties: Object.fromEntries(
              Object.entries(archivos).map(([campo, description]) => [
                campo,
                { type: 'string', format: 'binary', description },
              ]),
            ),
          },
        ],
      },
    }),
    ApiPayloadTooLargeResponse({ description: 'CARGA_DEMASIADO_GRANDE.' }),
    ApiUnsupportedMediaTypeResponse({
      description: 'ARCHIVO_CONTENIDO_INVALIDO.',
    }),
  );
}

export function ApiSubirFactura(deQue: string) {
  return applyDecorators(
    UseInterceptors(
      interceptorArchivosValidados(
        CAMPOS_ARCHIVO_FACTURA,
        TIPOS_ARCHIVO_COMPROBANTE,
        TAMANO_MAXIMO_COMPROBANTE,
      ),
    ),
    ApiOperation({
      summary: `Subir una factura de ${deQue}, pagada o no`,
      description:
        'Con `pagada_en` entra ya pagada a la empresa, en un solo paso. RentCheck no paga ni recauda. La deuda anterior va aparte y no se suma.',
    }),
    ApiHeader({
      name: 'Idempotency-Key',
      required: false,
      description:
        'Clave de idempotencia (8 a 128 caracteres [A-Za-z0-9_-]). Misma clave y mismo contenido devuelve la misma factura con `Idempotent-Replayed: true`.',
    }),
    ApiCuerpoConArchivos(SubirFacturaDto, {
      foto: archivo('La factura.'),
      comprobante: archivo('Comprobante del pago; pide `pagada_en`.'),
    }),
    ApiCreatedResponse({ type: FacturaServicioDto }),
    ApiBadRequestResponse({
      description:
        'VALIDACION, MES_FUTURO, MES_FUERA_DEL_CONTRATO, CONSUMO_INVALIDO, FECHA_DE_PAGO_REQUERIDA o IDEMPOTENCY_KEY_INVALIDA.',
    }),
    ApiConflictResponse({
      description:
        'FACTURA_REPETIDA, POSIBLE_FACTURA_REPETIDA (se confirma con `confirmar_repetida`), SERVICIO_NO_CORRESPONDE o SOLICITUD_EN_PROCESO.',
    }),
    ApiUnprocessableEntityResponse({
      description: 'IDEMPOTENCY_KEY_REUTILIZADA.',
    }),
  );
}

export function ApiPagarFactura(extra: string) {
  return applyDecorators(
    HttpCode(HttpStatus.OK),
    UseInterceptors(
      interceptorArchivosValidados(
        ['comprobante'],
        TIPOS_ARCHIVO_COMPROBANTE,
        TAMANO_MAXIMO_COMPROBANTE,
      ),
    ),
    ApiOperation({
      summary: 'Anotar que la factura se le pagó a la empresa',
      description: extra,
    }),
    ApiCuerpoConArchivos(PagarFacturaDto, {
      comprobante: archivo('Comprobante del pago.'),
    }),
    ApiOkResponse({ type: FacturaServicioDto }),
    ApiBadRequestResponse({
      description: 'VALIDACION o FECHA_DE_PAGO_REQUERIDA.',
    }),
    ApiConflictResponse({
      description:
        'FACTURA_YA_PAGADA, FACTURA_ANULADA, SERVICIO_NO_CORRESPONDE o FACTURA_CAMBIO.',
    }),
  );
}

export function archivosDe(
  archivos: ArchivosPorCampo | undefined,
): ArchivosFactura {
  return {
    foto: archivos?.foto?.[0],
    comprobante: archivos?.comprobante?.[0],
  };
}
