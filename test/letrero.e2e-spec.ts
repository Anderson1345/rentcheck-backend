import request from 'supertest';
import {
  type AnuncioDePrueba,
  anuncioPublicado,
  LUGAR_PRIVADO,
  quienBusca,
  unidadConFicha,
} from './helpers/anuncio.helper';
import { type AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { Escenario } from './helpers/escenario';
import { limpiarBd } from './helpers/limpiar-bd';
import { textoVisibleDelPdf } from './helpers/texto-pdf.helper';
import { leerQrDelPdf } from './letrero-lector-qr';

const codigoDe = (r: { body: unknown }) =>
  (r.body as { codigo: string }).codigo;

describe('El letrero «Se arrienda» (BK3 H3)', () => {
  let prueba: AppDePrueba;
  let e: Escenario;
  let anuncio: AnuncioDePrueba;
  const base = process.env.URL_PUBLICA_BACKEND;

  beforeAll(async () => {
    prueba = await levantarApp();
  });
  afterAll(() => prueba.cerrar());
  beforeEach(async () => {
    await limpiarBd(prueba.prisma);
    e = await Escenario.crear(prueba.app, 'Rosalba Quintanilla');
    anuncio = await anuncioPublicado(e, {
      codigo: 'K7M2QX9A',
      titulo: 'La casa de Rosalba',
    });
  });
  afterEach(() => {
    if (base === undefined) delete process.env.URL_PUBLICA_BACKEND;
    else process.env.URL_PUBLICA_BACKEND = base;
  });

  const pedir = (query = '', id = anuncio.id, token = e.token) =>
    e.get(`/anuncios/${id}/letrero.pdf${query}`, token);
  const pdfDe = async (query = '') => {
    const r = await pedir(query).buffer(true).expect(200);
    expect(r.headers['content-type']).toBe('application/pdf');
    return r.body as Buffer;
  };

  it('el QR se lee y abre la página de ese anuncio', async () => {
    delete process.env.URL_PUBLICA_BACKEND;
    const { texto, lado } = leerQrDelPdf(await pdfDe());
    const url = new URL(texto);
    expect(url.origin).toBe('https://rentcheck-backend-9zb6.onrender.com');
    expect(url.pathname).toBe(`/a/${anuncio.codigo}`);
    // Más de 9 cm: se escanea desde la acera.
    expect(lado).toBeGreaterThan(255);
    // Se sigue la dirección leída, no la que se esperaba.
    const pagina = await request(prueba.app.getHttpServer())
      .get(url.pathname)
      .expect(200);
    expect(pagina.text).toContain('La casa de Rosalba');
  });

  it('usa la dirección pública que diga la variable, sin barra de más', async () => {
    process.env.URL_PUBLICA_BACKEND = 'https://otra.example/';
    expect(leerQrDelPdf(await pdfDe('?precio=si')).texto).toBe(
      `https://otra.example/a/${anuncio.codigo}`,
    );
  });

  it('con el precio dice el total al mes y qué incluye; sin pedirlo, no', async () => {
    const con = textoVisibleDelPdf(await pdfDe('?precio=si'));
    expect(con).toContain('SE ARRIENDA');
    expect(con).toContain('Apartamento de 2 habitaciones');
    // 1.200.000 + 180.000 de administración + 150.000 de servicios.
    expect(con).toContain('$1.530.000');
    expect(con).toContain('al mes con administración y servicios');
    expect(con).toContain('Escanéalo para ver fotos y preguntar');
    for (const query of ['', '?precio=no']) {
      const sin = textoVisibleDelPdf(await pdfDe(query));
      expect(sin).toContain('Escanéalo para ver fotos y preguntar');
      expect(sin).not.toMatch(/\$|al mes/);
    }
  });

  it('cabe en una hoja carta, solo en negro y sin celular, nombre ni dirección', async () => {
    const pdf = await pdfDe('?precio=si');
    const crudo = pdf.toString('latin1');
    expect(crudo).toContain('/MediaBox [0 0 612 792]');
    expect(crudo.match(/\/Type \/Page\b/g)).toHaveLength(1);
    const texto = textoVisibleDelPdf(pdf);
    for (const dato of [
      'Rosalba',
      'Quintanilla',
      LUGAR_PRIVADO.unidad,
      LUGAR_PRIVADO.direccion,
      LUGAR_PRIVADO.matricula_inmobiliaria,
      '3001234567',
    ]) {
      expect(texto).not.toContain(dato);
      expect(crudo).not.toContain(dato);
    }
  });

  it('el de otra persona es 404; cerrado, 409; sin todo lo del total, 409 solo si se pide el precio', async () => {
    const otro = await Escenario.crear(prueba.app, 'Otra Persona');
    await pedir('', anuncio.id, otro.token).expect(404);
    await pedir('', anuncio.id, (await quienBusca(e)).token).expect(401);
    await pedir('?precio=quiza').expect(400);
    const lugar = await unidadConFicha(e);
    const { id } = await anuncioPublicado(e, {}, lugar);
    await e
      .patch(`${lugar.ruta}/ficha`, { servicios_incluidos: null })
      .expect(200);
    expect(codigoDe(await pedir('?precio=si', id).expect(409))).toBe(
      'ANUNCIO_INCOMPLETO',
    );
    await pedir('', id).expect(200);
    await e.post(`/anuncios/${anuncio.id}/quitar`).expect(200);
    expect(codigoDe(await pedir().expect(409))).toBe('ANUNCIO_CERRADO');
  });
});
