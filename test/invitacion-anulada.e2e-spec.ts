import request from 'supertest';
import { AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { Escenario, idDe } from './helpers/escenario';
import { enDias, primerDiaDelMes } from './helpers/fechas.helper';

const RUTA = '/inquilino/mi-arriendo';

/** Quien tomó una invitación se entera si se anula (BK3 H1, duda 3 de BK2). */
describe('Anular una invitación ya tomada (BK3 H1)', () => {
  let app: AppDePrueba['app'];
  let prisma: AppDePrueba['prisma'];
  let cerrar: AppDePrueba['cerrar'];
  let e: Escenario;
  let version: string;
  let n = 0;

  beforeAll(async () => {
    ({ app, prisma, cerrar } = await levantarApp());
    version = (
      (await request(app.getHttpServer()).get('/legal/politica/version'))
        .body as { version: string }
    ).version;
  });
  afterAll(() => cerrar());
  beforeEach(async () => {
    e = await Escenario.crear(app);
  });

  async function invitada() {
    n += 1;
    const { access_token: yo } = (
      await request(app.getHttpServer())
        .post('/auth/inquilino/registro')
        .send({
          nombre: 'Leocadia Buitrago',
          correo: `invitacion-anulada-${n}@correo.com`,
          contrasena: 'ClaveSegura123',
          acepta_politica: true,
          politica_version: version,
        })
        .expect(201)
    ).body as { access_token: string };
    const id = idDe(
      await e
        .post(
          RUTA,
          {
            lugar: 'Donde Leocadia',
            valor_centavos: 1_000_000,
            dia_pago: 5,
            desde: primerDiaDelMes(-1).slice(0, 7),
          },
          yo,
        )
        .expect(201),
    );
    const { id: invitacion, url } = (
      await e
        .post(
          `${RUTA}/${id}/invitaciones`,
          { con_fotos: false, con_danos: false },
          yo,
        )
        .expect(201)
    ).body as { id: string; url: string };
    return { yo, id, invitacion, codigo: url.split('/i/')[1] };
  }
  type Invitada = Awaited<ReturnType<typeof invitada>>;

  const tomar = ({ invitacion, codigo }: Invitada) =>
    e.post(`/invitaciones-arriendo/${invitacion}/tomar`, {
      ...e.cuerpoExistente({ fecha_inicio: enDias(-400) }),
      codigo,
      pagos_recibidos: [],
    });
  const anular = ({ yo, id, invitacion }: Invitada) =>
    e.post(`${RUTA}/${id}/invitaciones/${invitacion}/anular`, {}, yo);
  const avisos = () =>
    prisma.alerta.findMany({
      where: {
        arrendador_id: e.arrendadorId,
        tipo: 'INVITACION_ARRIENDO_ANULADA',
      },
    });

  it('le avisa a quien la tomó, una vez y sin nombres', async () => {
    const i = await invitada();
    await tomar(i).expect(200);
    await anular(i).expect(200);
    await anular(i).expect(409);
    const lista = await avisos();
    expect(lista).toHaveLength(1);
    expect(lista[0].mensaje).not.toMatch(/Leocadia|Buitrago|Donde/);
    expect(lista[0].inquilino_id).toBeNull();
  });

  it('también si termina el arriendo con la invitación tomada', async () => {
    const i = await invitada();
    await tomar(i).expect(200);
    await e.post(`${RUTA}/${i.id}/terminar`, {}, i.yo).expect(200);
    expect(await avisos()).toHaveLength(1);
  });

  it('una que nadie tomó no le avisa a nadie', async () => {
    const i = await invitada();
    await anular(i).expect(200);
    const otra = await invitada();
    await e.post(`${RUTA}/${otra.id}/terminar`, {}, otra.yo).expect(200);
    expect(await avisos()).toEqual([]);
  });

  it('tomar y anular a la vez: si quedó tomada antes de anularse, se avisa; si no, no', async () => {
    for (let vuelta = 0; vuelta < 4; vuelta += 1) {
      e = await Escenario.crear(app);
      const i = await invitada();
      const [t, a] = await Promise.all([tomar(i), anular(i)]);
      expect(a.status).toBe(200);
      expect([200, 404]).toContain(t.status);
      expect(await avisos()).toHaveLength(t.status === 200 ? 1 : 0);
      const { estado } = await prisma.invitacionArriendo.findUniqueOrThrow({
        where: { id: i.invitacion },
      });
      expect(estado).toBe('ANULADA');
    }
  });
});
