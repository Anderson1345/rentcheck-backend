import type {
  AnuncioPublicoDto,
  RenglonDelMesDto,
} from '../dto/anuncio-publico.dto';
import { codigoDeAnuncio } from './codigo-de-anuncio';
import { paginaAnuncio } from './pagina-anuncio-html';
import { queIncluye, zonaEnTexto } from './texto-del-anuncio';

const renglon = (
  concepto: RenglonDelMesDto['concepto'],
  valor_centavos: number,
  incluido = false,
): RenglonDelMesDto => ({
  concepto,
  valor_centavos,
  incluido,
  origen: concepto === 'SERVICIOS' ? 'ESTIMADO' : 'DECLARADO',
});
const alMes = (...renglones: RenglonDelMesDto[]) => ({
  total_centavos: renglones.reduce((suma, r) => suma + r.valor_centavos, 0),
  renglones,
});
const ARRIENDO = renglon('ARRIENDO', 80_000_000);

const anuncio = (
  datos: Partial<AnuncioPublicoDto> = {},
): AnuncioPublicoDto => ({
  codigo: 'K7M2QX9A',
  titulo: 'Local',
  descripcion: null,
  tipo: 'LOCAL',
  ciudad: 'Tunja',
  localidad: null,
  barrio: null,
  fotos: [
    {
      url: 'https://fotos.example/a.jpg?t=1&u=2',
      miniatura_url: null,
      espacio: 'SALA',
    },
  ],
  metros_cuadrados: null,
  numero_habitaciones: null,
  numero_banos: null,
  piso: null,
  ascensor: null,
  acepta_mascotas: null,
  amoblado: null,
  parqueadero: null,
  administracion: null,
  servicios_incluidos: null,
  respaldo_pedido: null,
  libre_desde: null,
  al_mes: alMes(ARRIENDO),
  arrienda: 'Rosalba',
  con_historia: false,
  publicado_en: new Date(),
  ...datos,
});

describe('paginaAnuncio', () => {
  it('lo que ya va en el arriendo o no se paga se dice, y no suma', () => {
    const html = paginaAnuncio(
      anuncio({
        al_mes: alMes(
          ARRIENDO,
          renglon('ADMINISTRACION', 0),
          renglon('SERVICIOS', 0, true),
        ),
      }),
    );
    expect(html).toContain('<dt>Administración</dt><dd>No se paga');
    expect(html).toContain('<dt>Servicios</dt><dd>Va en el arriendo');
    // Que los servicios van incluidos no es un estimado: lo dice quien arrienda.
    expect(html).not.toContain('estimado');
    expect(html).toContain('al mes con servicios');
  });

  it('lo que nadie respondió no sale, y el depósito solo se menciona en vivienda', () => {
    const html = paginaAnuncio(anuncio());
    for (const nombre of ['Área', 'Baños', 'Mascotas', 'Parqueadero']) {
      expect(html).not.toContain(nombre);
    }
    expect(html).not.toContain('depósito');
    expect(html).not.toContain('null');
    expect(paginaAnuncio(anuncio({ sin_deposito: true }))).toContain(
      'depósito',
    );
  });

  it('sin foto pequeña usa la grande, con la dirección escapada; dice desde cuándo está libre', () => {
    const html = paginaAnuncio(anuncio({ libre_desde: '2031-03-01' }));
    expect(html).toContain('src="https://fotos.example/a.jpg?t=1&amp;u=2"');
    expect(html).toContain('Desde el 1 de marzo de 2031');
    expect(paginaAnuncio(anuncio())).toContain('<dt>Libre</dt><dd>Ya</dd>');
  });
});

it('queIncluye y zonaEnTexto dicen solo lo que hay', () => {
  expect(queIncluye(alMes(ARRIENDO))).toBe('');
  expect(
    queIncluye(
      alMes(
        ARRIENDO,
        renglon('ADMINISTRACION', 0, true),
        renglon('SERVICIOS', 9_000_000),
      ),
    ),
  ).toBe('con administración y servicios');
  expect(
    zonaEnTexto({ barrio: 'Centro', localidad: null, ciudad: 'Tunja' }),
  ).toBe('Centro, Tunja');
  expect(
    zonaEnTexto({ barrio: 'Suba', localidad: 'Suba', ciudad: 'Bogotá' }),
  ).toBe('Suba, Bogotá');
});

it.each([
  ['k7m2qx9a', 'K7M2QX9A'],
  [' K7M2QX9A ', 'K7M2QX9A'],
  ['', null],
  ['K7M2-QX9A', null],
  ['\0', null],
  ['A'.repeat(300), null],
])('codigoDeAnuncio(%j)', (texto, codigo) => {
  expect(codigoDeAnuncio(texto)).toBe(codigo);
});
