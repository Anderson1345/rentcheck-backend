import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { MensajeAsistenteDto } from './mensaje-asistente.dto';

async function errores(cuerpo: unknown) {
  const dto = plainToInstance(MensajeAsistenteDto, cuerpo);
  const lista = await validate(dto, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  return { dto, lista };
}

const turno = (i: number) => ({
  autor: i % 2 === 0 ? 'USUARIO' : 'ASISTENTE',
  texto: `mensaje ${i}`,
});

describe('MensajeAsistenteDto', () => {
  it('acepta un mensaje simple y recorta los espacios', async () => {
    const { dto, lista } = await errores({ mensaje: '  ¿Quién me debe?  ' });
    expect(lista).toHaveLength(0);
    expect(dto.mensaje).toBe('¿Quién me debe?');
  });

  it('rechaza un mensaje vacío, solo espacios o de más de 1000 caracteres', async () => {
    expect((await errores({ mensaje: '' })).lista.length).toBeGreaterThan(0);
    expect((await errores({ mensaje: '   ' })).lista.length).toBeGreaterThan(0);
    expect(
      (await errores({ mensaje: 'a'.repeat(1001) })).lista.length,
    ).toBeGreaterThan(0);
    expect((await errores({ mensaje: 'a'.repeat(1000) })).lista).toHaveLength(
      0,
    );
    expect((await errores({})).lista.length).toBeGreaterThan(0);
    expect((await errores({ mensaje: 42 })).lista.length).toBeGreaterThan(0);
  });

  it('el historial admite hasta 10 turnos y cada texto de 1 a 1500 caracteres', async () => {
    const diez = Array.from({ length: 10 }, (_, i) => turno(i));
    expect(
      (await errores({ mensaje: 'hola', historial: diez })).lista,
    ).toHaveLength(0);
    const once = Array.from({ length: 11 }, (_, i) => turno(i));
    expect(
      (await errores({ mensaje: 'hola', historial: once })).lista.length,
    ).toBeGreaterThan(0);
    expect(
      (
        await errores({
          mensaje: 'hola',
          historial: [{ autor: 'USUARIO', texto: '' }],
        })
      ).lista.length,
    ).toBeGreaterThan(0);
    expect(
      (
        await errores({
          mensaje: 'hola',
          historial: [{ autor: 'USUARIO', texto: 'a'.repeat(1501) }],
        })
      ).lista.length,
    ).toBeGreaterThan(0);
    expect(
      (
        await errores({
          mensaje: 'hola',
          historial: [{ autor: 'USUARIO', texto: 'a'.repeat(1500) }],
        })
      ).lista,
    ).toHaveLength(0);
  });

  it('el autor del historial solo puede ser USUARIO o ASISTENTE', async () => {
    expect(
      (
        await errores({
          mensaje: 'hola',
          historial: [{ autor: 'SISTEMA', texto: 'x' }],
        })
      ).lista.length,
    ).toBeGreaterThan(0);
  });

  it('el historial debe ser una lista', async () => {
    expect(
      (await errores({ mensaje: 'hola', historial: 'texto' })).lista.length,
    ).toBeGreaterThan(0);
  });

  it('el rol solo puede ser ARRENDADOR o INQUILINO', async () => {
    expect(
      (await errores({ mensaje: 'hola', rol: 'ARRENDADOR' })).lista,
    ).toHaveLength(0);
    expect(
      (await errores({ mensaje: 'hola', rol: 'INQUILINO' })).lista,
    ).toHaveLength(0);
    expect(
      (await errores({ mensaje: 'hola', rol: 'ADMIN' })).lista.length,
    ).toBeGreaterThan(0);
  });

  it('rechaza campos de más (ni ids ni nada que no esté en el contrato)', async () => {
    for (const extra of [
      { arrendadorId: 'otro' },
      { inquilinoId: 'otro' },
      { herramienta: 'resumen_panel' },
    ]) {
      expect(
        (await errores({ mensaje: 'hola', ...extra })).lista.length,
      ).toBeGreaterThan(0);
    }
    expect(
      (
        await errores({
          mensaje: 'hola',
          historial: [{ autor: 'USUARIO', texto: 'x', rol: 'ARRENDADOR' }],
        })
      ).lista.length,
    ).toBeGreaterThan(0);
  });
});
