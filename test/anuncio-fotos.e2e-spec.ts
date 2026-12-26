import { randomUUID } from 'crypto';
import {
  GPS_DE_PRUEBA,
  jpegConUbicacion,
  orientacionDe,
  pngConUbicacion,
} from './anuncio-fotos.datos';
import { type UnidadConFicha, unidadConFicha } from './helpers/anuncio.helper';
import {
  type AppDePrueba,
  type BucketEnMemoria,
  levantarApp,
} from './helpers/app-de-prueba';
import { archivoDePrueba, TEXTO_PLANO } from './helpers/archivos.helper';
import { crearContrato } from './helpers/crear-datos.helper';
import { Escenario } from './helpers/escenario';
import { enDias } from './helpers/fechas.helper';
import { limpiarBd } from './helpers/limpiar-bd';

interface Foto {
  id: string;
  foto_url: string | null;
  miniatura_url: string | null;
  con_alguien_viviendo: boolean;
  mostrar_habitada: boolean;
}
interface NoSale {
  id: string;
  razon: string;
}
const cuerpo = <T>(r: { body: unknown }) => r.body as T;
const codigoDe = (r: { body: unknown }) => cuerpo<{ codigo: string }>(r).codigo;
const traeUbicacion = (archivo: Buffer | undefined) =>
  GPS_DE_PRUEBA.some((marca) => archivo?.includes(marca));

describe('Fotos del anuncio (BK3 H2)', () => {
  let prueba: AppDePrueba;
  let bucket: BucketEnMemoria;
  let e: Escenario;
  let lugar: UnidadConFicha;

  beforeAll(async () => {
    prueba = await levantarApp();
    ({ bucket } = prueba);
  });
  afterAll(() => prueba.cerrar());
  beforeEach(async () => {
    await limpiarBd(prueba.prisma);
    bucket.archivos.clear();
    e = await Escenario.crear(prueba.app);
    lugar = await unidadConFicha(e);
  });
  afterEach(() => jest.restoreAllMocks());

  const subir = (
    foto: Buffer,
    {
      miniatura,
      clave,
      tipo = 'image/jpeg',
      tomada_en = enDias(-60),
    }: {
      miniatura?: Buffer;
      clave?: string;
      tipo?: string;
      tomada_en?: string;
    } = {},
  ) => {
    const peticion = e
      .subir(`${lugar.ruta}/fotos`)
      .field('espacio', 'Cocina')
      .field('tomada_en', tomada_en)
      .attach('foto', foto, { filename: 'a', contentType: tipo });
    if (clave) void peticion.set('Idempotency-Key', clave);
    return miniatura
      ? peticion.attach('miniatura', miniatura, {
          filename: 'm',
          contentType: 'image/jpeg',
        })
      : peticion;
  };
  const fila = (id: string) =>
    prueba.prisma.fotoUnidad.findUniqueOrThrow({ where: { id } });
  const archivosDeLaFicha = () =>
    [...bucket.archivos.keys()].filter((r) => r.includes('/ficha/')).sort();
  /** Una foto de antes de que se limpiaran al subirlas. */
  const vieja = async (archivo: Buffer, extension = '.jpg') => {
    const ruta = `${lugar.ruta.slice(1)}/ficha/vieja-${randomUUID()}${extension}`;
    bucket.archivos.set(ruta, archivo);
    const { id } = await prueba.prisma.fotoUnidad.create({
      data: {
        unidad_id: lugar.unidadId,
        espacio: 'Baño',
        ruta,
        orden: 9,
        tomada_en: new Date(enDias(-60)),
        creado_en: new Date(),
      },
    });
    return { id, ruta };
  };
  const publicar = () => e.post(`${lugar.ruta}/anuncio`);
  const noSalen = async () =>
    cuerpo<{ fotos_que_no_salen: NoSale[] }>(
      await e.get(`${lugar.ruta}/anuncio`).expect(200),
    ).fotos_que_no_salen.map(({ id, razon }) => [id, razon]);
  const enLaPrevia = async () =>
    cuerpo<{ fotos: unknown[] }>(
      await e.get(`${lugar.ruta}/anuncio/vista-previa`).expect(200),
    ).fotos.length;

  describe('al subirla', () => {
    it('una foto con GPS queda sin GPS y con la misma orientación, y su miniatura también', async () => {
      const original = jpegConUbicacion(6);
      expect(traeUbicacion(original)).toBe(true);
      const foto = cuerpo<Foto>(
        await subir(original, { miniatura: jpegConUbicacion(8) }).expect(201),
      );
      expect(foto.miniatura_url).toEqual(expect.any(String));
      expect(JSON.stringify(foto)).not.toContain('ruta');
      const { ruta, miniatura_ruta, sin_ubicacion_en } = await fila(foto.id);
      expect(sin_ubicacion_en).not.toBeNull();
      const guardada = bucket.archivos.get(ruta)!;
      expect(traeUbicacion(guardada)).toBe(false);
      expect(orientacionDe(guardada)).toBe(6);
      const pequena = bucket.archivos.get(miniatura_ruta!)!;
      expect(traeUbicacion(pequena)).toBe(false);
      expect(orientacionDe(pequena)).toBe(8);

      const png = cuerpo<Foto>(
        await subir(pngConUbicacion(3), { tipo: 'image/png' }).expect(201),
      );
      const otra = bucket.archivos.get((await fila(png.id)).ruta)!;
      expect([traeUbicacion(otra), orientacionDe(otra)]).toEqual([false, 3]);
      expect(png.miniatura_url).toBeNull();
    });

    it('quitarla borra los dos archivos', async () => {
      const antes = archivosDeLaFicha();
      const { id } = cuerpo<Foto>(
        await subir(jpegConUbicacion(1), {
          miniatura: jpegConUbicacion(1),
        }).expect(201),
      );
      expect(archivosDeLaFicha()).toHaveLength(antes.length + 2);
      await e.eliminar(`${lugar.ruta}/fotos/${id}`).expect(200);
      expect(archivosDeLaFicha()).toEqual(antes);
    });

    it('una miniatura muy grande o que no es foto se rechaza, y no queda ningún archivo', async () => {
      const antes = archivosDeLaFicha();
      const grande = await subir(jpegConUbicacion(1), {
        miniatura: Buffer.concat([
          jpegConUbicacion(1),
          Buffer.alloc(100 * 1024),
        ]),
      });
      expect([grande.status, codigoDe(grande)]).toEqual([
        413,
        'CARGA_DEMASIADO_GRANDE',
      ]);
      const texto = await subir(jpegConUbicacion(1), {
        miniatura: TEXTO_PLANO,
      });
      expect([texto.status, codigoDe(texto)]).toEqual([
        415,
        'ARCHIVO_CONTENIDO_INVALIDO',
      ]);
      await e
        .subir(`${lugar.ruta}/fotos`)
        .field('espacio', 'Sala')
        .attach('miniatura', jpegConUbicacion(1), {
          filename: 'm',
          contentType: 'image/jpeg',
        })
        .expect(400);
      await e.post(`${lugar.ruta}/fotos`, { espacio: 'Sala' }).expect(400);
      // Si la base falla después de subir los dos, no queda ninguno.
      jest
        .spyOn(prueba.prisma, '$transaction')
        .mockRejectedValueOnce(new Error('se cayó la base'));
      await subir(jpegConUbicacion(1), {
        miniatura: jpegConUbicacion(1),
      }).expect(500);
      expect(archivosDeLaFicha()).toEqual(antes);
    });

    it('la miniatura cuenta en la clave de idempotencia', async () => {
      const clave = randomUUID();
      const foto = jpegConUbicacion(1);
      const miniatura = jpegConUbicacion(1);
      const primera = await subir(foto, { miniatura, clave }).expect(201);
      const segunda = await subir(foto, { miniatura, clave }).expect(201);
      expect(segunda.headers['idempotent-replayed']).toBe('true');
      expect(segunda.body).toEqual(primera.body);
      await subir(foto, { clave }).expect(422);
    });

    it('una dañada queda en la ficha como siempre, pero no sale en el anuncio', async () => {
      const danada = cuerpo<Foto>(
        await subir(archivoDePrueba('jpeg')).expect(201),
      );
      expect((await fila(danada.id)).sin_ubicacion_en).toBeNull();
      const r = await publicar().expect(201);
      expect(r.body).toMatchObject({
        se_ve: true,
        fotos_que_no_salen: [
          { id: danada.id, espacio: 'Cocina', razon: 'CON_UBICACION' },
        ],
      });
      expect(await enLaPrevia()).toBe(1);
    });
  });

  describe('al publicar se limpian las viejas', () => {
    it('archivo nuevo, se cambia la ruta y se borra el anterior; la copia de una entrega no se toca', async () => {
      const original = jpegConUbicacion(6);
      const { id, ruta } = await vieja(original);
      const contrato = await crearContrato(
        prueba.app,
        e.token,
        lugar.unidadId,
        '',
        {
          inquilino_id: undefined,
          inquilino_nuevo: {
            nombre: 'Nepomuceno Tibaduiza',
            cedula: '70000001',
            telefono: '3114567890',
          },
        },
      );
      await e
        .post(`/contratos/${contrato.id}/fotos-inventario/desde-ficha`, {
          ids: [id],
        })
        .expect(201);
      const { foto_ruta } =
        await prueba.prisma.fotoInventario.findFirstOrThrow();
      await e.post(`/contratos/${contrato.id}/aviso-no-renovacion`).expect(201);
      // Sin publicar todavía sale en la vista previa, porque se va a limpiar.
      expect(await noSalen()).toContainEqual([id, 'CON_UBICACION']);
      const antes = await enLaPrevia();

      await publicar().expect(201);
      const limpia = await fila(id);
      expect(limpia.ruta).not.toBe(ruta);
      expect(limpia.sin_ubicacion_en).not.toBeNull();
      expect(bucket.archivos.has(ruta)).toBe(false);
      const guardada = bucket.archivos.get(limpia.ruta)!;
      expect(traeUbicacion(guardada)).toBe(false);
      expect(orientacionDe(guardada)).toBe(6);
      expect(bucket.archivos.get(foto_ruta!)).toEqual(original);
      expect(await enLaPrevia()).toBe(antes);
      expect((await noSalen()).map(([cual]) => cual)).not.toContain(id);
    });

    it('si solo hay una y está dañada, no se publica y dice cuál', async () => {
      const { id, ruta } = await vieja(archivoDePrueba('jpeg'));
      await e.eliminar(`${lugar.ruta}/fotos/${lugar.fotoId}`).expect(200);
      const r = await publicar().expect(409);
      expect(r.body).toMatchObject({
        codigo: 'ANUNCIO_INCOMPLETO',
        detalles: {
          faltan: ['foto_para_mostrar'],
          fotos_que_no_salen: [{ id, razon: 'CON_UBICACION' }],
        },
      });
      expect(bucket.archivos.has(ruta)).toBe(true);
      expect((await fila(id)).ruta).toBe(ruta);
    });

    it('si el almacén falla con una, se publica con las demás', async () => {
      const { id } = await vieja(jpegConUbicacion(1));
      jest
        .spyOn(bucket, 'descargarArchivo')
        .mockRejectedValue(new Error('storage caído'));
      const r = await publicar().expect(201);
      expect(r.body).toMatchObject({
        se_ve: true,
        fotos_que_no_salen: [{ id, razon: 'CON_UBICACION' }],
      });
    });

    it('dos publicaciones a la vez no borran el archivo que quedó en uso', async () => {
      const ids: string[] = [];
      for (let i = 0; i < 5; i += 1) {
        ids.push((await vieja(jpegConUbicacion(6))).id);
      }
      const respuestas = await Promise.all([
        publicar(),
        publicar(),
        publicar(),
      ]);
      expect(respuestas.map(({ status }) => status).sort()).toEqual([
        201, 409, 409,
      ]);
      const vivas = await prueba.prisma.fotoUnidad.findMany({
        where: { unidad_id: lugar.unidadId },
      });
      expect(vivas.map(({ ruta }) => ruta).sort()).toEqual(archivosDeLaFicha());
      for (const { ruta, sin_ubicacion_en } of vivas) {
        expect(sin_ubicacion_en).not.toBeNull();
        expect(traeUbicacion(bucket.archivos.get(ruta))).toBe(false);
      }
      expect(await enLaPrevia()).toBe(ids.length + 1);
    });

    it('quitar una foto o la unidad mientras se limpia no deja archivos sueltos', async () => {
      const { id } = await vieja(jpegConUbicacion(6));
      const [, quitar] = await Promise.all([
        publicar(),
        e.eliminar(`${lugar.ruta}/fotos/${id}`),
      ]);
      expect(quitar.status).toBe(200);
      const rutas = async () =>
        (
          await prueba.prisma.fotoUnidad.findMany({
            where: { unidad_id: lugar.unidadId, retirada_en: null },
          })
        ).map(({ ruta }) => ruta);
      expect(archivosDeLaFicha()).toEqual((await rutas()).sort());

      await prueba.prisma.anuncio.deleteMany();
      await vieja(jpegConUbicacion(6));
      await Promise.all([publicar(), e.eliminar(lugar.ruta)]);
      expect(archivosDeLaFicha()).toEqual((await rutas()).sort());
    });
  });

  describe('una foto tomada con alguien viviendo ahí', () => {
    const vivio = async () => {
      const contrato = await crearContrato(
        prueba.app,
        e.token,
        lugar.unidadId,
        '',
        {
          inquilino_id: undefined,
          inquilino_nuevo: {
            nombre: 'Nepomuceno Tibaduiza',
            cedula: '70000002',
            telefono: '3114567890',
          },
        },
      );
      await prueba.prisma.contrato.update({
        where: { id: contrato.id },
        data: {
          fecha_inicio: new Date(enDias(-400)),
          fecha_fin: new Date(enDias(-10)),
          estado: 'VENCIDO',
        },
      });
      return contrato.id;
    };
    const cambiar = (id: string, datos: object) =>
      e.patch(`${lugar.ruta}/fotos/${id}`, datos);

    it('no sale sola; quien arrienda la muestra una por una, y se puede arrepentir', async () => {
      await vivio();
      const una = cuerpo<Foto>(
        await subir(jpegConUbicacion(1), { tomada_en: enDias(-60) }).expect(
          201,
        ),
      );
      const otra = cuerpo<Foto>(
        await subir(jpegConUbicacion(1), { tomada_en: enDias(-50) }).expect(
          201,
        ),
      );
      expect(una).toMatchObject({
        con_alguien_viviendo: true,
        mostrar_habitada: false,
      });
      const r = await publicar().expect(201);
      expect(r.body).toMatchObject({
        fotos_que_no_salen: [
          { id: una.id, razon: 'CON_ALGUIEN_VIVIENDO' },
          { id: otra.id, razon: 'CON_ALGUIEN_VIVIENDO' },
        ],
      });
      expect(await enLaPrevia()).toBe(1);

      const vista = await cambiar(una.id, { mostrar_habitada: true }).expect(
        200,
      );
      expect(vista.body).toMatchObject({
        con_alguien_viviendo: true,
        mostrar_habitada: true,
      });
      await cambiar(una.id, { mostrar_habitada: true }).expect(200);
      expect(await enLaPrevia()).toBe(2);
      expect(await noSalen()).toEqual([[otra.id, 'CON_ALGUIEN_VIVIENDO']]);
      await cambiar(una.id, { mostrar_habitada: false }).expect(200);
      expect(await enLaPrevia()).toBe(1);

      const hechos = await prueba.prisma.hecho.findMany({
        where: { tipo: 'FOTO_FICHA_CAMBIADA' },
      });
      expect(hechos.map(({ despues }) => despues)).toEqual([
        { unidad: lugar.unidadId, campos: ['mostrar_habitada'] },
        { unidad: lugar.unidadId, campos: ['mostrar_habitada'] },
      ]);
    });

    it('en una que no es de esas no hay nada que mostrar: si después resulta serlo, no sale sola', async () => {
      const suelta = cuerpo<Foto>(
        await subir(jpegConUbicacion(1), { tomada_en: enDias(-60) }).expect(
          201,
        ),
      );
      expect(suelta.con_alguien_viviendo).toBe(false);
      const r = await cambiar(suelta.id, { mostrar_habitada: true });
      expect([r.status, codigoDe(r)]).toEqual([409, 'FOTO_SIN_NADIE_VIVIENDO']);
      await cambiar(suelta.id, { mostrar_habitada: false }).expect(200);
      await vivio();
      expect(await noSalen()).toEqual([[suelta.id, 'CON_ALGUIEN_VIVIENDO']]);
    });
  });

  it('una foto de inventario no se puede mostrar por ninguna ruta', async () => {
    const { id: contrato } = await crearContrato(
      prueba.app,
      e.token,
      lugar.unidadId,
      '',
      {
        inquilino_id: undefined,
        inquilino_nuevo: {
          nombre: 'Nepomuceno Tibaduiza',
          cedula: '70000003',
          telefono: '3114567890',
        },
      },
    );
    const inventario = cuerpo<{ id: string }>(
      await e
        .subir(`/contratos/${contrato}/fotos-inventario`)
        .field('zona', 'Sala')
        .field('momento', 'ENTREGA')
        .attach('foto', archivoDePrueba('png', 'inventario'), {
          filename: 'i.png',
          contentType: 'image/png',
        })
        .expect(201),
    );
    await e
      .patch(`${lugar.ruta}/fotos/${inventario.id}`, { visible: true })
      .expect(404);
    await e
      .patch(`${lugar.ruta}/fotos/${inventario.id}`, { mostrar_habitada: true })
      .expect(404);
    const { ruta } = await fila(lugar.fotoId);
    const firmadas = jest.spyOn(bucket, 'generarUrlFirmada');
    await prueba.prisma.fotoUnidad.update({
      where: { id: lugar.fotoId },
      data: { tomada_en: new Date(enDias(-60)) },
    });
    await enLaPrevia();
    expect(firmadas.mock.calls).toEqual([[ruta]]);
  });
});
