import { ENTRADAS_BASE_LEGAL } from '../src/base-legal';
import { archivoDePrueba } from './helpers/archivos.helper';
import { autenticarInquilino } from './helpers/crear-datos.helper';
import { AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { Escenario, idDe, type Vinculado } from './helpers/escenario';
import { enDias } from './helpers/fechas.helper';

const TECNICO = 'Crisanto Peñaloza';
const CELULAR = '3009998877';
const COSTO = 18_765_400;

interface Detalle {
  id: string;
  estado: string;
  inquilino_id: string;
  resuelta_en: string | null;
  dias_que_tomo: number | null;
  veces_reabierta: number;
  respuesta_inquilino: string | null;
  seguimientos: { autor: string; tipo: string; texto: string | null }[];
  base_legal: string[];
}

describe('Arreglos completos (BK2 G2)', () => {
  let app: AppDePrueba['app'];
  let prisma: AppDePrueba['prisma'];
  let bucket: AppDePrueba['bucket'];
  let cerrar: AppDePrueba['cerrar'];
  let e: Escenario;
  let otro: Escenario;

  beforeAll(async () => {
    ({ app, prisma, bucket, cerrar } = await levantarApp());
    e = await Escenario.crear(app);
    otro = await Escenario.crear(app);
  });
  afterAll(() => cerrar());

  const pedir = async (v: Vinculado): Promise<string> =>
    idDe(
      await e
        .subir('/solicitudes-mantenimiento', v.inquilino)
        .field('unidadId', v.contrato.unidad.id)
        .field('descripcion', 'Gotea la llave de la cocina')
        .field('urgencia', 'MEDIO')
        .expect(201),
    );
  const resolver = (id: string, datos: object = {}) =>
    e.patch(`/solicitudes-mantenimiento/${id}/estado`, {
      estado: 'RESUELTO',
      ...datos,
    });
  const responder = (v: Vinculado, id: string, cuerpo: object) =>
    e.post(`/inquilino/solicitudes/${id}/respuesta`, cuerpo, v.inquilino);
  const seguir = (
    ruta: string,
    token: string,
    campos: Record<string, string>,
  ) =>
    Object.entries(campos).reduce(
      (p, [campo, valor]) => p.field(campo, valor),
      e.subir(`${ruta}/seguimientos`, token),
    );
  const alertas = (contratoId: string, inquilino: boolean) =>
    prisma.alerta.findMany({
      where: {
        contrato_id: contratoId,
        [inquilino ? 'arrendador_id' : 'inquilino_id']: null,
      },
      orderBy: { creado_en: 'asc' },
    });

  it('el inquilino no ve el costo, la factura ni quién lo arregló, en ninguna parte', async () => {
    const v = await e.vinculado();
    const id = await pedir(v);
    const ruta = `/solicitudes-mantenimiento/${id}`;
    await e
      .patch(ruta, {
        titulo: 'Llave de la cocina',
        visita_en: enDias(2),
        visita_franja: 'MANANA',
        lo_arreglo_nombre: TECNICO,
      })
      .expect(200);
    await seguir(ruta, e.token, {
      tipo: 'FACTURA',
      texto: 'Factura del repuesto',
    })
      .attach('archivo', archivoDePrueba('pdf', 'factura'), {
        filename: 'f.pdf',
        contentType: 'application/pdf',
      })
      .expect(201);
    const resuelto = await resolver(id, {
      costo_centavos: COSTO,
      lo_arreglo_telefono: CELULAR,
    }).expect(200);
    expect(resuelto.body).toMatchObject({
      estado: 'RESUELTO',
      costo_centavos: COSTO,
      lo_arreglo_nombre: TECNICO,
      lo_arreglo_telefono: CELULAR,
      dias_que_tomo: 0,
    });
    const delArrendador = (await e.get(ruta).expect(200)).body as Detalle;
    expect(delArrendador.seguimientos).toEqual([
      expect.objectContaining({
        autor: 'ARRENDADOR',
        tipo: 'FACTURA',
        archivo_tipo: 'PDF',
      }),
    ]);

    const loQueVe = await Promise.all(
      [
        `/inquilino/solicitudes/${id}`,
        '/inquilino/solicitudes',
        '/solicitudes-mantenimiento/mias',
        `/inquilino/contratos/${v.id}/historia`,
        `/inquilino/contratos/${v.id}/hechos`,
        '/inquilino/alertas',
        '/cuenta/mis-datos',
      ].map(
        async (r) => (await e.get(r, v.inquilino).expect(200)).body as object,
      ),
    );
    expect(loQueVe[0]).toMatchObject({
      titulo: 'Llave de la cocina',
      visita_en: enDias(2),
      visita_franja: 'MANANA',
      seguimientos: [],
    });
    const texto = JSON.stringify(loQueVe);
    for (const secreto of [
      TECNICO,
      CELULAR,
      String(COSTO),
      'Factura del repuesto',
      'ARREGLO_DATOS_CAMBIADOS',
    ]) {
      expect(texto).not.toContain(secreto);
    }
    expect(Object.keys(loQueVe[0])).not.toEqual(
      expect.arrayContaining(['costo_centavos']),
    );

    // Tampoco van en los hechos ni en los avisos de nadie.
    const guardado = JSON.stringify([
      await prisma.hecho.findMany({
        where: { contrato_id: v.id },
        select: { tipo: true, antes: true, despues: true },
      }),
      await prisma.alerta.findMany({ where: { contrato_id: v.id } }),
    ]);
    expect(guardado).not.toMatch(new RegExp(`${TECNICO}|${CELULAR}|${COSTO}`));
    // Quien arrienda sí los tiene en sus datos.
    expect(
      JSON.stringify((await e.get('/cuenta/mis-datos').expect(200)).body),
    ).toContain(TECNICO);
  });

  it('sigue dañado: vuelve a EN_PROCESO, avisa y queda contado; quedó bien lo cierra', async () => {
    const v = await e.vinculado();
    const id = await pedir(v);
    await responder(v, id, { respuesta: 'QUEDO_BIEN' })
      .expect(409)
      .expect((r) =>
        expect(r.body).toMatchObject({ codigo: 'ARREGLO_NO_RESUELTO' }),
      );
    await resolver(id).expect(200);
    await responder(v, id, { respuesta: 'SIGUE_DANADO' })
      .expect(400)
      .expect((r) =>
        expect(r.body).toMatchObject({ codigo: 'SEGUIMIENTO_INCOMPLETO' }),
      );
    const reabierto = (
      await e
        .subir(`/inquilino/solicitudes/${id}/respuesta`, v.inquilino)
        .field('respuesta', 'SIGUE_DANADO')
        .field('texto', 'Volvió a gotear')
        .attach('foto', archivoDePrueba('png', 'gotea'), {
          filename: 'g.png',
          contentType: 'image/png',
        })
        .expect(200)
    ).body as Detalle;
    expect(reabierto).toMatchObject({
      estado: 'EN_PROCESO',
      resuelta_en: null,
      dias_que_tomo: null,
      veces_reabierta: 1,
      respuesta_inquilino: 'SIGUE_DANADO',
      seguimientos: [
        { autor: 'INQUILINO', tipo: 'FOTO', texto: 'Volvió a gotear' },
      ],
    });
    expect((await alertas(v.id, false)).map((a) => a.tipo)).toContain(
      'ARREGLO_REABIERTO',
    );
    // Al resolver otra vez, la respuesta de antes ya no cuenta.
    expect((await resolver(id).expect(200)).body).toMatchObject({
      respuesta_inquilino: null,
      veces_reabierta: 1,
    });
    await responder(v, id, { respuesta: 'QUEDO_BIEN' }).expect(200);
    await responder(v, id, { respuesta: 'SIGUE_DANADO', texto: 'Otra vez' })
      .expect(409)
      .expect((r) =>
        expect(r.body).toMatchObject({ codigo: 'ARREGLO_CERRADO' }),
      );
  });

  it('reabrir y resolver al mismo tiempo: gana una sola', async () => {
    const v = await e.vinculado();
    const id = await pedir(v);
    await resolver(id).expect(200);
    // Las dos leen el arreglo RESUELTO y esperan el mismo bloqueo.
    const estados = await prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Contrato" WHERE id = ${v.id}::uuid FOR UPDATE`;
        const reabrir = responder(v, id, {
          respuesta: 'SIGUE_DANADO',
          texto: 'No quedó',
        }).then((r) => r.status);
        await new Promise((listo) => setTimeout(listo, 700));
        const cerrarlo = resolver(id).then((r) => r.status);
        await new Promise((listo) => setTimeout(listo, 700));
        return { reabrir, cerrarlo };
      },
      { timeout: 10_000 },
    );
    expect([await estados.reabrir, await estados.cerrarlo].sort()).toEqual([
      200, 409,
    ]);
    const dobles = await Promise.all([
      resolver(id).then((r) => r.status),
      resolver(id).then((r) => r.status),
    ]);
    expect(dobles.filter((s) => s === 200)).toHaveLength(1);
  });

  it('solo se reabre con el contrato activo; responder que quedó bien, siempre', async () => {
    const v = await e.vinculado();
    const [uno, dos] = [await pedir(v), await pedir(v)];
    await resolver(uno).expect(200);
    await resolver(dos).expect(200);
    await prisma.contrato.update({
      where: { id: v.id },
      data: { estado: 'VENCIDO' },
    });
    const antes = bucket.archivos.size;
    await e
      .subir(`/inquilino/solicitudes/${uno}/respuesta`, v.inquilino)
      .field('respuesta', 'SIGUE_DANADO')
      .attach('foto', archivoDePrueba('png', 'tarde'), {
        filename: 'g.png',
        contentType: 'image/png',
      })
      .expect(409);
    // La foto que ya se había subido no queda suelta.
    expect(bucket.archivos.size).toBe(antes);
    await responder(v, dos, { respuesta: 'QUEDO_BIEN' }).expect(200);
  });

  it('anotar uno ya hecho, con clave, y le avisa al inquilino', async () => {
    const v = await e.vinculado();
    const ruta = `/contratos/${v.id}/arreglos`;
    const cuerpo = {
      descripcion: 'Cambio del calentador',
      pedida_por: 'INQUILINO',
      pedida_el: enDias(-12),
      resuelta_el: enDias(-9),
      costo_centavos: COSTO,
    };
    const primera = await e
      .post(ruta, cuerpo)
      .set('Idempotency-Key', 'arreglo-anotado-1')
      .expect(201);
    expect(primera.body).toMatchObject({
      estado: 'RESUELTO',
      pedida_por: 'INQUILINO',
      anotada_por: 'ARRENDADOR',
      dias_que_tomo: 3,
      costo_centavos: COSTO,
      contrato_id: v.id,
    });
    const repetida = await e
      .post(ruta, cuerpo)
      .set('Idempotency-Key', 'arreglo-anotado-1')
      .expect(201);
    expect(idDe(repetida)).toBe(idDe(primera));
    expect(repetida.headers['idempotent-replayed']).toBe('true');
    await e
      .post(ruta, { ...cuerpo, descripcion: 'Otra cosa' })
      .set('Idempotency-Key', 'arreglo-anotado-1')
      .expect(422);
    expect(
      (await alertas(v.id, true)).filter((a) => a.tipo === 'ARREGLO_ANOTADO'),
    ).toHaveLength(1);
    await responder(v, idDe(primera), { respuesta: 'QUEDO_BIEN' }).expect(200);

    await e.post(ruta, { ...cuerpo, pedida_el: enDias(-3) }).expect(400);
    await e.post(ruta, { descripcion: 'x', visita_en: enDias(-1) }).expect(400);
    await otro.post(ruta, cuerpo).expect(404);
    await prisma.contrato.update({
      where: { id: v.id },
      data: { estado: 'VENCIDO' },
    });
    await e.post(ruta, { descripcion: 'Uno nuevo' }).expect(409);
    await e.post(ruta, cuerpo).expect(201);
  });

  it('lo anotado antes de vincularse lo ve quien entra con el código', async () => {
    const contrato = await e.contrato();
    const id = idDe(
      await e
        .post(`/contratos/${contrato.id}/arreglos`, { descripcion: 'Pintura' })
        .expect(201),
    );
    expect(await alertas(contrato.id, true)).toHaveLength(0);
    const inquilino = await autenticarInquilino(
      app,
      contrato.codigo_acceso?.codigo ?? '',
      'arreglo-antes@correo.com',
    );
    const detalle = await e
      .get(`/inquilino/solicitudes/${id}`, inquilino)
      .expect(200);
    expect(detalle.body).toMatchObject({ descripcion: 'Pintura' });
  });

  it('seguimientos: cada uno en su ruta, hasta 20 y con lo que pide cada tipo', async () => {
    const v = await e.vinculado();
    const id = await pedir(v);
    const [mia, suya] = [
      `/solicitudes-mantenimiento/${id}`,
      `/inquilino/solicitudes/${id}`,
    ];
    await seguir(mia, e.token, { tipo: 'NOTA' }).expect(400);
    await seguir(mia, e.token, { tipo: 'FOTO' }).expect(400);
    await seguir(mia, e.token, { tipo: 'FOTO' })
      .attach('archivo', archivoDePrueba('pdf', 'no'), {
        filename: 'n.pdf',
        contentType: 'application/pdf',
      })
      .expect(400);
    await seguir(suya, e.token, { tipo: 'NOTA', texto: 'Hola' }).expect(401);
    await seguir(mia, otro.token, { tipo: 'NOTA', texto: 'Hola' }).expect(404);
    for (let i = 0; i < 2; i += 1) {
      await seguir(suya, v.inquilino, { tipo: 'NOTA', texto: 'Sigue igual' })
        .set('Idempotency-Key', 'seguimiento-1')
        .expect(201);
    }
    await seguir(mia, e.token, { tipo: 'NOTA', texto: 'Voy mañana' }).expect(
      201,
    );
    expect(
      ((await e.get(suya, v.inquilino).expect(200)).body as Detalle)
        .seguimientos,
    ).toMatchObject([
      { autor: 'INQUILINO', texto: 'Sigue igual' },
      { autor: 'ARRENDADOR', texto: 'Voy mañana' },
    ]);
    await prisma.seguimientoArreglo.createMany({
      data: Array.from({ length: 17 }, () => ({
        solicitud_id: id,
        autor: 'ARRENDADOR' as const,
        tipo: 'NOTA' as const,
        texto: 'x',
      })),
    });
    const ultimos = await Promise.all(
      [1, 2, 3].map((n) =>
        seguir(mia, e.token, { tipo: 'NOTA', texto: `n${n}` }).then(
          (r) => r.status,
        ),
      ),
    );
    expect(ultimos.sort()).toEqual([201, 409, 409]);
  });

  it('la visita: avisa al cambiarla y un arreglo resuelto no la admite', async () => {
    const v = await e.vinculado();
    const id = await pedir(v);
    const ruta = `/solicitudes-mantenimiento/${id}`;
    await e.patch(ruta, { visita_franja: 'TARDE' }).expect(400);
    await e.patch(ruta, { visita_en: enDias(-1) }).expect(400);
    await e.patch(ruta, { visita_en: enDias(1) }).expect(200);
    await e.patch(ruta, { visita_en: enDias(1) }).expect(200);
    const visitas = (await alertas(v.id, true)).filter(
      (a) => a.tipo === 'ARREGLO_VISITA',
    );
    expect(visitas).toHaveLength(1);
    await e
      .patch(ruta, { visita_en: null })
      .expect(200)
      .expect((r) => expect(r.body).toMatchObject({ visita_en: null }));
    await resolver(id).expect(200);
    await e.patch(ruta, { visita_en: enDias(3) }).expect(409);
    await e.patch(ruta, { costo_centavos: 0 }).expect(200);
    await otro.patch(ruta, { titulo: 'x' }).expect(404);
    expect(
      ((await e.get(ruta).expect(200)).body as Detalle).base_legal.filter(
        (x) => !ENTRADAS_BASE_LEGAL.some((b) => b.id === x),
      ),
    ).toEqual([]);
  });

  it('un arreglo de antes se ve como siempre, con lo nuevo vacío, y se puede responder', async () => {
    const v = await e.vinculado();
    const id = await pedir(v);
    // Como quedaron los de antes: sin contrato guardado.
    await prisma.solicitudMantenimiento.update({
      where: { id },
      data: { contrato_id: null },
    });
    const visto = await e
      .get(`/inquilino/solicitudes/${id}`, v.inquilino)
      .expect(200);
    expect(visto.body).toMatchObject({
      estado: 'PENDIENTE',
      urgencia: 'MEDIO',
      titulo: null,
      contrato_id: null,
      pedida_por: 'INQUILINO',
      anotada_por: 'INQUILINO',
      visita_en: null,
      respuesta_inquilino: null,
      veces_reabierta: 0,
      dias_que_tomo: null,
      seguimientos: [],
    });
    await resolver(id).expect(200);
    await responder(v, id, { respuesta: 'SIGUE_DANADO', texto: 'No' }).expect(
      200,
    );
    const historia = await e.get(`/contratos/${v.id}/hechos`).expect(200);
    expect(JSON.stringify(historia.body)).toContain('ARREGLO_REABIERTO');
  });

  it('al cerrar la cuenta de quien arrienda se borran los datos del tercero', async () => {
    const dueno = await Escenario.crear(app);
    const contrato = await dueno.contrato();
    const id = idDe(
      await dueno
        .post(`/contratos/${contrato.id}/arreglos`, {
          descripcion: 'Chapa',
          resuelta_el: enDias(-1),
          lo_arreglo_nombre: TECNICO,
          lo_arreglo_telefono: CELULAR,
        })
        .expect(201),
    );
    await prisma.contrato.update({
      where: { id: contrato.id },
      data: { estado: 'VENCIDO' },
    });
    await dueno
      .post('/cuenta/baja', { contrasena: 'clave123', entiendo: true })
      .expect(200);
    expect(
      await prisma.solicitudMantenimiento.findUniqueOrThrow({
        where: { id },
        select: { lo_arreglo_nombre: true, lo_arreglo_telefono: true },
      }),
    ).toEqual({ lo_arreglo_nombre: null, lo_arreglo_telefono: null });
  });
});
