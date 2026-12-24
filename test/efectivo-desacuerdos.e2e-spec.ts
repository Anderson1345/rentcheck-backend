import { INestApplication } from '@nestjs/common';
import { App } from 'supertest/types';
import { AlmacenamientoService } from '../src/almacenamiento/almacenamiento.service';
import { hoyEnBogota } from '../src/common/hoy-bogota.util';
import { recalcularEstadoPagoContrato } from '../src/common/recalcular-estado-pago';
import { PagoRespuestaDto } from '../src/pago/dto/pago-respuesta.dto';
import { PrismaService } from '../src/prisma/prisma.service';
import { ReciboService } from '../src/recibo/recibo.service';
import { BucketEnMemoria, levantarApp } from './helpers/app-de-prueba';
import { archivoDePrueba } from './helpers/archivos.helper';
import { Escenario, idDe, Vinculado } from './helpers/escenario';
import { enDias } from './helpers/fechas.helper';
import { textoDelPdf } from './helpers/texto-pdf.helper';

interface CuerpoError {
  codigo: string;
  detalles?: Record<string, unknown>;
}

const comoPago = (r: { body: unknown }) => r.body as PagoRespuestaDto;
const error = (r: { body: unknown }) => r.body as CuerpoError;

describe('Efectivo, pagos anotados, desacuerdos y anular (e2e, BK1 F2)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let bucket: BucketEnMemoria;
  let cerrar: () => Promise<void>;
  let e: Escenario;
  let otro: Escenario;

  beforeAll(async () => {
    ({ app, prisma, bucket, cerrar } = await levantarApp());
    e = await Escenario.crear(app);
    otro = await Escenario.crear(app, 'Otra Persona');
  });

  afterAll(() => cerrar());

  const anotar = (
    contratoId: string,
    cuerpo: Record<string, unknown> = {},
    clave?: string,
  ) => {
    const peticion = e.post(`/contratos/${contratoId}/pagos`, {
      monto_centavos: 1_000_000,
      fecha: enDias(0),
      medio: 'EFECTIVO',
      ...cuerpo,
    });
    return clave ? peticion.set('Idempotency-Key', clave) : peticion;
  };
  const estadoPago = async (id: string) =>
    (await prisma.contrato.findUniqueOrThrow({ where: { id } })).estado_pago;
  const panel = async () =>
    (await e.get('/arrendadores/panel').expect(200)).body as {
      ingresos_mes_centavos: number;
      anio: { total_actual_centavos: number };
      recaudo: { aprobado_centavos: number; en_revision_centavos: number };
      mora: { total_centavos: number };
    };
  const pagoDelArrendador = async (id: string) =>
    comoPago(await e.get(`/pagos/${id}`).expect(200));
  const desacuerdosAbiertos = (pagoId: string) =>
    prisma.desacuerdo.count({ where: { pago_id: pagoId, resuelto_en: null } });

  /** Efectivo reportado por el inquilino que el arrendador dice no haber recibido. */
  async function efectivoNoRecibido() {
    const v = await e.vinculado();
    const pagoId = idDe(
      await e.reportar(v, { medio: 'EFECTIVO', foto: false }).expect(201),
    );
    const respuesta = await e
      .patch(`/pagos/${pagoId}/rechazar`, {
        motivo: 'EFECTIVO_NO_RECIBIDO',
        mensaje: 'Ese día no estuve en la casa',
      })
      .expect(200);
    return { ...v, pagoId, pago: comoPago(respuesta) };
  }

  /** Pago anotado por el arrendador al que el inquilino responde que no fue así. */
  async function anotadoQueNoFueAsi() {
    const v = await e.vinculado();
    const pagoId = idDe(await anotar(v.id).expect(201));
    const respuesta = await e
      .post(
        `/inquilino/pagos/${pagoId}/respuesta`,
        { respuesta: 'NO_FUE_ASI', texto: 'Yo entregué más' },
        v.inquilino,
      )
      .expect(200);
    return { ...v, pagoId, pago: comoPago(respuesta) };
  }

  /** Pago aprobado que el arrendador anuló y el inquilino no acepta. */
  async function anuladoEnDesacuerdo() {
    const v = await e.vinculado();
    const pagoId = idDe(await e.reportar(v).expect(201));
    await e.patch(`/pagos/${pagoId}/aprobar`).expect(200);
    await e
      .post(`/pagos/${pagoId}/anular`, { motivo: 'PAGO_REPETIDO' })
      .expect(200);
    const respuesta = await e
      .post(
        `/inquilino/pagos/${pagoId}/desacuerdo`,
        { texto: 'Sí lo pagué' },
        v.inquilino,
      )
      .expect(201);
    return { ...v, pagoId, pago: comoPago(respuesta) };
  }

  const resolver = (pagoId: string, resolucion: string, inquilino?: string) =>
    e.post(
      `${inquilino ? '/inquilino' : ''}/pagos/${pagoId}/desacuerdo/resolver`,
      { resolucion },
      inquilino,
    );

  describe('el inquilino reporta efectivo', () => {
    it('sin foto queda por confirmar y no cambia la cuenta, lo recibido ni el estado del contrato', async () => {
      const v = await e.vinculado({
        fecha_inicio: enDias(-70),
        fecha_fin: enDias(300),
      });
      // Lo que hace la tarea diaria: el estado guardado parte de la cuenta de hoy.
      await recalcularEstadoPagoContrato(prisma, v.id);
      expect(await estadoPago(v.id)).toBe('EN_MORA');
      const ruta = `/contratos/${v.id}/estado-cuenta`;
      const antes = await e.get(ruta).expect(200);
      const panelAntes = await panel();
      const creado = await e
        .reportar(v, {
          medio: 'EFECTIVO',
          foto: false,
          entregado_por: 'Mi hermana',
          recibido_por: 'El hijo de Rosalba',
        })
        .expect(201);
      expect(creado.body).toMatchObject({
        estado: 'PENDIENTE',
        situacion: 'POR_CONFIRMAR',
        medio: 'EFECTIVO',
        quien_anoto: 'INQUILINO',
        entregado_por: 'Mi hermana',
        recibido_por: 'El hijo de Rosalba',
        respuesta_inquilino: null,
        desacuerdo: null,
        comprobante_url: null,
      });
      expect(creado.body).not.toHaveProperty('registrado_por');
      expect((await e.get(ruta)).body).toEqual(antes.body);
      expect(await estadoPago(v.id)).toBe('EN_MORA');
      const despues = await panel();
      expect(despues.ingresos_mes_centavos).toBe(
        panelAntes.ingresos_mes_centavos,
      );
      expect(despues.recaudo).toEqual(panelAntes.recaudo);
      expect(despues.mora).toEqual(panelAntes.mora);
    });

    it('la foto solo es opcional en efectivo; sin medio todo sigue igual', async () => {
      const v = await e.vinculado();
      await e.reportar(v, { foto: false }).expect(400);
      await e.reportar(v, { foto: false, medio: 'TRANSFERENCIA' }).expect(400);
      await e.reportar(v, { foto: false, medio: 'CHEQUE' }).expect(400);
      const creado = await e.reportar(v).expect(201);
      expect(creado.body).toMatchObject({
        medio: null,
        estado: 'PENDIENTE',
        periodo_cuenta: { estado: 'EN_REVISION' },
      });
    });

    it('confirmarlo lo pasa a pagado, con recibo que dice el medio y quién entregó y recibió', async () => {
      const v = await e.vinculado();
      const pagoId = idDe(
        await e.reportar(v, {
          medio: 'EFECTIVO',
          foto: false,
          entregado_por: 'Mi hermana',
          recibido_por: 'Don Hernán',
        }),
      );
      const aprobado = await e.patch(`/pagos/${pagoId}/aprobar`).expect(200);
      expect(aprobado.body).toMatchObject({
        situacion: 'CONFIRMADO',
        periodo_cuenta: { estado: 'PAGADO' },
      });
      const { ruta } = await prisma.documentoEmitido.findUniqueOrThrow({
        where: { pago_id: pagoId },
      });
      const texto = textoDelPdf(bucket.archivos.get(ruta) as Buffer);
      expect(texto).toContain('Efectivo');
      expect(texto).toContain('Mi hermana');
      expect(texto).toContain('Don Hernán');
      expect(texto).toContain('Lo anotó');
    });

    it('EFECTIVO_NO_RECIBIDO solo aplica a un efectivo', async () => {
      const v = await e.vinculado();
      const pagoId = idDe(await e.reportar(v).expect(201));
      const r = await e
        .patch(`/pagos/${pagoId}/rechazar`, { motivo: 'EFECTIVO_NO_RECIBIDO' })
        .expect(400);
      expect(error(r).codigo).toBe('MOTIVO_NO_CORRESPONDE');
      expect((await pagoDelArrendador(pagoId)).estado).toBe('PENDIENTE');
    });
  });

  describe('el arrendador anota', () => {
    it('queda aprobado, con recibo, aviso y cuenta al día; sirve sin inquilino vinculado', async () => {
      const v = await e.vinculado();
      const creado = await anotar(v.id, {
        medio: 'CONSIGNACION',
        entregado_por: 'Fermin',
      }).expect(201);
      expect(creado.body).toMatchObject({
        estado: 'APROBADO',
        situacion: 'CONFIRMADO',
        medio: 'CONSIGNACION',
        quien_anoto: 'ARRENDADOR',
        periodo_cuenta: { estado: 'PAGADO' },
      });
      const id = idDe(creado);
      expect(
        await prisma.documentoEmitido.count({ where: { pago_id: id } }),
      ).toBe(1);
      expect(
        await prisma.alerta.count({
          where: { pago_id: id, tipo: 'PAGO_ANOTADO' },
        }),
      ).toBe(1);

      const suelto = await e.contrato();
      const sin = await anotar(suelto.id).expect(201);
      expect(sin.body).toMatchObject({ estado: 'APROBADO' });
      expect(await prisma.alerta.count({ where: { pago_id: idDe(sin) } })).toBe(
        0,
      );
    });

    it('avisa si hay un reporte por revisar o un posible repetido; ajeno 404; fecha futura 400', async () => {
      const v = await e.vinculado();
      const reporte = idDe(await e.reportar(v).expect(201));
      const porRevisar = await anotar(v.id).expect(409);
      expect(error(porRevisar)).toMatchObject({
        codigo: 'PAGO_POR_REVISAR',
        detalles: { pago_id: reporte },
      });
      await e.patch(`/pagos/${reporte}/rechazar`).expect(200);

      const abono = { monto_centavos: 300_000 };
      const primero = idDe(await anotar(v.id, abono).expect(201));
      const repetido = await anotar(v.id, abono).expect(409);
      expect(error(repetido)).toMatchObject({
        codigo: 'POSIBLE_PAGO_DUPLICADO',
        detalles: { pago_id: primero },
      });
      await anotar(v.id, { ...abono, confirmar_duplicado: true }).expect(201);

      await anotar(v.id, { fecha: enDias(1) }).expect(400);
      await anotar(v.id, { medio: undefined }).expect(400);
      await otro
        .post(`/contratos/${v.id}/pagos`, {
          monto_centavos: 1,
          fecha: enDias(0),
          medio: 'OTRO',
        })
        .expect(404);
      await e.post(`/contratos/${v.id}/pagos`, {}, v.inquilino).expect(401);
      const programado = await e.contrato({
        fecha_inicio: enDias(5),
        fecha_fin: enDias(370),
      });
      expect(error(await anotar(programado.id).expect(409)).codigo).toBe(
        'CONTRATO_NO_ACTIVO',
      );
    });

    it('la misma clave devuelve el mismo pago; otro contenido, 422; dos toques sin clave dejan uno', async () => {
      const v = await e.vinculado();
      const uno = await anotar(v.id, {}, 'clave-anotar-1').expect(201);
      const dos = await anotar(v.id, {}, 'clave-anotar-1').expect(201);
      expect(idDe(dos)).toBe(idDe(uno));
      expect(dos.headers['idempotent-replayed']).toBe('true');
      await anotar(v.id, { medio: 'OTRO' }, 'clave-anotar-1').expect(422);

      const w = await e.vinculado({
        fecha_inicio: enDias(-70),
        fecha_fin: enDias(300),
      });
      const [a, b] = await Promise.all([anotar(w.id), anotar(w.id)]);
      expect([a.status, b.status].sort()).toEqual([201, 409]);
      expect(await prisma.pago.count({ where: { contrato_id: w.id } })).toBe(1);
    });
  });

  describe('responder', () => {
    it('«está bien» queda guardado una sola vez y no cambia la cuenta', async () => {
      const v = await e.vinculado();
      const pagoId = idDe(await anotar(v.id).expect(201));
      const ruta = `/inquilino/pagos/${pagoId}/respuesta`;
      const [a, b] = await Promise.all([
        e.post(ruta, { respuesta: 'CONFIRMO' }, v.inquilino),
        e.post(ruta, { respuesta: 'CONFIRMO' }, v.inquilino),
      ]);
      expect([a.status, b.status].sort()).toEqual([200, 409]);
      expect(await pagoDelArrendador(pagoId)).toMatchObject({
        situacion: 'CONFIRMADO',
        respuesta_inquilino: 'CONFIRMO',
        respondido_medio: 'APP',
        desacuerdo: null,
      });
      const ajeno = await e.vinculado();
      const deOtro = await e
        .post(ruta, { respuesta: 'CONFIRMO' }, ajeno.inquilino)
        .expect(404);
      const inventado = await e
        .post(
          '/inquilino/pagos/7d2f4e0a-1111-4222-8333-444455556666/respuesta',
          { respuesta: 'CONFIRMO' },
          ajeno.inquilino,
        )
        .expect(404);
      expect(deOtro.body).toEqual(inventado.body);
    });

    it('no se responde un pago que reportó el propio inquilino', async () => {
      const v = await e.vinculado();
      const pagoId = idDe(await e.reportar(v).expect(201));
      const r = await e
        .post(
          `/inquilino/pagos/${pagoId}/respuesta`,
          { respuesta: 'CONFIRMO' },
          v.inquilino,
        )
        .expect(409);
      expect(error(r).codigo).toBe('PAGO_NO_ADMITE_RESPUESTA');
    });

    it('«no fue así» abre un desacuerdo y el pago sigue aprobado', async () => {
      const { pago, id, pagoId } = await anotadoQueNoFueAsi();
      expect(pago).toMatchObject({
        estado: 'APROBADO',
        situacion: 'EN_DESACUERDO',
        respuesta_inquilino: 'NO_FUE_ASI',
        periodo_cuenta: { estado: 'PAGADO' },
        desacuerdo: {
          tipo: 'NO_LO_ENTREGUE',
          abierto_por: 'INQUILINO',
          resuelto_en: null,
          versiones: [{ autor: 'INQUILINO', texto: 'Yo entregué más' }],
        },
      });
      expect(await estadoPago(id)).toBe('AL_DIA');
      expect(
        await prisma.alerta.count({
          where: { pago_id: pagoId, tipo: 'DESACUERDO_ABIERTO' },
        }),
      ).toBe(1);
    });
  });

  describe('la tabla: solo cede quien puede', () => {
    it('no lo recibí → «sí lo recibí» del arrendador: aprobado y con recibo', async () => {
      const { pago, pagoId, inquilino, id } = await efectivoNoRecibido();
      expect(pago).toMatchObject({
        estado: 'RECHAZADO',
        situacion: 'EN_DESACUERDO',
        desacuerdo: {
          tipo: 'NO_LO_RECIBI',
          abierto_por: 'ARRENDADOR',
          versiones: [
            { autor: 'INQUILINO', texto: null },
            { autor: 'ARRENDADOR', texto: 'Ese día no estuve en la casa' },
          ],
        },
      });
      expect(await estadoPago(id)).not.toBe('AL_DIA');
      // El inquilino no puede decir que el arrendador lo recibió, ni al revés.
      await resolver(pagoId, 'SI_LO_RECIBI', inquilino).expect(400);
      await resolver(pagoId, 'ME_EQUIVOQUE').expect(400);
      const [a, b] = await Promise.all([
        resolver(pagoId, 'SI_LO_RECIBI'),
        resolver(pagoId, 'SI_LO_RECIBI'),
      ]);
      expect([a.status, b.status].sort()).toEqual([200, 409]);
      expect(await pagoDelArrendador(pagoId)).toMatchObject({
        estado: 'APROBADO',
        situacion: 'CONFIRMADO',
        motivo_rechazo: null,
        periodo_cuenta: { estado: 'PAGADO' },
        desacuerdo: { resolucion: 'SI_LO_RECIBI', resuelto_por: 'ARRENDADOR' },
      });
      expect(
        await prisma.documentoEmitido.count({ where: { pago_id: pagoId } }),
      ).toBe(1);
    });

    it('no lo recibí → «me equivoqué» del inquilino: se cierra y el mes sigue sin pagar', async () => {
      const { pagoId, inquilino } = await efectivoNoRecibido();
      const r = await resolver(pagoId, 'ME_EQUIVOQUE', inquilino).expect(200);
      expect(r.body).toMatchObject({
        estado: 'RECHAZADO',
        situacion: 'NO_APROBADO',
        desacuerdo: { resolucion: 'ME_EQUIVOQUE', resuelto_por: 'INQUILINO' },
      });
      expect(comoPago(r).periodo_cuenta?.estado).not.toBe('PAGADO');
      const tarde = await resolver(pagoId, 'SI_LO_RECIBI').expect(409);
      expect(error(tarde).codigo).toBe('SIN_DESACUERDO_ABIERTO');
    });

    it('no fue así → «sí fue así» del inquilino: queda confirmado', async () => {
      const { pagoId, inquilino } = await anotadoQueNoFueAsi();
      const mal = await resolver(pagoId, 'SI_LO_RECIBI').expect(409);
      expect(error(mal).codigo).toBe('RESOLUCION_NO_CORRESPONDE');
      const r = await resolver(pagoId, 'SI_FUE_ASI', inquilino).expect(200);
      expect(r.body).toMatchObject({
        estado: 'APROBADO',
        situacion: 'CONFIRMADO',
        respuesta_inquilino: 'CONFIRMO',
        desacuerdo: { resolucion: 'SI_FUE_ASI' },
      });
    });

    it('no fue así → el arrendador anula: se cierra', async () => {
      const { pagoId } = await anotadoQueNoFueAsi();
      const r = await e
        .post(`/pagos/${pagoId}/anular`, { motivo: 'VALOR_EQUIVOCADO' })
        .expect(200);
      expect(r.body).toMatchObject({
        estado: 'ANULADO',
        situacion: 'ANULADO',
        motivo_anulacion: 'VALOR_EQUIVOCADO',
        desacuerdo: { resolucion: 'PAGO_ANULADO', resuelto_por: 'ARRENDADOR' },
      });
    });

    it('anulado sin acuerdo → «está bien» del inquilino: se cierra y sigue anulado', async () => {
      const { pago, pagoId, inquilino } = await anuladoEnDesacuerdo();
      expect(pago).toMatchObject({
        estado: 'ANULADO',
        situacion: 'EN_DESACUERDO',
        desacuerdo: { tipo: 'NO_DEBIO_ANULARSE', abierto_por: 'INQUILINO' },
      });
      await resolver(pagoId, 'SI_LO_RECIBI').expect(409);
      const r = await resolver(pagoId, 'ESTA_BIEN', inquilino).expect(200);
      expect(r.body).toMatchObject({
        estado: 'ANULADO',
        situacion: 'ANULADO',
        desacuerdo: { resolucion: 'ESTA_BIEN' },
      });
    });

    it('dos desacuerdos a la vez sobre el mismo pago: queda uno', async () => {
      const v = await e.vinculado();
      const pagoId = idDe(await anotar(v.id).expect(201));
      await e
        .post(`/pagos/${pagoId}/anular`, { motivo: 'MES_EQUIVOCADO' })
        .expect(200);
      const abrir = () =>
        e.post(`/inquilino/pagos/${pagoId}/desacuerdo`, {}, v.inquilino);
      const [a, b] = await Promise.all([abrir(), abrir()]);
      expect([a.status, b.status].sort()).toEqual([201, 409]);
      expect(await desacuerdosAbiertos(pagoId)).toBe(1);
      // La base también lo impide.
      await expect(
        prisma.desacuerdo.create({
          data: {
            contrato_id: v.id,
            pago_id: pagoId,
            tipo: 'NO_DEBIO_ANULARSE',
            abierto_por: 'INQUILINO',
          },
        }),
      ).rejects.toMatchObject({ code: 'P2002' });
    });
  });

  it('las dos partes agregan versiones con texto o foto; nada más', async () => {
    const { pagoId, inquilino } = await anotadoQueNoFueAsi();
    const rutaA = `/pagos/${pagoId}/desacuerdo/versiones`;
    const rutaI = `/inquilino${rutaA}`;
    await e.subir(rutaA).field('texto', 'Tengo la libreta').expect(201);
    const conFoto = await e
      .subir(rutaI, inquilino)
      .attach('foto', archivoDePrueba('jpeg', 'libreta'), {
        filename: 'foto.jpg',
        contentType: 'image/jpeg',
      })
      .expect(201);
    const versiones = comoPago(conFoto).desacuerdo?.versiones ?? [];
    expect(versiones.map((v) => [v.autor, v.texto])).toEqual([
      ['INQUILINO', 'Yo entregué más'],
      ['ARRENDADOR', 'Tengo la libreta'],
      ['INQUILINO', null],
    ]);
    expect(versiones[2].foto_url).toMatch(/^https:/);
    expect(JSON.stringify(conFoto.body)).not.toContain('foto_ruta');

    expect(
      error(await e.subir(rutaA).field('texto', '  ').expect(400)).codigo,
    ).toBe('VERSION_VACIA');
    await e.subir(rutaA).field('texto', 'a'.repeat(501)).expect(400);
    await e
      .subir(rutaA)
      .attach('foto', archivoDePrueba('pdf'), {
        filename: 'a.pdf',
        contentType: 'application/pdf',
      })
      .expect(415);
    await otro.subir(rutaA).field('texto', 'Hola').expect(404);
    const archivos = bucket.archivos.size;
    await resolver(pagoId, 'SI_FUE_ASI', inquilino).expect(200);
    await e
      .subir(rutaA)
      .attach('foto', archivoDePrueba('png'), {
        filename: 'a.png',
        contentType: 'image/png',
      })
      .expect(409);
    expect(bucket.archivos.size).toBe(archivos);
  });

  describe('anular', () => {
    async function aprobado(): Promise<Vinculado & { pagoId: string }> {
      const v = await e.vinculado();
      const pagoId = idDe(await e.reportar(v).expect(201));
      await e.patch(`/pagos/${pagoId}/aprobar`).expect(200);
      return { ...v, pagoId };
    }

    it('la suma de Panel cuadra al peso antes y después, y el recibo queda anulado', async () => {
      const antes = await panel();
      const v = await aprobado();
      const con = await panel();
      expect(con.ingresos_mes_centavos).toBe(
        antes.ingresos_mes_centavos + 1_000_000,
      );
      const documento = await prisma.documentoEmitido.findUniqueOrThrow({
        where: { pago_id: v.pagoId },
      });
      await e
        .post(`/pagos/${v.pagoId}/anular`, {
          motivo: 'OTRO',
          mensaje: 'Era de otro apartamento',
        })
        .expect(200);
      const despues = await panel();
      expect(despues.ingresos_mes_centavos).toBe(antes.ingresos_mes_centavos);
      expect(despues.anio.total_actual_centavos).toBe(
        antes.anio.total_actual_centavos,
      );
      expect(despues.recaudo.aprobado_centavos).toBe(
        antes.recaudo.aprobado_centavos,
      );
      expect(await estadoPago(v.id)).not.toBe('AL_DIA');

      const igual = await prisma.documentoEmitido.findUniqueOrThrow({
        where: { pago_id: v.pagoId },
      });
      expect(igual).toEqual({
        ...documento,
        anulado_en: expect.any(Date) as Date,
      });
      expect(bucket.archivos.has(documento.ruta)).toBe(true);
      const pagina = await e.get(
        `/verificar/recibo/${documento.codigo_verificacion}`,
      );
      expect(pagina.text).toContain('Recibo anulado');
      expect(pagina.text).toContain(
        'No prueba que la plata haya cambiado de manos.',
      );
      // No sale en la lista de recibos, y el inquilino recibió el aviso.
      const recibos = await e.get(`/contratos/${v.id}/recibos`).expect(200);
      expect(recibos.body).toEqual([]);
      expect(
        await prisma.alerta.count({
          where: { pago_id: v.pagoId, tipo: 'PAGO_ANULADO' },
        }),
      ).toBe(1);
      // El mes se puede volver a pagar.
      await e.reportar(v).expect(201);
    });

    it('aprobar contra anular, y dos anulaciones a la vez: gana una sola', async () => {
      const v = await e.vinculado();
      const pagoId = idDe(await e.reportar(v).expect(201));
      const anular = (id: string) =>
        e.post(`/pagos/${id}/anular`, { motivo: 'PAGO_REPETIDO' });
      expect(error(await anular(pagoId).expect(409)).codigo).toBe(
        'PAGO_NO_APROBADO',
      );
      await Promise.all([e.patch(`/pagos/${pagoId}/aprobar`), anular(pagoId)]);
      const { estado } = await pagoDelArrendador(pagoId);
      expect(['APROBADO', 'ANULADO']).toContain(estado);

      const { pagoId: segundo } = await aprobado();
      const [a, b] = await Promise.all([anular(segundo), anular(segundo)]);
      expect([a.status, b.status].sort()).toEqual([200, 409]);
      expect(
        await prisma.hecho.count({
          where: { pago_id: segundo, tipo: 'PAGO_ANULADO' },
        }),
      ).toBe(1);
      await e.patch(`/pagos/${segundo}/aprobar`).expect(409);
    });

    it('si se anula mientras se emite el recibo, no queda un recibo vigente', async () => {
      const v = await e.vinculado();
      const pagoId = idDe(await e.reportar(v).expect(201));
      const recibos = app.get(ReciboService);
      const espera = jest
        .spyOn(recibos, 'generarSinPropagarErrores')
        .mockResolvedValue();
      await e.patch(`/pagos/${pagoId}/aprobar`).expect(200);
      espera.mockRestore();
      // La subida del PDF tarda; en ese momento el pago se anula.
      const almacen = app.get(AlmacenamientoService);
      const subida = jest
        .spyOn(almacen, 'subirArchivo')
        .mockImplementationOnce(async (buffer: Buffer, ruta: string) => {
          await e
            .post(`/pagos/${pagoId}/anular`, { motivo: 'PAGO_REPETIDO' })
            .expect(200);
          bucket.archivos.set(ruta, buffer);
          return ruta;
        });
      const archivos = bucket.archivos.size;
      await e.get(`/pagos/${pagoId}/recibo`).expect(409);
      subida.mockRestore();
      expect(
        await prisma.documentoEmitido.count({ where: { pago_id: pagoId } }),
      ).toBe(0);
      expect(bucket.archivos.size).toBe(archivos);
    });

    it('un paz y salvo posterior al pago lo protege; motivo y mensaje se validan', async () => {
      const hoy = hoyEnBogota().getUTCDate();
      const v = await e.vinculado({
        fecha_inicio: enDias(0),
        fecha_fin: enDias(364),
        dia_pago: hoy,
      });
      const pagoId = idDe(await anotar(v.id).expect(201));
      const ruta = `/pagos/${pagoId}/anular`;
      expect(
        error(await e.post(ruta, { motivo: 'OTRO' }).expect(400)).codigo,
      ).toBe('MENSAJE_REQUERIDO');
      await e.post(ruta, {}).expect(400);
      await otro.post(ruta, { motivo: 'PAGO_REPETIDO' }).expect(404);
      await e.post(`/contratos/${v.id}/paz-y-salvo`).expect(201);
      const r = await e.post(ruta, { motivo: 'PAGO_REPETIDO' }).expect(409);
      expect(error(r).codigo).toBe('PAGO_CUBIERTO_POR_PAZ_Y_SALVO');
      expect((await pagoDelArrendador(pagoId)).estado).toBe('APROBADO');
    });
  });

  it('el paz y salvo no procede con un desacuerdo abierto ni con un efectivo por confirmar', async () => {
    const hoy = hoyEnBogota().getUTCDate();
    const fechas = {
      fecha_inicio: enDias(0),
      fecha_fin: enDias(364),
      dia_pago: hoy,
    };
    const motivo = async (contratoId: string) =>
      error(await e.post(`/contratos/${contratoId}/paz-y-salvo`).expect(409))
        .detalles;
    const v = await e.vinculado(fechas);
    const pagoId = idDe(await anotar(v.id).expect(201));
    await e
      .post(
        `/inquilino/pagos/${pagoId}/respuesta`,
        { respuesta: 'NO_FUE_ASI' },
        v.inquilino,
      )
      .expect(200);
    expect(await motivo(v.id)).toEqual({ motivo: 'DESACUERDO_ABIERTO' });

    const w = await e.vinculado(fechas);
    await e.reportar(w, { medio: 'EFECTIVO', foto: false }).expect(201);
    expect(await motivo(w.id)).toEqual({ motivo: 'PAGO_EN_REVISION' });
  });
});
