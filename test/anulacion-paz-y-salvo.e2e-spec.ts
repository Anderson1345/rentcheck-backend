import { PrismaService } from '../src/prisma/prisma.service';
import { AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { Escenario, idDe, Vinculado } from './helpers/escenario';
import { enDias } from './helpers/fechas.helper';

interface Documento {
  id: string;
  hash_sha256: string;
  url_verificacion: string;
  anulado: boolean;
  anulado_en: string | null;
  anulacion: { estado: string; motivo: string; mensaje: string | null } | null;
}

const codigoDe = (respuesta: { body: unknown }) =>
  (respuesta.body as { codigo: string }).codigo;

describe('Anular un paz y salvo entre los dos (BK2 G1)', () => {
  let entorno: AppDePrueba;
  let prisma: PrismaService;
  let e: Escenario;
  let k: Vinculado;
  let doc: Documento;

  beforeAll(async () => {
    entorno = await levantarApp();
    ({ prisma } = entorno);
  });
  afterAll(() => entorno.cerrar());

  const emitir = async (id: string, cuerpo: object = {}) =>
    (await e.post(`/contratos/${id}/paz-y-salvo`, cuerpo).expect(201))
      .body as Documento;
  const ruta = (accion: string, id = k.id) =>
    `/contratos/${id}/paz-y-salvo/${doc.id}/${accion}`;
  const pedir = (cuerpo: object = { motivo: 'DATO_EQUIVOCADO' }) =>
    e.post(ruta('pedir-anulacion'), cuerpo);
  const responder = (respuesta: string, token = k.inquilino) =>
    e.post(`/inquilino${ruta('responder-anulacion')}`, { respuesta }, token);
  const pagina = async () => {
    const { pathname } = new URL(doc.url_verificacion);
    return (await e.get(pathname).expect(200)).text;
  };
  const enBase = () =>
    prisma.documentoEmitido.findUniqueOrThrow({ where: { id: doc.id } });

  beforeEach(async () => {
    e = await Escenario.crear(entorno.app);
    k = await e.vinculado({ fecha_inicio: enDias(0), fecha_fin: enDias(365) });
    doc = await emitir(k.id);
  });

  it('pedirla no anula nada: el documento y su página siguen igual hasta que el inquilino acepta', async () => {
    const antes = await pagina();
    const pedida = (await pedir().expect(200)).body as Documento;
    expect(pedida).toMatchObject({
      anulado: false,
      anulado_en: null,
      anulacion: { estado: 'PEDIDA', motivo: 'DATO_EQUIVOCADO' },
    });
    expect(await pagina()).toBe(antes);
    expect((await enBase()).anulado_en).toBeNull();

    const visto = await e
      .get(`/inquilino/contratos/${k.id}/paz-y-salvo/${doc.id}`, k.inquilino)
      .expect(200);
    expect(visto.body).toMatchObject({ anulacion: { estado: 'PEDIDA' } });

    const huella = (await enBase()).hash_sha256;
    const aceptada = (await responder('ACEPTO').expect(200)).body as Documento;
    expect(aceptada).toMatchObject({
      anulado: true,
      anulacion: { estado: 'ACEPTADA' },
    });
    expect(aceptada.anulado_en).not.toBeNull();
    const fila = await enBase();
    expect(fila.anulado_en).not.toBeNull();
    expect(fila.hash_sha256).toBe(huella);
    expect(entorno.bucket.archivos.has(fila.ruta)).toBe(true);
    expect(await pagina()).toMatch(/anulado/i);
  });

  it('el arrendador no puede anularlo solo por ningún camino', async () => {
    await pedir().expect(200);
    // Su token no entra por la ruta del inquilino.
    expect((await responder('ACEPTO', e.token)).status).toBeGreaterThanOrEqual(
      401,
    );
    await e
      .post(ruta('responder-anulacion'), { respuesta: 'ACEPTO' })
      .expect(404);
    await e.post(ruta('anular')).expect(404);
    // Tampoco el inquilino de otro contrato.
    const otro = await e.vinculado({ fecha_inicio: enDias(0) });
    await responder('ACEPTO', otro.inquilino).expect(404);
    expect((await enBase()).anulado_en).toBeNull();
  });

  it('sin cuenta del inquilino no hay salida: 409 INQUILINO_SIN_CUENTA', async () => {
    const solo = await e.contrato({
      fecha_inicio: enDias(0),
      fecha_fin: enDias(365),
    });
    doc = await emitir(solo.id);
    const r = await e
      .post(ruta('pedir-anulacion', solo.id), { motivo: 'DATO_EQUIVOCADO' })
      .expect(409);
    expect(codigoDe(r)).toBe('INQUILINO_SIN_CUENTA');
    expect(
      await prisma.anulacionPazYSalvo.count({
        where: { contrato_id: solo.id },
      }),
    ).toBe(0);
  });

  it('dos respuestas a la vez: gana una', async () => {
    await pedir().expect(200);
    const estados = (
      await Promise.all([responder('ACEPTO'), responder('NO_ACEPTO')])
    ).map((r) => r.status);
    expect(estados.sort()).toEqual([200, 409]);
    const { estado } = await prisma.anulacionPazYSalvo.findFirstOrThrow({
      where: { documento_id: doc.id },
    });
    expect((await enBase()).anulado_en !== null).toBe(estado === 'ACEPTADA');
    expect(
      await prisma.hecho.count({
        where: {
          contrato_id: k.id,
          tipo: {
            in: ['PAZ_Y_SALVO_ANULADO', 'ANULACION_PAZ_Y_SALVO_NO_ACEPTADA'],
          },
        },
      }),
    ).toBe(1);
  });

  it('una abierta por documento; se puede retirar, y «no acepto» deja todo como estaba', async () => {
    const dos = await Promise.all([pedir(), pedir()]);
    expect(dos.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(codigoDe(dos.find((r) => r.status === 409)!)).toBe(
      'ANULACION_YA_PEDIDA',
    );
    expect(
      (await e.post(ruta('retirar-anulacion')).expect(200)).body,
    ).toMatchObject({ anulado: false, anulacion: { estado: 'RETIRADA' } });
    expect(codigoDe(await responder('ACEPTO').expect(409))).toBe(
      'SIN_ANULACION_PEDIDA',
    );
    await pedir({ motivo: 'OTRO' }).expect(400);
    await pedir({ motivo: 'OTRO', mensaje: 'La fecha no era.' }).expect(200);
    expect((await responder('NO_ACEPTO').expect(200)).body).toMatchObject({
      anulado: false,
      anulacion: { estado: 'NO_ACEPTADA', mensaje: 'La fecha no era.' },
    });
    // El texto de la persona no va en el registro ni en los avisos.
    const hechos = JSON.stringify(
      await prisma.hecho.findMany({
        where: { contrato_id: k.id },
        select: { despues: true },
      }),
    );
    expect(hechos).not.toContain('La fecha no era');
    const alertas = await prisma.alerta.findMany({
      where: {
        contrato_id: k.id,
        tipo: {
          in: [
            'ANULACION_PAZ_Y_SALVO_PEDIDA',
            'ANULACION_PAZ_Y_SALVO_RESPONDIDA',
          ],
        },
      },
    });
    expect(alertas).toHaveLength(3);
    expect(JSON.stringify(alertas)).not.toContain('La fecha no era');
  });

  it('anulado deja de bloquear: el pago se puede anular y sale otro paz y salvo', async () => {
    const pago = await e
      .post(`/contratos/${k.id}/pagos`, {
        monto_centavos: 1_000_000,
        fecha: enDias(0),
        medio: 'EFECTIVO',
      })
      .expect(201);
    await pedir().expect(200);
    await responder('ACEPTO').expect(200);
    doc = await emitir(k.id);
    expect(
      codigoDe(
        await e
          .post(`/pagos/${idDe(pago)}/anular`, { motivo: 'PAGO_REPETIDO' })
          .expect(409),
      ),
    ).toBe('PAGO_CUBIERTO_POR_PAZ_Y_SALVO');
    await pedir().expect(200);
    await responder('ACEPTO').expect(200);
    await e
      .post(`/pagos/${idDe(pago)}/anular`, { motivo: 'PAGO_REPETIDO' })
      .expect(200);
    expect(codigoDe(await pedir().expect(409))).toBe('PAZ_Y_SALVO_ANULADO');
  });

  it('con un paz y salvo vigente, el saldo de antes no se corrige', async () => {
    const existente = await e
      // El mes de hoy vence hoy: todavía no hay nada vencido.
      .existente({ dia_pago: Number(enDias(0).slice(8, 10)) })
      .expect(201);
    const id = idDe(existente);
    const corregir = (saldo: number) =>
      e.patch(`/contratos/${id}/saldo-anterior`, {
        saldo_anterior_centavos: saldo,
      });
    await emitir(id);
    expect(codigoDe(await corregir(500_000).expect(409))).toBe(
      'SALDO_CUBIERTO_POR_PAZ_Y_SALVO',
    );
  });
});
