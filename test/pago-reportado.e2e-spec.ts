import type { FeedAlertasDto } from '../src/alerta/dto/alerta-respuesta.dto';
import { mesDePeriodo } from '../src/alerta/textos-alerta';
import { AVISOS } from '../src/push/reglas-aviso';
import { AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { Escenario, idDe, Vinculado } from './helpers/escenario';
import { enDias } from './helpers/fechas.helper';

describe('Aviso de pago reportado a quien arrienda (BK1-C)', () => {
  let entorno: AppDePrueba;
  let e: Escenario;
  let k: Vinculado;

  beforeAll(async () => {
    entorno = await levantarApp();
  });
  afterAll(() => entorno.cerrar());
  beforeEach(async () => {
    e = await Escenario.crear(entorno.app);
    k = await e.vinculado();
  });

  const avisos = async (token = e.token, ruta = '/alertas/feed') =>
    (
      (await e.get(ruta, token).expect(200)).body as FeedAlertasDto
    ).items.filter((a) => a.tipo === 'PAGO_REPORTADO');

  it.each([
    ['con foto', {}],
    ['en efectivo y sin foto', { medio: 'EFECTIVO', foto: false }],
  ])('%s: uno solo, que abre el pago', async (_caso, campos) => {
    const pago = idDe(
      await e.reportar(k, { ...campos, monto_centavos: '1234567' }).expect(201),
    );
    const { periodo } = await entorno.prisma.pago.findUniqueOrThrow({
      where: { id: pago },
    });
    const recibidos = await avisos();
    expect(recibidos).toHaveLength(1);
    expect(recibidos[0]).toMatchObject({
      leida: false,
      mensaje: `Reportaron el pago de ${mesDePeriodo(periodo)}. Revísalo y responde.`,
      recurso: { tipo: 'PAGO', id: pago, contrato_id: k.id },
    });
    // Es para quien arrienda, y solo para quien le arrienda.
    expect(await avisos(k.inquilino, '/inquilino/alertas')).toEqual([]);
    const otro = await Escenario.crear(entorno.app);
    expect(await avisos(otro.token)).toEqual([]);
  });

  it('la misma clave, también al tiempo, no crea otro; otro reporte sí', async () => {
    const mandar = (clave: string) =>
      e.reportar(k).set('Idempotency-Key', clave);
    await Promise.all([mandar('reporte-0001'), mandar('reporte-0001')]);
    await mandar('reporte-0001').expect(201);
    expect(await avisos()).toHaveLength(1);
    await mandar('reporte-0002').expect(201);
    const dos = await avisos();
    expect(new Set(dos.map((a) => a.recurso?.id)).size).toBe(2);
  });

  it('un reporte que no pasa no avisa, y lo que anota quien arrienda tampoco', async () => {
    await e.reportar(k, { foto: false }).expect(400);
    await e
      .post(`/contratos/${k.id}/pagos`, {
        monto_centavos: 1_000_000,
        fecha: enDias(0),
        medio: 'EFECTIVO',
      })
      .expect(201);
    expect(await avisos()).toEqual([]);
  });

  it('en el celular va con los pagos, sin nombres ni valores', () => {
    expect(AVISOS.PAGO_REPORTADO).toEqual({
      ARRENDADOR: 'PAGOS',
      INQUILINO: 'PAGOS',
      titulo: 'Pago por revisar',
      cuerpo: 'Reportaron un pago del arriendo. Ábrelo para revisarlo.',
    });
  });
});
