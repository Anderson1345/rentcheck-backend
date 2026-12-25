import { AlertaSchedulerService } from '../src/alerta/alerta-scheduler.service';
import { archivoDePrueba } from './helpers/archivos.helper';
import { AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { Escenario, type Vinculado } from './helpers/escenario';
import { enDias } from './helpers/fechas.helper';
import { textoVisibleDelPdf } from './helpers/texto-pdf.helper';

interface Foto {
  id: string;
  zona: string;
  subida_por: string;
  foto_url: string | null;
  comentario?: string | null;
  notas: { texto: string; foto_propia_id: string | null }[];
}
interface Acta {
  id: string;
  version: number;
  estado: string;
  es_la_ultima: boolean;
  juegos_de_llaves: number | null;
  lectura_agua: string | null;
  observacion: string | null;
  enviada_en: string | null;
  huella: string | null;
  fotos: Foto[];
  fotos_del_inquilino: Foto[];
  notas_generales: { texto: string }[];
}

describe('Entrega aceptada por los dos (BK2 G4)', () => {
  let app: AppDePrueba['app'];
  let prisma: AppDePrueba['prisma'];
  let bucket: AppDePrueba['bucket'];
  let cerrar: AppDePrueba['cerrar'];
  let e: Escenario;

  beforeAll(async () => {
    ({ app, prisma, bucket, cerrar } = await levantarApp());
    e = await Escenario.crear(app);
  });
  afterAll(() => cerrar());

  const base = (v: Vinculado) => `/contratos/${v.id}/entrega`;
  const suya = (v: Vinculado) => `/inquilino/contratos/${v.id}/entrega`;
  const subirFoto = async (v: Vinculado, zona: string, momento = 'ENTREGA') =>
    (
      await e
        .subir(`/contratos/${v.id}/fotos-inventario`)
        .field('momento', momento)
        .field('zona', zona)
        .attach('foto', archivoDePrueba('jpeg', `${zona}-${momento}`), {
          filename: 'f.jpg',
          contentType: 'image/jpeg',
        })
        .expect(201)
    ).body as { id: string };
  const enviar = async (v: Vinculado, momento = 'ENTREGA') =>
    (await e.post(`${base(v)}/${momento}/enviar`).expect(200)).body as Acta;
  const aceptar = (v: Vinculado, actaId: string, notas?: object[]) =>
    e.post(
      `${suya(v)}/actas/${actaId}/aceptar`,
      notas ? { notas } : {},
      v.inquilino,
    );
  const agregarSuya = (v: Vinculado, actaId: string, clave?: string) => {
    const p = e
      .subir(`${suya(v)}/actas/${actaId}/fotos`, v.inquilino)
      .field('zona', 'Cocina');
    if (clave) void p.set('Idempotency-Key', clave);
    return p.attach('foto', archivoDePrueba('jpeg', 'suya'), {
      filename: 'f.jpg',
      contentType: 'image/jpeg',
    });
  };
  const leer = async (v: Vinculado, id: string) =>
    (await e.get(`${base(v)}/actas/${id}`).expect(200)).body as Acta;
  const codigoDe = (r: { body: unknown }) =>
    (r.body as { codigo: string }).codigo;

  it('sin acta, subir y ver fotos funciona igual que siempre', async () => {
    const v = await e.vinculado();
    await subirFoto(v, 'Sala');
    const lista = await e
      .get(`/contratos/${v.id}/fotos-inventario`)
      .expect(200);
    expect(lista.body).toMatchObject([{ zona: 'Sala', acta_id: null }]);
    expect((await e.get(suya(v), v.inquilino).expect(200)).body).toEqual({
      actas: [],
    });
  });

  it('lo enviado no cambia: lo nuevo va en otra versión, y solo se acepta la última', async () => {
    const v = await e.vinculado();
    expect(
      codigoDe(await e.post(`${base(v)}/ENTREGA/enviar`).expect(409)),
    ).toBe('ENTREGA_VACIA');
    const cocina = await subirFoto(v, 'Cocina');
    const borrador = (
      await e
        .patch(`${base(v)}/ENTREGA`, {
          juegos_de_llaves: 2,
          lectura_agua: ' 1234 ',
          observacion: 'La chapa es nueva',
        })
        .expect(200)
    ).body as Acta;
    expect(borrador).toMatchObject({
      estado: 'EN_ARMADO',
      version: 1,
      lectura_agua: '1234',
      fotos: [{ id: cocina.id, comentario: null }],
    });
    // Quien vive ahí todavía no la ve.
    await e.get(`${suya(v)}/actas/${borrador.id}`, v.inquilino).expect(404);
    await aceptar(v, borrador.id).expect(404);

    const primera = await enviar(v);
    expect(primera).toMatchObject({
      id: borrador.id,
      estado: 'ENVIADA',
      es_la_ultima: true,
    });
    expect(primera.huella).toMatch(/^[0-9a-f]{64}$/);
    expect(
      codigoDe(await e.post(`${base(v)}/ENTREGA/enviar`).expect(409)),
    ).toBe('ENTREGA_SIN_CAMBIOS');

    // Una foto y un dato después de enviar no tocan la que ya salió.
    await subirFoto(v, 'Baño');
    await e
      .patch(`${base(v)}/ENTREGA`, { juegos_de_llaves: 3, lectura_agua: null })
      .expect(200);
    expect({ ...(await leer(v, primera.id)), fotos: [] }).toEqual({
      ...primera,
      fotos: [],
    });
    expect((await leer(v, primera.id)).fotos.map((f) => f.id)).toEqual([
      cocina.id,
    ]);

    const segunda = await enviar(v);
    expect(segunda).toMatchObject({
      version: 2,
      juegos_de_llaves: 3,
      lectura_agua: null,
      observacion: 'La chapa es nueva',
    });
    expect(segunda.fotos.map((f) => f.zona)).toEqual(['Baño', 'Cocina']);
    const vieja = await aceptar(v, primera.id).expect(409);
    expect(codigoDe(vieja)).toBe('ENTREGA_CAMBIO');
    expect(codigoDe(await agregarSuya(v, primera.id).expect(409))).toBe(
      'ENTREGA_CAMBIO',
    );

    // Nadie acepta por el otro.
    await e
      .post(`${suya(v)}/actas/${segunda.id}/aceptar`, {}, e.token)
      .expect(401);
    const ajeno = await e.vinculado();
    await e
      .post(`${suya(v)}/actas/${segunda.id}/aceptar`, {}, ajeno.inquilino)
      .expect(404);

    const aceptada = (await aceptar(v, segunda.id).expect(200)).body as Acta;
    expect(aceptada.estado).toBe('ACEPTADA');
    expect(aceptada.fotos.map((f) => f.comentario)).toEqual([
      'Sin comentarios',
      'Sin comentarios',
    ]);
    expect(codigoDe(await aceptar(v, segunda.id).expect(409))).toBe(
      'ENTREGA_YA_RESPONDIDA',
    );
    // Las fotos de lo enviado tampoco se pueden borrar en la base.
    await expect(
      prisma.fotoInventario.delete({ where: { id: cocina.id } }),
    ).rejects.toThrow();
  });

  it('aceptar con notas por foto, generales y con una foto propia', async () => {
    const v = await e.vinculado();
    const cocina = await subirFoto(v, 'Cocina');
    await subirFoto(v, 'Sala');
    const { id } = await enviar(v);
    const antes = bucket.archivos.size;
    await agregarSuya(v, id, 'foto-suya-1').expect(201);
    const repetida = await agregarSuya(v, id, 'foto-suya-1').expect(201);
    expect(repetida.headers['idempotent-replayed']).toBe('true');
    expect(bucket.archivos.size).toBe(antes + 1);
    const [propia] = (repetida.body as Acta).fotos_del_inquilino;
    expect(propia).toMatchObject({ zona: 'Cocina', subida_por: 'INQUILINO' });

    const otra = await subirFoto(await e.vinculado(), 'Cocina');
    const deOtro = await aceptar(v, id, [
      { foto_id: otra.id, texto: 'No es de aquí' },
    ]).expect(400);
    expect(codigoDe(deOtro)).toBe('FOTO_DE_OTRA_ENTREGA');

    const acta = (
      await aceptar(v, id, [
        {
          foto_id: cocina.id,
          texto: 'El mesón tiene una grieta',
          foto_propia_id: propia.id,
        },
        { texto: 'Falta un juego de llaves' },
      ]).expect(200)
    ).body as Acta;
    expect(acta).toMatchObject({
      estado: 'ACEPTADA_CON_NOTAS',
      notas_generales: [{ texto: 'Falta un juego de llaves' }],
      fotos: [
        { zona: 'Cocina', comentario: 'El mesón tiene una grieta' },
        { zona: 'Sala', comentario: 'Sin comentarios' },
      ],
    });
    expect(codigoDe(await agregarSuya(v, id).expect(409))).toBe(
      'ENTREGA_YA_RESPONDIDA',
    );
    // La foto de quien vive ahí no entra en lo que manda quien arrienda.
    await subirFoto(v, 'Patio');
    expect((await enviar(v)).fotos.map((f) => f.zona)).toEqual([
      'Cocina',
      'Patio',
      'Sala',
    ]);
    const pdf = await e
      .get(`${suya(v)}/actas/${id}/pdf`, v.inquilino)
      .buffer(true)
      .parse((res, fin) => {
        const partes: Buffer[] = [];
        res.on('data', (p: Buffer) => partes.push(p));
        res.on('end', () => fin(null, Buffer.concat(partes)));
      })
      .expect(200);
    const texto = textoVisibleDelPdf(pdf.body as Buffer);
    for (const parte of [
      'Acta de entrega',
      'Aceptada con notas',
      'Falta un juego de llaves',
      'Sin comentarios',
    ]) {
      expect(texto).toContain(parte);
    }
  });

  it('enviar otra versión y aceptar la de antes al mismo tiempo: no queda aceptada una vieja como si fuera la última', async () => {
    const v = await e.vinculado();
    await subirFoto(v, 'Cocina');
    const { id } = await enviar(v);
    await subirFoto(v, 'Sala');
    const [nueva, respuesta] = await Promise.all([
      e.post(`${base(v)}/ENTREGA/enviar`),
      aceptar(v, id),
    ]);
    expect(nueva.status).toBe(200);
    const hechos = await prisma.hecho.findMany({
      where: {
        contrato_id: v.id,
        tipo: { in: ['ENTREGA_ENVIADA', 'ENTREGA_RESPONDIDA'] },
      },
      orderBy: { secuencia: 'asc' },
      select: { tipo: true },
    });
    // Si aceptó, fue antes de que existiera la nueva; si no, recibió el aviso de que cambió.
    expect(hechos.map((h) => h.tipo)).toEqual(
      respuesta.status === 200
        ? ['ENTREGA_ENVIADA', 'ENTREGA_RESPONDIDA', 'ENTREGA_ENVIADA']
        : ['ENTREGA_ENVIADA', 'ENTREGA_ENVIADA'],
    );
    if (respuesta.status !== 200) {
      expect(codigoDe(respuesta)).toBe('ENTREGA_CAMBIO');
    }
  });

  it('la devolución sigue el mismo camino, se compara por zona y propone las llaves al paz y salvo', async () => {
    const v = await e.vinculado();
    await subirFoto(v, 'Cocina');
    await enviar(v);
    await subirFoto(v, ' cocina ', 'DEVOLUCION');
    await subirFoto(v, 'Balcón', 'DEVOLUCION');
    await e.patch(`${base(v)}/DEVOLUCION`, { juegos_de_llaves: 2 }).expect(200);
    const previa = async () =>
      (
        (await e.get(`/contratos/${v.id}/paz-y-salvo/vista-previa`).expect(200))
          .body as { juegos_de_llaves_propuestos: number | null }
      ).juegos_de_llaves_propuestos;
    expect(await previa()).toBeNull();
    await enviar(v, 'DEVOLUCION');
    expect(await previa()).toBe(2);

    const mia = (await e.get(`${base(v)}/comparar`).expect(200)).body as {
      entrega: Acta;
      devolucion: Acta;
      zonas: { zona: string; entrega: Foto[]; devolucion: Foto[] }[];
    };
    const deEl = (await e.get(`${suya(v)}/comparar`, v.inquilino).expect(200))
      .body as typeof mia;
    expect(deEl.zonas.length).toBe(mia.zonas.length);
    expect(
      mia.zonas
        .map((z) => [
          z.zona.toLowerCase(),
          z.entrega.length,
          z.devolucion.length,
        ])
        .sort(),
    ).toEqual([
      ['balcón', 0, 1],
      ['cocina', 1, 1],
    ]);
    expect(mia.devolucion.juegos_de_llaves).toBe(2);
  });

  it('un contrato que terminó ya no se entrega, pero sí se devuelve', async () => {
    const v = await e.vinculado();
    await prisma.contrato.update({
      where: { id: v.id },
      data: { estado: 'VENCIDO', fecha_fin: new Date(enDias(-1)) },
    });
    const r = await e
      .patch(`${base(v)}/ENTREGA`, { juegos_de_llaves: 1 })
      .expect(409);
    expect(codigoDe(r)).toBe('CONTRATO_NO_ACTIVO');
    await e.patch(`${base(v)}/DEVOLUCION`, { juegos_de_llaves: 1 }).expect(200);
    await enviar(v, 'DEVOLUCION');
  });

  it('no responder no es aceptar: un recordatorio a los 3 días, uno solo', async () => {
    const v = await e.vinculado();
    await subirFoto(v, 'Cocina');
    const { id } = await enviar(v);
    const tareas = app.get(AlertaSchedulerService);
    const avisos = () =>
      prisma.alerta.count({
        where: { contrato_id: v.id, tipo: 'ENTREGA_SIN_RESPONDER' },
      });
    await tareas.ejecutarTareasDiarias();
    expect(await avisos()).toBe(0);
    const hace = new Date(Date.now() - 4 * 24 * 60 * 60 * 1000);
    await prisma.actaEntrega.update({
      where: { id },
      data: { enviada_en: hace },
    });
    await prisma.contrato.update({
      where: { id: v.id },
      data: { vinculado_en: hace },
    });
    await tareas.ejecutarTareasDiarias();
    await tareas.ejecutarTareasDiarias();
    expect(await avisos()).toBe(1);
    expect((await leer(v, id)).estado).toBe('ENVIADA');
  });
});
