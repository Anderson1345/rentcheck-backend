import type { Response } from 'supertest';
import { publicarOpiniones } from '../src/opinion/publicar-opiniones';
import { type AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { Escenario } from './helpers/escenario';
import { enDias } from './helpers/fechas.helper';
import { limpiarBd } from './helpers/limpiar-bd';
import { Terminado } from './opinion.datos';

/** Todo lo que cada quien puede leer y que toca este arriendo, sus avisos, sus pendientes o sus datos. */
const LO_QUE_LEE = {
  arrienda: (t: Terminado) => [
    `/contratos/${t.id}/opinion`,
    `/contratos/${t.id}`,
    '/contratos',
    `/contratos/${t.id}/historia`,
    `/contratos/${t.id}/hechos`,
    `/contratos/${t.id}/expediente/vista-previa`,
    `/contratos/${t.id}/estado-cuenta`,
    '/arrendadores/panel',
    '/alertas',
    '/alertas/feed',
    '/alertas/conteo',
    '/cuenta/mis-datos',
  ],
  vive: (t: Terminado) => [
    `/inquilino/contratos/${t.id}/opinion`,
    `/inquilino/contratos/${t.id}`,
    '/inquilino/contratos',
    `/inquilino/contratos/${t.id}/panel`,
    `/inquilino/contratos/${t.id}/historia`,
    `/inquilino/contratos/${t.id}/hechos`,
    `/inquilino/contratos/${t.id}/expediente/vista-previa`,
    `/inquilino/contratos/${t.id}/estado-cuenta`,
    '/inquilino/alertas',
    '/inquilino/alertas/conteo',
    '/inquilino/historial',
    '/cuenta/mis-datos',
  ],
} as const;

type Lado = keyof typeof LO_QUE_LEE;

/** Lo que llega, byte por byte, menos la hora en que se pidió. */
const loQueLlega = ({ status, text }: Response): string =>
  `${status} ${text.replace(/"generado_en":"[^"]+"/g, '')}`;

describe('Nadie sabe si la otra parte ya opinó antes de que salgan (BK4 J4)', () => {
  let prueba: AppDePrueba;
  let t: Terminado;

  beforeAll(async () => {
    prueba = await levantarApp();
  });
  afterAll(() => prueba.cerrar());
  beforeEach(async () => {
    await limpiarBd(prueba.prisma);
    t = await Terminado.crear(prueba, await Escenario.crear(prueba.app));
  });

  async function todo(lado: Lado): Promise<Record<string, string>> {
    const leido: Record<string, string> = {};
    for (const ruta of LO_QUE_LEE[lado](t)) {
      const r = await t.e.get(ruta, t.token(lado));
      // Si una ruta se escribió mal, esta prueba no diría nada.
      expect([ruta, r.status]).toEqual([ruta, 200]);
      leido[ruta] = loQueLlega(r);
    }
    // Lo que falla, falla igual.
    leido.retirar = loQueLlega(await t.retirar(lado));
    leido.vacia = loQueLlega(await t.opinar(lado, {}));
    if (lado === 'arrienda') {
      leido.responder = loQueLlega(await t.responder('Gracias.'));
    }
    return leido;
  }

  it.each([
    ['arrienda', 'vive'],
    ['vive', 'arrienda'],
  ] as const)(
    'quien %s lee exactamente lo mismo: sin la otra, con la otra enviada, cambiada y retirada',
    async (lado, otra) => {
      const sin = await todo(lado);
      await t.opinar(otra).expect(200);
      expect(await todo(lado)).toEqual(sin);
      await t
        .opinar(
          otra,
          otra === 'vive' ? { agua: 'MAL' } : { convivencia: 'MAL' },
        )
        .expect(200);
      expect(await todo(lado)).toEqual(sin);
      // Un día antes de los 14, con la tarea del día ya hecha.
      await t.haceDias(otra, 13);
      expect(await publicarOpiniones(prueba.prisma, new Date())).toEqual({
        publicadas: 0,
        errores: 0,
      });
      expect(await todo(lado)).toEqual(sin);
      await t.retirar(otra).expect(200);
      expect(await todo(lado)).toEqual(sin);
      await t.haceDias(otra, 20);
      expect(await todo(lado)).toEqual(sin);
    },
  );

  it('con lo suyo ya enviado, da igual que la otra nunca opinara o que se retirara antes de salir', async () => {
    await t.opinar('vive').expect(200);
    const sin = await t.ver('vive');
    await limpiarBd(prueba.prisma);
    t = await Terminado.crear(prueba, await Escenario.crear(prueba.app));
    await t.opinar('arrienda').expect(200);
    await t.retirar('arrienda').expect(200);
    await t.opinar('vive').expect(200);
    expect(await t.ver('vive')).toEqual(sin);
    expect(sin).toMatchObject({
      la_de_la_otra_parte: null,
      tuya: { estado: 'ESPERANDO', sale_el: enDias(14) },
    });
    expect(await t.avisos('vive')).toEqual([]);
  });

  it('y cuando el plazo para opinar ya pasó, tampoco se sabe', async () => {
    await prueba.prisma.contrato.update({
      where: { id: t.id },
      data: { fecha_fin: new Date(enDias(-60)) },
    });
    await t.opinar('vive').expect(200);
    await prueba.prisma.contrato.update({
      where: { id: t.id },
      data: { fecha_fin: new Date(enDias(-61)) },
    });
    const con = loQueLlega(await t.opinar('arrienda'));
    const vistaCon = await t.ver('arrienda');
    await prueba.prisma.opinion.deleteMany();
    expect(loQueLlega(await t.opinar('arrienda'))).toBe(con);
    expect(await t.ver('arrienda')).toEqual(vistaCon);
    expect(con).toContain('PASO_EL_PLAZO');
  });
});
