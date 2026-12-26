import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Prisma } from '@prisma/client';
import { get as pedirHttp, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { PassThrough, Readable } from 'node:stream';
import request from 'supertest';
import { AlmacenamientoService } from '../src/almacenamiento/almacenamiento.service';
import {
  type AnuncioDePrueba,
  anuncioPublicado,
  LUGAR_PRIVADO,
  quienBusca,
} from './helpers/anuncio.helper';
import { type AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { crearContrato } from './helpers/crear-datos.helper';
import { Escenario } from './helpers/escenario';
import { enDias } from './helpers/fechas.helper';
import { limpiarBd } from './helpers/limpiar-bd';

const MENSAJE = 'Hola, somos tres y tenemos un gato llamado Bartolo';
const PRIVADO_DE_QUIEN_ARRIENDA = {
  cedula: '51998877',
  telefono: '3105550199',
  matricula_arrendador: 'MA-20260077',
};

describe('Página pública de un anuncio (BK3 H3)', () => {
  let prueba: AppDePrueba;
  let e: Escenario;
  let anuncio: AnuncioDePrueba;

  beforeAll(async () => {
    prueba = await levantarApp();
  });
  afterAll(() => prueba.cerrar());
  beforeEach(async () => {
    await limpiarBd(prueba.prisma);
    prueba.bucket.archivos.clear();
    e = await Escenario.crear(prueba.app, 'Rosalba Quintanilla');
    anuncio = await anuncioPublicado(e, {
      descripcion: 'Le entra el sol.\nCerca del parque.',
    });
  });
  afterEach(() => {
    jest.restoreAllMocks();
    // También quitó el que puso `levantarApp`: aquí no se prueba el límite por minuto.
    jest.spyOn(ThrottlerGuard.prototype, 'canActivate').mockResolvedValue(true);
  });

  const abrir = (codigo = anuncio.codigo) =>
    request(prueba.app.getHttpServer()).get(`/a/${codigo}`);
  const foto = (codigo = anuncio.codigo) => abrir(`${codigo}/foto`);
  const cambiar = (data: Prisma.AnuncioUncheckedUpdateInput) =>
    prueba.prisma.anuncio.update({ where: { id: anuncio.id }, data });
  const HACE_20_DIAS = new Date(Date.now() - 20 * 86_400_000);

  it('muestra las fotos, el total al mes y de dónde sale cada valor', async () => {
    const r = await abrir().expect(200);
    expect(r.headers['content-type']).toBe('text/html; charset=utf-8');
    const html = r.text;
    for (const dato of [
      '<h1>Apartamento de 2 habitaciones</h1>',
      'Niza, Suba, Bogotá',
      '$1.530.000',
      'al mes con administración y servicios',
      '<dt>Arriendo</dt><dd>$1.200.000<span class="origen">Lo dice quien arrienda</span>',
      '<dt>Administración</dt><dd>$180.000<span class="origen">Lo dice quien arrienda</span>',
      '<dt>Servicios</dt><dd>$150.000<span class="origen">Es un estimado',
      '54 m²',
      'Codeudor',
      'Le entra el sol.\nCerca del parque.',
      'Arrienda: Rosalba.',
      `href="rentcheck://anuncio/${anuncio.codigo}"`,
      'Instala RentCheck',
      'la ley no deja pedirlo',
    ]) {
      expect(html).toContain(dato);
    }
    expect(html.match(/<img /g)).toHaveLength(1);
  });

  it('las mismas cabeceras de las páginas de verificación, y solo abre las imágenes a donde están las fotos', async () => {
    const r = await abrir().expect(200);
    expect(r.headers).toMatchObject({
      'cache-control': 'no-store',
      'x-robots-tag': 'noindex, nofollow',
      'referrer-policy': 'no-referrer',
      'x-content-type-options': 'nosniff',
      'content-security-policy':
        "default-src 'none'; style-src 'unsafe-inline'; img-src https://bucket.invalid; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    });
    expect(r.text).not.toMatch(/<script|javascript:| on\w+=/i);
    const [, origen] = r.text.match(/<img src="(https:\/\/[^/"]+)/)!;
    expect(r.headers['content-security-policy']).toContain(origen);
    // Las demás páginas públicas no las abren.
    const recibo = await request(prueba.app.getHttpServer())
      .get('/verificar/recibo/ABCDEFGHJKLMNPQRSTUV')
      .expect(404);
    expect(recibo.headers['content-security-policy']).not.toContain('img-src');
    const noHay = await abrir('INVENTAD').expect(404);
    expect(noHay.headers['content-security-policy']).not.toContain('img-src');
  });

  it('no trae nada privado: ni del lugar, ni de quien arrienda, ni lo que escribió quien preguntó', async () => {
    await prueba.prisma.arrendador.update({
      where: { id: e.arrendadorId },
      data: PRIVADO_DE_QUIEN_ARRIENDA,
    });
    const persona = await quienBusca(e);
    await prueba.prisma.conversacion.create({
      data: {
        anuncio_id: anuncio.id,
        inquilino_id: persona.id,
        mensajes: { create: { autor: 'INQUILINO', texto: MENSAJE } },
      },
    });
    const { correo } = await prueba.prisma.arrendador.findUniqueOrThrow({
      where: { id: e.arrendadorId },
    });
    const { nombre: unidad } = await prueba.prisma.unidad.findUniqueOrThrow({
      where: { id: anuncio.unidadId },
    });
    const { text: html, headers } = await abrir().expect(200);
    const todo = `${html}\n${JSON.stringify(headers)}`.toLowerCase();
    for (const secreto of [
      unidad,
      'Gertrudis',
      LUGAR_PRIVADO.direccion,
      'Transversal 77',
      '131-29',
      LUGAR_PRIVADO.matricula_inmobiliaria,
      String(LUGAR_PRIVADO.avaluo_catastral_centavos),
      '234.567.891',
      'Quintanilla',
      correo,
      ...Object.values(PRIVADO_DE_QUIEN_ARRIENDA),
      e.arrendadorId,
      anuncio.id,
      MENSAJE,
      'Bartolo',
      'Hermenegildo',
      persona.id,
      persona.correo,
    ]) {
      expect(todo).not.toContain(secreto.toLowerCase());
    }
    expect(todo).not.toMatch(/avalúo|matrícula|cédula/);
  });

  it('lo que escribió quien publica sale escapado', async () => {
    await cambiar({
      titulo: '"><script>alert(1)</script>',
      descripcion: '<img src=x onerror=alert(1)>',
    });
    const { text } = await abrir().expect(200);
    expect(text).not.toContain('<script');
    expect(text).not.toContain('<img src=x');
    expect(text).toContain('content="&quot;&gt;&lt;script&gt;');
  });

  it('las etiquetas para compartir: título, zona, total al mes y una foto que no vence', async () => {
    const { text } = await abrir().expect(200);
    const etiqueta = (nombre: string) =>
      text.match(
        new RegExp(`<meta property="${nombre}" content="([^"]*)">`),
      )?.[1];
    expect(etiqueta('og:title')).toBe('Apartamento de 2 habitaciones');
    expect(etiqueta('og:description')).toBe(
      'Niza, Suba, Bogotá. $1.530.000 al mes con administración y servicios',
    );
    expect(new URL(etiqueta('og:url')!).pathname).toBe(`/a/${anuncio.codigo}`);
    const imagen = new URL(etiqueta('og:image')!);
    expect([imagen.pathname, imagen.search]).toEqual([
      `/a/${anuncio.codigo}/foto`,
      '',
    ]);
    // Van en la cabeza, donde las busca WhatsApp.
    expect(text.indexOf('og:image')).toBeLessThan(text.indexOf('</head>'));
    await request(prueba.app.getHttpServer()).get(imagen.pathname).expect(200);
  });

  it('cerrado dice «Ya se arrendó»; un código inventado, 404', async () => {
    await cambiar({
      estado: 'CERRADO',
      cerrado_en: new Date(),
      motivo_cierre: 'SE_ARRENDO',
    });
    const cerrado = await abrir().expect(200);
    expect(cerrado.text).toContain('<h1>Ya se arrendó</h1>');
    expect(cerrado.text).not.toContain('og:');

    // Quitado o cerrado por reportes no es lo mismo que arrendado, y no se dice cuál fue.
    for (const motivo_cierre of ['LO_QUITO', 'REPORTES'] as const) {
      await cambiar({ motivo_cierre });
      const otro = await abrir().expect(200);
      expect(otro.text).toContain('<h1>Ahora no está disponible</h1>');
      expect(otro.text).not.toContain('Ya se arrendó');
    }
    for (const inventado of ['INVENTAD', 'x', '%00', 'a'.repeat(300)]) {
      const r = await abrir(inventado).expect(404);
      expect(r.text).toContain('No encontramos este anuncio');
      expect(r.text).not.toContain(inventado === 'x' ? 'x<' : inventado);
    }
  });

  it('pausado, por confirmar, en revisión u ocupado: la misma página, sin decir cuál, y sin foto', async () => {
    const paginas: string[] = [];
    const revisar = async () => {
      const r = await abrir().expect(200);
      expect(r.text).toContain('<h1>Ahora no está disponible</h1>');
      expect(r.text).not.toContain('Niza');
      paginas.push(r.text);
      await foto().expect(404);
    };
    await cambiar({ estado: 'PAUSADO' });
    await revisar();
    await cambiar({ estado: 'PUBLICADO', confirmado_en: HACE_20_DIAS });
    await revisar();
    await cambiar({ confirmado_en: new Date(), oculto_en: new Date() });
    await revisar();
    await cambiar({ oculto_en: null });
    await abrir().expect(200, /al mes/);
    // La foto es de antes de que alguien viviera ahí: lo que cambia es que la unidad se ocupó.
    await prueba.prisma.fotoUnidad.updateMany({
      data: { tomada_en: new Date(enDias(-60)) },
    });
    await crearContrato(prueba.app, e.token, anuncio.unidadId, '', {
      inquilino_id: undefined,
      inquilino_nuevo: {
        nombre: 'Nepomuceno Tibaduiza',
        cedula: '70000111',
        telefono: '3114567890',
      },
    });
    await cambiar({
      estado: 'PUBLICADO',
      cerrado_en: null,
      motivo_cierre: null,
    });
    await revisar();
    expect(new Set(paginas).size).toBe(1);
  });

  it('abrirla no escribe nada', async () => {
    const { prisma } = prueba;
    const contar = async () => [
      await prisma.anuncio.findUniqueOrThrow({ where: { id: anuncio.id } }),
      await prisma.hecho.count(),
      await prisma.alerta.count(),
    ];
    const antes = await contar();
    const escrituras = [
      jest.spyOn(prisma.anuncio, 'update'),
      jest.spyOn(prisma.anuncio, 'updateMany'),
      jest.spyOn(prisma, '$transaction'),
      jest.spyOn(prisma, '$executeRaw'),
    ];
    await abrir().expect(200);
    await foto().expect(200);
    expect(await contar()).toEqual(antes);
    for (const escritura of escrituras) {
      expect(escritura).not.toHaveBeenCalled();
    }
  });

  it('si el almacenamiento no firma, la página abre sin fotos', async () => {
    jest
      .spyOn(prueba.bucket, 'generarUrlsFirmadas')
      .mockRejectedValueOnce(new Error('caído'));
    const r = await abrir().expect(200);
    expect(r.text).toContain('Las fotos no cargaron');
    expect(r.text).toContain('$1.530.000');
    expect(r.headers['content-security-policy']).not.toContain('img-src');
  });

  describe('la foto para compartir', () => {
    const fila = () =>
      prueba.prisma.fotoUnidad.findUniqueOrThrow({
        where: { id: anuncio.fotoId },
      });
    const conMiniatura = async () => {
      const { ruta } = await fila();
      const miniatura = ruta.replace(/\.png$/, '-mini.jpg');
      prueba.bucket.archivos.set(miniatura, Buffer.from('la pequeña'));
      await prueba.prisma.fotoUnidad.update({
        where: { id: anuncio.fotoId },
        data: { miniatura_ruta: miniatura },
      });
      return miniatura;
    };

    it('es la primera, con su tipo y una caché corta', async () => {
      const r = await foto().expect(200);
      expect(r.headers).toMatchObject({
        'content-type': 'image/png',
        'cache-control': 'public, max-age=300',
        'x-content-type-options': 'nosniff',
      });
      const { ruta } = await fila();
      expect(prueba.bucket.archivos.get(ruta)).toEqual(r.body);
    });

    it('prefiere la pequeña; si no está, manda la grande', async () => {
      const miniatura = await conMiniatura();
      const chica = await foto().expect(200);
      expect(chica.headers['content-type']).toBe('image/jpeg');
      expect((chica.body as Buffer).toString()).toBe('la pequeña');
      prueba.bucket.archivos.delete(miniatura);
      const grande = await foto().expect(200);
      expect(grande.headers['content-type']).toBe('image/png');
    });

    it('404 si no hay archivo, si el anuncio se cerró o si el código es inventado', async () => {
      await foto('INVENTAD').expect(404);
      prueba.bucket.archivos.clear();
      await foto().expect(404);
      await cambiar({
        estado: 'CERRADO',
        cerrado_en: new Date(),
        motivo_cierre: 'LO_QUITO',
      });
      await foto().expect(404);
    });

    it('sale por partes: no espera a tener el archivo completo, y si la persona se va deja de leer', async () => {
      const almacen = prueba.app.get(AlmacenamientoService);
      const descargar = jest.spyOn(almacen, 'descargarArchivo');
      const lento = new PassThrough();
      lento.write('primer pedazo');
      jest.spyOn(almacen, 'flujoDeArchivo').mockResolvedValue(lento);
      const servidor = (prueba.app.getHttpServer() as Server).listen(0);
      try {
        const { port } = servidor.address() as AddressInfo;
        await new Promise<void>((listo, fallo) => {
          pedirHttp(
            `http://127.0.0.1:${port}/a/${anuncio.codigo}/foto`,
            (respuesta) => {
              respuesta.once('data', (parte: Buffer) => {
                // El archivo no ha terminado y ya llegó algo.
                expect(parte.toString()).toBe('primer pedazo');
                respuesta.destroy();
                listo();
              });
            },
          ).on('error', fallo);
        });
        await new Promise<void>((cerrado) => lento.once('close', cerrado));
        expect(lento.destroyed).toBe(true);
        expect(descargar).not.toHaveBeenCalled();
      } finally {
        await new Promise((listo) => servidor.close(listo));
      }
    });

    it('si el archivo se corta a la mitad, se corta la conexión y el servidor sigue', async () => {
      const almacen = prueba.app.get(AlmacenamientoService);
      jest.spyOn(almacen, 'flujoDeArchivo').mockResolvedValueOnce(
        Readable.from(
          (function* () {
            yield Buffer.from('algo');
            throw new Error('se cortó');
          })(),
        ),
      );
      await expect(foto()).rejects.toThrow();
      await foto().expect(200);
    });
  });

  it('con el portal apagado, 404 como si no existiera; y no sale en Swagger', async () => {
    const antes = process.env.PORTAL_ACTIVO;
    process.env.PORTAL_ACTIVO = 'no';
    try {
      await abrir().expect(404);
      await foto().expect(404);
    } finally {
      if (antes === undefined) delete process.env.PORTAL_ACTIVO;
      else process.env.PORTAL_ACTIVO = antes;
    }
    const { paths } = SwaggerModule.createDocument(
      prueba.app,
      new DocumentBuilder().build(),
    );
    const rutas = Object.keys(paths);
    expect(
      rutas.filter((r) => r.startsWith('/a/') || r.startsWith('/interno')),
    ).toEqual([]);
    expect(rutas).toEqual(
      expect.arrayContaining([
        '/anuncios/{id}/letrero.pdf',
        '/anuncios/{id}/explicacion',
        '/portal/anuncios/{codigo}/reportar',
        '/portal/anuncios/{codigo}/bloqueo',
        '/conversaciones/{id}/bloqueo',
        '/inquilino/conversaciones/{id}/bloqueo',
      ]),
    );
  });
});
