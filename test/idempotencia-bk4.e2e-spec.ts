import type { TipoHecho } from '@prisma/client';
import { IdempotenciaService } from '../src/idempotencia/idempotencia.service';
import { type AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { archivoDePrueba } from './helpers/archivos.helper';
import { Escenario, idDe, type Vinculado } from './helpers/escenario';
import { enDias, primerDiaDelMes } from './helpers/fechas.helper';
import { limpiarBd } from './helpers/limpiar-bd';

interface Respuesta {
  status: number;
  body: unknown;
  headers: Record<string, string>;
}
const codigo = (r: Respuesta) => (r.body as { codigo?: string }).codigo;
const repetida = (r: Respuesta) => r.headers['idempotent-replayed'];

/** Una ruta que no puede dejar dos: cómo se manda, qué deja y a quién no le sirve la clave. */
interface Caso {
  /** Lo que se cuenta antes y después: registros, hechos y avisos. */
  cuenta: () => Promise<Record<string, number>>;
  /** Cuánto sube cada uno con un solo envío. */
  deja: Record<string, number>;
  enviar: (clave?: string) => PromiseLike<Respuesta>;
  /** La misma clave con otro contenido. */
  conOtroCuerpo: (clave: string) => PromiseLike<Respuesta>;
  /** La misma clave y el mismo cuerpo, desde la cuenta de otra persona. */
  desdeOtraCuenta: (clave: string) => PromiseLike<Respuesta>;
  /** Lo que recibe: 201 si crea lo suyo, 404 si no es de esa persona. */
  aLaOtra: 201 | 404;
}

describe('Con mala señal nada queda dos veces (BK4 J1)', () => {
  let prueba: AppDePrueba;
  let e: Escenario;
  let otro: Escenario;

  beforeAll(async () => {
    prueba = await levantarApp();
  });
  afterAll(() => prueba.cerrar());
  beforeEach(async () => {
    await limpiarBd(prueba.prisma);
    prueba.bucket.archivos.clear();
    e = await Escenario.crear(prueba.app);
    otro = await Escenario.crear(prueba.app, 'Otra Persona');
  });

  const conClave = <T extends { set: (k: string, v: string) => T }>(
    peticion: T,
    clave?: string,
  ): T => (clave ? peticion.set('Idempotency-Key', clave) : peticion);
  const hechos = (tipo: TipoHecho) =>
    prueba.prisma.hecho.count({ where: { tipo } });

  const INMUEBLE = {
    direccion: 'Calle 8 # 9-10',
    ciudad: 'Tunja',
    estrato: 3,
    matricula_inmobiliaria: 'UNA-VEZ',
  };
  const UNIDAD = {
    nombre: 'Apto Jazmín',
    tipo: 'APARTAMENTO',
    metros_cuadrados: 40,
    numero_habitaciones: 1,
    numero_banos: 1,
    canon_base_centavos: 90_000_000,
    ocupantes_maximos: 2,
    acepta_mascotas: false,
    uso_permitido: 'RESIDENCIAL',
  };

  const inmueble = (): Caso => ({
    cuenta: async () => ({
      inmuebles: await prueba.prisma.inmueble.count(),
      unidades: await prueba.prisma.unidad.count(),
    }),
    deja: { inmuebles: 1, unidades: 1 },
    enviar: (clave) => conClave(e.post('/inmuebles', INMUEBLE), clave),
    conOtroCuerpo: (clave) =>
      conClave(e.post('/inmuebles', { ...INMUEBLE, estrato: 4 }), clave),
    desdeOtraCuenta: (clave) =>
      conClave(otro.post('/inmuebles', INMUEBLE), clave),
    aLaOtra: 201,
  });

  const unidad = async (): Promise<Caso> => {
    const ruta = `/inmuebles/${idDe(await e.post('/inmuebles', INMUEBLE).expect(201))}/unidades`;
    return {
      cuenta: async () => ({ unidades: await prueba.prisma.unidad.count() }),
      deja: { unidades: 1 },
      enviar: (clave) => conClave(e.post(ruta, UNIDAD), clave),
      conOtroCuerpo: (clave) =>
        conClave(e.post(ruta, { ...UNIDAD, nombre: 'Otra' }), clave),
      desdeOtraCuenta: (clave) => conClave(otro.post(ruta, UNIDAD), clave),
      aLaOtra: 404,
    };
  };

  const foto = async (): Promise<Caso> => {
    const ruta = `/contratos/${(await e.contrato()).id}/fotos-inventario`;
    const subir = (quien: Escenario, archivo: string, clave?: string) =>
      conClave(quien.subir(ruta), clave)
        .field('momento', 'ENTREGA')
        .field('zona', 'Cocina')
        .attach('foto', archivoDePrueba('png', archivo), {
          filename: 'cocina.png',
          contentType: 'image/png',
        });
    return {
      cuenta: async () => ({
        fotos: await prueba.prisma.fotoInventario.count(),
        archivos: [...prueba.bucket.archivos.keys()].filter((r) =>
          r.startsWith('fotos-inventario/'),
        ).length,
        hechos: await hechos('FOTO_INVENTARIO_AGREGADA'),
      }),
      deja: { fotos: 1, archivos: 1, hechos: 1 },
      enviar: (clave) => subir(e, 'cocina', clave),
      // Todo igual menos lo que se ve en la foto.
      conOtroCuerpo: (clave) => subir(e, 'otra cocina', clave),
      desdeOtraCuenta: (clave) => subir(otro, 'cocina', clave),
      aLaOtra: 404,
    };
  };

  const conDeuda = (quien: Escenario) =>
    quien.existenteVinculado({ cuentas_desde: primerDiaDelMes(-2) });
  const acuerdo =
    (rol: 'quien arrienda' | 'quien vive ahí') => async (): Promise<Caso> => {
      const v = await conDeuda(e);
      const ajeno = await conDeuda(otro);
      const suyo = rol === 'quien arrienda';
      const ruta = `${suyo ? '' : '/inquilino'}/contratos/${v.id}/acuerdos`;
      const plan = (cantidad = 2) => ({
        cubre: [{ concepto: 'CANON', periodo: primerDiaDelMes(-2) }],
        iguales: { cantidad, primera: enDias(5) },
      });
      const token = (x: Vinculado, de: Escenario) =>
        suyo ? de.token : x.inquilino;
      return {
        cuenta: async () => ({
          acuerdos: await prueba.prisma.acuerdoPago.count(),
          hechos: await hechos('ACUERDO_PROPUESTO'),
          reemplazos: await prueba.prisma.acuerdoPago.count({
            where: { estado: 'REEMPLAZADO' },
          }),
          avisos: await prueba.prisma.alerta.count({
            where: { tipo: 'ACUERDO_PROPUESTO' },
          }),
        }),
        deja: { acuerdos: 1, hechos: 1, reemplazos: 0, avisos: 1 },
        enviar: (clave) => conClave(e.post(ruta, plan(), token(v, e)), clave),
        conOtroCuerpo: (clave) =>
          conClave(e.post(ruta, plan(3), token(v, e)), clave),
        desdeOtraCuenta: (clave) =>
          conClave(e.post(ruta, plan(), token(ajeno, otro)), clave),
        aLaOtra: 404,
      };
    };

  const sube = async (caso: Caso, hacer: () => Promise<unknown>) => {
    const antes = await caso.cuenta();
    await hacer();
    const despues = await caso.cuenta();
    return Object.fromEntries(
      Object.entries(despues).map(([que, n]) => [que, n - antes[que]]),
    );
  };

  describe.each([
    ['POST /inmuebles', inmueble],
    ['POST /inmuebles/:id/unidades', unidad],
    ['POST /contratos/:id/fotos-inventario', foto],
    ['POST /contratos/:id/acuerdos', acuerdo('quien arrienda')],
    ['POST /inquilino/contratos/:id/acuerdos', acuerdo('quien vive ahí')],
  ])('%s', (_ruta, preparar) => {
    const CLAVE = 'la-misma-clave-01';
    let caso: Caso;
    beforeEach(async () => {
      caso = await preparar();
    });

    it('dos envíos seguidos: el mismo registro, y el segundo lo dice', async () => {
      const respuestas: Respuesta[] = [];
      expect(
        await sube(caso, async () => {
          respuestas.push(await caso.enviar(CLAVE), await caso.enviar(CLAVE));
        }),
      ).toEqual(caso.deja);
      const [una, dos] = respuestas;
      expect([una.status, dos.status]).toEqual([201, 201]);
      expect([repetida(una), repetida(dos)]).toEqual([undefined, 'true']);
      expect(dos.body).toEqual(una.body);
    });

    it('cinco envíos a la vez: un registro, y quien no alcanzó puede insistir', async () => {
      const respuestas: Respuesta[] = [];
      expect(
        await sube(caso, async () => {
          respuestas.push(
            ...(await Promise.all(
              Array.from({ length: 5 }, () => caso.enviar(CLAVE)),
            )),
          );
          respuestas.push(await caso.enviar(CLAVE));
        }),
      ).toEqual(caso.deja);
      const bien = respuestas.filter((r) => r.status === 201);
      expect(new Set(bien.map(idDe)).size).toBe(1);
      expect(bien.filter((r) => !repetida(r))).toHaveLength(1);
      for (const r of respuestas.filter((x) => x.status !== 201)) {
        expect([r.status, codigo(r)]).toEqual([409, 'SOLICITUD_EN_PROCESO']);
      }
      expect(respuestas.at(-1)!.status).toBe(201);
    });

    it('con otro contenido, 422; sin clave, cada envío es otro', async () => {
      await caso.enviar(CLAVE);
      expect(
        await sube(caso, async () => {
          const r = await caso.conOtroCuerpo(CLAVE);
          expect([r.status, codigo(r)]).toEqual([
            422,
            'IDEMPOTENCY_KEY_REUTILIZADA',
          ]);
        }),
      ).toEqual(Object.fromEntries(Object.keys(caso.deja).map((k) => [k, 0])));
      const ids = [await caso.enviar(), await caso.enviar()].map((r) => {
        expect([r.status, repetida(r)]).toEqual([201, undefined]);
        return idDe(r);
      });
      expect(new Set(ids).size).toBe(2);
    });

    it('la clave de una persona no sirve para lo de otra', async () => {
      const mia = await caso.enviar(CLAVE);
      const r = await caso.desdeOtraCuenta(CLAVE);
      expect([r.status, repetida(r)]).toEqual([caso.aLaOtra, undefined]);
      expect(idDe(r)).not.toBe(idDe(mia));
      // Ni al revés: que otra persona la gaste no cambia lo mío.
      const otraVez = await caso.enviar(CLAVE);
      expect([idDe(otraVez), repetida(otraVez)]).toEqual([idDe(mia), 'true']);
    });

    it('si falla al guardar no queda nada, y la misma clave sirve para insistir', async () => {
      const falla = jest
        .spyOn(
          // Dentro de la transacción y con el registro ya escrito: se tiene que deshacer.
          IdempotenciaService.prototype,
          'asociarRecurso',
        )
        .mockRejectedValueOnce(new Error('se cayó la base'));
      const nada = Object.fromEntries(
        Object.keys(caso.deja).map((k) => [k, 0]),
      );
      expect(
        await sube(caso, async () => {
          expect((await caso.enviar(CLAVE)).status).toBe(500);
        }),
      ).toEqual(nada);
      falla.mockRestore();
      expect(
        await sube(caso, async () => {
          expect((await caso.enviar(CLAVE)).status).toBe(201);
        }),
      ).toEqual(caso.deja);
    });
  });

  it('el orden de los campos no cambia el contenido', async () => {
    const alReves = Object.fromEntries(Object.entries(INMUEBLE).reverse());
    const una = await conClave(e.post('/inmuebles', INMUEBLE), 'al-reves-01');
    const dos = await conClave(e.post('/inmuebles', alReves), 'al-reves-01');
    expect([idDe(dos), repetida(dos as Respuesta)]).toEqual([
      idDe(una),
      'true',
    ]);
  });

  it('una unidad que no se pudo crear no deja la clave ocupada', async () => {
    const ruta = `/inmuebles/${idDe(await e.post('/inmuebles', INMUEBLE).expect(201))}/unidades`;
    const ajena = `/inmuebles/${idDe(await otro.post('/inmuebles', INMUEBLE).expect(201))}/unidades`;
    for (const [a, cuerpo, status] of [
      [ajena, UNIDAD, 404],
      [ajena, UNIDAD, 404],
      [ruta, { ...UNIDAD, numero_banos: undefined }, 400],
      [ruta, UNIDAD, 201],
    ] as const) {
      await conClave(e.post(a, cuerpo), 'no-se-ocupa-01').expect(status);
    }
  });
});
