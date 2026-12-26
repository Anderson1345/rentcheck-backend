import { CanalIaFalso } from '../src/ia/canal-falso';
import { ErrorProveedorIa } from '../src/ia/canal-ia.interface';
import { CANAL_IA } from '../src/ia/ia.constants';
import type { EntendidoDto } from '../src/portal/entender/dto';
import { TAREA_ENTENDER } from '../src/portal/entender/entender.service';
import {
  anuncioPublicado,
  type QuienBusca,
  quienBusca,
} from './helpers/anuncio.helper';
import { type AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { Escenario } from './helpers/escenario';

const RUTA = '/portal/entender';
const VARIABLES = ['IA_PROVEEDOR', 'IA_CUOTA_USUARIO_DIA'] as const;

describe('«Dilo con tus palabras» (BK3 H6)', () => {
  const originales = VARIABLES.map((nombre) => process.env[nombre]);
  let prueba: AppDePrueba;
  let e: Escenario;
  let persona: QuienBusca;

  const levantar = async (proveedor: string | undefined) => {
    if (proveedor) process.env.IA_PROVEEDOR = proveedor;
    else delete process.env.IA_PROVEEDOR;
    prueba = await levantarApp();
    e = await Escenario.crear(prueba.app);
    persona = await quienBusca(e);
    await anuncioPublicado(e);
  };
  const pedir = (texto: unknown, token = persona.token) =>
    e.post(RUTA, { texto }, token);
  const entender = async (texto: string) =>
    (await pedir(texto).expect(200)).body as EntendidoDto;

  afterEach(async () => {
    await prueba.prisma.usoIa.deleteMany();
    await prueba.cerrar();
  });
  afterAll(() => {
    VARIABLES.forEach((nombre, i) => {
      if (originales[i] === undefined) delete process.env[nombre];
      else process.env[nombre] = originales[i];
    });
  });

  describe('con la IA apagada', () => {
    beforeEach(() => levantar(undefined));

    it('responde con lo que entendió la función; los filtros sirven tal cual para buscar y para «Avísame»', async () => {
      const respuesta = await entender(
        'Apartamento en suba o niza, 2 habitaciones, hasta un millón seiscientos, con perro y con jacuzzi',
      );
      expect(respuesta).toEqual({
        filtros: {
          tipo: 'APARTAMENTO',
          zonas: ['Suba', 'Niza'],
          habitaciones_minimas: 2,
          maximo_centavos: 160_000_000,
          mascotas: true,
        },
        no_entendido: ['jacuzzi'],
        ia: { usada: false },
      });
      const direccion = new URLSearchParams();
      for (const [campo, valor] of Object.entries(respuesta.filtros)) {
        for (const uno of [valor].flat()) direccion.append(campo, String(uno));
      }
      const busqueda = await e
        .get(`/portal/anuncios?${direccion.toString()}`)
        .expect(200);
      expect(busqueda.body).toMatchObject({ cantidad: 1 });
      // No guarda nada por su cuenta.
      expect(await prueba.prisma.busquedaGuardada.count()).toBe(0);
      await e
        .post(
          '/inquilino/busquedas',
          { ...respuesta.filtros, frecuencia: 'APENAS_SALGA' },
          persona.token,
        )
        .expect(201);
    });

    it('el celular, el correo y la cédula no se leen ni se devuelven; lo de las personas se dice que no se entendió', async () => {
      const respuesta = await entender(
        'Escríbeme al 316 777 8899 o a gertrudis@correo.com, cédula 52.987.654. Somos cristianos con dos hijos',
      );
      expect(respuesta.filtros).toEqual({});
      expect(JSON.stringify(respuesta)).not.toMatch(/\d{3}|correo\.com/);
      expect(respuesta.no_entendido.join()).toContain('cristianos');
    });

    it('hace falta la cuenta de quien busca, y un texto de hasta 300 letras', async () => {
      await e.post(RUTA, { texto: 'casa' }, '').expect(401);
      await e.post(RUTA, { texto: 'casa' }).expect(401);
      for (const cuerpo of [
        {},
        { texto: '   ' },
        { texto: 5 },
        { texto: 'a'.repeat(301) },
        { texto: 'casa', buscar: true },
      ]) {
        const { body } = (await e
          .post(RUTA, cuerpo, persona.token)
          .expect(400)) as { body: unknown };
        expect(body).toMatchObject({ codigo: 'VALIDACION' });
      }
      await pedir('a'.repeat(300)).expect(200);
    });
  });

  describe('con la IA encendida', () => {
    let canal: CanalIaFalso;
    beforeEach(async () => {
      process.env.IA_CUOTA_USUARIO_DIA = '3';
      await levantar('falso');
      canal = prueba.app.get<CanalIaFalso>(CANAL_IA, { strict: false });
    });
    const responde = (...encontrados: object[]) =>
      canal.configurar(TAREA_ENTENDER, { encontrados });

    it('solo se le pregunta lo que faltó, y lo que diga se comprueba con el texto', async () => {
      responde(
        { filtro: 'mascotas', valor: 'SI', frase: 'labrador' },
        { filtro: 'tipo', valor: 'CASA', frase: 'labrador' },
        { filtro: 'maximo_pesos', valor: '900000', frase: 'labrador' },
      );
      expect(
        await entender('Apartamento en Niza para vivir con mi labrador'),
      ).toEqual({
        filtros: { tipo: 'APARTAMENTO', zonas: ['Niza'], mascotas: true },
        no_entendido: [],
        ia: { usada: true },
      });
      expect(canal.llamadas).toHaveLength(1);
      expect(canal.llamadas[0].texto).toBe('- labrador');
    });

    it('no se gasta en lo que ya se entendió, en lo que no tiene filtro ni en lo de las personas', async () => {
      for (const texto of [
        'Apartamento en Niza hasta 2 millones',
        'Casa en Suba, estrato 4 y con dos baños',
        'Somos una pareja venezolana y evangélica con tres hijos',
        'Mi celular es 3167778899',
        'En la calle 80 # 12-34',
      ]) {
        expect((await entender(texto)).ia).toEqual({ usada: false });
      }
      expect(canal.llamadas).toHaveLength(0);
    });

    it('si dice algo fuera de la lista, falla, o se acaba el cupo, queda lo que entendió la función', async () => {
      const solo = {
        filtros: { tipo: 'APARTAMENTO' },
        no_entendido: ['jacuzzi'],
        ia: { usada: false },
      };
      const texto = 'apartamento con jacuzzi';
      canal.configurar(TAREA_ENTENDER, {
        encontrados: [{ filtro: 'hijos', valor: 'NO', frase: 'jacuzzi' }],
      });
      expect(await entender(texto)).toEqual(solo);
      canal.fallar(TAREA_ENTENDER, new ErrorProveedorIa('TIEMPO', 'x'));
      expect(await entender(texto)).toEqual(solo);
      // Con el proveedor ocupado no se hace esperar.
      canal.fallar(TAREA_ENTENDER, new ErrorProveedorIa('CUOTA', 'x', 5_000));
      const inicio = performance.now();
      expect(await entender(texto)).toEqual(solo);
      expect(performance.now() - inicio).toBeLessThan(2_000);

      await prueba.prisma.usoIa.createMany({
        data: Array.from({ length: 3 }, () => ({
          usuario_id: persona.id,
          tarea: TAREA_ENTENDER,
          proveedor: 'falso',
          modelo: 'x',
          resultado: 'OK' as const,
          duracion_ms: 1,
        })),
      });
      responde();
      const antes = canal.llamadas.length;
      expect(await entender(texto)).toEqual(solo);
      expect(canal.llamadas).toHaveLength(antes);
    });

    it('lo que alguien escribió no queda guardado ni en los registros', async () => {
      const escrito: string[] = [];
      const espias = (['log', 'warn', 'error'] as const).map((metodo) =>
        jest
          .spyOn(console, metodo)
          .mockImplementation((...args) => void escrito.push(args.join(' '))),
      );
      const salidas = ([process.stdout, process.stderr] as const).map((s) =>
        jest.spyOn(s, 'write').mockImplementation((trozo) => {
          escrito.push(String(trozo));
          return true;
        }),
      );
      canal.fallar(TAREA_ENTENDER, new ErrorProveedorIa('SERVIDOR', 'x'));
      await entender('algo con xilofono, somos una pareja con dos hijos');
      [...espias, ...salidas].forEach((espia) => espia.mockRestore());
      expect(escrito.join('\n')).not.toMatch(/xilofono|hijos/);
      const usos = await prueba.prisma.usoIa.findMany();
      expect(usos.length).toBeGreaterThan(0);
      expect(JSON.stringify(usos)).not.toMatch(/xilofono|hijos/);
    });
  });
});
