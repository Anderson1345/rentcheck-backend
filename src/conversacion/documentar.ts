import { applyDecorators, HttpCode, HttpStatus } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOperation,
  ApiTooManyRequestsResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';

// Lo que se dice igual en las rutas de las dos partes.

export const ConClaveIdempotencia = () =>
  applyDecorators(
    ApiHeader({
      name: 'Idempotency-Key',
      required: false,
      description:
        'Clave de idempotencia (8 a 128 caracteres [A-Za-z0-9_-]). Misma clave y mismo contenido devuelve lo mismo, sin repetirlo, con `Idempotent-Replayed: true`.',
    }),
    ApiUnprocessableEntityResponse({
      description:
        'IDEMPOTENCY_KEY_REUTILIZADA: la misma clave con otro contenido.',
    }),
  );

const NO_PUEDES_ESCRIBIR =
  'NO_PUEDES_ESCRIBIR: la conversación está cerrada o, por cualquier otra razón, ya no se le puede escribir a esa persona.';

export const Conflicto = (...codigos: string[]) =>
  ApiConflictResponse({ description: codigos.join(' ') });
export const ConflictoAlEscribir = (...codigos: string[]) =>
  Conflicto(NO_PUEDES_ESCRIBIR, ...codigos);

const LIMITE = ApiTooManyRequestsResponse({
  description: 'DEMASIADAS_SOLICITUDES: espera un minuto.',
});

/** De un minuto: escribir seguido sí; llenar a alguien de mensajes, no. */
export const Escritura = (limit = 30) =>
  applyDecorators(Throttle({ default: { limit, ttl: 60_000 } }), LIMITE);

export const Listar = (description: string) =>
  applyDecorators(
    ApiOperation({ summary: 'Mis conversaciones', description }),
    ApiBadRequestResponse({ description: 'VALIDACION o CURSOR_INVALIDO.' }),
    ApiNotFoundResponse({ description: 'El portal está apagado.' }),
  );

export const VerDetalle = () =>
  applyDecorators(
    ApiOperation({
      summary: 'Una conversación con sus mensajes',
      description:
        'Sin parámetros, los últimos 30. Con `cursor`, los de más atrás. Con `despues_de`, hasta 100 de los que llegaron después de ese: para refrescar sin volver a cargar todo. Leerla no la marca como leída.',
    }),
    ApiBadRequestResponse({
      description:
        'CURSOR_INVALIDO: `cursor` o `despues_de` no es un mensaje de esta conversación. VALIDACION: vienen los dos.',
    }),
  );

export const Escribir = () =>
  applyDecorators(
    Escritura(),
    ConClaveIdempotencia(),
    ApiOperation({
      summary: 'Escribir un mensaje',
      description:
        'No se puede cambiar ni borrar después. A la otra persona le llega un solo aviso hasta que lea, no uno por mensaje.',
    }),
    ApiBadRequestResponse({
      description: 'VALIDACION o IDEMPOTENCY_KEY_INVALIDA.',
    }),
    ConflictoAlEscribir(
      'SOLICITUD_EN_PROCESO: la misma clave sigue en proceso.',
    ),
  );

export const MarcarLeida = () =>
  applyDecorators(
    HttpCode(HttpStatus.OK),
    ApiOperation({
      summary: 'Marcar leída',
      description:
        'Si no queda nada por leer, los avisos de esta conversación también quedan leídos.',
    }),
    ApiBadRequestResponse({
      description: 'VALIDACION: `hasta` no es un mensaje de esta conversación.',
    }),
  );

export const CompartirWhatsapp = () =>
  applyDecorators(
    Escritura(),
    HttpCode(HttpStatus.OK),
    ApiOperation({
      summary: 'Compartir mi WhatsApp en esta conversación',
      description:
        'La otra persona ve el celular que tengas en tu cuenta. Solo el tuyo y solo aquí. No se puede deshacer. Repetirlo no hace nada.',
    }),
    ConflictoAlEscribir('SIN_CELULAR: tu cuenta no tiene celular.'),
  );

export const Cerrar = () =>
  applyDecorators(
    Escritura(),
    HttpCode(HttpStatus.OK),
    ApiOperation({
      summary: 'Cerrar la conversación',
      description:
        'Se puede seguir leyendo, no escribir, y no se vuelve a abrir. La visita que estaba en pie se cancela. Repetirlo no hace nada.',
    }),
  );

export const CancelarVisita = () =>
  applyDecorators(
    Escritura(),
    HttpCode(HttpStatus.OK),
    ApiOperation({
      summary: 'Cancelar la visita',
      description:
        'Propuesta o confirmada, cualquiera de los dos. Quien busca deja de ver la dirección. Repetirlo no hace nada.',
    }),
    Conflicto(
      'VISITA_YA_PASO: ya pasó la hora.',
      'VISITA_YA_CAMBIO: se reemplazó o ya se había respondido otra cosa.',
    ),
  );

export const NoEsta = (que: string) =>
  ApiNotFoundResponse({
    description: `${que} no existe o es de otras personas, o el portal está apagado.`,
  });
