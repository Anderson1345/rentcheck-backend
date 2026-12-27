import { randomUUID } from 'crypto';
import type { BloqueoPropioDto } from '../src/reporte/dto/bloqueo.dto';
import { Conversando } from './conversacion.datos';
import {
  anuncioPublicado,
  LUGAR_PRIVADO,
  type QuienBusca,
  quienBusca,
} from './helpers/anuncio.helper';
import { type AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { Escenario } from './helpers/escenario';
import { limpiarBd } from './helpers/limpiar-bd';

const LISTA = { arrienda: '/bloqueos', busca: '/inquilino/bloqueos' } as const;

describe('A quién bloqueé (BK3 H8)', () => {
  let prueba: AppDePrueba;
  let e: Escenario;
  let persona: QuienBusca;

  beforeAll(async () => {
    prueba = await levantarApp();
  });
  afterAll(() => prueba.cerrar());
  beforeEach(async () => {
    await limpiarBd(prueba.prisma);
    e = await Escenario.crear(prueba.app);
    persona = await quienBusca(e);
  });

  const ver = async (lado: keyof typeof LISTA, token: string) =>
    (await e.get(LISTA[lado], token).expect(200)).body as BloqueoPropioDto[];

  it.each(['arrienda', 'busca'] as const)(
    'quien %s ve solo los que puso, con el primer nombre y la última conversación',
    async (lado) => {
      await Conversando.crear(prueba, e, { persona });
      const ultima = await Conversando.crear(prueba, e, { persona });
      const token = ultima.token(lado);
      const otro = lado === 'arrienda' ? 'busca' : 'arrienda';
      await ultima.post(otro, '/bloqueo').expect(200);
      // El de la otra persona no se dice.
      expect(await ver(lado, token)).toEqual([]);
      await ultima.post(lado, '/bloqueo').expect(200);
      const lista = await ver(lado, token);
      expect(lista).toEqual([
        {
          id: expect.any(String) as string,
          nombre: lado === 'arrienda' ? 'Hermenegildo' : 'Rosalba',
          desde: expect.any(String) as string,
          conversacion_id: ultima.id,
        },
      ]);
      const texto = JSON.stringify(lista);
      for (const privado of [
        'Tibaduiza',
        'Quintanilla',
        persona.id,
        e.arrendadorId,
        LUGAR_PRIVADO.unidad,
      ]) {
        expect(texto).not.toContain(privado);
      }
    },
  );

  it('se puede quitar aunque la conversación ya no exista, y desde ahí se vuelve a poder preguntar', async () => {
    const { codigo } = await anuncioPublicado(e);
    await e
      .post(`/portal/anuncios/${codigo}/bloqueo`, {}, persona.token)
      .expect(200);
    const [bloqueo] = await ver('busca', persona.token);
    expect(bloqueo.conversacion_id).toBeNull();
    const quitado = await e
      .eliminar(`${LISTA.busca}/${bloqueo.id}`, persona.token)
      .expect(200);
    expect(quitado.body).toEqual({ bloqueado: false });
    expect(await ver('busca', persona.token)).toEqual([]);
    await Conversando.crear(prueba, e, {
      persona,
      anuncio: { codigo } as Awaited<ReturnType<typeof anuncioPublicado>>,
    });
  });

  it('el ajeno, el que puso la otra persona y el que no existe dan el mismo 404, y no se quitan', async () => {
    const c = await Conversando.crear(prueba, e, { persona });
    await c.post('busca', '/bloqueo').expect(200);
    const [{ id }] = await ver('busca', persona.token);
    const ajena = await quienBusca(e);
    const respuestas = [
      await e.eliminar(`${LISTA.arrienda}/${id}`),
      await e.eliminar(`${LISTA.busca}/${id}`, ajena.token),
      await e.eliminar(`${LISTA.busca}/${randomUUID()}`, persona.token),
    ];
    for (const { status, body } of respuestas) {
      expect([status, body]).toEqual([404, respuestas[0].body]);
    }
    expect(await ver('busca', persona.token)).toHaveLength(1);
  });

  it('cada lista es solo de su rol, y con el portal apagado no existe', async () => {
    await e.get(LISTA.arrienda, persona.token).expect(401);
    await e.get(LISTA.busca).expect(401);
    process.env.PORTAL_ACTIVO = 'no';
    try {
      await e.get(LISTA.arrienda).expect(404);
      await e.get(LISTA.busca, persona.token).expect(404);
    } finally {
      delete process.env.PORTAL_ACTIVO;
    }
  });

  it('de una cuenta cerrada no dice el nombre', async () => {
    const c = await Conversando.crear(prueba, e, { persona });
    await c.post('arrienda', '/bloqueo').expect(200);
    await e
      .post(
        '/cuenta/baja',
        { contrasena: 'clave1234', entiendo: true },
        persona.token,
      )
      .expect(200);
    expect(await ver('arrienda', e.token)).toMatchObject([
      { nombre: 'Cuenta cerrada', conversacion_id: c.id },
    ]);
  });
});
