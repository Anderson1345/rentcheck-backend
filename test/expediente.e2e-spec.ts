import { createHash } from 'node:crypto';
import type { Response } from 'supertest';
import { archivoDePrueba } from './helpers/archivos.helper';
import { AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { Escenario, idDe, type Vinculado } from './helpers/escenario';
import { enDias, primerDiaDelMes } from './helpers/fechas.helper';
import { textoVisibleDelPdf } from './helpers/texto-pdf.helper';
import { leerZip } from './helpers/zip.helper';

interface Soporte {
  id: string;
  titulo: string;
  subido_por: string;
  huella: string;
  archivo_url: string | null;
  retirado_en: string | null;
  motivo_retiro: string | null;
}
interface VistaPrevia {
  secciones: { seccion: string; cantidad: number; archivos: number }[];
  paginas: number;
  quedan_por_pedir: number;
}

const SECCIONES = [
  'CONTRATO',
  'PAGOS',
  'AVISOS_COBRO',
  'SERVICIOS',
  'ARREGLOS',
  'ENTREGA',
  'DESACUERDOS',
  'ACUERDOS',
  'SOPORTES',
];

/** Junta los pedazos de una descarga: supertest no lo hace para un PDF o un ZIP. */
const enBuffer = (
  res: Response,
  listo: (e: Error | null, b: Buffer) => void,
) => {
  const partes: Buffer[] = [];
  const flujo = res as unknown as NodeJS.ReadableStream;
  flujo.on('data', (p: Buffer) => partes.push(p));
  flujo.on('end', () => listo(null, Buffer.concat(partes)));
};

describe('Expediente, soportes y avisos de cobro (BK2 G6)', () => {
  let prisma: AppDePrueba['prisma'];
  let bucket: AppDePrueba['bucket'];
  let cerrar: AppDePrueba['cerrar'];
  let app: AppDePrueba['app'];
  let e: Escenario;

  beforeAll(async () => {
    ({ app, prisma, bucket, cerrar } = await levantarApp());
  });
  // El límite por hora es de la cuenta: cada prueba empieza con una nueva.
  beforeEach(async () => {
    e = await Escenario.crear(app);
  });
  afterAll(() => cerrar());

  const codigoDe = (r: { body: unknown }) =>
    (r.body as { codigo: string }).codigo;
  const de = (v: Vinculado, inquilino: boolean) =>
    `${inquilino ? '/inquilino' : ''}/contratos/${v.id}`;
  const descargar = async (
    v: Vinculado,
    formato: 'pdf' | 'zip',
    { inquilino = false, query = '' } = {},
  ): Promise<Buffer> =>
    (
      await e
        .get(
          `${de(v, inquilino)}/expediente/${formato}${query}`,
          inquilino ? v.inquilino : e.token,
        )
        .buffer(true)
        .parse(enBuffer as never)
        .expect(200)
        .expect('Content-Type', `application/${formato}`)
    ).body as Buffer;
  const guardar = (
    v: Vinculado,
    {
      inquilino = false,
      titulo = 'Respuesta del acueducto',
      clave,
    }: { inquilino?: boolean; titulo?: string; clave?: string } = {},
  ) => {
    const p = e
      .subir(`${de(v, inquilino)}/soportes`, inquilino ? v.inquilino : e.token)
      .field('tipo', 'RESPUESTA_EMPRESA')
      .field('titulo', titulo)
      .field('fecha_documento', enDias(-3));
    if (clave) void p.set('Idempotency-Key', clave);
    return p.attach('archivo', archivoDePrueba('pdf', titulo), {
      filename: 'carta.pdf',
      contentType: 'application/pdf',
    });
  };
  const textosDeHistoria = async (v: Vinculado, inquilino: boolean) =>
    (
      (
        await e
          .get(
            `${de(v, inquilino)}/historia`,
            inquilino ? v.inquilino : e.token,
          )
          .expect(200)
      ).body as { items: { texto: string }[] }
    ).items.map((i) => i.texto);

  it('un aviso de cobro dice que se abrió, nunca que se envió', async () => {
    const v = await e.existenteVinculado();
    const ruta = `/contratos/${v.id}/avisos-cobro`;
    const antes = await e.get(ruta).expect(200);
    expect(antes.body).toEqual({
      ultimos: [
        { medio: 'WHATSAPP', ultimo_en: null, hoy: false },
        { medio: 'LLAMADA', ultimo_en: null, hoy: false },
      ],
    });
    const cuerpo = {
      medio: 'WHATSAPP',
      mes: primerDiaDelMes().slice(0, 7),
    };
    const primero = await e.post(ruta, cuerpo).expect(201);
    expect(primero.body).toMatchObject({
      ultimos: [
        { medio: 'WHATSAPP', hoy: true },
        { medio: 'LLAMADA', ultimo_en: null, hoy: false },
      ],
    });
    // Otro toque en el mismo minuto no es otro aviso.
    await e.post(ruta, cuerpo).expect(201);
    expect(
      await prisma.hecho.count({
        where: { contrato_id: v.id, tipo: 'AVISO_COBRO_ABIERTO' },
      }),
    ).toBe(1);
    for (const inquilino of [false, true]) {
      const [texto] = await textosDeHistoria(v, inquilino);
      expect(texto).toMatch(/abrió el mensaje de cobro/);
      expect(texto).not.toMatch(/envi/);
    }
    await e.post(ruta, { medio: 'CORREO' }).expect(400);
    await e.post(ruta, { medio: 'LLAMADA', mes: '2026-13' }).expect(400);
    const otro = await Escenario.crear(app);
    await otro.post(ruta, cuerpo).expect(404);
  });

  it('los dos guardan soportes; no se borran, se retiran con motivo y solo por quien los subió', async () => {
    const v = await e.existenteVinculado();
    const mio = (await guardar(v, { clave: 'soporte-0001' }).expect(201))
      .body as Soporte;
    expect(mio).toMatchObject({ subido_por: 'ARRENDADOR', retirado_en: null });
    expect(mio.huella).toMatch(/^[0-9a-f]{64}$/);
    const repetido = await guardar(v, { clave: 'soporte-0001' }).expect(201);
    expect(repetido.headers['idempotent-replayed']).toBe('true');
    expect(idDe(repetido)).toBe(mio.id);
    await guardar(v, { clave: 'soporte-0001', titulo: 'Otra' }).expect(422);

    const suyo = (
      await guardar(v, { inquilino: true, titulo: 'Carta' }).expect(201)
    ).body as Soporte;
    const retirar = (id: string, inquilino: boolean, motivo = 'Era de otro') =>
      e.post(
        `${de(v, inquilino)}/soportes/${id}/retirar`,
        { motivo },
        inquilino ? v.inquilino : e.token,
      );
    expect(codigoDe(await retirar(suyo.id, false).expect(409))).toBe(
      'NO_ES_TU_SOPORTE',
    );
    await retirar(suyo.id, true, '  ').expect(400);
    await retirar(suyo.id, true).expect(200);
    expect(codigoDe(await retirar(suyo.id, true).expect(409))).toBe(
      'SOPORTE_YA_RETIRADO',
    );
    const listar = async (inquilino: boolean) =>
      (
        (
          await e
            .get(
              `${de(v, inquilino)}/soportes`,
              inquilino ? v.inquilino : e.token,
            )
            .expect(200)
        ).body as { soportes: Soporte[] }
      ).soportes;
    const visto = (await listar(false))[0];
    expect(visto).toMatchObject({
      titulo: 'Carta',
      subido_por: 'INQUILINO',
      motivo_retiro: 'Era de otro',
      archivo_url: null,
    });
    expect((await listar(true))[0].archivo_url).not.toBeNull();
    expect((await listar(true))[1].archivo_url).not.toBeNull();

    // Con 50 sin retirar no cabe otro, y el archivo no queda huérfano.
    await prisma.soporteContrato.createMany({
      data: Array.from({ length: 49 }, (_, i) => ({
        contrato_id: v.id,
        subido_por: 'ARRENDADOR' as const,
        tipo: 'OTRO' as const,
        titulo: `Papel ${i}`,
        fecha_documento: new Date(enDias(-1)),
        ruta: 'x',
        huella: 'x',
      })),
    });
    const archivos = bucket.archivos.size;
    expect(codigoDe(await guardar(v).expect(409))).toBe('DEMASIADOS_SOPORTES');
    expect(bucket.archivos.size).toBe(archivos);
    await e
      .subir(`/contratos/${v.id}/soportes`)
      .field('tipo', 'OTRO')
      .field('titulo', 'Sin archivo')
      .field('fecha_documento', enDias(1))
      .expect(400);
  });

  it('el del inquilino no trae el costo, quién lo arregló, el avalúo ni el tope', async () => {
    const v = await e.existenteVinculado();
    const { unidad } = await prisma.contrato.findUniqueOrThrow({
      where: { id: v.id },
      select: { unidad: { select: { inmueble_id: true } } },
    });
    await prisma.inmueble.update({
      where: { id: unidad.inmueble_id },
      data: { avaluo_catastral_centavos: 987_654_300 },
    });
    const arreglo = idDe(
      await e
        .post(`/contratos/${v.id}/arreglos`, {
          titulo: 'Gotera del baño',
          descripcion: 'Cae agua del techo',
          urgencia: 'MEDIO',
          pedida_por: 'INQUILINO',
        })
        .expect(201),
    );
    await e
      .patch(`/solicitudes-mantenimiento/${arreglo}`, {
        costo_centavos: 12_345_600,
        lo_arreglo_nombre: 'Plomero Reservado',
        lo_arreglo_telefono: '3009998877',
      })
      .expect(200);
    await e
      .subir(`/solicitudes-mantenimiento/${arreglo}/seguimientos`)
      .field('tipo', 'FACTURA')
      .field('texto', 'Factura guardada solo para mi')
      .attach('archivo', archivoDePrueba('pdf', 'factura'), {
        filename: 'f.pdf',
        contentType: 'application/pdf',
      })
      .expect(201);

    const suyo = textoVisibleDelPdf(
      await descargar(v, 'pdf', { inquilino: true }),
    );
    expect(suyo).toContain('Gotera del baño');
    expect(suyo).toContain('Cae agua del techo');
    for (const oculto of [
      '123.456',
      'Factura guardada',
      'Plomero',
      '3009998877',
      '9.876.543',
      'valúo',
      'tope',
    ]) {
      expect(suyo).not.toContain(oculto);
    }
    const mio = textoVisibleDelPdf(await descargar(v, 'pdf'));
    expect(mio).toContain('Costó $123.456');
    expect(mio).toContain('Factura guardada solo para mi');
    // Es de un tercero, y el expediente se hace para mostrarlo.
    expect(mio).not.toContain('Plomero');
    expect(mio).not.toContain('3009998877');

    const nombres = async (inquilino: boolean) => [
      ...leerZip(await descargar(v, 'zip', { inquilino })).keys(),
    ];
    expect((await nombres(true)).filter((n) => /arreglos/.test(n))).toEqual([]);
    expect(
      (await nombres(false)).filter((n) => /arreglos/.test(n)),
    ).toHaveLength(1);
  });

  it('trae el número y la huella de cada documento, las dos versiones de un desacuerdo, y lo vacío lo dice', async () => {
    const v = await e.existenteVinculado();
    const pago = idDe(await e.reportar(v).expect(201));
    await e.patch(`/pagos/${pago}/aprobar`).expect(200);
    await prisma.desacuerdo.create({
      data: {
        contrato_id: v.id,
        pago_id: pago,
        tipo: 'NO_LO_RECIBI',
        abierto_por: 'ARRENDADOR',
        versiones: {
          create: [
            { autor: 'INQUILINO', medio: 'APP', texto: 'Se lo di en la mano' },
            { autor: 'ARRENDADOR', medio: 'APP', texto: 'No me llegó nada' },
          ],
        },
      },
    });
    const recibo = await prisma.documentoEmitido.findFirstOrThrow({
      where: { pago_id: pago },
    });
    for (const inquilino of [false, true]) {
      const texto = textoVisibleDelPdf(
        await descargar(v, 'pdf', { inquilino }),
      );
      expect(texto).toContain(
        'No reemplaza los documentos originales ni la ayuda de un abogado',
      );
      expect(texto).toContain('no asegura cómo lo valore un juez');
      expect(texto).toContain(`R-${String(recibo.numero).padStart(6, '0')}`);
      expect(texto).toContain(recibo.hash_sha256);
      expect(texto).toContain('«Se lo di en la mano»');
      expect(texto).toContain('«No me llegó nada»');
      expect(texto).toContain('Avisos de cobro: nada guardado');
      expect(texto).toContain('No hay nada guardado en esta sección.');
      // Dentro de un mismo día, en el orden en que pasó.
      expect(texto).toMatch(/Se reportó un pago[^]*Se aprobó el pago/);
      expect(texto).not.toMatch(/Se aprobó el pago[^]*Se reportó un pago/);
      expect(texto).toMatch(/Página 1 de [2-9]/);
      expect(texto).toMatch(/Desacuerdos: 1 registro ?página \d/);
    }
  });

  it('el ZIP trae los originales y un índice con la huella de cada uno', async () => {
    const v = await e.existenteVinculado();
    await e
      .patch(`/pagos/${idDe(await e.reportar(v).expect(201))}/aprobar`)
      .expect(200);
    await guardar(v, { titulo: '=SUMA(A1:A9)' }).expect(201);
    const perdido = (await guardar(v, { titulo: 'Se perdió' }).expect(201))
      .body as Soporte;
    const { ruta } = await prisma.soporteContrato.findUniqueOrThrow({
      where: { id: perdido.id },
    });
    expect(bucket.archivos.delete(ruta)).toBe(true);

    const zip = leerZip(await descargar(v, 'zip'));
    const nombres = [...zip.keys()];
    expect(nombres[0]).toBe('expediente.pdf');
    expect(nombres.at(-1)).toBe('INDICE.csv');
    expect(textoVisibleDelPdf(zip.get('expediente.pdf')!)).toContain(
      'Expediente del arriendo',
    );
    const filas = zip.get('INDICE.csv')!.toString('utf8').trim().split('\r\n');
    const originales = nombres.filter((n) => n.includes('/'));
    expect(originales).toHaveLength(3);
    for (const nombre of originales) {
      const fila = filas.find((f) => f.includes(`"${nombre}"`));
      expect(fila).toContain(
        createHash('sha256').update(zip.get(nombre)!).digest('hex'),
      );
    }
    expect(filas).toHaveLength(1 + 3 + 1);
    // Lo que falta se dice; un título que parece fórmula no lo es.
    expect(filas.find((f) => f.includes('Se perdió'))).toContain(
      'No estaba disponible',
    );
    expect(filas.join()).not.toMatch(/;"=/);
  });

  it('se escogen secciones y meses, y la vista previa no gasta cupo', async () => {
    const v = await e.existenteVinculado();
    await e.reportar(v).expect(201);
    await guardar(v).expect(201);
    const ver = async (query = '') =>
      (
        await e
          .get(`/contratos/${v.id}/expediente/vista-previa${query}`)
          .expect(200)
      ).body as VistaPrevia;
    const todo = await ver();
    expect(todo.secciones.map((s) => s.seccion)).toEqual(SECCIONES);
    expect(todo.quedan_por_pedir).toBe(5);
    expect(todo.paginas).toBeGreaterThanOrEqual(2);
    expect(todo.secciones.find((s) => s.seccion === 'PAGOS')).toMatchObject({
      cantidad: 1,
      archivos: 1,
    });
    const algunas = await ver('?secciones=SOPORTES,PAGOS');
    expect(algunas.secciones.map((s) => s.seccion)).toEqual([
      'PAGOS',
      'SOPORTES',
    ]);
    const viejo = primerDiaDelMes(-6).slice(0, 7);
    expect(
      (await ver(`?hasta=${viejo}&secciones=PAGOS`)).secciones[0].cantidad,
    ).toBe(0);
    const texto = textoVisibleDelPdf(
      await descargar(v, 'pdf', { query: '?secciones=SOPORTES' }),
    );
    expect(texto).toContain('Respuesta del acueducto');
    expect(texto).not.toContain('Pagos y recibos');
    const actual = primerDiaDelMes().slice(0, 7);
    for (const mala of [
      '?secciones=TODO',
      '?secciones=PAGOS,PAGOS',
      '?desde=2026',
      `?desde=${actual}&hasta=${viejo}`,
    ]) {
      await e.get(`/contratos/${v.id}/expediente/pdf${mala}`).expect(400);
    }
    expect((await ver()).quedan_por_pedir).toBe(4);
  });

  it('hasta 5 por hora por persona, y solo quien lo pidió lo ve en la historia', async () => {
    const v = await e.existenteVinculado();
    const pedir = () =>
      e
        .get(`/contratos/${v.id}/expediente/pdf?secciones=PAGOS`)
        .buffer(true)
        .parse(enBuffer as never);
    // Seis a la vez: ninguna se cuela.
    const estados = (
      await Promise.all(Array.from({ length: 6 }, () => pedir()))
    ).map((r) => r.status);
    expect(estados.sort()).toEqual([200, 200, 200, 200, 200, 429]);
    // El cupo es de cada persona.
    await descargar(v, 'pdf', { inquilino: true });

    const contar = (textos: string[]) =>
      textos.filter((t) => /expediente/.test(t)).length;
    expect(contar(await textosDeHistoria(v, false))).toBe(5);
    expect(contar(await textosDeHistoria(v, true))).toBe(1);
    for (const [inquilino, cuantos] of [
      [false, 5],
      [true, 1],
    ] as const) {
      const pagina = await e
        .get(
          `${de(v, inquilino)}/hechos?limite=50`,
          inquilino ? v.inquilino : e.token,
        )
        .expect(200);
      expect(
        (pagina.body as { items: { tipo: string }[] }).items.filter(
          (h) => h.tipo === 'EXPEDIENTE_PEDIDO',
        ),
      ).toHaveLength(cuantos);
    }
    const otro = await Escenario.crear(app);
    await otro.get(`/contratos/${v.id}/expediente/pdf`).expect(404);
    await otro.get(`/contratos/${v.id}/expediente/vista-previa`).expect(404);
  });
});
