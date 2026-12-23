import { AsistenteService } from './asistente.service';
import { DEFINICIONES_HERRAMIENTAS } from './herramientas/herramientas.registro';
import type {
  ResultadoHerramienta,
  RolAsistente,
} from './herramientas/herramientas.tipos';
import type { TarjetaAsistente } from './tarjetas';

const AHORA = new Date('2026-12-23T01:00:00Z');
const tarjeta = (titulo: string): TarjetaAsistente => ({
  tipo: 'LISTA',
  titulo,
  filas: [{ etiqueta: 'x', tono: 'NEUTRO' }],
});
const responde = (texto: string, fuentes?: string[]) => ({
  datos: { tipo: 'RESPONDER', texto, fuentes },
});
const usa = (herramienta: string, parametros = {}) => ({
  datos: { tipo: 'USAR_HERRAMIENTA', herramienta, parametros },
});

function crear(pasos: object[], resultados: ResultadoHerramienta[] = []) {
  const ia = { generarJson: jest.fn(), disponible: () => true };
  for (const p of pasos) ia.generarJson.mockResolvedValueOnce(p);
  const herramientas = {
    definicionesPara: (rol: RolAsistente) =>
      DEFINICIONES_HERRAMIENTAS.filter((d) => d.roles.includes(rol)),
    ejecutar: jest.fn(),
    precargar: jest.fn().mockResolvedValue({
      datos: {},
      acciones: {},
      tarjetas: {
        recaudo: tarjeta('Recaudo'),
        mora: tarjeta('Mora'),
      },
    }),
  };
  for (const r of resultados) herramientas.ejecutar.mockResolvedValueOnce(r);
  return new AsistenteService(
    ia as never,
    herramientas as never,
    () => AHORA,
  ).responder({ mensaje: 'x' }, { arrendadorId: 'a' });
}
const titulos = (r: { tarjetas: TarjetaAsistente[] }) =>
  r.tarjetas.map((t) => t.titulo);

describe('tarjetas y fuentes en la respuesta (IA2-B2 F1)', () => {
  it('los campos nuevos están siempre, con sus valores vacíos', async () => {
    expect(await crear([responde('Hola.')])).toEqual({
      respuesta: 'Hola.',
      acciones: [],
      herramientas_usadas: [],
      calculado_en: '2026-12-23T01:00:00.000Z',
      tarjetas: [],
      fuentes_legales: [],
      emergencia: false,
      borrador: null,
    });
  });

  it('salen de las fuentes que declaró el modelo', async () => {
    expect(titulos(await crear([responde('ok', ['mora'])]))).toEqual(['Mora']);
  });

  it('la de la herramienta va primero, sin repetir el mismo contenido y máximo dos', async () => {
    const r = await crear(
      [
        usa('resumen_panel'),
        usa('ingresos_del_anio'),
        responde('ok', ['mora', 'recaudo']),
      ],
      [
        { ok: true, datos: {}, tarjeta: tarjeta('Mora') },
        { ok: true, datos: {}, tarjeta: tarjeta('Ingresos') },
      ],
    );
    expect(titulos(r)).toEqual(['Ingresos', 'Mora']);
  });

  it('las unidades no salen si solo se leyeron para llegar al tope', async () => {
    const r = await crear(
      [
        usa('inmuebles_y_unidades'),
        usa('tope_legal_unidad', { unidad_id: 'u' }),
        responde('ok'),
      ],
      [
        { ok: true, datos: {}, tarjeta: tarjeta('Unidades') },
        { ok: true, datos: {}, tarjeta: tarjeta('Tope') },
      ],
    );
    expect(titulos(r)).toEqual(['Tope']);
  });

  it('si no se pudo completar la consulta no hay tarjetas', async () => {
    const r = await crear(
      Array.from({ length: 4 }, () => usa('resumen_panel')),
      Array.from({ length: 3 }, () => ({
        ok: true,
        datos: {},
        tarjeta: tarjeta('Mora'),
      })),
    );
    expect(r.tarjetas).toEqual([]);
  });

  describe('fuentes_legales', () => {
    const entrada = (id: string) => ({
      id,
      norma: 'Ley 820 de 2003',
      articulo: id,
      titulo: `T ${id}`,
      resumen: 'r',
      fuenteUrl: `https://oficial.test/${id}`,
      fechaVerificacion: '2026-01-01',
    });
    it('las entradas de este mensaje: sin repetir, máximo tres y primero la última consulta', async () => {
      const consulta = usa('consultar_base_legal', { consulta: 'x' });
      const r = await crear(
        [consulta, consulta, responde('ok')],
        [
          { ok: true, datos: { entradas: [entrada('1'), entrada('2')] } },
          { ok: true, datos: { entradas: [entrada('2'), entrada('3')] } },
        ],
      );
      expect(r.fuentes_legales.map((f) => f.articulo)).toEqual(['2', '3', '1']);
      expect(r.fuentes_legales[0]).toEqual({
        norma: 'Ley 820 de 2003',
        articulo: '2',
        titulo: 'T 2',
        url: 'https://oficial.test/2',
        fecha_verificacion: '2026-01-01',
      });
    });
    it('sin entradas, o de otra herramienta, va vacía', async () => {
      const r = await crear(
        [
          usa('consultar_base_legal', { consulta: 'x' }),
          usa('resumen_panel'),
          responde('ok'),
        ],
        [
          { ok: true, datos: { entradas: [] } },
          { ok: true, datos: { entradas: [entrada('9')] } },
        ],
      );
      expect(r.fuentes_legales).toEqual([]);
    });
  });
});
