import request from 'supertest';
import type { ContratoPorDecidirDto } from '../src/contrato/por-decidir/por-decidir.dto';
import type { PaginaHistoriaUnidadDto } from '../src/historia/dto/historia.dto';
import { VERSION_POLITICA } from '../src/legal/politica';
import type { PagoRespondidoDto } from '../src/pago/desacuerdo/dto';
import { PrismaService } from '../src/prisma/prisma.service';
import type { RepartoDto } from '../src/servicio/reparto/dto/reparto.dto';
import { AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { archivoDePrueba } from './helpers/archivos.helper';
import { Escenario, idDe, Vinculado } from './helpers/escenario';
import { enDias, primerDiaDelMes } from './helpers/fechas.helper';
import { textoVisibleDelPdf } from './helpers/texto-pdf.helper';

const cuerpo = <T>(respuesta: { body: unknown }) => respuesta.body as T;
const codigoDe = (respuesta: { body: unknown }) =>
  (respuesta.body as { codigo: string }).codigo;
const mes = primerDiaDelMes().slice(0, 7);

describe('Lo que quedó pendiente de BK1 (BK2 G1)', () => {
  let entorno: AppDePrueba;
  let prisma: PrismaService;
  let e: Escenario;
  let k: Vinculado;
  let inmueble: string;
  let unidad: string;
  let n = 0;

  beforeAll(async () => {
    entorno = await levantarApp();
    ({ prisma } = entorno);
  });
  afterAll(() => entorno.cerrar());
  beforeEach(async () => {
    n += 1;
    e = await Escenario.crear(entorno.app);
    k = await e.vinculado({ fecha_inicio: enDias(0), fecha_fin: enDias(100) });
    const c = await prisma.contrato.findUniqueOrThrow({
      where: { id: k.id },
      select: { unidad: { select: { id: true, inmueble_id: true } } },
    });
    inmueble = `/inmuebles/${c.unidad.inmueble_id}`;
    unidad = `${inmueble}/unidades/${c.unidad.id}`;
  });

  const anotar = async (datos: object = {}) =>
    idDe(
      await e
        .post(`/contratos/${k.id}/pagos`, {
          monto_centavos: 1_000_000,
          fecha: enDias(0),
          medio: 'EFECTIVO',
          confirmar_duplicado: true,
          ...datos,
        })
        .expect(201),
    );
  const pdf = (ruta: string, token?: string) =>
    e
      .get(ruta, token)
      .buffer(true)
      .parse((res, listo) => {
        const partes: Buffer[] = [];
        res.on('data', (p: Buffer) => partes.push(p));
        res.on('end', () => listo(null, Buffer.concat(partes)));
      });

  describe('recibo anulado', () => {
    it('sale marcado, con el número y el código del original, y no toca el original', async () => {
      const pago = await anotar();
      const ruta = `/pagos/${pago}/recibo`;
      const { hash_sha256, etiqueta } = cuerpo<{
        hash_sha256: string;
        etiqueta: string;
      }>(await e.get(ruta).expect(200));
      expect(codigoDe(await e.get(`${ruta}/anulado/pdf`).expect(409))).toBe(
        'PAGO_NO_ANULADO',
      );
      await e
        .post(`/pagos/${pago}/anular`, { motivo: 'PAGO_REPETIDO' })
        .expect(200);
      const antes = await prisma.documentoEmitido.findMany({
        where: { contrato_id: k.id },
      });
      const archivos = entorno.bucket.archivos.size;

      for (const [direccion, token] of [
        [`${ruta}/anulado/pdf`, e.token],
        [
          `/inquilino/contratos/${k.id}/pagos/${pago}/recibo/anulado/pdf`,
          k.inquilino,
        ],
      ]) {
        const r = await pdf(direccion, token).expect(200);
        expect(r.headers['content-type']).toContain('application/pdf');
        const texto = textoVisibleDelPdf(r.body as Buffer);
        expect(texto).toContain('ANULADO');
        expect(texto).toContain('Se anuló el');
        expect(texto).toContain(etiqueta);
        expect(texto).toContain(antes[0].codigo_verificacion);
      }
      // Nada nuevo guardado, y el original con su huella.
      expect(entorno.bucket.archivos.size).toBe(archivos);
      expect(
        await prisma.documentoEmitido.findMany({
          where: { contrato_id: k.id },
        }),
      ).toEqual(antes);
      expect(antes).toHaveLength(1);
      expect(antes[0].hash_sha256).toBe(hash_sha256);
      // La ruta de siempre responde lo de siempre.
      expect(codigoDe(await e.get(ruta).expect(409))).toBe('PAGO_NO_APROBADO');
      const otro = await Escenario.crear(entorno.app);
      await otro.get(`${ruta}/anulado/pdf`).expect(404);
    });
  });

  describe('la política al crear la cuenta', () => {
    const registrar = (datos: object = {}) =>
      request(entorno.app.getHttpServer())
        .post('/auth/arrendador/registro')
        .send({
          nombre: 'Teodolinda Arboleda',
          correo: `politica-${n}@correo.com`,
          telefono: '3001234567',
          contrasena: 'clave-segura-1',
          ...datos,
        });
    const completar = async (datos: object = {}) => {
      const contrato = await e.contrato();
      return request(entorno.app.getHttpServer())
        .post('/auth/inquilino/completar-registro')
        .send({
          codigo: contrato.codigo_acceso?.codigo,
          correo: `politica-inquilino-${n}@correo.com`,
          contrasena: 'clave-segura-1',
          ...datos,
        });
    };
    const POLITICA = {
      acepta_politica: true,
      politica_version: VERSION_POLITICA,
    };

    it('sin los campos, todo igual: cuenta creada y sin aceptación', async () => {
      await registrar().expect(201);
      expect((await completar()).status).toBe(200);
      expect(
        await prisma.aceptacionPolitica.count({
          where: {
            OR: [
              { arrendador: { correo: `politica-${n}@correo.com` } },
              { inquilino: { correo: `politica-inquilino-${n}@correo.com` } },
            ],
          },
        }),
      ).toBe(0);
    });

    it('con ellos queda aceptada con la cuenta; una versión vieja no crea nada', async () => {
      const vieja = { ...POLITICA, politica_version: '2020-01-01' };
      expect(codigoDe(await registrar(vieja).expect(409))).toBe(
        'POLITICA_DESACTUALIZADA',
      );
      expect(codigoDe(await completar(vieja))).toBe('POLITICA_DESACTUALIZADA');
      await registrar({ acepta_politica: false }).expect(400);
      await registrar({ acepta_politica: true }).expect(400);
      expect(
        await prisma.arrendador.count({
          where: { correo: `politica-${n}@correo.com` },
        }),
      ).toBe(0);

      const r = await registrar(POLITICA).expect(201);
      expect(JSON.stringify(r.body)).toContain(
        '"requiere_aceptar_politica":false',
      );
      expect((await completar(POLITICA)).status).toBe(200);
      const filas = await prisma.aceptacionPolitica.findMany({
        where: {
          OR: [
            { arrendador: { correo: `politica-${n}@correo.com` } },
            { inquilino: { correo: `politica-inquilino-${n}@correo.com` } },
          ],
        },
      });
      expect(filas.map((f) => [f.medio, f.version])).toEqual([
        ['REGISTRO', VERSION_POLITICA],
        ['REGISTRO', VERSION_POLITICA],
      ]);
    });
  });

  describe('claves de idempotencia', () => {
    it('un enlace repetido es el mismo, sin su dirección', async () => {
      const pago = await anotar();
      const crear = (clave: string, proposito = 'VER_RECIBO') =>
        e
          .post(`/pagos/${pago}/enlaces`, { proposito })
          .set('Idempotency-Key', clave);
      const primero = await crear('enlace-clave-1').expect(201);
      expect(cuerpo<{ url: string }>(primero).url).toContain('/e/');
      const otra = await crear('enlace-clave-1').expect(201);
      expect(otra.headers['idempotent-replayed']).toBe('true');
      expect(otra.body).toMatchObject({ id: idDe(primero), url: null });
      expect(
        codigoDe(await crear('enlace-clave-1', 'RESPONDER_PAGO').expect(422)),
      ).toBe('IDEMPOTENCY_KEY_REUTILIZADA');
      expect(
        await prisma.enlacePrivado.count({ where: { pago_id: pago } }),
      ).toBe(1);
    });

    it('una foto de la ficha repetida no se sube dos veces', async () => {
      const subir = (espacio = 'Sala') =>
        e
          .subir(`${unidad}/fotos`)
          .set('Idempotency-Key', 'foto-clave-1')
          .field('espacio', espacio)
          .attach('foto', archivoDePrueba('png', 'sala'), {
            filename: 'sala.png',
            contentType: 'image/png',
          });
      const primera = await subir().expect(201);
      const archivos = entorno.bucket.archivos.size;
      const otra = await subir().expect(201);
      expect(otra.headers['idempotent-replayed']).toBe('true');
      expect(idDe(otra)).toBe(idDe(primera));
      expect(entorno.bucket.archivos.size).toBe(archivos);
      await subir('Cocina').expect(422);
    });
  });

  describe('un recibo repartido', () => {
    const repartir = async () => {
      await e
        .post(`${unidad}/servicios`, {
          servicios: [{ servicio: 'AGUA', modo: 'SE_REPARTE' }],
        })
        .expect(200);
      await e
        .post(`${inmueble}/reglas-reparto`, {
          servicio: 'AGUA',
          metodo: 'PARTES_IGUALES',
          participantes: [{ unidad_id: unidad.split('/').at(-1) }, {}],
        })
        .expect(200);
      const factura = idDe(
        await e
          .subir(`${inmueble}/facturas-servicio`)
          .field('servicio', 'AGUA')
          .field('mes', mes)
          .field('valor_centavos', '9000000')
          .attach('foto', archivoDePrueba('pdf', 'agua'), {
            filename: 'agua.pdf',
            contentType: 'application/pdf',
          })
          .expect(201),
      );
      return { factura, reparto: await mandar(factura) };
    };
    const huellaDe = async (factura: string, ajuste: object = {}) =>
      cuerpo<{ huella: string }>(
        await e
          .post(`/facturas-servicio/${factura}/reparto/vista-previa`, ajuste)
          .expect(200),
      ).huella;
    const mandar = async (factura: string, ajuste: object = {}) =>
      cuerpo<RepartoDto>(
        await e
          .post(`/facturas-servicio/${factura}/reparto`, {
            ...ajuste,
            huella: await huellaDe(factura, ajuste),
          })
          .expect(200),
      );

    it('dice cuánto llegó y cuánto falta, qué archivo es y a qué recibo lleva cada aviso', async () => {
      const { factura, reparto } = await repartir();
      expect(reparto).toMatchObject({
        total_recibido_centavos: 0,
        total_por_recibir_centavos: 4_500_000,
        factura: {
          foto_tipo: 'PDF',
          comprobante_tipo: null,
          pago_confirmado: false,
          inmueble_id: inmueble.split('/').at(-1),
        },
      });
      const [mia] = cuerpo<{ id: string }[]>(
        await e
          .get(`/inquilino/contratos/${k.id}/partes`, k.inquilino)
          .expect(200),
      );
      expect(mia).not.toHaveProperty('total_recibido_centavos');
      const recibida = await e
        .post(`/partes-factura/${mia.id}/recibida`, {})
        .expect(200);
      expect(recibida.body).toMatchObject({
        total_recibido_centavos: 4_500_000,
        total_por_recibir_centavos: 0,
      });
      const { items } = cuerpo<{
        items: { tipo: string; factura_id: string | null }[];
      }>(await e.get('/inquilino/alertas', k.inquilino).expect(200));
      const deParte = items.filter((a) => a.tipo.startsWith('PARTE_'));
      expect(deParte).toHaveLength(2);
      expect(deParte.every((a) => a.factura_id === factura)).toBe(true);
    });

    it('con un paz y salvo completo posterior no se rehace; anulado entre los dos, sí', async () => {
      const { factura, reparto } = await repartir();
      const parte = reparto.partes.find((p) => p.contrato_id === k.id)!;
      await e.post(`/partes-factura/${parte.id}/recibida`, {}).expect(200);
      const emitido = await e
        .post(`/contratos/${k.id}/paz-y-salvo`, {
          alcance: 'COMPLETO',
          estado_del_lugar: 'Todo bien.',
          llaves_devueltas: true,
          juegos_de_llaves: 3,
        })
        .expect(201);
      expect(emitido.body).toMatchObject({
        grupos: { dice_arrendador: { juegos_de_llaves: 3 } },
      });
      const cambio = { valor_centavos: 12_000_000 };
      const rehacer = async () =>
        e.post(`/facturas-servicio/${factura}/reparto`, {
          ...cambio,
          huella: await huellaDe(factura, cambio),
        });
      const r = await rehacer();
      expect([r.status, codigoDe(r)]).toEqual([
        409,
        'FACTURA_CUBIERTA_POR_PAZ_Y_SALVO',
      ]);
      expect(
        await prisma.repartoFactura.count({ where: { factura_id: factura } }),
      ).toBe(1);

      const ps = `contratos/${k.id}/paz-y-salvo/${idDe(emitido)}`;
      await e
        .post(`/${ps}/pedir-anulacion`, { motivo: 'CUENTA_EQUIVOCADA' })
        .expect(200);
      await e
        .post(
          `/inquilino/${ps}/responder-anulacion`,
          { respuesta: 'ACEPTO' },
          k.inquilino,
        )
        .expect(200);
      expect((await rehacer()).status).toBe(200);
    });
  });

  it('el estado de cuenta dice en qué mes hay un desacuerdo, a los dos, sin cambiar la cuenta', async () => {
    const pago = await anotar();
    const leer = async () =>
      Promise.all(
        [
          e.get(`/contratos/${k.id}/estado-cuenta`),
          e.get(`/inquilino/contratos/${k.id}/estado-cuenta`, k.inquilino),
        ].map(async (peticion) => {
          const { periodos } = cuerpo<{
            periodos: {
              desacuerdo_abierto: boolean;
              montoAprobadoCentavos: number;
            }[];
          }>(await peticion.expect(200));
          return periodos.map((p) => [
            p.montoAprobadoCentavos,
            p.desacuerdo_abierto,
          ]);
        }),
      );
    const antes = await leer();
    expect(antes[0].some(([, abierto]) => abierto)).toBe(false);
    await e
      .post(
        `/inquilino/pagos/${pago}/respuesta`,
        { respuesta: 'NO_FUE_ASI', texto: 'Fueron menos.' },
        k.inquilino,
      )
      .expect(200);
    const despues = await leer();
    expect(despues[0][0]).toEqual([1_000_000, true]);
    expect(despues[1]).toEqual(despues[0]);
    expect(despues[0].slice(1)).toEqual(antes[0].slice(1));
  });

  it('por decidir trae la foto y cómo se pagó cada mes', async () => {
    const viejo = await e
      .existente({
        fecha_inicio: enDias(-330),
        fecha_fin: enDias(60),
        cuentas_desde: primerDiaDelMes(-3),
        dia_pago: 1,
      })
      .expect(201);
    const pagar = (periodo: string, fecha: string, monto = 1_000_000) =>
      e
        .post(`/contratos/${idDe(viejo)}/pagos`, {
          monto_centavos: monto,
          fecha,
          periodo,
          medio: 'EFECTIVO',
          confirmar_duplicado: true,
        })
        .expect(201);
    await pagar(primerDiaDelMes(-3), primerDiaDelMes(-3));
    await pagar(primerDiaDelMes(-2), enDias(0));
    await pagar(primerDiaDelMes(-1), enDias(0), 400_000);
    const lista = cuerpo<ContratoPorDecidirDto[]>(
      await e.get('/contratos/por-decidir').expect(200),
    );
    const suyo = lista.find((c) => c.contrato_id === idDe(viejo))!;
    expect(suyo.foto_url).toBeNull();
    expect(suyo.ultimos_12_meses.slice(0, 3)).toEqual([
      { mes: primerDiaDelMes(-3).slice(0, 7), como: 'A_TIEMPO' },
      { mes: primerDiaDelMes(-2).slice(0, 7), como: 'TARDE' },
      { mes: primerDiaDelMes(-1).slice(0, 7), como: 'EN_PARTE' },
    ]);
    expect(suyo.ultimos_12_meses).toHaveLength(4);
  });

  it('el contrato del inquilino dice desde cuándo se llevan las cuentas', async () => {
    const { id, inquilino } = await e.existenteVinculado();
    const r = await e.get(`/inquilino/contratos/${id}`, inquilino).expect(200);
    expect(cuerpo<{ cuentas_desde: string }>(r).cuentas_desde).toContain(
      primerDiaDelMes(),
    );
  });

  it('la historia del lugar junta sus arriendos y su ficha, por partes y solo para su dueño', async () => {
    await anotar();
    await e.patch(`${unidad}/ficha`, { habitaciones: 3 });
    await e
      .subir(`${unidad}/fotos`)
      .field('espacio', 'Sala')
      .attach('foto', archivoDePrueba('png', 'sala'), {
        filename: 'sala.png',
        contentType: 'image/png',
      })
      .expect(201);
    const leer = async (consulta = '') =>
      cuerpo<PaginaHistoriaUnidadDto>(
        await e.get(`${unidad}/historia${consulta}`).expect(200),
      );
    const { items } = await leer();
    expect(items.map((i) => i.tipo)).toContain('FOTO_FICHA_AGREGADA');
    const deFicha = items.filter((i) => i.contrato_id === null);
    expect(deFicha.every((i) => i.tipo.includes('FICHA'))).toBe(true);
    expect(items.some((i) => i.contrato_id === k.id)).toBe(true);

    const deAUno: string[] = [];
    let cursor: string | null = null;
    do {
      const pagina: PaginaHistoriaUnidadDto = await leer(
        `?limite=1${cursor ? `&cursor=${cursor}` : ''}`,
      );
      deAUno.push(...pagina.items.map((i) => i.id));
      cursor = pagina.siguiente_cursor;
    } while (cursor);
    expect(deAUno).toEqual(items.map((i) => i.id));
    expect(
      (await leer('?grupo=PAGOS')).items.map((i) => i.grupo),
    ).not.toContain('CONTRATO');

    const otro = await Escenario.crear(entorno.app);
    await otro.get(`${unidad}/historia`).expect(404);
    await e.get(`${unidad}/historia`, k.inquilino).expect(401);
  });

  it('confirma varios pagos de una vez y dice cómo quedó cada uno', async () => {
    const aMedias = { monto_centavos: 300_000 };
    const pagos = [await anotar(aMedias), await anotar(aMedias)];
    const ajeno = await e.vinculado();
    const deOtro = idDe(
      await e
        .post(`/contratos/${ajeno.id}/pagos`, {
          monto_centavos: 1_000_000,
          fecha: enDias(0),
          medio: 'EFECTIVO',
        })
        .expect(201),
    );
    const suyo = idDe(await e.reportar(k).expect(201));
    const ruta = `/inquilino/contratos/${k.id}/pagos/responder-varios`;
    const pago_ids = [pagos[0], suyo, deOtro, pagos[1]];
    await e
      .post(ruta, { pago_ids, respuesta: 'NO_FUE_ASI' }, k.inquilino)
      .expect(400);
    await e.post(ruta, { pago_ids, respuesta: 'CONFIRMO' }).expect(401);
    const r = await e
      .post(ruta, { pago_ids, respuesta: 'CONFIRMO' }, k.inquilino)
      .expect(200);
    expect(cuerpo<PagoRespondidoDto[]>(r)).toEqual([
      { pago_id: pagos[0], confirmado: true, codigo: null },
      { pago_id: suyo, confirmado: false, codigo: 'PAGO_NO_ADMITE_RESPUESTA' },
      { pago_id: deOtro, confirmado: false, codigo: 'NO_ENCONTRADO' },
      { pago_id: pagos[1], confirmado: true, codigo: null },
    ]);
    const { respuesta_inquilino } = await prisma.pago.findUniqueOrThrow({
      where: { id: deOtro },
    });
    expect(respuesta_inquilino).toBeNull();
    const otra = await e
      .post(ruta, { pago_ids: pagos, respuesta: 'CONFIRMO' }, k.inquilino)
      .expect(200);
    expect(cuerpo<PagoRespondidoDto[]>(otra).map((p) => p.codigo)).toEqual([
      'PAGO_YA_RESPONDIDO',
      'PAGO_YA_RESPONDIDO',
    ]);
  });
});
