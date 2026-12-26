import { ConceptoPago } from '@prisma/client';
import { getMetadataStorage } from 'class-validator';
import { CrearPagoDto } from './dto/crear-pago.dto';
import { PagoController } from './pago.controller';

interface Parametro {
  in: string;
  schema?: {
    required: string[];
    properties: Record<string, { type: string; enum?: string[] }>;
  };
}

const metadatos = <T>(clave: string) =>
  Reflect.getMetadata(
    clave,
    // eslint-disable-next-line @typescript-eslint/unbound-method
    PagoController.prototype.crear,
  ) as T;

/** El cuerpo de `POST /pagos` está escrito a mano por el archivo: esto evita que se separe de lo que el servidor acepta. */
describe('POST /pagos en Swagger (BK3 H1)', () => {
  const esquema = metadatos<Parametro[]>('swagger/apiParameters').find(
    (p) => p.in === 'body',
  )?.schema;

  it('trae exactamente los campos de CrearPagoDto, y además el archivo', () => {
    const validaciones = getMetadataStorage().getTargetValidationMetadatas(
      CrearPagoDto,
      '',
      false,
      false,
    );
    const delDto = [...new Set(validaciones.map((v) => v.propertyName))];
    expect(delDto).toContain('cuota_id');
    expect(Object.keys(esquema?.properties ?? {}).sort()).toEqual(
      [...delDto, 'comprobante'].sort(),
    );
    const opcionales = new Set(
      validaciones
        .filter((v) => v.type === 'conditionalValidation')
        .map((v) => v.propertyName),
    );
    expect([...(esquema?.required ?? [])].sort()).toEqual(
      delDto.filter((campo) => !opcionales.has(campo)).sort(),
    );
    expect(esquema?.properties.concepto?.enum).toEqual(
      Object.values(ConceptoPago),
    );
  });

  it('dice los errores de cada concepto y qué trae `detalles`', () => {
    const respuestas = metadatos<Record<string, { description: string }>>(
      'swagger/apiResponse',
    );
    for (const codigo of [
      'MES_EN_ACUERDO',
      'CUOTA_ANTERIOR_PENDIENTE',
      'SIN_CUOTA_POR_PAGAR',
      'SUPERA_LA_CUOTA',
      'SIN_COBRO_POR_PAGAR',
      'SUPERA_EL_COBRO',
      'SIN_SALDO_ANTERIOR',
      'SUPERA_EL_SALDO',
      'detalles.cuota_id',
      'detalles.pendiente_centavos',
      'PAGO_YA_PROCESADO',
      'SOLICITUD_EN_PROCESO',
    ]) {
      expect(respuestas['409'].description).toContain(codigo);
    }
    for (const codigo of ['COBRO_INVALIDO', 'CUOTA_INVALIDA', 'VALIDACION']) {
      expect(respuestas['400'].description).toContain(codigo);
    }
  });
});
