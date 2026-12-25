import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import * as respuestas from '../src/pago/desacuerdo/responder-pago';
import { PrismaService } from '../src/prisma/prisma.service';
import { BucketEnMemoria, levantarApp } from './helpers/app-de-prueba';
import { archivoDePrueba } from './helpers/archivos.helper';
import { Escenario, idDe } from './helpers/escenario';
import { enDias, primerDiaDelMes } from './helpers/fechas.helper';
import { textoVisibleDelPdf } from './helpers/texto-pdf.helper';

type Json = Record<string, unknown>;
const cuerpo = <T = Json>(r: { body: unknown }) => r.body as T;
const codigo = (r: { body: unknown }) => cuerpo(r).codigo;
const mes = (meses = 0) => primerDiaDelMes(meses).slice(0, 7);

/** Como le dice quien vive ahí a quien le arrienda: no sale de su cuenta. */
const APODO = 'Don Hermenegildo el gruñón';
const NOTA = 'Se lo di en la tienda de la esquina';
const CLAVE = 'ClaveSegura123';

interface Propuesta {
  arrendador_nombre: string;
  pagos_aceptados: { id: string }[];
  pagos_no_aceptados: { id: string }[];
  meses: { mes: string; estado: string; pagado_centavos: number }[];
  sin_pagar_centavos: number;
  huella: string;
}

describe('Mi arriendo (e2e, BK2 G7)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let bucket: BucketEnMemoria;
  let cerrar: () => Promise<void>;
  let e: Escenario;
  let otro: Escenario;
  let version: string;
  let n = 0;

  beforeAll(async () => {
    ({ app, prisma, bucket, cerrar } = await levantarApp());
    e = await Escenario.crear(app, 'Rosalba Quintanilla');
    otro = await Escenario.crear(app, 'Otra Persona');
    version = cuerpo<{ version: string }>(
      await request(app.getHttpServer()).get('/legal/politica/version'),
    ).version;
  });

  afterAll(() => cerrar());

  const persona = async (nombre = 'Leocadia Buitrago') => {
    const sesion = cuerpo<{ access_token: string; inquilino: { id: string } }>(
      await request(app.getHttpServer())
        .post('/auth/inquilino/registro')
        .send({
          nombre,
          correo: `mi-arriendo-${(n += 1)}@correo.com`,
          contrasena: CLAVE,
          acepta_politica: true,
          politica_version: version,
        })
        .expect(201),
    );
    return { yo: sesion.access_token, id: sesion.inquilino.id };
  };
  const RUTA = '/inquilino/mi-arriendo';
  const crear = (yo: string, datos: Json = {}) =>
    e.post(
      RUTA,
      {
        lugar: 'Mi apartamento',
        nombre_arrendador: APODO,
        valor_centavos: 1_000_000,
        dia_pago: 5,
        desde: mes(-2),
        ...datos,
      },
      yo,
    );
  const anotar = (yo: string, id: string, datos: Json = {}) =>
    e.post(
      `${RUTA}/${id}/pagos`,
      {
        mes: mes(),
        valor_centavos: 1_000_000,
        fecha: enDias(0),
        medio: 'EFECTIVO',
        nota: NOTA,
        ...datos,
      },
      yo,
    );
  const subirFoto = (yo: string, ruta: string, espacio?: string) => {
    const peticion = e.subir(ruta, yo);
    if (espacio) void peticion.field('espacio', espacio);
    return peticion.attach('foto', archivoDePrueba('png', `foto-${(n += 1)}`), {
      filename: 'foto.png',
      contentType: 'image/png',
    });
  };

  /** Tres meses anotados, una foto y un daño con foto. */
  async function conAnotaciones() {
    const { yo, id: inquilinoId } = await persona();
    const id = idDe(await crear(yo).expect(201));
    const pagos: string[] = [];
    for (const m of [-2, -1]) {
      pagos.push(idDe(await anotar(yo, id, { mes: mes(m) }).expect(201)));
    }
    await subirFoto(yo, `${RUTA}/${id}/fotos`, 'Cocina').expect(201);
    const dano = idDe(
      await e
        .post(
          `${RUTA}/${id}/danos`,
          { que_paso: 'Gotea el techo del baño', avisado_el: enDias(-3) },
          yo,
        )
        .expect(201),
    );
    await subirFoto(yo, `${RUTA}/${id}/danos/${dano}/fotos`).expect(201);
    return { yo, inquilinoId, id, pagos, dano };
  }
  type Anotado = Awaited<ReturnType<typeof conAnotaciones>>;

  const invitar = async (
    { yo, id }: Pick<Anotado, 'yo' | 'id'>,
    datos = { con_fotos: false, con_danos: false },
  ) => {
    const invitacion = cuerpo<{ id: string; url: string }>(
      await e.post(`${RUTA}/${id}/invitaciones`, datos, yo).expect(201),
    );
    return { invitacion: invitacion.id, cod: invitacion.url.split('/i/')[1] };
  };
  const pagina = (cod: string) => request(app.getHttpServer()).get(`/i/${cod}`);
  const abrir = (cod: string, quien = e) =>
    quien.post('/invitaciones-arriendo/abrir', { codigo: cod });
  const datosParaTomar = (cod: string, pagos: string[], datos: Json = {}) => ({
    ...e.cuerpoExistente({
      cuentas_desde: primerDiaDelMes(-2),
      inquilino_nuevo: {
        nombre: 'Leocadia Buitrago',
        telefono: '3205551234',
      },
    }),
    codigo: cod,
    pagos_recibidos: pagos,
    ...datos,
  });
  const tomar = (
    invitacion: string,
    cod: string,
    pagos: string[],
    { quien = e, ...datos }: { quien?: Escenario } & Json = {},
  ) =>
    quien.post(
      `/invitaciones-arriendo/${invitacion}/tomar`,
      datosParaTomar(cod, pagos, datos),
    );
  const detalle = async (a: Anotado, invitacion: string) =>
    cuerpo<{ estado: string; propuesta: Propuesta | null }>(
      await e.get(`${RUTA}/${a.id}/invitaciones/${invitacion}`, a.yo),
    );
  const responder = (
    a: Anotado,
    invitacion: string,
    huella: string,
    respuesta = 'ES_QUIEN_ME_ARRIENDA',
  ) =>
    e.post(
      `${RUTA}/${a.id}/invitaciones/${invitacion}/respuesta`,
      { respuesta, huella },
      a.yo,
    );
  /** Hasta que quien arrienda la tomó y falta que quien vive ahí responda. */
  async function tomada(cuantos = 1, datos: Json = {}) {
    const a = await conAnotaciones();
    const i = await invitar(a);
    await tomar(i.invitacion, i.cod, a.pagos.slice(0, cuantos), datos).expect(
      200,
    );
    const { propuesta } = await detalle(a, i.invitacion);
    return { a, ...i, propuesta: propuesta! };
  }
  const loCreado = async () => ({
    contratos: await prisma.contrato.count(),
    pagos: await prisma.pago.count(),
    inmuebles: await prisma.inmueble.count(),
    unidades: await prisma.unidad.count(),
    hechos: await prisma.hecho.count(),
    recibos: await prisma.documentoEmitido.count(),
  });

  describe('las anotaciones', () => {
    it('un mes sin anotar dice SIN_ANOTAR y nada dice que deba', async () => {
      const { yo } = await persona();
      const id = idDe(await crear(yo).expect(201));
      await anotar(yo, id, { mes: mes(-1), valor_centavos: 400_000 }).expect(
        201,
      );
      await anotar(yo, id, { mes: mes(-1), valor_centavos: 600_000 }).expect(
        201,
      );
      const r = await e.get(`${RUTA}/${id}`, yo).expect(200);
      expect(cuerpo(r).meses).toEqual([
        { mes: mes(0), estado: 'SIN_ANOTAR', anotado_centavos: 0 },
        { mes: mes(-1), estado: 'ANOTADO', anotado_centavos: 1_000_000 },
        { mes: mes(-2), estado: 'SIN_ANOTAR', anotado_centavos: 0 },
      ]);
      expect(JSON.stringify(r.body)).not.toMatch(
        /debe|deuda|mora|vencid[oa]"|confirm/i,
      );
    });

    it('un pago no se corrige: se anula y deja de sumar; el mes tiene que ser del arriendo', async () => {
      const { yo } = await persona();
      const id = idDe(await crear(yo).expect(201));
      const pago = idDe(await anotar(yo, id).expect(201));
      const anular = `${RUTA}/${id}/pagos/${pago}/anular`;
      expect(
        cuerpo(await e.post(anular, {}, yo).expect(200)).anulado_en,
      ).toEqual(expect.any(String));
      expect(codigo(await e.post(anular, {}, yo).expect(409))).toBe(
        'PAGO_YA_ANULADO',
      );
      const { meses, pagos } = cuerpo<{ meses: Json[]; pagos: Json[] }>(
        await e.get(`${RUTA}/${id}`, yo),
      );
      expect(meses[0]).toMatchObject({ estado: 'SIN_ANOTAR' });
      expect(pagos).toHaveLength(1);
      for (const fuera of [mes(-3), mes(2)]) {
        expect(codigo(await anotar(yo, id, { mes: fuera }).expect(400))).toBe(
          'MES_FUERA_DEL_ARRIENDO',
        );
      }
      await anotar(yo, id, { mes: mes(1) }).expect(201);
    });

    it('con la misma clave no se repite; hasta 5 arriendos activos', async () => {
      const { yo } = await persona();
      const conClave = (ruta: string, datos: Json, clave: string) =>
        e.post(ruta, datos, yo).set('Idempotency-Key', clave);
      const datos = {
        lugar: 'Pieza',
        valor_centavos: 500_000,
        dia_pago: 1,
        desde: mes(),
      };
      const uno = await conClave(RUTA, datos, 'clave-arriendo-1').expect(201);
      const repetido = await conClave(RUTA, datos, 'clave-arriendo-1');
      expect(idDe(repetido)).toBe(idDe(uno));
      expect(repetido.headers['idempotent-replayed']).toBe('true');
      const pago = {
        mes: mes(),
        valor_centavos: 500_000,
        fecha: enDias(0),
        medio: 'TRANSFERENCIA',
      };
      const ruta = `${RUTA}/${idDe(uno)}/pagos`;
      const p1 = await conClave(ruta, pago, 'clave-pago-01').expect(201);
      const p2 = await conClave(ruta, pago, 'clave-pago-01').expect(201);
      expect(idDe(p2)).toBe(idDe(p1));
      expect(
        codigo(
          await conClave(
            ruta,
            { ...pago, valor_centavos: 1 },
            'clave-pago-01',
          ).expect(422),
        ),
      ).toBe('IDEMPOTENCY_KEY_REUTILIZADA');
      for (let i = 0; i < 4; i += 1) await crear(yo).expect(201);
      expect(codigo(await crear(yo).expect(409))).toBe('DEMASIADOS_ARRIENDOS');
      await e.post(`${RUTA}/${idDe(uno)}/terminar`, {}, yo).expect(200);
      await crear(yo).expect(201);
      expect(
        codigo(await conClave(ruta, pago, 'clave-pago-02').expect(409)),
      ).toBe('ARRIENDO_CERRADO');
    });

    it('nadie más las ve: otra persona recibe 404 y quien arrienda no entra', async () => {
      const a = await conAnotaciones();
      const ajeno = (await persona('Otra Inquilina')).yo;
      for (const ruta of ['', '/pdf', '/danos', '/fotos']) {
        await e.get(`${RUTA}/${a.id}${ruta}`, ajeno).expect(404);
        await e.get(`${RUTA}/${a.id}${ruta}`).expect(401);
      }
      await e
        .get(`${RUTA}/${a.id}/pagos/${a.pagos[0]}/foto`, ajeno)
        .expect(404);
      await anotar(ajeno, a.id).expect(404);
      await subirFoto(ajeno, `${RUTA}/${a.id}/fotos`, 'Sala').expect(404);
      await e.post(`${RUTA}/${a.id}/terminar`, {}, ajeno).expect(404);
      expect(cuerpo(await e.get(RUTA, ajeno))).toEqual([]);
      // Lo que se subió y no se guardó no queda suelto.
      expect(
        [...bucket.archivos.keys()].filter((r) => r.includes('mi-arriendo')),
      ).toHaveLength(
        (await prisma.fotoPropia.count()) +
          (await prisma.pagoPropio.count({
            where: { foto_ruta: { not: null } },
          })),
      );
    });

    it('la foto de un pago y las del lugar; borrar una borra su archivo', async () => {
      const { yo } = await persona();
      const id = idDe(await crear(yo).expect(201));
      const pago = await e
        .subir(`${RUTA}/${id}/pagos`, yo)
        .field('mes', mes())
        .field('valor_centavos', '1000000')
        .field('fecha', enDias(0))
        .field('medio', 'EFECTIVO')
        .attach('foto', archivoDePrueba('png', 'recibido'), {
          filename: 'x.png',
          contentType: 'image/png',
        })
        .expect(201);
      expect(cuerpo(pago)).toMatchObject({ con_foto: true, pago_id: null });
      expect(
        cuerpo(
          await e.get(`${RUTA}/${id}/pagos/${idDe(pago)}/foto`, yo).expect(200),
        ).foto_url,
      ).toMatch(/^https/);
      const foto = idDe(
        await subirFoto(yo, `${RUTA}/${id}/fotos`, 'Sala').expect(201),
      );
      const { ruta } = await prisma.fotoPropia.findUniqueOrThrow({
        where: { id: foto },
      });
      expect(bucket.archivos.has(ruta)).toBe(true);
      await e.eliminar(`${RUTA}/${id}/fotos/${foto}`, yo).expect(204);
      expect(bucket.archivos.has(ruta)).toBe(false);
      expect(
        codigo(
          await e
            .subir(`${RUTA}/${id}/fotos`, yo)
            .field('espacio', 'Sala')
            .expect(400),
        ),
      ).toBe('FALTA_EL_ARCHIVO');
    });

    it('el PDF empieza diciendo que las hizo quien vive ahí y que nadie más las ha confirmado', async () => {
      const a = await conAnotaciones();
      const r = await e
        .get(`${RUTA}/${a.id}/pdf`, a.yo)
        .buffer(true)
        .parse((res, listo) => {
          const partes: Buffer[] = [];
          res.on('data', (p: Buffer) => partes.push(p));
          res.on('end', () => listo(null, Buffer.concat(partes)));
        })
        .expect(200);
      const texto = textoVisibleDelPdf(r.body as Buffer).trim();
      expect(texto).toMatch(
        /^Estas anotaciones las hizo quien vive ahí\. Nadie más las ha confirmado\./,
      );
      expect(texto).toContain('sin anotar');
      expect(texto).toContain('Gotea el techo');
      expect(texto).not.toMatch(/recibo n|paz y salvo/i);
    });
  });

  describe('la invitación', () => {
    it('se muestra una vez, vale 14 días y hay una abierta por arriendo', async () => {
      const a = await conAnotaciones();
      const { invitacion, cod } = await invitar(a);
      expect(cod).toMatch(/^[A-Za-z0-9_-]{43}$/);
      const fila = await prisma.invitacionArriendo.findUniqueOrThrow({
        where: { id: invitacion },
      });
      expect(JSON.stringify(fila)).not.toContain(cod);
      expect(
        (fila.vence_en.getTime() - fila.creado_en.getTime()) / 86_400_000,
      ).toBe(14);
      const otra = await e
        .post(
          `${RUTA}/${a.id}/invitaciones`,
          { con_fotos: true, con_danos: true },
          a.yo,
        )
        .expect(409);
      expect(cuerpo(otra)).toMatchObject({
        codigo: 'YA_HAY_INVITACION',
        detalles: { invitacion_id: invitacion },
      });
      await e
        .post(`${RUTA}/${a.id}/invitaciones/${invitacion}/anular`, {}, a.yo)
        .expect(200);
      await invitar(a);
    });

    it('sin invitación quien arrienda no ve nada; con ella, solo lo que se compartió', async () => {
      const a = await conAnotaciones();
      const { cod, invitacion } = await invitar(a);
      expect(codigo(await abrir('x'.repeat(43)).expect(404))).toBe(
        'INVITACION_NO_DISPONIBLE',
      );
      const antes = await prisma.invitacionArriendo.findUniqueOrThrow({
        where: { id: invitacion },
      });
      const r = await abrir(cod).expect(200);
      expect(cuerpo(r)).toMatchObject({
        inquilino: 'Leocadia',
        lugar: 'Mi apartamento',
        fotos: null,
        danos: null,
        para_llenar: { canon_centavos: 1_000_000, dia_pago: 5 },
      });
      expect(cuerpo<{ pagos: Json[] }>(r).pagos).toHaveLength(2);
      const texto = JSON.stringify(r.body);
      for (const oculto of [APODO, NOTA, 'Gotea', 'Cocina', 'Buitrago']) {
        expect(texto).not.toContain(oculto);
      }
      // Abrir no la toma ni deja nada escrito.
      expect(
        await prisma.invitacionArriendo.findUniqueOrThrow({
          where: { id: invitacion },
        }),
      ).toEqual(antes);
      await abrir(cod, otro).expect(200);

      const b = await conAnotaciones();
      const compartida = await invitar(b, {
        con_fotos: true,
        con_danos: false,
      });
      const vista = cuerpo<{ fotos: Json[]; danos: null }>(
        await abrir(compartida.cod).expect(200),
      );
      expect(vista.fotos).toEqual([
        expect.objectContaining({ espacio: 'Cocina' }),
      ]);
      expect(vista.danos).toBeNull();
    });

    it('la página: leer no escribe nada, se responde una vez y nunca dice confirmado ni quién arrienda', async () => {
      const a = await conAnotaciones();
      const { cod, invitacion } = await invitar(a, {
        con_fotos: true,
        con_danos: true,
      });
      const fila = () =>
        prisma.invitacionArriendo.findUniqueOrThrow({
          where: { id: invitacion },
        });
      const antes = await fila();
      const r = await pagina(cod).expect(200);
      expect(await fila()).toEqual(antes);
      expect(r.headers['cache-control']).toContain('no-store');
      expect(r.headers['content-security-policy']).toContain(
        "default-src 'none'",
      );
      expect(r.text).toContain('Leocadia');
      expect(r.text).not.toContain('<script');
      for (const oculto of [
        APODO,
        NOTA,
        'Buitrago',
        'Gotea',
        'Cocina',
        ...a.pagos,
      ]) {
        expect(r.text).not.toContain(oculto);
      }
      const casillas = [...r.text.matchAll(/name="(p_[0-9a-f]+)"/g)].map(
        (c) => c[1],
      );
      expect(casillas).toHaveLength(2);
      const vistos = /name="vistos" value="([^"]+)"/.exec(r.text)![1];

      // Mientras tenía la página abierta se anotó otro: ese no lo vio.
      const tarde = idDe(await anotar(a.yo, a.id).expect(201));
      // Del mes más nuevo al más viejo: la primera casilla es el segundo pago.
      const enviar = (datos: Record<string, string>) =>
        request(app.getHttpServer()).post(`/i/${cod}`).type('form').send(datos);
      await enviar({ vistos, [casillas[0]]: 'on' })
        .expect(303)
        .expect('Location', `/i/${cod}`);
      await enviar({ vistos, [casillas[1]]: 'on' }).expect(303);
      const guardada = await fila();
      expect(guardada.pagos_marcados).toEqual([a.pagos[1]]);
      expect([...guardada.pagos_vistos].sort()).toEqual([...a.pagos].sort());
      expect(guardada.estado).toBe('ABIERTA');

      const despues = await pagina(cod).expect(200);
      expect(despues.text).toContain('Se respondió desde el enlace');
      expect(despues.text).not.toContain('<form');
      const { pagos } = cuerpo<{ pagos: { id: string }[] }>(
        await e.get(`${RUTA}/${a.id}`, a.yo),
      );
      const deCual: unknown = Object.fromEntries(
        (pagos as unknown as Json[]).map((p) => [p.id, p.desde_el_enlace]),
      );
      expect(deCual).toEqual({
        [a.pagos[0]]: 'SIN_MARCAR',
        [a.pagos[1]]: 'MARCADO',
        [tarde]: null,
      });
      for (const { text } of [r, despues]) {
        expect(text).not.toMatch(/confirmad[oa]s?\b/i);
      }
      const avisos = await prisma.alerta.findMany({
        where: { inquilino_id: a.inquilinoId },
      });
      expect(avisos.map((x) => x.tipo)).toEqual([
        'INVITACION_ARRIENDO_MARCADA',
      ]);
      expect(avisos[0].mensaje).not.toMatch(/confirm/i);
    });

    it('inventada, vencida, anulada, terminada o tomada: la misma página y el mismo 404', async () => {
      const nada = (await pagina('A'.repeat(43)).expect(404)).text;
      const igual = async (cod: string, quien = e) => {
        expect((await pagina(cod).expect(404)).text).toBe(nada);
        await request(app.getHttpServer())
          .post(`/i/${cod}`)
          .type('form')
          .send({ vistos: '' })
          .expect(404);
        expect(codigo(await abrir(cod, quien).expect(404))).toBe(
          'INVITACION_NO_DISPONIBLE',
        );
      };
      await igual('corto');
      const a = await conAnotaciones();
      const vencida = await invitar(a);
      await prisma.invitacionArriendo.update({
        where: { id: vencida.invitacion },
        data: { vence_en: new Date(Date.now() - 1000) },
      });
      await igual(vencida.cod);
      // La vencida no estorba para hacer otra.
      const anulada = await invitar(a);
      await e
        .post(
          `${RUTA}/${a.id}/invitaciones/${anulada.invitacion}/anular`,
          {},
          a.yo,
        )
        .expect(200);
      await igual(anulada.cod);
      const terminada = await invitar(a);
      await e.post(`${RUTA}/${a.id}/terminar`, {}, a.yo).expect(200);
      await igual(terminada.cod);
      const t = await tomada();
      await igual(t.cod, otro);
    });
  });

  describe('pasar a un contrato', () => {
    it('tomarla no crea nada; con el sí nace el contrato, y su cuenta es la que se vio', async () => {
      const antes = await loCreado();
      const { a, invitacion, propuesta } = await tomada(1);
      expect(await loCreado()).toEqual(antes);
      expect(propuesta.arrendador_nombre).toBe('Rosalba Quintanilla');
      expect(propuesta.pagos_aceptados.map((p) => p.id)).toEqual([a.pagos[0]]);
      expect(propuesta.pagos_no_aceptados.map((p) => p.id)).toEqual([
        a.pagos[1],
      ]);
      const delMes = (m: number) =>
        propuesta.meses.find((x) => x.mes === mes(m));
      expect(delMes(-2)).toMatchObject({ estado: 'PAGADO' });
      expect(delMes(-1)).toMatchObject({
        estado: 'SIN_PAGAR',
        pagado_centavos: 0,
      });

      const si = await responder(a, invitacion, propuesta.huella).expect(200);
      expect(cuerpo(si)).toMatchObject({ estado: 'ACEPTADA', propuesta: null });
      const mio = cuerpo<{ contrato_id: string; pagos: Json[] }>(
        await e.get(`${RUTA}/${a.id}`, a.yo),
      );
      expect(mio).toMatchObject({ estado: 'PASO_A_CONTRATO' });
      const contratoId = mio.contrato_id;

      const contrato = await prisma.contrato.findUniqueOrThrow({
        where: { id: contratoId },
        include: { codigo_acceso: true },
      });
      expect(contrato).toMatchObject({
        arrendador_id: e.arrendadorId,
        inquilino_id: a.inquilinoId,
        origen: 'YA_EXISTIA',
        estado: 'ACTIVO',
        vinculado_en: expect.any(Date) as unknown,
        codigo_acceso: null,
      });
      const pagos = await prisma.pago.findMany({
        where: { contrato_id: contratoId },
        include: { documento_emitido: true },
      });
      expect(pagos).toHaveLength(1);
      expect(pagos[0]).toMatchObject({
        estado: 'APROBADO',
        registrado_por: 'ARRENDADOR',
        respuesta_inquilino: 'CONFIRMO',
        respondido_medio: 'APP',
        monto_centavos: 1_000_000,
      });
      expect(pagos[0].documento_emitido).not.toBeNull();
      expect(mio.pagos.map((p) => [p.id, p.pago_id])).toEqual([
        [a.pagos[1], null],
        [a.pagos[0], pagos[0].id],
      ]);
      // El que no aceptó no se vuelve desacuerdo ni pago.
      expect(
        await prisma.desacuerdo.count({ where: { contrato_id: contratoId } }),
      ).toBe(0);

      const cuentas = [
        await e.get(`/contratos/${contratoId}/estado-cuenta`).expect(200),
        await e
          .get(`/inquilino/contratos/${contratoId}/estado-cuenta`, a.yo)
          .expect(200),
      ];
      for (const r of cuentas) {
        const { periodos } = cuerpo<{ periodos: Json[] }>(r);
        expect(
          periodos.map((p) => [
            String(p.periodo).slice(0, 7),
            p.montoAprobadoCentavos,
            p.estado === 'VENCIDO',
          ]),
        ).toEqual(
          propuesta.meses.map((m) => [
            m.mes,
            m.pagado_centavos,
            m.estado === 'SIN_PAGAR',
          ]),
        );
      }
      const hechos = await prisma.hecho.findMany({
        where: { contrato_id: contratoId },
        orderBy: { secuencia: 'asc' },
      });
      expect(hechos.map((h) => [h.tipo, h.actor])).toEqual([
        ['CONTRATO_CREADO', 'ARRENDADOR'],
        ['CONTRATO_VINCULADO', 'INQUILINO'],
        ['PAGO_ANOTADO', 'ARRENDADOR'],
        ['PAGO_RESPONDIDO', 'INQUILINO'],
        ['RECIBO_EMITIDO', 'SISTEMA'],
      ]);
      const alertas = await prisma.alerta.findMany();
      const loQueSaleDeAhi = [hechos.map((h) => h.despues), alertas];
      expect(JSON.stringify(loQueSaleDeAhi)).not.toContain(APODO);
      expect(
        cuerpo<Json[]>(await e.get('/invitaciones-arriendo').expect(200))[0],
      ).toMatchObject({ estado: 'ACEPTADA', contrato_id: contratoId });
      // Ya es un contrato: aquí solo se lee.
      expect(codigo(await anotar(a.yo, a.id).expect(409))).toBe(
        'ARRIENDO_CERRADO',
      );
      expect(
        codigo(await responder(a, invitacion, propuesta.huella).expect(409)),
      ).toBe('INVITACION_YA_RESUELTA');
    });

    it('quien vive ahí, solo, no llega a un pago aprobado por ningún camino', async () => {
      const antes = await loCreado();
      const a = await conAnotaciones();
      const { cod, invitacion } = await invitar(a);
      // Abre su propio enlace y marca todo.
      const { text } = await pagina(cod);
      const datos: Record<string, string> = {
        vistos: /name="vistos" value="([^"]+)"/.exec(text)![1],
      };
      for (const [, casilla] of text.matchAll(/name="(p_[0-9a-f]+)"/g)) {
        datos[casilla] = 'on';
      }
      await request(app.getHttpServer())
        .post(`/i/${cod}`)
        .type('form')
        .send(datos)
        .expect(303);
      // No puede tomarla con su cuenta ni responder lo que nadie ha propuesto.
      await e
        .post('/invitaciones-arriendo/abrir', { codigo: cod }, a.yo)
        .expect(401);
      await e
        .post(
          `/invitaciones-arriendo/${invitacion}/tomar`,
          datosParaTomar(cod, a.pagos),
          a.yo,
        )
        .expect(401);
      expect(
        codigo(await responder(a, invitacion, '0'.repeat(64)).expect(409)),
      ).toBe('INVITACION_YA_RESUELTA');
      expect(await loCreado()).toEqual(antes);
      const mio = await e.get(`${RUTA}/${a.id}`, a.yo);
      expect(JSON.stringify(mio.body)).not.toMatch(/confirm|aprobad/i);
      expect(
        cuerpo<{ pagos: Json[] }>(mio).pagos.map((p) => p.pago_id),
      ).toEqual([null, null]);
    });

    it('si falla a mitad no queda contrato, pagos ni vínculo, y se puede volver a intentar', async () => {
      const { a, invitacion, propuesta } = await tomada(2);
      const antes = await loCreado();
      const real = respuestas.responderPago;
      let veces = 0;
      const espia = jest
        .spyOn(respuestas, 'responderPago')
        .mockImplementation((...datos: Parameters<typeof real>) => {
          veces += 1;
          return veces === 2
            ? Promise.reject(new Error('se cayó a mitad'))
            : real(...datos);
        });
      await responder(a, invitacion, propuesta.huella).expect(500);
      expect(veces).toBe(2);
      expect(await loCreado()).toEqual(antes);
      expect((await detalle(a, invitacion)).estado).toBe('TOMADA');
      expect(
        await prisma.arriendoPropio.findUniqueOrThrow({ where: { id: a.id } }),
      ).toMatchObject({ estado: 'ACTIVO', contrato_id: null });
      espia.mockRestore();
      await responder(a, invitacion, propuesta.huella).expect(200);
      expect((await loCreado()).pagos).toBe(antes.pagos + 2);
    });

    it('«No es» la cierra sin crear nada', async () => {
      const antes = await loCreado();
      const { a, invitacion, propuesta, cod } = await tomada();
      const r = await responder(
        a,
        invitacion,
        propuesta.huella,
        'NO_ES',
      ).expect(200);
      expect(cuerpo(r)).toMatchObject({ estado: 'NO_ES', propuesta: null });
      expect(await loCreado()).toEqual(antes);
      await abrir(cod).expect(404);
      expect(
        (
          await prisma.invitacionArriendo.findUniqueOrThrow({
            where: { id: invitacion },
          })
        ).propuesta,
      ).toBeNull();
      await invitar(a);
    });

    it('la toma la primera persona; la otra recibe el mismo 404. Quien la tomó la puede corregir', async () => {
      const a = await conAnotaciones();
      const { cod, invitacion } = await invitar(a);
      const estados = (
        await Promise.all([
          tomar(invitacion, cod, a.pagos, { quien: e }),
          tomar(invitacion, cod, a.pagos, { quien: otro }),
        ])
      ).map((r) => r.status);
      expect([...estados].sort()).toEqual([200, 404]);
      const quien = estados[0] === 200 ? e : otro;
      const { propuesta: vieja } = await detalle(a, invitacion);
      await tomar(invitacion, cod, a.pagos, {
        quien,
        canon_centavos: 1_200_000,
      }).expect(200);
      expect(
        codigo(await responder(a, invitacion, vieja!.huella).expect(409)),
      ).toBe('PROPUESTA_CAMBIO');
    });

    it('si se anula un pago que habían aceptado, hay que mirar otra vez', async () => {
      const { a, invitacion, propuesta } = await tomada(2);
      await e
        .post(`${RUTA}/${a.id}/pagos/${a.pagos[0]}/anular`, {}, a.yo)
        .expect(200);
      expect(
        codigo(await responder(a, invitacion, propuesta.huella).expect(409)),
      ).toBe('PROPUESTA_CAMBIO');
      const { propuesta: nueva } = await detalle(a, invitacion);
      expect(nueva!.pagos_aceptados.map((p) => p.id)).toEqual([a.pagos[1]]);
    });

    it('dos «sí» a la vez crean un solo contrato', async () => {
      const { a, invitacion, propuesta } = await tomada();
      const antes = await loCreado();
      const r = await Promise.all([
        responder(a, invitacion, propuesta.huella),
        responder(a, invitacion, propuesta.huella),
      ]);
      expect(r.map((x) => x.status).sort()).toEqual([200, 409]);
      expect((await loCreado()).contratos).toBe(antes.contratos + 1);
    });

    it('con las reglas de siempre: pagos de otro, unidad ajena y quien ya vive ahí', async () => {
      const a = await conAnotaciones();
      const { cod, invitacion } = await invitar(a);
      const ajeno = await conAnotaciones();
      expect(
        codigo(await tomar(invitacion, cod, ajeno.pagos).expect(400)),
      ).toBe('PAGO_NO_COMPARTIDO');
      const deOtro = cuerpo<{ unidad: { id: string } }>(
        await otro.existente().expect(201),
      ).unidad.id;
      await tomar(invitacion, cod, [], {
        lugar_nuevo: undefined,
        unidad_id: deOtro,
      }).expect(404);
      // Un mes que no entra en las cuentas.
      await tomar(invitacion, cod, a.pagos, {
        cuentas_desde: primerDiaDelMes(),
      }).expect(400);

      const t = await tomada();
      await responder(t.a, t.invitacion, t.propuesta.huella).expect(200);
      const { unidad_id } = await prisma.contrato.findFirstOrThrow({
        where: { inquilino_id: t.a.inquilinoId },
      });
      const segundo = idDe(await crear(t.a.yo).expect(201));
      const dos = await invitar({ yo: t.a.yo, id: segundo });
      expect(
        codigo(
          await tomar(dos.invitacion, dos.cod, [], {
            lugar_nuevo: undefined,
            unidad_id,
          }).expect(409),
        ),
      ).toBe('YA_TIENE_CONTRATO');
    });
  });

  describe('datos personales', () => {
    it('sale en mis datos y la baja borra todo con sus archivos; el contrato se conserva', async () => {
      const { a, invitacion, propuesta } = await tomada();
      await responder(a, invitacion, propuesta.huella).expect(200);
      const datos = cuerpo<{ mi_arriendo: Json[] }>(
        await e.get('/cuenta/mis-datos', a.yo).expect(200),
      );
      expect(datos.mi_arriendo).toEqual([
        expect.objectContaining({
          nombre_arrendador: APODO,
          estado: 'PASO_A_CONTRATO',
        }),
      ]);
      const deQuienArrienda = await e.get('/cuenta/mis-datos').expect(200);
      expect(JSON.stringify(deQuienArrienda.body)).not.toContain(APODO);
      expect(
        cuerpo<{ invitaciones_tomadas: Json[] }>(deQuienArrienda)
          .invitaciones_tomadas.length,
      ).toBeGreaterThan(0);

      const carpeta = `inquilinos/${a.inquilinoId}/`;
      const suyos = () =>
        [...bucket.archivos.keys()].filter((r) => r.startsWith(carpeta));
      expect(suyos()).toHaveLength(2);
      await e
        .post('/cuenta/baja', { contrasena: CLAVE, entiendo: true }, a.yo)
        .expect(200);
      expect(suyos()).toEqual([]);
      const arriendo = { inquilino_id: a.inquilinoId };
      expect(await prisma.arriendoPropio.count({ where: arriendo })).toBe(0);
      expect(await prisma.pagoPropio.count({ where: { arriendo } })).toBe(0);
      expect(
        await prisma.invitacionArriendo.count({ where: { arriendo } }),
      ).toBe(0);
      expect(await prisma.pago.count({ where: { contrato: arriendo } })).toBe(
        1,
      );
      expect(
        JSON.stringify(
          await prisma.alerta.findMany({
            where: { inquilino_id: a.inquilinoId },
          }),
        ),
      ).not.toContain('Mi apartamento');
    });

    it('si quien la tomó cierra su cuenta, lo que propuso ya no se puede aceptar', async () => {
      const nuevo = await Escenario.crear(app, 'Quien Se Va');
      const { a, invitacion, propuesta } = await tomada(1, { quien: nuevo });
      await nuevo
        .post('/cuenta/baja', { contrasena: 'clave123', entiendo: true })
        .expect(200);
      expect(
        codigo(await responder(a, invitacion, propuesta.huella).expect(409)),
      ).toBe('INVITACION_YA_RESUELTA');
      await invitar(a);
    });
  });
});
