import { applyDecorators, UseInterceptors } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiProduces,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { interceptorArchivosValidados } from '../common/interceptor-archivos';
import {
  TAMANO_MAXIMO_COMPROBANTE,
  TIPOS_ARCHIVO_COMPROBANTE,
} from '../common/limites-archivo.constants';
import { ApiCuerpoConArchivos } from '../servicio/api-factura';
import {
  AnotarGastoDto,
  CorregirGastoDto,
  GastoDetalleDto,
} from './dto/gasto.dto';

const ConArchivo = (dto: new () => object, description: string) =>
  applyDecorators(
    UseInterceptors(
      interceptorArchivosValidados(
        ['archivo'],
        TIPOS_ARCHIVO_COMPROBANTE,
        TAMANO_MAXIMO_COMPROBANTE,
      ),
    ),
    ApiCuerpoConArchivos(dto, {
      archivo: `${description} JPEG, PNG o PDF, hasta 10 MB.`,
    }),
  );
const REPETIDO =
  'POSIBLE_GASTO_REPETIDO: es de categoría ARREGLO y tiene el valor, el inmueble y el mes de un arreglo que ya se suma solo; `detalles` trae `solicitud_id`, `dia`, `costo_centavos` y `gastado_centavos`. Se confirma con `confirmar_repetido: true`';

export const ApiAnotarGasto = () =>
  applyDecorators(
    ConArchivo(AnotarGastoDto, 'Opcional: la factura.'),
    ApiOperation({
      summary: 'Anotar un gasto',
      description:
        'Solo lo ve quien lo anota. No cambia la cuenta de ningún contrato. Un arreglo de la app con costo se suma solo: no hace falta anotarlo.',
    }),
    ApiHeader({
      name: 'Idempotency-Key',
      required: false,
      description:
        'Clave de idempotencia (8 a 128 caracteres [A-Za-z0-9_-]). Misma clave y mismo contenido devuelve el mismo gasto con `Idempotent-Replayed: true`.',
    }),
    ApiCreatedResponse({ type: GastoDetalleDto }),
    ApiBadRequestResponse({
      description: 'VALIDACION o IDEMPOTENCY_KEY_INVALIDA.',
    }),
    ApiNotFoundResponse({
      description:
        'El inmueble no existe o no es suyo, o la unidad no es de ese inmueble.',
    }),
    ApiConflictResponse({
      description: `${REPETIDO}. O SOLICITUD_EN_PROCESO.`,
    }),
    ApiUnprocessableEntityResponse({
      description: 'IDEMPOTENCY_KEY_REUTILIZADA.',
    }),
  );

export const ApiCorregirGasto = () =>
  applyDecorators(
    ConArchivo(CorregirGastoDto, 'Reemplaza el que tenga.'),
    ApiOperation({
      summary: 'Corregir un gasto',
      description: 'Lo que no llega queda como estaba. También acepta JSON.',
    }),
    ApiOkResponse({ type: GastoDetalleDto }),
    ApiBadRequestResponse({
      description: 'VALIDACION, SIN_CAMPOS o ARCHIVO_Y_QUITAR.',
    }),
    ApiNotFoundResponse({
      description:
        'El gasto o el inmueble no existe o no es suyo, o la unidad no es de ese inmueble.',
    }),
    ApiConflictResponse({
      description: `GASTO_ANULADO: uno anulado no se corrige. O ${REPETIDO}.`,
    }),
  );

export const ApiDescarga = (summary: string, tipo: string, como: string) =>
  applyDecorators(
    ApiOperation({
      summary,
      description: `${como} Se hace al pedirlo y no se guarda.`,
    }),
    ApiProduces(tipo),
    ApiOkResponse({ schema: { type: 'string', format: 'binary' } }),
    ApiAnioInvalido(),
  );

export const ApiAnioInvalido = () =>
  ApiBadRequestResponse({ description: 'VALIDACION o ANIO_FUTURO.' });
