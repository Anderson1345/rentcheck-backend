import { prefijoDeGastos } from '../src/gasto/ruta-gasto';
import { AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import {
  archivoDePrueba,
  EJECUTABLE_FALSO,
  MIMETYPE_DE_PRUEBA,
  type TipoArchivoPrueba,
} from './helpers/archivos.helper';
import { crearInmueble } from './helpers/crear-datos.helper';
import { Escenario } from './helpers/escenario';
import { enDias } from './helpers/fechas.helper';

interface Gasto {
  id: string;
  inmueble: { id: string; direccion: string };
  unidad: { id: string; nombre: string } | null;
  categoria: string;
  en_que: string;
  valor_centavos: number;
  dia: string;
  archivo_tipo: string | null;
  archivo_url?: string | null;
  anulado_en: string | null;
  motivo_anulacion: string | null;
}
interface Pagina {
  items: Gasto[];
  siguiente_cursor: string | null;
}

const ANIO = Number(enDias(0).slice(0, 4));
const NO_EXISTE = '00000000-0000-4000-8000-000000000000';

describe('Gastos de quien arrienda (BK4 J2)', () => {
  let app: AppDePrueba['app'];
  let prisma: AppDePrueba['prisma'];
  let bucket: AppDePrueba['bucket'];
  let cerrar: AppDePrueba['cerrar'];
  let e: Escenario;
  let inmueble: string;
  let unidad: string;
  let consecutivo = 0;

  beforeAll(async () => {
    ({ app, prisma, bucket, cerrar } = await levantarApp());
  });
  beforeEach(async () => {
    e = await Escenario.crear(app);
    ({ inmueble, unidad } = await otroInmueble());
    bucket.archivos.clear();
  });
  afterAll(() => cerrar());

  const otroInmueble = async (quien = e) => {
    consecutivo += 1;
    const i = await crearInmueble(app, quien.token, `GAS-${consecutivo}`);
    return { inmueble: i.id, unidad: i.unidades[0].id };
  };
  const cuerpo = (datos: Record<string, unknown> = {}) => ({
    inmueble_id: inmueble,
    categoria: 'PREDIAL',
    en_que: 'Predial del año',
    valor_centavos: 50_000_000,
    dia: enDias(0),
    ...datos,
  });
  const anotar = (datos: Record<string, unknown> = {}) =>
    e.post('/gastos', cuerpo(datos));
  /** Multipart, como lo manda la app con una foto. */
  const conArchivo = (
    metodo: 'post' | 'patch',
    ruta: string,
    campos: Record<string, unknown>,
    tipo: TipoArchivoPrueba = 'pdf',
    contenido = archivoDePrueba(tipo, JSON.stringify(campos)),
  ) => {
    const peticion =
      metodo === 'post' ? e.subir(ruta) : e.patch(ruta).send(undefined);
    for (const [campo, valor] of Object.entries(campos)) {
      void peticion.field(campo, String(valor));
    }
    return peticion.attach('archivo', contenido, {
      filename: 'factura',
      contentType: MIMETYPE_DE_PRUEBA[tipo],
    });
  };
  const gasto = (r: { body: unknown }) => r.body as Gasto;
  const error = (r: { status: number; body: unknown }) => [
    r.status,
    (r.body as { codigo?: string }).codigo,
  ];
  const ver = async (id: string) =>
    gasto(await e.get(`/gastos/${id}`).expect(200));
  const hechos = (arrendador = e.arrendadorId) =>
    prisma.hecho.findMany({
      where: { arrendador_id: arrendador },
      orderBy: { secuencia: 'asc' },
      select: {
        tipo: true,
        antes: true,
        despues: true,
        contrato_id: true,
        unidad_id: true,
      },
    });

  it('anota de un inmueble o de una unidad, con foto o sin ella, y queda su hecho sin textos', async () => {
    const simple = gasto(
      await anotar({ en_que: '  Predial \n 2030 ' }).expect(201),
    );
    expect(simple).toMatchObject({
      inmueble: { id: inmueble },
      unidad: null,
      categoria: 'PREDIAL',
      en_que: 'Predial 2030',
      valor_centavos: 50_000_000,
      dia: enDias(0),
      archivo_tipo: null,
      archivo_url: null,
      anulado_en: null,
      motivo_anulacion: null,
    });
    const conFoto = gasto(
      await conArchivo('post', '/gastos', {
        ...cuerpo({ en_que: 'Pintura de la sala', categoria: 'MEJORA' }),
        unidad_id: unidad,
        confirmar_repetido: false,
      }).expect(201),
    );
    expect(conFoto).toMatchObject({
      unidad: { id: unidad },
      archivo_tipo: 'PDF',
      archivo_url: expect.stringMatching(/^https:/) as string,
    });
    expect(JSON.stringify(conFoto)).not.toContain(e.arrendadorId);
    const rutas = [...bucket.archivos.keys()];
    expect(rutas).toHaveLength(1);
    expect(rutas[0].startsWith(prefijoDeGastos(e.arrendadorId))).toBe(true);
    const fila = await prisma.gasto.findUniqueOrThrow({
      where: { id: conFoto.id },
    });
    expect(fila.archivo_huella).toMatch(/^[0-9a-f]{64}$/);

    const registro = await hechos();
    expect(registro).toMatchObject([
      {
        tipo: 'GASTO_ANOTADO',
        contrato_id: null,
        unidad_id: null,
        antes: null,
        despues: {
          gasto: simple.id,
          inmueble,
          unidad: null,
          categoria: 'PREDIAL',
          valor_centavos: 50_000_000,
          dia: enDias(0),
          con_archivo: false,
        },
      },
      { despues: { gasto: conFoto.id, unidad, con_archivo: true } },
    ]);
    expect(JSON.stringify(registro)).not.toMatch(/Predial 2030|Pintura/);
  });

  it('no acepta datos malos, fechas futuras ni lugares que no son', async () => {
    const malos: Record<string, unknown>[] = [
      { valor_centavos: 0 },
      { valor_centavos: -5 },
      { valor_centavos: 2_147_483_648 },
      { valor_centavos: 10.5 },
      { categoria: 'VIAJES' },
      { en_que: '   ' },
      { en_que: 'x'.repeat(81) },
      { dia: enDias(1) },
      { dia: '1999-12-31' },
      { dia: 'ayer' },
      { inmueble_id: 'x' },
      { unidad_id: 'x' },
    ];
    for (const datos of malos) {
      expect([datos, ...error(await anotar(datos))]).toEqual([
        datos,
        400,
        'VALIDACION',
      ]);
    }
    const otro = await otroInmueble();
    const ajeno = await otroInmueble(
      await Escenario.crear(app, 'Otra Persona'),
    );
    for (const datos of [
      { inmueble_id: NO_EXISTE },
      { inmueble_id: ajeno.inmueble },
      { unidad_id: otro.unidad },
      { unidad_id: ajeno.unidad },
      { inmueble_id: ajeno.inmueble, unidad_id: ajeno.unidad },
    ]) {
      expect(error(await anotar(datos))).toEqual([404, 'NO_ENCONTRADO']);
      expect(error(await conArchivo('post', '/gastos', cuerpo(datos)))).toEqual(
        [404, 'NO_ENCONTRADO'],
      );
    }
    expect(
      error(
        await conArchivo('post', '/gastos', cuerpo(), 'png', EJECUTABLE_FALSO),
      ),
    ).toEqual([415, 'ARCHIVO_CONTENIDO_INVALIDO']);
    expect(await prisma.gasto.count({ where: { inmueble_id: inmueble } })).toBe(
      0,
    );
    expect(bucket.archivos.size).toBe(0);
    expect(await hechos()).toEqual([]);
  });

  it('se lista por año, con cursor y por inmueble, sin saltar ni repetir', async () => {
    const otro = await otroInmueble();
    const dias = [0, 0, 0, -1, -1, -400, -400];
    for (const [i, d] of dias.entries()) {
      await anotar({
        dia: enDias(d),
        en_que: `Gasto ${i}`,
        inmueble_id: i % 2 ? otro.inmueble : inmueble,
      }).expect(201);
    }
    const recorrer = async (consulta: string) => {
      const vistos: Gasto[] = [];
      let cursor: string | null = null;
      do {
        const pagina = (
          await e
            .get(
              `/gastos?limite=2${consulta}${cursor ? `&cursor=${cursor}` : ''}`,
            )
            .expect(200)
        ).body as Pagina;
        expect(pagina.items.length).toBeLessThanOrEqual(2);
        vistos.push(...pagina.items);
        cursor = pagina.siguiente_cursor;
      } while (cursor);
      return vistos;
    };
    const anios = [...new Set(dias.map((d) => enDias(d).slice(0, 4)))];
    let total = 0;
    for (const anio of anios) {
      const suyos = await recorrer(`&anio=${anio}`);
      const esperados = dias.filter((d) => enDias(d).startsWith(anio));
      expect(new Set(suyos.map((g) => g.id)).size).toBe(esperados.length);
      expect(suyos.map((g) => g.dia)).toEqual(
        esperados.map(enDias).sort().reverse(),
      );
      expect(suyos.every((g) => g.archivo_url === undefined)).toBe(true);
      total += suyos.length;
    }
    expect(total).toBe(dias.length);
    // Sin año, el de hoy en Bogotá.
    expect(await recorrer('')).toEqual(await recorrer(`&anio=${ANIO}`));
    const soloOtro = await recorrer(`&inmueble_id=${otro.inmueble}`);
    expect(soloOtro.length).toBeGreaterThan(0);
    expect(soloOtro.every((g) => g.inmueble.id === otro.inmueble)).toBe(true);

    for (const mala of [
      'cursor=abc',
      `cursor=${Buffer.from('2030-02-31|x').toString('base64url')}`,
      `cursor=${Buffer.from(`2030-99-99|${NO_EXISTE}`).toString('base64url')}`,
      'limite=0',
      'limite=51',
      'anio=1999',
      'anio=dos',
      'inmueble_id=x',
    ]) {
      expect([mala, ...error(await e.get(`/gastos?${mala}`))]).toEqual([
        mala,
        400,
        'VALIDACION',
      ]);
    }
    await e.get(`/gastos?inmueble_id=${NO_EXISTE}`).expect(404);
  });

  it('se corrige cada dato; el hecho dice solo lo que cambió', async () => {
    const { id } = gasto(
      await anotar({ unidad_id: unidad, dia: enDias(-3) }).expect(201),
    );
    const ruta = `/gastos/${id}`;
    expect(error(await e.patch(ruta, {}))).toEqual([400, 'SIN_CAMPOS']);
    expect(error(await e.patch(ruta, { confirmar_repetido: true }))).toEqual([
      400,
      'SIN_CAMPOS',
    ]);
    // Lo mismo que ya tenía no deja hecho.
    await e.patch(ruta, { valor_centavos: 50_000_000 }).expect(200);
    expect(
      gasto(
        await e
          .patch(ruta, { valor_centavos: 700, en_que: 'Otra cosa' })
          .expect(200),
      ),
    ).toMatchObject({
      valor_centavos: 700,
      en_que: 'Otra cosa',
      unidad: { id: unidad },
      dia: enDias(-3),
      categoria: 'PREDIAL',
    });
    expect((await hechos()).slice(1)).toMatchObject([
      {
        tipo: 'GASTO_CORREGIDO',
        antes: { valor_centavos: 50_000_000 },
        despues: {
          gasto: id,
          valor_centavos: 700,
          campos: ['en_que', 'valor_centavos'],
        },
      },
    ]);
    // Null solo quita la unidad.
    expect(
      gasto(
        await e.patch(ruta, { unidad_id: null, categoria: null }).expect(200),
      ),
    ).toMatchObject({ unidad: null, categoria: 'PREDIAL' });
    await e.patch(ruta, { unidad_id: unidad }).expect(200);

    // Al cambiar de inmueble, la unidad de antes no puede seguir.
    const otro = await otroInmueble();
    expect(
      error(
        await e.patch(ruta, { inmueble_id: otro.inmueble, unidad_id: unidad }),
      ),
    ).toEqual([404, 'NO_ENCONTRADO']);
    expect(
      gasto(await e.patch(ruta, { inmueble_id: otro.inmueble }).expect(200)),
    ).toMatchObject({ inmueble: { id: otro.inmueble }, unidad: null });
    expect(error(await e.patch(ruta, { unidad_id: unidad }))).toEqual([
      404,
      'NO_ENCONTRADO',
    ]);
    for (const malo of [
      { dia: enDias(1) },
      { valor_centavos: 0 },
      { en_que: '' },
    ]) {
      expect(error(await e.patch(ruta, malo))).toEqual([400, 'VALIDACION']);
    }
    const ajeno = await otroInmueble(
      await Escenario.crear(app, 'Otra Persona'),
    );
    await e.patch(ruta, { inmueble_id: ajeno.inmueble }).expect(404);
    await e.patch(`/gastos/${NO_EXISTE}`, { valor_centavos: 1 }).expect(404);
    await e.patch('/gastos/resumen', { valor_centavos: 1 }).expect(404);
  });

  it('el archivo se cambia o se quita, y el anterior se borra solo cuando la base ya confirmó', async () => {
    const { id } = gasto(
      await conArchivo('post', '/gastos', cuerpo()).expect(201),
    );
    const ruta = `/gastos/${id}`;
    const [primero] = bucket.archivos.keys();
    const cambiado = gasto(
      await conArchivo('patch', ruta, { valor_centavos: 9 }, 'png').expect(200),
    );
    expect(cambiado).toMatchObject({
      archivo_tipo: 'IMAGEN',
      valor_centavos: 9,
    });
    const [segundo, ...mas] = bucket.archivos.keys();
    expect(mas).toEqual([]);
    expect(segundo).not.toBe(primero);

    // Si la base no acepta el cambio, queda el de antes y no sobra nada.
    await conArchivo('patch', ruta, { inmueble_id: NO_EXISTE }).expect(404);
    expect([...bucket.archivos.keys()]).toEqual([segundo]);
    expect(
      error(await conArchivo('patch', ruta, { quitar_archivo: true })),
    ).toEqual([400, 'ARCHIVO_Y_QUITAR']);

    // El almacén caído no tumba la corrección.
    const borrar = jest
      .spyOn(bucket, 'eliminarArchivo')
      .mockRejectedValueOnce(new Error('caído'));
    await e.patch(ruta, { quitar_archivo: true }).expect(200);
    expect(borrar).toHaveBeenCalledWith(segundo);
    borrar.mockRestore();
    expect(await ver(id)).toMatchObject({
      archivo_tipo: null,
      archivo_url: null,
    });
    const antes = (await hechos()).length;
    await e.patch(ruta, { quitar_archivo: true }).expect(200);
    expect(await hechos()).toHaveLength(antes);
    expect((await hechos()).at(-1)).toMatchObject({
      antes: {},
      despues: { gasto: id, campos: ['archivo'] },
    });
  });

  it('se anula con motivo: se sigue viendo, no se corrige y no se vuelve a anular', async () => {
    const { id } = gasto(
      await conArchivo('post', '/gastos', cuerpo()).expect(201),
    );
    for (const malo of [{}, { motivo: ' ' }, { motivo: 'x'.repeat(201) }]) {
      expect(error(await e.post(`/gastos/${id}/anular`, malo))).toEqual([
        400,
        'VALIDACION',
      ]);
    }
    const anulado = gasto(
      await e
        .post(`/gastos/${id}/anular`, { motivo: 'Lo anoté dos veces' })
        .expect(200),
    );
    expect(anulado).toMatchObject({
      anulado_en: expect.any(String) as string,
      motivo_anulacion: 'Lo anoté dos veces',
      archivo_url: expect.any(String) as string,
    });
    expect(bucket.archivos.size).toBe(1);
    const { items } = (await e.get('/gastos').expect(200)).body as Pagina;
    expect(items).toMatchObject([
      { id, motivo_anulacion: 'Lo anoté dos veces' },
    ]);
    expect(
      error(await e.post(`/gastos/${id}/anular`, { motivo: 'Otra vez' })),
    ).toEqual([409, 'GASTO_ANULADO']);
    expect(
      error(await e.patch(`/gastos/${id}`, { valor_centavos: 1 })),
    ).toEqual([409, 'GASTO_ANULADO']);
    expect(
      error(await conArchivo('patch', `/gastos/${id}`, { en_que: 'x' })),
    ).toEqual([409, 'GASTO_ANULADO']);
    expect(bucket.archivos.size).toBe(1);
    const registro = await hechos();
    expect(registro).toHaveLength(2);
    expect(registro[1]).toMatchObject({
      tipo: 'GASTO_ANULADO',
      antes: null,
      despues: { gasto: id, valor_centavos: 50_000_000 },
    });
    expect(JSON.stringify(registro)).not.toContain('dos veces');
  });

  it('con la misma clave queda un solo gasto, un hecho y ningún archivo de sobra', async () => {
    const enviar = (clave: string, datos: Record<string, unknown> = {}) =>
      conArchivo('post', '/gastos', cuerpo(datos)).set(
        'Idempotency-Key',
        clave,
      );
    const primera = await enviar('gasto-clave-1').expect(201);
    const segunda = await enviar('gasto-clave-1').expect(201);
    expect(segunda.headers['idempotent-replayed']).toBe('true');
    expect(segunda.body).toEqual(primera.body);
    expect(error(await enviar('gasto-clave-1', { valor_centavos: 2 }))).toEqual(
      [422, 'IDEMPOTENCY_KEY_REUTILIZADA'],
    );
    expect(error(await enviar('corta'))).toEqual([
      400,
      'IDEMPOTENCY_KEY_INVALIDA',
    ]);
    expect(bucket.archivos.size).toBe(1);

    for (let i = 0; i < 4; i += 1) {
      const clave = `gasto-a-la-vez-${i}`;
      const respuestas = await Promise.all([
        enviar(clave),
        enviar(clave),
        enviar(clave),
      ]);
      for (const r of respuestas) {
        expect([201, 409]).toContain(r.status);
        if (r.status === 409) expect(error(r)[1]).toBe('SOLICITUD_EN_PROCESO');
      }
      expect((await enviar(clave).expect(201)).headers).toHaveProperty(
        'idempotent-replayed',
      );
    }
    expect(await prisma.gasto.count({ where: { inmueble_id: inmueble } })).toBe(
      5,
    );
    expect(await hechos()).toHaveLength(5);
    expect(bucket.archivos.size).toBe(5);

    // La clave de una persona no sirve para lo de otra.
    const otra = await Escenario.crear(app, 'Otra Persona');
    const suyo = await otroInmueble(otra);
    const r = await otra
      .post('/gastos', cuerpo({ inmueble_id: suyo.inmueble }))
      .set('Idempotency-Key', 'gasto-clave-1')
      .expect(201);
    expect(gasto(r).inmueble.id).toBe(suyo.inmueble);
  });

  it('anular y corregir a la vez, o anular dos veces: gana uno y nada queda a medias', async () => {
    for (let i = 0; i < 5; i += 1) {
      const { id } = gasto(
        await conArchivo('post', '/gastos', cuerpo()).expect(201),
      );
      const [corregido, anulado] = await Promise.all([
        conArchivo('patch', `/gastos/${id}`, { valor_centavos: 777 }, 'png'),
        e.post(`/gastos/${id}/anular`, { motivo: 'Me equivoqué' }),
      ]);
      expect(anulado.status).toBe(200);
      expect([200, 409]).toContain(corregido.status);
      const final = await ver(id);
      expect(final.anulado_en).not.toBeNull();
      expect([final.valor_centavos, final.archivo_tipo]).toEqual(
        corregido.status === 200 ? [777, 'IMAGEN'] : [50_000_000, 'PDF'],
      );
      expect(
        await prisma.hecho.count({
          where: {
            arrendador_id: e.arrendadorId,
            despues: { path: ['gasto'], equals: id },
          },
        }),
      ).toBe(corregido.status === 200 ? 3 : 2);
    }
    expect(bucket.archivos.size).toBe(5);

    const { id } = gasto(await anotar().expect(201));
    const dos = await Promise.all(
      [1, 2, 3].map((n) =>
        e.post(`/gastos/${id}/anular`, { motivo: `Motivo ${n}` }),
      ),
    );
    expect(dos.map((r) => r.status).sort()).toEqual([200, 409, 409]);
    expect((await ver(id)).motivo_anulacion).toBe(
      gasto(dos.find((r) => r.status === 200)!).motivo_anulacion,
    );

    // Dos correcciones a la vez, cada una con su archivo: queda uno.
    const doble = gasto(await conArchivo('post', '/gastos', cuerpo()));
    const antes = bucket.archivos.size;
    const correcciones = await Promise.all(
      [1, 2].map((n) =>
        conArchivo('patch', `/gastos/${doble.id}`, { valor_centavos: n }),
      ),
    );
    expect(correcciones.map((r) => r.status)).toEqual([200, 200]);
    expect(bucket.archivos.size).toBe(antes);
    const { archivo_ruta } = await prisma.gasto.findUniqueOrThrow({
      where: { id: doble.id },
    });
    expect(bucket.archivos.has(archivo_ruta!)).toBe(true);
  });

  it('anotar mientras eliminan el inmueble: o queda el gasto, o no queda nada', async () => {
    const vistos = new Set<string>();
    for (let i = 0; i < 8; i += 1) {
      const lugar = await otroInmueble();
      const { inmueble: id } = lugar;
      bucket.archivos.clear();
      const crear = () =>
        conArchivo('post', '/gastos', cuerpo({ inmueble_id: id }));
      const quitar = () => e.eliminar(`/inmuebles/${id}`);
      // Un inmueble con unidades no se elimina: primero se va la suya.
      await e.eliminar(`/inmuebles/${id}/unidades/${lugar.unidad}`).expect(200);
      const [creado, eliminado] =
        i % 2
          ? await Promise.all([crear(), quitar()])
          : (await Promise.all([quitar(), crear()])).reverse();
      vistos.add(`${creado.status} ${eliminado.status}`);
      expect(['201 409', '404 200']).toContain(
        `${creado.status} ${eliminado.status}`,
      );
      const quedan = await prisma.gasto.count({ where: { inmueble_id: id } });
      expect(quedan).toBe(creado.status === 201 ? 1 : 0);
      expect(bucket.archivos.size).toBe(quedan);
    }
    expect(vistos.size).toBeGreaterThan(0);

    for (let i = 0; i < 4; i += 1) {
      const lugar = await otroInmueble();
      const [creado, eliminada] = await Promise.all([
        anotar({ inmueble_id: lugar.inmueble, unidad_id: lugar.unidad }),
        e.eliminar(`/inmuebles/${lugar.inmueble}/unidades/${lugar.unidad}`),
      ]);
      expect(['201 409', '404 200']).toContain(
        `${creado.status} ${eliminada.status}`,
      );
    }
  });

  it('anotar mientras se cierra la cuenta no deja gastos ni archivos', async () => {
    for (let i = 0; i < 4; i += 1) {
      e = await Escenario.crear(app);
      ({ inmueble, unidad } = await otroInmueble());
      const { id } = gasto(
        await conArchivo('post', '/gastos', cuerpo()).expect(201),
      );
      const [nuevo, corregido, cerrada] = await Promise.all([
        conArchivo('post', '/gastos', cuerpo()),
        conArchivo('patch', `/gastos/${id}`, { valor_centavos: 3 }),
        e.post('/cuenta/baja', { contrasena: 'clave123', entiendo: true }),
      ]);
      expect(cerrada.status).toBe(200);
      for (const r of [nuevo, corregido]) {
        expect([200, 201, 401, 404]).toContain(r.status);
      }
      expect(
        await prisma.gasto.count({ where: { arrendador_id: e.arrendadorId } }),
      ).toBe(0);
      expect(bucket.archivos.size).toBe(0);
    }
  });

  it('nadie más los ve: ni el inquilino, ni otra cuenta, ni quien no ha entrado', async () => {
    const v = await e.vinculado();
    const { id } = gasto(await anotar().expect(201));
    const otra = await Escenario.crear(app, 'Otra Persona');
    const rutas = [
      '/gastos',
      '/gastos/resumen',
      '/gastos/resumen/pdf',
      '/gastos/resumen/csv',
      `/gastos/${id}`,
    ];
    for (const ruta of rutas) {
      await e.get(ruta, v.inquilino).expect(401);
      await e.get(ruta, 'nada').expect(401);
    }
    await e.post('/gastos', cuerpo(), v.inquilino).expect(401);
    await e
      .patch(`/gastos/${id}`, { valor_centavos: 1 }, v.inquilino)
      .expect(401);
    await e
      .post(`/gastos/${id}/anular`, { motivo: 'x' }, v.inquilino)
      .expect(401);

    const inexistente = await otra.get(`/gastos/${NO_EXISTE}`).expect(404);
    for (const r of [
      await otra.get(`/gastos/${id}`),
      await otra.patch(`/gastos/${id}`, { valor_centavos: 1 }),
      await otra.post(`/gastos/${id}/anular`, { motivo: 'x' }),
    ]) {
      expect(r.status).toBe(404);
      expect((r.body as { mensaje: string }).mensaje).toBe(
        (inexistente.body as { mensaje: string }).mensaje,
      );
    }
    expect((await otra.get('/gastos').expect(200)).body).toEqual({
      items: [],
      siguiente_cursor: null,
    });
    expect((await otra.get('/gastos/resumen').expect(200)).body).toMatchObject({
      gastado_centavos: 0,
      por_inmueble: [],
    });
    // Ni por la historia del arriendo que sí comparten.
    const historia = await e
      .get(`/inquilino/contratos/${v.id}/historia`, v.inquilino)
      .expect(200);
    expect(JSON.stringify(historia.body).toLowerCase()).not.toContain('gasto');
    expect(await ver(id)).toMatchObject({ valor_centavos: 50_000_000 });
  });

  it('no usa la ruta ni la dirección que mande el cliente', async () => {
    const { id } = gasto(
      await anotar({
        archivo_ruta: 'contratos/x/v1.pdf',
        archivo_url: 'https://x',
        arrendador_id: NO_EXISTE,
      }).expect(201),
    );
    expect(
      await prisma.gasto.findUniqueOrThrow({ where: { id } }),
    ).toMatchObject({ archivo_ruta: null, arrendador_id: e.arrendadorId });
  });
});
