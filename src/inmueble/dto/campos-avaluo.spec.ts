import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { anioActualEnBogota } from '../avaluo.util';
import { ActualizarInmuebleDto } from './actualizar-inmueble.dto';
import { CrearInmuebleDto } from './crear-inmueble.dto';

const BASE = {
  direccion: 'Calle 1 # 2-3',
  ciudad: 'Bogotá',
  estrato: 3,
  matricula_inmobiliaria: '50C-123',
};

async function errores(
  clase: new () => object,
  datos: Record<string, unknown>,
): Promise<string[]> {
  const instancia = plainToInstance(clase, datos);
  const resultado = await validate(instancia, { whitelist: true });
  return resultado.map((e) => e.property);
}

describe.each([
  ['CrearInmuebleDto', CrearInmuebleDto, BASE],
  ['ActualizarInmuebleDto', ActualizarInmuebleDto, {}],
])('%s: campos de avalúo', (_nombre, clase, base) => {
  const con = (extra: Record<string, unknown>) =>
    errores(clase, { ...base, ...extra });

  it('acepta los cuatro campos válidos', async () => {
    expect(
      await con({
        avaluo_catastral_centavos: 4_000_000_000,
        avaluo_anio: 2024,
        valor_comercial_centavos: 5_000_000_000,
        barrio: 'Chapinero',
      }),
    ).toEqual([]);
  });

  it('acepta un avalúo de $400.000.000 (40.000.000.000 centavos, más que un Int de 32 bits)', async () => {
    expect(await con({ avaluo_catastral_centavos: 40_000_000_000 })).toEqual(
      [],
    );
  });

  it('todos son opcionales, y null borra el valor', async () => {
    expect(await con({})).toEqual([]);
    expect(
      await con({
        avaluo_catastral_centavos: null,
        avaluo_anio: null,
        valor_comercial_centavos: null,
        barrio: null,
      }),
    ).toEqual([]);
  });

  it('avalúo sin año se acepta (el calculador advierte AVALUO_SIN_ANIO)', async () => {
    expect(await con({ avaluo_catastral_centavos: 4_000_000_000 })).toEqual([]);
  });

  it.each([
    ['cero', 0],
    ['negativo', -100],
    ['no múltiplo de 100 (centavos sueltos)', 4_000_000_050],
    ['decimal', 100.5],
    ['mayor que MAX_SAFE_INTEGER', Number.MAX_SAFE_INTEGER + 2],
    ['texto', '4000000000'],
    ['NaN', Number.NaN],
  ])('rechaza un monto %s', async (_caso, valor) => {
    expect(await con({ avaluo_catastral_centavos: valor })).toContain(
      'avaluo_catastral_centavos',
    );
    expect(await con({ valor_comercial_centavos: valor })).toContain(
      'valor_comercial_centavos',
    );
  });

  it('el monto máximo permitido es el mayor múltiplo de 100 seguro', async () => {
    const maximo = Math.floor(Number.MAX_SAFE_INTEGER / 100) * 100;
    expect(await con({ avaluo_catastral_centavos: maximo })).toEqual([]);
  });

  it('avaluo_anio: entre 2000 y el año actual de Bogotá', async () => {
    const actual = anioActualEnBogota();
    expect(await con({ avaluo_anio: 2000 })).toEqual([]);
    expect(await con({ avaluo_anio: actual })).toEqual([]);
    expect(await con({ avaluo_anio: 1999 })).toContain('avaluo_anio');
    expect(await con({ avaluo_anio: actual + 1 })).toContain('avaluo_anio');
    expect(await con({ avaluo_anio: 2024.5 })).toContain('avaluo_anio');
    expect(await con({ avaluo_anio: '2024' })).toContain('avaluo_anio');
  });

  it('barrio: texto, sin espacios sobrantes; vacío se vuelve null; máximo 100', async () => {
    const dto = plainToInstance(clase, {
      ...base,
      barrio: '  Chapinero  ',
    }) as {
      barrio?: string | null;
    };
    expect(dto.barrio).toBe('Chapinero');
    const vacio = plainToInstance(clase, { ...base, barrio: '   ' }) as {
      barrio?: string | null;
    };
    expect(vacio.barrio).toBeNull();
    expect(await con({ barrio: 'x'.repeat(101) })).toContain('barrio');
    expect(await con({ barrio: 123 })).toContain('barrio');
  });
});
