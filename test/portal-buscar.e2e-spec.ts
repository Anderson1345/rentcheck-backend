import { JwtService } from '@nestjs/jwt';
import { Client } from 'pg';
import request from 'supertest';
import type { AnuncioPublicoDto } from '../src/anuncio/dto/anuncio-publico.dto';
import type {
  AnuncioDetalleDto,
  ComparacionDto,
  PaginaDeAnunciosDto,
  ZonasDto,
} from '../src/portal/dto/portal.dto';
import {
  type AnuncioDePrueba,
  anuncioPublicado,
  LUGAR_PRIVADO,
  quienBusca,
  unidadConFicha,
} from './helpers/anuncio.helper';
import { type AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { archivoDePrueba } from './helpers/archivos.helper';
import { crearContrato } from './helpers/crear-datos.helper';
import { Escenario } from './helpers/escenario';
import { limpiarBd } from './helpers/limpiar-bd';
import { esperarSinCamposSensibles } from './helpers/sin-campos-sensibles';
import { sembrarAnuncios } from './portal-busqueda.datos';

const cuerpo = <T>(r: { body: unknown }) => r.body as T;
const codigos = (anuncios: AnuncioPublicoDto[]) =>
  anuncios.map(({ codigo }) => codigo);

describe('Buscar en el portal (BK3 H4)', () => {
  let prueba: AppDePrueba;
  let e: Escenario;

  beforeAll(async () => {
    prueba = await levantarApp();
  });
  afterAll(() => prueba.cerrar());
  beforeEach(async () => {
    await limpiarBd(prueba.prisma);
    e = await Escenario.crear(prueba.app);
  });

  /** Sin sesión, como quien apenas entra. */
  const get = (ruta: string) => request(prueba.app.getHttpServer()).get(ruta);
  const buscar = async (pedido: Record<string, unknown> = {}) =>
    cuerpo<PaginaDeAnunciosDto>(
      await get('/portal/anuncios').query(pedido).expect(200),
    );
  const sembrar = (cantidad: number, semilla = 5) =>
    sembrarAnuncios(prueba.prisma, {
      cantidad,
      arrendadorId: e.arrendadorId,
      ahora: new Date(),
      rareza: 0,
      semilla,
    });
  const cambiarFicha = (
    { unidadId }: Pick<AnuncioDePrueba, 'unidadId'>,
    data: Parameters<typeof prueba.prisma.unidad.update>[0]['data'],
  ) => prueba.prisma.unidad.update({ where: { id: unidadId }, data });

  it('sin sesión: busca, abre y compara, y nada de lo privado sale en ninguna respuesta (R16)', async () => {
    const uno = await anuncioPublicado(e);
    const otro = await anuncioPublicado(e);
    await cambiarFicha(otro, { canon_base_centavos: 105_000_000 });
    const respuestas = [
      await get('/portal/anuncios').expect(200),
      await get(`/portal/anuncios/${uno.codigo}`).expect(200),
      await get(`/portal/comparar?a=${uno.codigo}&b=${otro.codigo}`).expect(
        200,
      ),
      await get('/portal/zonas?ciudad=Bogota').expect(200),
      await get('/portal/anuncios?maximo_centavos=1000').expect(200),
    ];
    const cuenta = await prueba.prisma.arrendador.findUniqueOrThrow({
      where: { id: e.arrendadorId },
    });
    for (const { body, text } of respuestas) {
      esperarSinCamposSensibles(body);
      for (const privado of [
        LUGAR_PRIVADO.direccion,
        LUGAR_PRIVADO.matricula_inmobiliaria,
        String(LUGAR_PRIVADO.avaluo_catastral_centavos),
        LUGAR_PRIVADO.unidad,
        'Gertrudis',
        'Quintanilla',
        cuenta.correo,
        cuenta.telefono,
        uno.id,
        uno.unidadId,
        uno.inmuebleId,
        e.arrendadorId,
      ]) {
        expect(text).not.toContain(privado);
      }
    }
    const [lista, detalle, comparacion, , nada] = respuestas;
    expect(cuerpo<PaginaDeAnunciosDto>(lista)).toMatchObject({
      cantidad: 2,
      siguiente_cursor: null,
      mas_barato: null,
    });
    expect(cuerpo<AnuncioDetalleDto>(detalle)).toMatchObject({
      codigo: uno.codigo,
      arrienda: 'Rosalba',
      al_mes: { total_centavos: 153_000_000 },
      contigo: null,
    });
    expect(cuerpo<ComparacionDto>(comparacion)).toMatchObject({
      a: { codigo: uno.codigo, al_mes: { total_centavos: 153_000_000 } },
      b: { codigo: otro.codigo, al_mes: { total_centavos: 138_000_000 } },
      diferencia_centavos: 15_000_000,
    });
    // Nada por ese valor: el más barato, para ofrecer subir el máximo.
    expect(cuerpo<PaginaDeAnunciosDto>(nada)).toMatchObject({
      items: [],
      cantidad: 0,
      mas_barato: {
        codigo: otro.codigo,
        al_mes: { total_centavos: 138_000_000 },
      },
    });
  });

  describe('con historia, cuándo se publicó y qué muestra cada foto (BK4 J1)', () => {
    it('salen iguales en la vista previa, la lista, el detalle y comparar; lo escrito a mano no sale', async () => {
      const nuevo = await unidadConFicha(e);
      const previa = async ({ ruta }: { ruta: string }) =>
        cuerpo<AnuncioPublicoDto>(
          await e.get(`${ruta}/anuncio/vista-previa`).expect(200),
        );
      expect(await previa(nuevo)).toMatchObject({
        con_historia: false,
        publicado_en: null,
        fotos: [{ espacio: 'SALA' }],
      });

      const creado_en = new Date(Date.now() - 3 * 86_400_000);
      const uno = await anuncioPublicado(e, { creado_en }, nuevo);
      const otro = await anuncioPublicado(e);
      await e
        .patch(`${otro.ruta}/fotos/${otro.fotoId}`, {
          espacio: 'Rincón de Eufrasia',
        })
        .expect(200);
      await prueba.prisma.solicitudMantenimiento.create({
        data: {
          unidad_id: otro.unidadId,
          arrendador_id: e.arrendadorId,
          inquilino_id: (await quienBusca(e)).id,
          descripcion: 'Gotera',
          urgencia: 'BAJO',
          estado: 'RESUELTO',
          anotada_por: 'ARRENDADOR',
        },
      });
      const lista = await get('/portal/anuncios').expect(200);
      const comparacion = await get(
        `/portal/comparar?a=${uno.codigo}&b=${otro.codigo}`,
      ).expect(200);
      const { a, b } = cuerpo<ComparacionDto>(comparacion);
      for (const [anuncio, comparado, esperado] of [
        [
          uno,
          a,
          {
            con_historia: false,
            publicado_en: creado_en.toISOString(),
            fotos: [{ espacio: 'SALA' }],
          },
        ],
        [otro, b, { con_historia: true, fotos: [{ espacio: null }] }],
      ] as const) {
        const detalle = await get(`/portal/anuncios/${anuncio.codigo}`);
        expect(detalle.text).not.toContain('Eufrasia');
        for (const visto of [
          await previa(anuncio),
          cuerpo<PaginaDeAnunciosDto>(lista).items.find(
            ({ codigo }) => codigo === anuncio.codigo,
          ),
          cuerpo<AnuncioDetalleDto>(detalle),
          comparado,
        ]) {
          expect(visto).toMatchObject(esperado);
        }
      }
      expect(lista.text + comparacion.text).not.toContain('Eufrasia');

      // Pausarlo y activarlo no lo vuelve nuevo.
      await e.post(`/anuncios/${uno.id}/pausar`).expect(200);
      await e.post(`/anuncios/${uno.id}/activar`).expect(200);
      expect((await previa(uno)).publicado_en).toBe(creado_en.toISOString());
    });

    it('dice lo mismo que el filtro, con las mismas consultas para uno que para veinte', async () => {
      const espia = jest.spyOn(Client.prototype, 'query');
      const contar = async () => {
        espia.mockClear();
        const { items } = await buscar();
        return [items.length, espia.mock.calls.length];
      };
      try {
        await sembrar(1);
        const [una, conUno] = await contar();
        await sembrar(40, 31);
        const [veinte, conVeinte] = await contar();
        expect([una, veinte]).toEqual([1, 20]);
        expect(conVeinte).toBe(conUno);
      } finally {
        espia.mockRestore();
      }
      for (const con_historia of [true, false]) {
        const { items } = await buscar({ con_historia });
        expect(items.length).toBeGreaterThan(3);
        expect(new Set(items.map((i) => i.con_historia))).toEqual(
          new Set([con_historia]),
        );
      }
    });
  });

  it('en la lista, una foto por anuncio; al abrirlo, todas. Los archivos se firman de una vez y se recuerdan', async () => {
    const lugar = await unidadConFicha(e);
    for (const espacio of ['Cocina', 'Baño']) {
      await e
        .subir(`${lugar.ruta}/fotos`)
        .field('espacio', espacio)
        .attach('foto', archivoDePrueba('png', espacio), {
          filename: 'foto.png',
          contentType: 'image/png',
        })
        .expect(201);
    }
    const { codigo } = await anuncioPublicado(e, {}, lugar);
    await sembrar(10);
    prueba.bucket.lotesFirmados = 0;
    const { items } = await buscar();
    expect(items).toHaveLength(11);
    for (const { fotos } of items) {
      expect(fotos).toHaveLength(1);
      expect(fotos[0].miniatura_url).toContain('https://');
    }
    expect(prueba.bucket.lotesFirmados).toBe(1);
    await buscar({ orden: 'PRECIO' });
    expect(prueba.bucket.lotesFirmados).toBe(1);
    const detalle = cuerpo<AnuncioDetalleDto>(
      await get(`/portal/anuncios/${codigo.toLowerCase()}`).expect(200),
    );
    expect(detalle.fotos).toHaveLength(3);
    expect(prueba.bucket.lotesFirmados).toBe(2);
  });

  it('no hace más consultas con 20 anuncios que con dos', async () => {
    const espia = jest.spyOn(Client.prototype, 'query');
    const contar = async () => {
      espia.mockClear();
      const { items } = await buscar();
      return [items.length, espia.mock.calls.length];
    };
    try {
      await sembrar(2);
      const [pocos, conPocos] = await contar();
      await sembrar(30, 6);
      const [muchos, conMuchos] = await contar();
      expect([pocos, muchos]).toEqual([2, 20]);
      expect(conPocos).toBeGreaterThan(1);
      expect(conMuchos).toBe(conPocos);
    } finally {
      espia.mockRestore();
    }
  });

  describe('pasar de página', () => {
    /** Recorre todo. `enMedio` se llama después de cada página. */
    const recorrer = async (
      orden: string,
      enMedio: (pagina: number, vistos: string[]) => Promise<unknown>,
    ) => {
      const vistos: string[] = [];
      let cursor: string | null | undefined;
      for (let pagina = 1; cursor !== null; pagina += 1) {
        const r = await buscar({ orden, ...(cursor ? { cursor } : {}) });
        vistos.push(...codigos(r.items));
        cursor = r.siguiente_cursor;
        await enMedio(pagina, vistos);
        expect(pagina).toBeLessThan(20);
      }
      return vistos;
    };
    const cuantas = (lista: string[], codigo: string) =>
      lista.filter((c) => c === codigo).length;

    it.each(['NUEVOS', 'PRECIO', 'TAMANO'])(
      'por %s, mientras alguien publica: nada se repite ni se salta',
      async (orden) => {
        const alEmpezar = await sembrar(65);
        // Muchos empatados: ahí es donde se pierden si solo se mira el valor.
        await prueba.prisma.unidad.updateMany({
          where: { tipo: { in: ['APARTAMENTO', 'LOCAL'] } },
          data: {
            canon_base_centavos: 100_000_000,
            administracion: 'NO_HAY',
            servicios_incluidos: true,
          },
        });
        const mismoInstante = new Date(Date.now() - 1_000_000);
        await prueba.prisma.anuncio.updateMany({
          where: { codigo: { in: alEmpezar.slice(0, 40) } },
          data: { creado_en: mismoInstante },
        });
        const vistos = await recorrer(orden, async () => {
          // Uno que entra de primero y otro que entra de último en cualquier orden.
          for (const [canon, metros] of [
            [1_000_000, 900],
            [2_000_000_000, 1],
          ]) {
            const nuevo = await anuncioPublicado(e);
            await cambiarFicha(nuevo, {
              canon_base_centavos: canon,
              metros_cuadrados: metros,
            });
          }
        });
        expect(new Set(vistos).size).toBe(vistos.length);
        expect(alEmpezar.filter((c) => !vistos.includes(c))).toEqual([]);
      },
    );

    it('por precio, si a uno le cambian el valor en medio, los demás salen una vez cada uno', async () => {
      const todos = await sembrar(65);
      const enOrden = await recorrer('PRECIO', () => Promise.resolve());
      expect(enOrden).toHaveLength(65);
      // Uno ya visto que sube, y uno por ver que baja.
      const [sube, baja] = [enOrden[3], enOrden[50]];
      const deCodigo = (codigo: string, canon: number) =>
        prueba.prisma.unidad.updateMany({
          where: { anuncios: { some: { codigo } } },
          data: { canon_base_centavos: canon },
        });
      const vistos = await recorrer('PRECIO', async (pagina) => {
        if (pagina !== 1) return;
        await deCodigo(sube, 2_000_000_000);
        await deCodigo(baja, 1);
      });
      for (const codigo of todos) {
        if (codigo === sube || codigo === baja) continue;
        expect([codigo, cuantas(vistos, codigo)]).toEqual([codigo, 1]);
      }
      expect([cuantas(vistos, sube), cuantas(vistos, baja)]).toEqual([2, 0]);
    });

    it('en los nuevos, confirmar, activar o bajar el precio no mueve a nadie; lo que se quita deja de salir', async () => {
      const todos = await sembrar(65);
      const enOrden = await recorrer('NUEVOS', () => Promise.resolve());
      const quitado = enOrden[60];
      const vistos = await recorrer('NUEVOS', async (pagina) => {
        if (pagina !== 1) return;
        await prueba.prisma.anuncio.updateMany({
          where: { codigo: { in: todos } },
          data: { confirmado_en: new Date(), novedad_en: new Date() },
        });
        await prueba.prisma.anuncio.update({
          where: { codigo: quitado },
          data: { estado: 'PAUSADO' },
        });
      });
      expect(vistos).toEqual(enOrden.filter((codigo) => codigo !== quitado));
    });

    it('un cursor dañado o de otro orden da 400', async () => {
      await sembrar(25);
      const { siguiente_cursor, items } = await buscar({ orden: 'PRECIO' });
      expect(items).toHaveLength(20);
      for (const pedido of [
        { orden: 'TAMANO', cursor: siguiente_cursor },
        { cursor: siguiente_cursor },
        { orden: 'PRECIO', cursor: `x${siguiente_cursor}` },
        { orden: 'PRECIO', cursor: 'cualquiera' },
      ]) {
        const no = await get('/portal/anuncios').query(pedido).expect(400);
        expect(cuerpo<{ codigo: string }>(no).codigo).toBe('CURSOR_INVALIDO');
      }
    });
  });

  it('los filtros llegan por la dirección, y lo que no se entiende da 400', async () => {
    const enNiza = await anuncioPublicado(e);
    const enTunja = await anuncioPublicado(
      e,
      {},
      await unidadConFicha(e, {
        inmueble: { ciudad: 'Tunja', localidad: null, barrio: 'Las Nieves' },
        ficha: { amoblado: true },
      }),
    );
    const salen = async (consulta: string) =>
      codigos(
        cuerpo<PaginaDeAnunciosDto>(
          await get(`/portal/anuncios?${consulta}`).expect(200),
        ).items,
      ).sort();
    const los = (...lista: AnuncioDePrueba[]) =>
      lista.map(({ codigo }) => codigo).sort();
    expect(await salen('zonas=NIZA')).toEqual(los(enNiza));
    expect(await salen('zonas=niza&zonas=las%20nieves')).toEqual(
      los(enNiza, enTunja),
    );
    expect(await salen('ciudad=tunja&amoblado=true')).toEqual(los(enTunja));
    expect(await salen('amoblado=false&sin_codeudor=false')).toEqual(
      los(enNiza),
    );
    // Vacío es como si no viniera, y un carácter nulo no tumba nada.
    expect(
      await salen('ciudad=&zonas=&maximo_centavos=&mascotas=&tipo=&cursor='),
    ).toEqual(los(enNiza, enTunja));
    expect(await salen('ciudad=tun%00ja')).toEqual(los(enTunja));
    expect(await salen('zonas=%25')).toEqual([]);

    for (const malo of [
      'tipo=CASTILLO',
      'orden=PUNTAJE',
      'mascotas=quizas',
      'maximo_centavos=mucho',
      'maximo_centavos=-1',
      'maximo_centavos=1e99',
      'habitaciones_minimas=1.5',
      `ciudad=${'x'.repeat(101)}`,
      Array.from({ length: 21 }, (_, i) => `zonas=z${i}`).join('&'),
    ]) {
      const no = await get(`/portal/anuncios?${malo}`).expect(400);
      expect(cuerpo<{ codigo: string }>(no).codigo).toBe('VALIDACION');
    }
  });

  it('el más barato que se ofrece cumple todo lo demás; si no hay, null', async () => {
    const { codigo } = await anuncioPublicado(e);
    const barato = async (consulta: string) =>
      (
        await get(`/portal/anuncios?maximo_centavos=1000&${consulta}`).expect(
          200,
        )
      ).body as PaginaDeAnunciosDto;
    expect((await barato('zonas=suba')).mas_barato?.codigo).toBe(codigo);
    expect((await barato('zonas=usme')).mas_barato).toBeNull();
    expect((await barato('amoblado=true')).mas_barato).toBeNull();
    // Sin máximo no hay nada que subir.
    expect((await buscar({ zonas: 'usme' })).mas_barato).toBeNull();
  });

  it('uno que ya no se ve no sale en ninguna parte, y responde igual que uno que no existe', async () => {
    const inexistente = await get('/portal/anuncios/ZZZZ9999').expect(404);
    const noSale = async (codigo: string) => {
      expect(codigos((await buscar()).items)).not.toContain(codigo);
      const no = await get(`/portal/anuncios/${codigo}`).expect(404);
      expect(no.body).toEqual(inexistente.body);
    };
    const ahora = new Date();
    const vencido = new Date(ahora.getTime() - 15 * 24 * 60 * 60 * 1000);
    for (const datos of [
      { estado: 'PAUSADO' as const },
      { oculto_en: ahora },
      { confirmado_en: vencido },
      ...(['LO_QUITO', 'REPORTES'] as const).map((motivo_cierre) => ({
        estado: 'CERRADO' as const,
        cerrado_en: ahora,
        motivo_cierre,
      })),
    ]) {
      await noSale((await anuncioPublicado(e, datos)).codigo);
    }
    const sinResponder = await anuncioPublicado(e);
    await cambiarFicha(sinResponder, { amoblado: null });
    await noSale(sinResponder.codigo);
    // Primero el contrato: uno que se hace después cierra el anuncio (BK3 H7).
    const conContrato = await unidadConFicha(e);
    await crearContrato(prueba.app, e.token, conContrato.unidadId, '', {
      inquilino_id: undefined,
      inquilino_nuevo: {
        nombre: 'Fermin Zubizarreta',
        cedula: '61234567',
        telefono: '3114567890',
      },
    });
    const ocupado = await anuncioPublicado(e, {}, conContrato);
    await noSale(ocupado.codigo);
    expect(cuerpo<{ mensaje: string }>(inexistente).mensaje).toBe(
      'Ahora no está disponible.',
    );
    // Lo único que se dice de más.
    const arrendado = await anuncioPublicado(e, {
      estado: 'CERRADO',
      cerrado_en: ahora,
      motivo_cierre: 'SE_ARRENDO',
    });
    const ya = await get(`/portal/anuncios/${arrendado.codigo}`).expect(404);
    expect(ya.body).toMatchObject({
      codigo: 'ANUNCIO_ARRENDADO',
      mensaje: 'Ya se arrendó.',
    });
    expect((await buscar()).cantidad).toBe(0);
    const { ciudades } = cuerpo<ZonasDto>(
      await get('/portal/zonas').expect(200),
    );
    expect(ciudades).toEqual([]);
    for (const raro of ['a', 'x%00yz', '%F0%9F%8F%A0casa', '..%2Fcasa']) {
      const no = await get(`/portal/anuncios/${raro}`).expect(404);
      expect(no.body).toEqual(inexistente.body);
    }
  });

  it('comparar: dos distintos y que se vean; si no, dice cuál', async () => {
    const { codigo } = await anuncioPublicado(e);
    const { codigo: pausado } = await anuncioPublicado(e, {
      estado: 'PAUSADO',
    });
    const igual = await get(
      `/portal/comparar?a=${codigo}&b=${codigo.toLowerCase()}`,
    ).expect(400);
    expect(cuerpo<{ codigo: string }>(igual).codigo).toBe('ANUNCIOS_IGUALES');
    const no = await get(`/portal/comparar?a=${codigo}&b=${pausado}`).expect(
      404,
    );
    expect(cuerpo<{ detalles: unknown }>(no).detalles).toEqual({
      codigos: [pausado],
    });
    await get(`/portal/comparar?a=${codigo}`).expect(404);
  });

  it('las zonas: las que tienen algo que ver, con las 20 localidades de Bogotá', async () => {
    await anuncioPublicado(e);
    await anuncioPublicado(e, { estado: 'PAUSADO' });
    await anuncioPublicado(
      e,
      {},
      await unidadConFicha(e, {
        inmueble: {
          ciudad: 'BOGOTÁ D.C.',
          localidad: 'suba',
          barrio: 'Carrera 7 # 12-34',
        },
      }),
    );
    const zonas = cuerpo<ZonasDto>(
      await get('/portal/zonas?ciudad=bogota').expect(200),
    );
    expect(zonas.ciudades).toEqual([{ nombre: 'Bogotá', anuncios: 2 }]);
    expect(zonas.localidades).toHaveLength(20);
    expect(zonas.localidades[0]).toEqual({
      nombre: 'Suba',
      ciudad: 'Bogotá',
      anuncios: 2,
    });
    expect(zonas.barrios).toEqual([
      { nombre: 'Niza', ciudad: 'Bogotá', anuncios: 1 },
    ]);
  });

  it('con la cuenta de quien busca dice si lo guardó y si ya hay conversación; un token que no sirve es como ninguno', async () => {
    const { id, codigo } = await anuncioPublicado(e);
    const persona = await quienBusca(e);
    const otra = await quienBusca(e);
    const contigo = async (token: string) =>
      cuerpo<AnuncioDetalleDto>(
        await e.get(`/portal/anuncios/${codigo}`, token).expect(200),
      ).contigo;
    expect(await contigo(persona.token)).toEqual({
      guardado: false,
      conversacion_id: null,
    });
    await e
      .post(`/inquilino/guardados/${codigo}`, {}, persona.token)
      .expect(200);
    const conversacion = await prueba.prisma.conversacion.create({
      data: { anuncio_id: id, inquilino_id: persona.id },
    });
    expect(await contigo(persona.token)).toEqual({
      guardado: true,
      conversacion_id: conversacion.id,
    });
    // Lo de una persona no se le dice a otra.
    expect(await contigo(otra.token)).toEqual({
      guardado: false,
      conversacion_id: null,
    });

    const jwt = prueba.app.get(JwtService, { strict: false });
    const vencido = jwt.sign({ inquilinoId: persona.id }, { expiresIn: -10 });
    for (const token of [e.token, vencido, 'basura', `${persona.token}x`]) {
      expect(await contigo(token)).toBeNull();
    }
    await prueba.prisma.inquilino.update({
      where: { id: persona.id },
      data: { sesiones_desde: new Date(Date.now() + 60_000) },
    });
    expect(await contigo(persona.token)).toBeNull();
    await prueba.prisma.inquilino.update({
      where: { id: persona.id },
      data: { sesiones_desde: null, baja_en: new Date() },
    });
    expect(await contigo(persona.token)).toBeNull();
  });

  it('con el portal apagado, nada de esto existe', async () => {
    const { codigo } = await anuncioPublicado(e);
    const antes = process.env.PORTAL_ACTIVO;
    try {
      process.env.PORTAL_ACTIVO = 'no';
      for (const ruta of [
        '/portal/anuncios',
        `/portal/anuncios/${codigo}`,
        '/portal/zonas',
        `/portal/comparar?a=${codigo}&b=ZZZZ`,
        '/inquilino/guardados',
      ]) {
        await get(ruta).expect(404);
      }
    } finally {
      if (antes === undefined) delete process.env.PORTAL_ACTIVO;
      else process.env.PORTAL_ACTIVO = antes;
    }
  });
});

describe('Límite de peticiones en lo público (BK3 H4)', () => {
  let prueba: AppDePrueba;
  beforeAll(async () => {
    jest.restoreAllMocks();
    prueba = await levantarApp({ conLimite: true });
  });
  afterAll(() => prueba.cerrar());

  it.each([
    ['/portal/zonas', 30],
    ['/portal/comparar', 30],
    ['/portal/anuncios', 60],
    ['/portal/anuncios/ZZZZ9999', 60],
  ])('%s: %i por minuto desde una misma dirección', async (ruta, limite) => {
    const estados: number[] = [];
    for (let i = 0; i <= limite; i += 1) {
      estados.push(
        (await request(prueba.app.getHttpServer()).get(ruta)).status,
      );
    }
    expect(estados.indexOf(429)).toBe(limite);
  });
});
