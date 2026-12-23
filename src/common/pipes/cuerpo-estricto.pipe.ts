import { BadRequestException, Injectable, PipeTransform } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate, type ValidationError } from 'class-validator';

function aplanar(errores: ValidationError[]): string[] {
  return errores.flatMap((e) => [
    ...Object.values(e.constraints ?? {}),
    ...(e.children?.length ? aplanar(e.children) : []),
  ]);
}

/**
 * Valida el cuerpo con `whitelist` Y `forbidNonWhitelisted`: un campo de más es 400 (el ValidationPipe global
 * solo recorta sin avisar). El parámetro del controlador se declara con un tipo que no es clase (una interfaz)
 * para que el pipe global no lo procese antes.
 */
@Injectable()
export class CuerpoEstrictoPipe<T extends object> implements PipeTransform<
  unknown,
  Promise<T>
> {
  constructor(
    private readonly dto: new () => T,
    /** Con todos los campos opcionales, una petición sin cuerpo vale como `{}`. */
    private readonly opciones: { cuerpoOpcional?: boolean } = {},
  ) {}

  async transform(valor: unknown): Promise<T> {
    const invalido = (detalles: string[]) =>
      new BadRequestException({
        codigo: 'VALIDACION',
        mensaje: 'Los datos enviados no son válidos.',
        detalles,
      });
    const cuerpo =
      valor === undefined && this.opciones.cuerpoOpcional ? {} : valor;
    if (
      typeof cuerpo !== 'object' ||
      cuerpo === null ||
      Array.isArray(cuerpo)
    ) {
      throw invalido(['El cuerpo debe ser un objeto JSON.']);
    }
    const dto = plainToInstance(this.dto, cuerpo);
    const errores = await validate(dto, {
      whitelist: true,
      forbidNonWhitelisted: true,
    });
    if (errores.length > 0) throw invalido(aplanar(errores));
    return dto;
  }
}
