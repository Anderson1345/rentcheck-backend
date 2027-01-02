import { ModulesContainer } from '@nestjs/core';
import { getMetadataStorage } from 'class-validator';
import { randomUUID } from 'crypto';
import {
  MAX_CENTAVOS_INT,
  MENSAJE_MAX_CENTAVOS_INT,
} from '../src/common/dinero.constants';
import { AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { Escenario, idDe, type Vinculado } from './helpers/escenario';
import { enDias, primerDiaDelMes } from './helpers/fechas.helper';

const UNO_DE_MAS = MAX_CENTAVOS_INT + 1;
const ENORMES = [1e15 + 1, Number.MAX_SAFE_INTEGER, 1e30];
/** Se guardan en BigInt: admiten más, pero también tienen un máximo. */
const EN_64_BITS = new Set([
  'avaluo_catastral_centavos',
  'valor_comercial_centavos',
  'maximo_centavos',
]);

type Clase = abstract new (...args: never[]) => object;
interface Campo {
  metodo: string;
  ruta: string;
  /** Dónde va dentro del cuerpo o de la consulta; `[]` es una lista. */
  camino: string[];
  enConsulta: boolean;
}
/** Sin tipos en la librería: qué clase lleva dentro cada propiedad con `@Type`. */
const { defaultMetadataStorage } = jest.requireActual<{
  defaultMetadataStorage: {
    findTypeMetadata(
      clase: Clase,
      propiedad: string,
    ): { typeFunction?: () => unknown } | undefined;
  };
}>('class-transformer/cjs/storage');
const METODOS = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'];
/** `RouteParamtypes` de Nest. */
const CUERPO = '3';
const CONSULTA = '4';

const leer = <T>(clave: string, objeto: object, propiedad?: string) =>
  (propiedad
    ? Reflect.getMetadata(clave, objeto, propiedad)
    : Reflect.getMetadata(clave, objeto)) as T | undefined;

/** Los campos de dinero que valida un DTO, también dentro de otros. */
function dineroDe(dto: Clase, antes: string[] = []): string[][] {
  if (antes.length > 6) return [];
  const validados = new Set(
    getMetadataStorage()
      .getTargetValidationMetadatas(dto as never, '', false, false)
      .map((m) => m.propertyName),
  );
  return [...validados].flatMap((propiedad) => {
    if (/centavos/i.test(propiedad)) return [[...antes, propiedad]];
    const tipo = defaultMetadataStorage.findTypeMetadata(dto, propiedad);
    const dentro = tipo?.typeFunction?.();
    if (typeof dentro !== 'function' || dentro === Date) return [];
    const forma = leer<unknown>(
      'design:type',
      dto.prototype as object,
      propiedad,
    );
    return dineroDe(dentro as Clase, [
      ...antes,
      propiedad,
      ...(forma === Array ? ['[]'] : []),
    ]);
  });
}

/**
 * Un valor que no cabe en la columna responde 400 y dice por qué, nunca 500 (BK3 H1). Los campos salen de los
 * controladores: una ruta o un campo nuevos entran solos.
 */
describe('Valor máximo del dinero (BK3 H1)', () => {
  let app: AppDePrueba['app'];
  let prisma: AppDePrueba['prisma'];
  let cerrar: AppDePrueba['cerrar'];
  let e: Escenario;
  let v: Vinculado;
  let campos: Campo[];

  beforeAll(async () => {
    ({ app, prisma, cerrar } = await levantarApp());
    e = await Escenario.crear(app);
    v = await e.vinculado();
    campos = camposDeDinero();
  });
  afterAll(() => cerrar());

  function camposDeDinero(): Campo[] {
    const controladores = [...app.get(ModulesContainer).values()].flatMap((m) =>
      [...m.controllers.values()].map((c) => c.metatype as Clase),
    );
    const hallados = new Map<string, Campo>();
    for (const clase of new Set(controladores)) {
      const proto = clase.prototype as Record<string, object>;
      for (const nombre of Object.getOwnPropertyNames(proto)) {
        if (nombre === 'constructor') continue;
        const manejador = proto[nombre];
        const camino = leer<string>('path', manejador);
        if (camino === undefined) continue;
        const ruta = `/${leer<string>('path', clase) ?? ''}/${camino}`
          .replace(/\/+/g, '/')
          .replace(/(.)\/$/, '$1');
        const metodo = METODOS[leer<number>('method', manejador) ?? 0];
        const tipos = leer<Clase[]>('design:paramtypes', proto, nombre) ?? [];
        const argumentos =
          (Reflect.getMetadata('__routeArguments__', clase, nombre) as
            | Record<string, { index: number; pipes?: { dto?: Clase }[] }>
            | undefined) ?? {};
        for (const [clave, { index, pipes }] of Object.entries(argumentos)) {
          const tipo = clave.split(':')[0];
          if (tipo !== CUERPO && tipo !== CONSULTA) continue;
          // Con `CuerpoEstrictoPipe` el parámetro es una interfaz: la clase la trae el pipe.
          const dto = pipes?.find((p) => p.dto)?.dto ?? tipos[index];
          if (typeof dto !== 'function') continue;
          for (const dentro of dineroDe(dto)) {
            hallados.set(`${metodo} ${ruta} ${dentro.join('.')}`, {
              metodo,
              ruta,
              camino: dentro,
              enConsulta: tipo === CONSULTA,
            });
          }
        }
      }
    }
    return [...hallados.values()];
  }

  const armar = (camino: string[], valor: number): unknown =>
    camino.length === 0
      ? valor
      : camino[0] === '[]'
        ? [armar(camino.slice(1), valor)]
        : { [camino[0]]: armar(camino.slice(1), valor) };

  /** Solo con ese campo: lo demás también falta, pero la respuesta tiene que hablar de este. */
  async function enviar(
    { metodo, ruta, camino, enConsulta }: Campo,
    valor: number,
  ) {
    const url = ruta.replace(/:\w+/g, () => randomUUID());
    const cuerpo = armar(camino, valor) as object;
    const pedir = (token: string) =>
      enConsulta
        ? e.get(`${url}?${camino[0]}=${valor}`, token)
        : metodo === 'PATCH'
          ? e.patch(url, cuerpo, token)
          : e.post(url, cuerpo, token);
    const r = await pedir(e.token);
    return r.status === 401 ? pedir(v.inquilino) : r;
  }

  it('encuentra los campos de todas las rutas', () => {
    const nombres = campos.map(
      ({ metodo, ruta, camino }) => `${metodo} ${ruta} ${camino.join('.')}`,
    );
    expect(nombres).toEqual(
      expect.arrayContaining([
        'POST /contratos canon_centavos',
        'POST /contratos deposito_centavos',
        'PATCH /contratos/:id canon_centavos',
        'POST /inmuebles/:inmuebleId/unidades canon_base_centavos',
        'POST /pagos monto_centavos',
        'POST /contratos/:id/acuerdos cuotas.[].valor_centavos',
        'POST /unidades/:id/precio-sugerido comparables.[].canon_centavos',
      ]),
    );
    expect(campos.length).toBeGreaterThanOrEqual(45);
  });

  it('uno de más y los enormes: 400 en cada campo, y dice el máximo', async () => {
    const mal: string[] = [];
    for (const campo of campos) {
      const nombre = campo.camino.at(-1)!;
      const es64 = EN_64_BITS.has(nombre);
      for (const valor of es64 ? ENORMES.slice(2) : [UNO_DE_MAS, ...ENORMES]) {
        const r = await enviar(campo, valor);
        const { codigo, detalles = [] } = r.body as {
          codigo?: string;
          detalles?: string[];
        };
        const loDice = detalles.some((d) =>
          es64
            ? d.includes(nombre)
            : d === MENSAJE_MAX_CENTAVOS_INT ||
              d.startsWith(`${nombre} must not be greater than`),
        );
        if (r.status !== 400 || codigo !== 'VALIDACION' || !loDice) {
          mal.push(
            `${campo.metodo} ${campo.ruta} ${campo.camino.join('.')} = ${valor}: ${r.status} ${JSON.stringify(detalles)}`,
          );
        }
      }
    }
    expect(mal).toEqual([]);
  });

  it('con el valor máximo la cuenta, el Panel, los pagos y las cuotas siguen respondiendo', async () => {
    const r = await e
      .existente({
        canon_centavos: MAX_CENTAVOS_INT,
        saldo_anterior_centavos: MAX_CENTAVOS_INT,
        cuentas_desde: primerDiaDelMes(-5),
      })
      .expect(201);
    const id = idDe(r);
    const { periodos } = (
      await e.get(`/contratos/${id}/estado-cuenta`).expect(200)
    ).body as { periodos: { periodo: string }[] };
    for (const { periodo } of periodos.slice(0, 3)) {
      await e
        .post(`/contratos/${id}/pagos`, {
          fecha: enDias(0),
          medio: 'TRANSFERENCIA',
          periodo: periodo.slice(0, 10),
          monto_centavos: MAX_CENTAVOS_INT,
        })
        .expect(201);
    }
    const panel = (await e.get('/arrendadores/panel').expect(200)).body as {
      anio: { total_actual_centavos: number };
    };
    // Sumado no cabe en 32 bits, y no tiene que caber: las sumas se hacen en JavaScript.
    expect(panel.anio.total_actual_centavos).toBe(3 * MAX_CENTAVOS_INT);
    // Dos cuotas de lo que falta no caben: 400 y no 500.
    const cuotas = await e.post(`/contratos/${id}/acuerdos/vista-previa`, {
      cubre: [
        { concepto: 'SALDO_ANTERIOR' },
        ...periodos
          // Los dos meses de antes de este: el de este todavía no se debe antes del día de pago.
          .slice(3, 5)
          .map(({ periodo }) => ({ concepto: 'CANON', periodo })),
      ],
      iguales: { cantidad: 2, primera: enDias(5) },
    });
    expect([cuotas.status, (cuotas.body as { codigo: string }).codigo]).toEqual(
      [400, 'CUOTAS_INVALIDAS'],
    );
  });

  it('un aumento que pasa del máximo: 400, en la vista previa y al aplicarlo', async () => {
    const local = await e.existente({
      lugar_nuevo: {
        nombre: 'Local grande',
        direccion: 'Carrera 9 # 1-23',
        ciudad: 'Tunja',
        tipo: 'LOCAL',
      },
      fecha_fin: enDias(200),
      canon_centavos: MAX_CENTAVOS_INT - 100,
    });
    const id = idDe(local);
    await prisma.configuracionIpc.upsert({
      where: { anio: new Date(enDias(0)).getUTCFullYear() - 1 },
      update: {},
      create: {
        anio: new Date(enDias(0)).getUTCFullYear() - 1,
        porcentaje: 5,
      },
    });
    const vista = await e.get(
      `/contratos/${id}/incremento/vista-previa?porcentaje=10`,
    );
    const aplicar = await e.post(`/contratos/${id}/aplicar-incremento`, {
      porcentaje: 10,
    });
    for (const r of [vista, aplicar]) {
      expect([r.status, (r.body as { codigo: string }).codigo]).toEqual([
        400,
        'CANON_SUPERA_MAXIMO',
      ]);
    }
  });
});
