import { applyDecorators } from '@nestjs/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsOptional,
  IsString,
  MaxLength,
  ValidateBy,
  ValidationOptions,
  buildMessage,
} from 'class-validator';
import { anioActualEnBogota } from '../avaluo.util';

// Decoradores compartidos por CrearInmuebleDto y ActualizarInmuebleDto para los campos de avalúo
// (RP06-A). Todos son opcionales y aceptan null (en la actualización, null borra el valor).

/** Mayor monto en centavos que es múltiplo de 100 (pesos enteros) y entero seguro. */
export const MAXIMO_MONTO_CENTAVOS =
  Math.floor(Number.MAX_SAFE_INTEGER / 100) * 100;

export const ANIO_MINIMO_AVALUO = 2000;

function IsMontoEnPesosEnteros(
  opciones?: ValidationOptions,
): PropertyDecorator {
  return ValidateBy(
    {
      name: 'isMontoEnPesosEnteros',
      validator: {
        validate: (valor: unknown): boolean =>
          typeof valor === 'number' &&
          Number.isSafeInteger(valor) &&
          valor > 0 &&
          valor <= MAXIMO_MONTO_CENTAVOS &&
          valor % 100 === 0,
        defaultMessage: buildMessage(
          (prefijo) =>
            `${prefijo}$property debe ser un entero positivo en centavos, múltiplo de 100 (pesos enteros) y no mayor que ${MAXIMO_MONTO_CENTAVOS}`,
          opciones,
        ),
      },
    },
    opciones,
  );
}

function IsAnioDeAvaluo(opciones?: ValidationOptions): PropertyDecorator {
  return ValidateBy(
    {
      name: 'isAnioDeAvaluo',
      validator: {
        // El año actual se calcula al validar (no al cargar la clase) y es el de Bogotá.
        validate: (valor: unknown): boolean =>
          typeof valor === 'number' &&
          Number.isInteger(valor) &&
          valor >= ANIO_MINIMO_AVALUO &&
          valor <= anioActualEnBogota(),
        defaultMessage: buildMessage(
          (prefijo) =>
            `${prefijo}$property debe ser un año entero entre ${ANIO_MINIMO_AVALUO} y el año actual`,
          opciones,
        ),
      },
    },
    opciones,
  );
}

/** Monto en centavos de pesos enteros, opcional y anulable (avalúo catastral, valor comercial). */
export function CampoMontoAvaluo(descripcion: string): PropertyDecorator {
  return applyDecorators(
    IsOptional(),
    IsMontoEnPesosEnteros(),
    ApiPropertyOptional({
      type: Number,
      nullable: true,
      description: `${descripcion} En centavos, entero positivo múltiplo de 100 (pesos enteros). null borra el valor.`,
      example: 4_000_000_000,
    }),
  );
}

/** Año del avalúo catastral (2000 hasta el año actual en Bogotá), opcional y anulable. */
export function CampoAnioAvaluo(): PropertyDecorator {
  return applyDecorators(
    IsOptional(),
    IsAnioDeAvaluo(),
    ApiPropertyOptional({
      type: Number,
      nullable: true,
      description:
        'Año del avalúo catastral (2000 hasta el año actual en America/Bogota). null borra el valor. Un avalúo sin año se acepta, pero el tope advierte AVALUO_SIN_ANIO.',
      example: 2025,
    }),
  );
}

/** Barrio: texto recortado de hasta 100 caracteres; vacío equivale a null. */
export function CampoBarrio(): PropertyDecorator {
  return applyDecorators(
    Transform(({ value }: { value: unknown }) => {
      if (typeof value !== 'string') return value;
      const recortado = value.trim();
      return recortado === '' ? null : recortado;
    }),
    IsOptional(),
    IsString(),
    MaxLength(100),
    ApiPropertyOptional({
      type: String,
      nullable: true,
      maxLength: 100,
      description: 'Barrio del inmueble. null (o texto vacío) borra el valor.',
      example: 'Chapinero',
    }),
  );
}

/** Localidad: texto recortado de hasta 60 caracteres; vacío equivale a null (BK3). */
export function CampoLocalidad(): PropertyDecorator {
  return applyDecorators(
    Transform(({ value }: { value: unknown }) =>
      typeof value === 'string' ? value.trim() || null : value,
    ),
    IsOptional(),
    IsString(),
    MaxLength(60),
    ApiPropertyOptional({
      type: String,
      nullable: true,
      maxLength: 60,
      description:
        'Localidad del inmueble; en Bogotá, una de las 20 (`GET /portal/zonas`). null (o texto vacío) borra el valor.',
      example: 'Suba',
    }),
  );
}
