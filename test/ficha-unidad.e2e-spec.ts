import { PrismaService } from '../src/prisma/prisma.service';
import {
  AppDePrueba,
  BucketEnMemoria,
  levantarApp,
} from './helpers/app-de-prueba';
import { archivoDePrueba, TEXTO_PLANO } from './helpers/archivos.helper';
import { crearContrato, crearInmueble } from './helpers/crear-datos.helper';
import { Escenario, idDe } from './helpers/escenario';
import { enDias } from './helpers/fechas.helper';
import { esperarSinCamposSensibles } from './helpers/sin-campos-sensibles';

interface Foto {
  id: string;
  espacio: string;
  orden: number;
  visible: boolean;
  tomada_en: string;
  foto_url: string | null;
}
interface Ficha {
  unidad_id: string;
  datos: Record<string, unknown>;
  fotos: Foto[];
  faltan: string[];
}
interface Entregada {
  id: string;
  momento: string;
  zona: string;
  creado_en: string;
  foto_unidad_id: string;
  tomada_en: string;
  foto_url: string;
}
const cuerpo = <T>(respuesta: { body: unknown }) => respuesta.body as T;
const codigoDe = (respuesta: { body: unknown }) =>
  (respuesta.body as { codigo: string }).codigo;

describe('Ficha única de la unidad (BK1 F6)', () => {
  let entorno: AppDePrueba;
  let prisma: PrismaService;
  let bucket: BucketEnMemoria;
  let e: Escenario;
  let inmuebleId: string;
  let unidadId: string;
  let base: string;
  let n = 0;

  beforeAll(async () => {
    entorno = await levantarApp();
    ({ prisma, bucket } = entorno);
  });
  afterAll(() => entorno.cerrar());
  beforeEach(async () => {
    e = await Escenario.crear(entorno.app);
    n += 1;
    const inmueble = await crearInmueble(entorno.app, e.token, `FICHA-${n}`);
    inmuebleId = inmueble.id;
    unidadId = inmueble.unidades[0].id;
    base = `/inmuebles/${inmuebleId}/unidades/${unidadId}`;
  });

  const ficha = async (token = e.token) =>
    cuerpo<Ficha>(await e.get(`${base}/ficha`, token).expect(200));
  const cambiar = (datos: object) => e.patch(`${base}/ficha`, datos);
  const subir = (
    espacio: string,
    campos: Record<string, string> = {},
    archivo = archivoDePrueba('png', `${espacio}-${Math.random()}`),
  ) => {
    const peticion = e.subir(`${base}/fotos`).field('espacio', espacio);
    for (const [k, v] of Object.entries(campos)) void peticion.field(k, v);
    return peticion.attach('foto', archivo, {
      filename: 'f.png',
      contentType: 'image/png',
    });
  };
  const foto = async (espacio: string, campos: Record<string, string> = {}) =>
    cuerpo<Foto>(await subir(espacio, campos).expect(201));
  const borrar = (ruta: string, token = e.token) => e.eliminar(ruta, token);
  const contratoAqui = () => {
    n += 1;
    return crearContrato(entorno.app, e.token, unidadId, '', {
      inquilino_id: undefined,
      inquilino_nuevo: {
        nombre: 'Nepomuceno Tibaduiza',
        cedula: String(70_000_000 + n),
        telefono: '3114567890',
      },
    });
  };
  const desdeFicha = (contratoId: string, ids: string[]) =>
    e.post(`/contratos/${contratoId}/fotos-inventario/desde-ficha`, { ids });
  const archivosDe = (prefijo: string) =>
    [...bucket.archivos.keys()].filter((ruta) => ruta.startsWith(prefijo));

  describe('Datos', () => {
    it('una unidad nueva tiene todo sin responder, y «No» nunca cuenta como sin responder', async () => {
      await prisma.unidad.update({
        where: { id: unidadId },
        data: {
          metros_cuadrados: null,
          numero_habitaciones: null,
          numero_banos: null,
          ocupantes_maximos: null,
          acepta_mascotas: null,
        },
      });
      expect((await ficha()).faltan).toEqual([
        'metros_cuadrados',
        'numero_habitaciones',
        'numero_banos',
        'ocupantes_maximos',
        'acepta_mascotas',
        'piso',
        'amoblado',
        'parqueadero',
        'administracion',
        'servicios_incluidos',
        'respaldo_pedido',
        'disponible_desde',
        'fotos',
      ]);

      const llena = await cambiar({
        metros_cuadrados: 38.5,
        numero_habitaciones: 0,
        numero_banos: 1,
        ocupantes_maximos: 2,
        acepta_mascotas: false,
        piso: 0,
        amoblado: false,
        parqueadero: 'NO_TIENE',
        administracion: 'NO_HAY',
        servicios_incluidos: false,
        servicios_estimado_centavos: 0,
        respaldo_pedido: 'NINGUNO',
        disponible_desde: enDias(10),
      }).expect(200);
      expect(cuerpo<Ficha>(llena).faltan).toEqual(['fotos']);
      expect(cuerpo<Ficha>(llena).datos).toMatchObject({
        metros_cuadrados: 38.5,
        acepta_mascotas: false,
        amoblado: false,
        disponible_desde: enDias(10),
        administracion_centavos: null,
      });
      await foto('Sala');
      expect((await ficha()).faltan).toEqual([]);
    });

    it('pide el valor de la administración solo si va aparte, y pasar a «no hay» lo borra', async () => {
      const aparte = cuerpo<Ficha>(
        await cambiar({ administracion: 'APARTE' }).expect(200),
      );
      expect(aparte.faltan).toContain('administracion_centavos');
      await cambiar({ administracion_centavos: 12_000_000 }).expect(200);
      expect((await ficha()).faltan).not.toContain('administracion_centavos');

      const rechazo = await cambiar({
        administracion: 'NO_HAY',
        administracion_centavos: 5,
      });
      expect([rechazo.status, codigoDe(rechazo)]).toEqual([
        400,
        'ADMINISTRACION_SIN_VALOR',
      ]);
      await cambiar({ administracion: 'NO_HAY' }).expect(200);
      expect((await ficha()).datos.administracion_centavos).toBeNull();
    });

    it('null deja un dato sin responder; vacío, texto donde va número o un día que no existe son 400', async () => {
      await cambiar({ piso: 3 }).expect(200);
      await cambiar({ piso: null }).expect(200);
      expect((await ficha()).faltan).toContain('piso');
      expect(codigoDe(await cambiar({}).expect(400))).toBe('SIN_CAMPOS');
      await cambiar({ piso: 'tercero' }).expect(400);
      await cambiar({ parqueadero: 'TAL_VEZ' }).expect(400);
      await cambiar({ disponible_desde: '2027-02-31' }).expect(400);
    });

    it('a un parqueadero no se le preguntan habitaciones ni mascotas', async () => {
      await prisma.unidad.update({
        where: { id: unidadId },
        data: {
          tipo: 'PARQUEADERO',
          numero_habitaciones: null,
          acepta_mascotas: null,
        },
      });
      const { faltan } = await ficha();
      expect(faltan).not.toContain('numero_habitaciones');
      expect(faltan).not.toContain('acepta_mascotas');
      expect(faltan).toContain('administracion');
    });

    it('cada cambio deja su hecho, con lo que cambió y nada más', async () => {
      await cambiar({ piso: 2, amoblado: true }).expect(200);
      await cambiar({ piso: 2 }).expect(200);
      await cambiar({ piso: 4 }).expect(200);
      const hechos = await prisma.hecho.findMany({
        where: { arrendador_id: e.arrendadorId, tipo: 'FICHA_CAMBIADA' },
        orderBy: { secuencia: 'asc' },
      });
      expect(hechos.map(({ antes, despues }) => ({ antes, despues }))).toEqual([
        {
          antes: { piso: null, amoblado: null },
          despues: { unidad: unidadId, piso: 2, amoblado: true },
        },
        { antes: { piso: 2 }, despues: { unidad: unidadId, piso: 4 } },
      ]);
    });
  });

  describe('Fotos', () => {
    it('sube, ordena, esconde y quita; nunca devuelve rutas', async () => {
      const sala = await foto('  Sala ');
      const cocina = await foto('Cocina', { visible: 'false' });
      expect([sala.espacio, sala.visible, sala.orden]).toEqual([
        'Sala',
        true,
        1,
      ]);
      expect([cocina.visible, cocina.orden]).toEqual([false, 2]);

      const r = await e
        .patch(`${base}/fotos/orden`, { ids: [cocina.id, sala.id] })
        .expect(200);
      expect((r.body as Ficha).fotos.map(({ espacio }) => espacio)).toEqual([
        'Cocina',
        'Sala',
      ]);
      esperarSinCamposSensibles(r.body);
      expect(JSON.stringify(r.body)).not.toContain('inmuebles/');

      await e
        .patch(`${base}/fotos/${cocina.id}`, { visible: true })
        .expect(200);
      const quedan = cuerpo<Ficha>(
        await borrar(`${base}/fotos/${sala.id}`).expect(200),
      );
      expect(quedan.fotos).toMatchObject([{ id: cocina.id, visible: true }]);
      expect(archivosDe(`inmuebles/${inmuebleId}`)).toHaveLength(1);
      await borrar(`${base}/fotos/${sala.id}`).expect(404);
      await e.patch(`${base}/fotos/${sala.id}`, { visible: true }).expect(404);
    });

    it('un orden al que le sobra o le falta una foto se rechaza', async () => {
      const a = await foto('A');
      const b = await foto('B');
      for (const ids of [[a.id], [a.id, b.id, unidadId], [a.id, unidadId]]) {
        const r = await e.patch(`${base}/fotos/orden`, { ids });
        expect([r.status, codigoDe(r)]).toEqual([409, 'FOTOS_DESACTUALIZADAS']);
      }
    });

    it('hasta 20 a la vez, también si llegan juntas, y la que no cabe no deja archivo', async () => {
      const ahora = new Date();
      await prisma.fotoUnidad.createMany({
        data: Array.from({ length: 18 }, (_, i) => ({
          unidad_id: unidadId,
          espacio: `E${i}`,
          ruta: `${i}`,
          orden: i + 1,
          tomada_en: ahora,
          creado_en: ahora,
        })),
      });
      const estados = (
        await Promise.all(['X', 'Y', 'Z', 'W'].map((nombre) => subir(nombre)))
      ).map(({ status }) => status);
      expect(estados.sort()).toEqual([201, 201, 409, 409]);
      expect(codigoDe(await subir('Otra'))).toBe('LIMITE_DE_FOTOS');
      expect(archivosDe(`inmuebles/${inmuebleId}`)).toHaveLength(2);
      const { fotos } = await ficha();
      await borrar(`${base}/fotos/${fotos[0].id}`).expect(200);
      await foto('Ahora sí');
    });

    it('rechaza lo que no es una foto, sin espacio o con fecha futura', async () => {
      await subir('Sala', {}, TEXTO_PLANO).expect(415);
      await subir('   ').expect(400);
      const r = await subir('Sala', { tomada_en: enDias(3) });
      expect([r.status, codigoDe(r)]).toEqual([400, 'FECHA_FUTURA']);
      expect(archivosDe(`inmuebles/${inmuebleId}`)).toEqual([]);
    });

    it('la foto principal de siempre no se mezcla con las de la ficha', async () => {
      await e
        .subir(`${base}/foto-principal`)
        .attach('foto', archivoDePrueba('png', 'portada'), {
          filename: 'p.png',
          contentType: 'image/png',
        })
        .expect(200);
      const { foto_principal_url } = await prisma.unidad.findUniqueOrThrow({
        where: { id: unidadId },
      });
      const { id } = await foto('Sala');
      await borrar(`${base}/fotos/${id}`).expect(200);
      expect(bucket.archivos.has(foto_principal_url ?? '')).toBe(true);
      expect((await ficha()).fotos).toEqual([]);
    });

    it('una unidad sin contratos se sigue pudiendo eliminar, con su ficha y sus archivos', async () => {
      await cambiar({ piso: 1 }).expect(200);
      await foto('Sala');
      await borrar(`${base}/fotos/${(await foto('Baño')).id}`).expect(200);
      await borrar(base).expect(200);
      expect(archivosDe(`inmuebles/${inmuebleId}`)).toEqual([]);
    });

    it('la ficha ajena, la inventada y la de otro inmueble dan el mismo 404', async () => {
      const { id } = await foto('Sala');
      const otra = await Escenario.crear(entorno.app, 'Otra Persona');
      const v = await e.vinculado();
      const { message } = cuerpo<{ message: string }>(
        await e.get(`${base}/ficha`, otra.token).expect(404),
      );
      for (const ruta of [
        `/inmuebles/${inmuebleId}/unidades/${inmuebleId}/ficha`,
        `/inmuebles/${unidadId}/unidades/${unidadId}/ficha`,
      ]) {
        const r = await e.get(ruta).expect(404);
        expect(cuerpo<{ message: string }>(r).message).toBe(message);
      }
      await e.patch(`${base}/ficha`, { piso: 1 }, otra.token).expect(404);
      await borrar(`${base}/fotos/${id}`, otra.token).expect(404);
      await e.get(`${base}/ficha`, v.inquilino).expect(401);
    });
  });

  describe('Entrega desde la ficha', () => {
    it('copia el archivo a la carpeta del contrato, con la fecha de hoy y de dónde viene', async () => {
      const sala = await foto('Sala', { tomada_en: enDias(-40) });
      const cocina = await foto('Cocina');
      const contrato = await contratoAqui();
      const r = await desdeFicha(contrato.id, [cocina.id, sala.id]).expect(201);
      const entregadas = cuerpo<Entregada[]>(r);
      expect(entregadas).toMatchObject([
        { zona: 'Cocina', momento: 'ENTREGA', foto_unidad_id: cocina.id },
        { zona: 'Sala', momento: 'ENTREGA', foto_unidad_id: sala.id },
      ]);
      expect(entregadas[1].tomada_en.slice(0, 10)).toBe(enDias(-40));
      expect(Date.now() - Date.parse(entregadas[1].creado_en)).toBeLessThan(
        60_000,
      );
      esperarSinCamposSensibles(r.body);
      const filas = await prisma.fotoInventario.findMany({
        where: { contrato_id: contrato.id },
        include: { foto_unidad: true },
      });
      for (const { foto_ruta, foto_unidad } of filas) {
        expect(foto_ruta).toMatch(
          new RegExp(`^fotos-inventario/${contrato.id}/`),
        );
        expect(bucket.archivos.get(foto_ruta ?? '')).toEqual(
          bucket.archivos.get(foto_unidad?.ruta ?? ''),
        );
      }
    });

    it('editar o quitar la ficha no cambia nada del contrato: ni la entrega ni los datos con los que se hizo', async () => {
      await cambiar({
        piso: 5,
        amoblado: false,
        disponible_desde: enDias(1),
      }).expect(200);
      const sala = await foto('Sala');
      const { id } = await contratoAqui();
      await desdeFicha(id, [sala.id]).expect(201);
      const leer = async () => {
        const entrega = await prisma.fotoInventario.findMany({
          where: { contrato_id: id },
        });
        const { ficha_al_crear } = await prisma.contrato.findUniqueOrThrow({
          where: { id },
        });
        return {
          ficha_al_crear,
          entrega,
          // El archivo que la entrega dice tener: si fuera el de la ficha, se perdería al quitarla.
          archivos: entrega.map(({ foto_ruta }) =>
            bucket.archivos.get(foto_ruta ?? '')?.toString('hex'),
          ),
        };
      };
      const antes = await leer();
      expect(antes.ficha_al_crear).toMatchObject({
        tipo: 'APARTAMENTO',
        piso: 5,
        amoblado: false,
        parqueadero: null,
        disponible_desde: enDias(1),
      });
      expect(antes.archivos).toEqual([expect.any(String)]);

      await cambiar({ piso: 1, amoblado: true }).expect(200);
      await e
        .patch(`${base}/fotos/${sala.id}`, { espacio: 'Otro nombre' })
        .expect(200);
      await borrar(`${base}/fotos/${sala.id}`).expect(200);
      expect(await leer()).toEqual(antes);
      // Repetir la petición tampoco la cambia, aunque la foto ya no esté en la ficha.
      await desdeFicha(id, [sala.id]).expect(201);
      expect(await leer()).toEqual(antes);
    });

    it('la ficha de ese día es solo para adentro: ninguna respuesta del contrato la trae', async () => {
      const creado = await contratoAqui();
      const lista = await e.get('/contratos').expect(200);
      const detalle = await e.get(`/contratos/${creado.id}`).expect(200);
      for (const cuerpo of [creado, lista.body, detalle.body] as unknown[]) {
        expect(JSON.stringify(cuerpo)).toContain(creado.id);
        expect(JSON.stringify(cuerpo)).not.toContain('ficha_al_crear');
      }
    });

    it('el arriendo que ya existía también guarda la ficha de ese día', async () => {
      await cambiar({ piso: 7 }).expect(200);
      const id = idDe(
        await e
          .existente({ lugar_nuevo: undefined, unidad_id: unidadId })
          .expect(201),
      );
      const { ficha_al_crear } = await prisma.contrato.findUniqueOrThrow({
        where: { id },
      });
      expect(ficha_al_crear).toMatchObject({ piso: 7 });
    });

    it('si una copia falla no queda ninguna foto ni ningún archivo, y se puede repetir', async () => {
      const ids = [(await foto('A')).id, (await foto('B')).id];
      const { id } = await contratoAqui();
      let copias = 0;
      const falla = jest
        .spyOn(bucket, 'subirArchivo')
        .mockImplementation((buffer, ruta) => {
          copias += 1;
          if (copias === 2) {
            return Promise.reject(new Error('storage caído'));
          }
          bucket.archivos.set(ruta, buffer);
          return Promise.resolve(ruta);
        });
      const r = await desdeFicha(id, ids);
      falla.mockRestore();
      expect([r.status, codigoDe(r)]).toEqual([503, 'FOTOS_SIN_COPIAR']);
      expect(copias).toBe(2);
      expect(archivosDe(`fotos-inventario/${id}`)).toEqual([]);
      expect(
        await prisma.fotoInventario.count({ where: { contrato_id: id } }),
      ).toBe(0);
      await desdeFicha(id, ids).expect(201);
      expect(archivosDe(`fotos-inventario/${id}`)).toHaveLength(2);
    });

    it('dos peticiones iguales a la vez dejan una sola copia', async () => {
      const ids = [(await foto('A')).id];
      const { id } = await contratoAqui();
      const respuestas = await Promise.all([
        desdeFicha(id, ids),
        desdeFicha(id, ids),
      ]);
      expect(respuestas.map(({ status }) => status)).toEqual([201, 201]);
      expect(respuestas[0].body).toMatchObject([
        { id: cuerpo<Entregada[]>(respuestas[1])[0].id },
      ]);
      expect(archivosDe(`fotos-inventario/${id}`)).toHaveLength(1);
    });

    it('no acepta fotos retiradas, de otra unidad ni un contrato ajeno o cancelado', async () => {
      const sala = await foto('Sala');
      const { id } = await contratoAqui();
      const otro = await e.contrato();
      await desdeFicha(otro.id, [sala.id]).expect(404);
      const ajeno = await Escenario.crear(entorno.app, 'Otra Persona');
      await e
        .post(
          `/contratos/${id}/fotos-inventario/desde-ficha`,
          { ids: [sala.id] },
          ajeno.token,
        )
        .expect(404);
      await desdeFicha(id, []).expect(400);
      await prisma.contrato.update({
        where: { id },
        data: { estado: 'CANCELADO' },
      });
      const r = await desdeFicha(id, [sala.id]);
      expect([r.status, codigoDe(r)]).toEqual([409, 'CONTRATO_NO_ACTIVO']);
      await prisma.contrato.update({
        where: { id },
        data: { estado: 'ACTIVO' },
      });
      await borrar(`${base}/fotos/${sala.id}`).expect(200);
      await desdeFicha(id, [sala.id]).expect(404);
    });
  });

  it('mis datos trae la ficha, y cerrar la cuenta borra sus fotos', async () => {
    await cambiar({ piso: 9 }).expect(200);
    await foto('Terraza');
    const { inmuebles } = cuerpo<{
      inmuebles: {
        unidades: { ficha: object; fotos_de_la_ficha: string[] }[];
      }[];
    }>(await e.get('/cuenta/mis-datos').expect(200));
    expect(inmuebles[0].unidades[0]).toMatchObject({
      ficha: { piso: 9 },
      fotos_de_la_ficha: ['Terraza'],
    });
    await e
      .post('/cuenta/baja', { contrasena: 'clave123', entiendo: true })
      .expect(200);
    expect(archivosDe(`inmuebles/${inmuebleId}`)).toEqual([]);
  });
});
