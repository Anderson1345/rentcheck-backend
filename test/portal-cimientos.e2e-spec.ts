import {
  anuncioPublicado,
  quienBusca,
  unidadConFicha,
} from './helpers/anuncio.helper';
import { AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { Escenario } from './helpers/escenario';
import { enDias } from './helpers/fechas.helper';
import { limpiarBd } from './helpers/limpiar-bd';

// BK3 H0: lo que las demás fases dan por hecho.
describe('Portal: cimientos (e2e, BK3 H0)', () => {
  let prueba: AppDePrueba;
  let escenario: Escenario;

  beforeAll(async () => {
    prueba = await levantarApp();
  });
  afterAll(() => prueba.cerrar());
  beforeEach(async () => {
    await limpiarBd(prueba.prisma);
    escenario = await Escenario.crear(prueba.app);
  });

  const conversar = async (anuncioId: string, inquilinoId: string) =>
    prueba.prisma.conversacion.create({
      data: {
        anuncio_id: anuncioId,
        inquilino_id: inquilinoId,
        personas: 2,
        mascota: 'NO',
        codeudor: 'SI',
        mudanza_desde: new Date(enDias(10)),
        mensajes: { create: { autor: 'INQUILINO', texto: 'Hola' } },
      },
    });

  it('la ayuda deja la ficha completa: no falta nada', async () => {
    const { ruta } = await unidadConFicha(escenario);
    const ficha = await escenario.get(`${ruta}/ficha`).expect(200);
    expect((ficha.body as { faltan: string[] }).faltan).toEqual([]);
  });

  it('una unidad no puede tener dos anuncios sin cerrar, ni a la vez; cerrado uno, sí otro', async () => {
    const lugar = await unidadConFicha(escenario);
    const intentos = await Promise.allSettled([
      anuncioPublicado(escenario, {}, lugar),
      anuncioPublicado(escenario, {}, lugar),
    ]);
    expect(intentos.filter((i) => i.status === 'fulfilled')).toHaveLength(1);
    await prueba.prisma.anuncio.updateMany({
      data: {
        estado: 'CERRADO',
        cerrado_en: new Date(),
        motivo_cierre: 'LO_QUITO',
      },
    });
    await anuncioPublicado(escenario, {}, lugar);
    expect(await prueba.prisma.anuncio.count()).toBe(2);
  });

  it('CERRADO y su fecha van juntos en anuncios y conversaciones', async () => {
    const { id } = await anuncioPublicado(escenario);
    const persona = await quienBusca(escenario);
    const conversacion = await conversar(id, persona.id);
    await expect(
      prueba.prisma.anuncio.update({
        where: { id },
        data: { estado: 'CERRADO' },
      }),
    ).rejects.toThrow('anuncio_cerrado_con_fecha');
    await expect(
      prueba.prisma.conversacion.update({
        where: { id: conversacion.id },
        data: { cerrada_en: new Date() },
      }),
    ).rejects.toThrow('conversacion_cerrada_con_fecha');
  });

  it('una sola visita abierta por conversación', async () => {
    const { id } = await anuncioPublicado(escenario);
    const persona = await quienBusca(escenario);
    const { id: conversacion_id } = await conversar(id, persona.id);
    const proponer = () =>
      prueba.prisma.visita.create({
        data: { conversacion_id, horarios: [new Date()], recibe: 'La vecina' },
      });
    const primera = await proponer();
    await expect(proponer()).rejects.toThrow();
    await prueba.prisma.visita.update({
      where: { id: primera.id },
      data: { estado: 'REEMPLAZADA' },
    });
    await proponer();
  });

  it('una unidad con anuncio y sin conversaciones se puede eliminar; con una, no', async () => {
    const sinNadie = await anuncioPublicado(escenario);
    await escenario.eliminar(sinNadie.ruta).expect(200);
    expect(await prueba.prisma.anuncio.count()).toBe(0);

    const conAlguien = await anuncioPublicado(escenario);
    const persona = await quienBusca(escenario);
    await conversar(conAlguien.id, persona.id);
    const no = await escenario.eliminar(conAlguien.ruta).expect(409);
    expect((no.body as { codigo: string }).codigo).toBe(
      'UNIDAD_CON_CONVERSACIONES',
    );
    expect(await prueba.prisma.conversacion.count()).toBe(1);
  });

  it('la localidad del inmueble se guarda, se cambia y se borra', async () => {
    const { inmuebleId } = await unidadConFicha(escenario);
    const ruta = `/inmuebles/${inmuebleId}`;
    const localidad = async () =>
      ((await escenario.get(ruta).expect(200)).body as { localidad: unknown })
        .localidad;
    expect(await localidad()).toBe('Suba');
    await escenario.patch(ruta, { localidad: ' Engativá ' }).expect(200);
    expect(await localidad()).toBe('Engativá');
    await escenario.patch(ruta, { ciudad: 'Bogotá' }).expect(200);
    expect(await localidad()).toBe('Engativá');
    await escenario.patch(ruta, { localidad: null }).expect(200);
    expect(await localidad()).toBeNull();
  });

  it('GET /auth/capacidades dice si el portal está activo', async () => {
    const activo = async () =>
      (
        (await escenario.get('/auth/capacidades').expect(200)).body as {
          portal: { activo: boolean };
        }
      ).portal.activo;
    const antes = process.env.PORTAL_ACTIVO;
    try {
      delete process.env.PORTAL_ACTIVO;
      expect(await activo()).toBe(true);
      process.env.PORTAL_ACTIVO = 'no';
      expect(await activo()).toBe(false);
    } finally {
      if (antes === undefined) delete process.env.PORTAL_ACTIVO;
      else process.env.PORTAL_ACTIVO = antes;
    }
  });
});
