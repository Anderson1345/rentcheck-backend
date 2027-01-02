import type {
  AlDiaDto,
  FacturaServicioDto,
  ServiciosDeUnidadDto,
} from '../src/servicio/dto/servicio.dto';
import {
  AppDePrueba,
  BucketEnMemoria,
  levantarApp,
} from './helpers/app-de-prueba';
import { archivoDePrueba, TEXTO_PLANO } from './helpers/archivos.helper';
import { Escenario, idDe, Vinculado } from './helpers/escenario';
import { enDias, primerDiaDelMes } from './helpers/fechas.helper';
import { esperarSinCamposSensibles } from './helpers/sin-campos-sensibles';

const cuerpo = <T>(respuesta: { body: unknown }) => respuesta.body as T;
const codigoDe = (respuesta: { body: unknown }) =>
  (respuesta.body as { codigo: string }).codigo;
const mes = (n = 0) => primerDiaDelMes(n).slice(0, 7);
const VALOR = 8_500_000;

describe('Servicios y tablero del mes (BK1 F9)', () => {
  let entorno: AppDePrueba;
  let bucket: BucketEnMemoria;
  let e: Escenario;
  let k: Vinculado;
  let unidad: string;
  let inmuebleId: string;

  beforeAll(async () => {
    entorno = await levantarApp();
    ({ bucket } = entorno);
  });
  afterAll(() => entorno.cerrar());
  beforeEach(async () => {
    e = await Escenario.crear(entorno.app);
    k = await e.vinculado();
    ({ unidad, inmuebleId } = await lugarDe(k.id));
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  async function lugarDe(contratoId: string) {
    const c = await entorno.prisma.contrato.findUniqueOrThrow({
      where: { id: contratoId },
      select: { unidad: { select: { id: true, inmueble_id: true } } },
    });
    return {
      inmuebleId: c.unidad.inmueble_id,
      unidad: `/inmuebles/${c.unidad.inmueble_id}/unidades/${c.unidad.id}`,
    };
  }
  const configurar = (
    modos: Record<string, string>,
    desde?: string,
    donde = unidad,
  ) =>
    e.post(`${donde}/servicios`, {
      servicios: Object.entries(modos).map(([servicio, modo]) => ({
        servicio,
        modo,
      })),
      desde,
    });
  const ruta = (rol: 'A' | 'I', id = k.id) =>
    rol === 'A' ? `/contratos/${id}` : `/inquilino/contratos/${id}`;
  const token = (rol: 'A' | 'I') => (rol === 'A' ? e.token : k.inquilino);

  function subirEn(
    donde: string,
    conToken: string,
    datos: Record<string, string | number> = {},
    archivos: string[] = [],
    clave?: string,
  ) {
    const peticion = e.subir(donde, conToken);
    if (clave) void peticion.set('Idempotency-Key', clave);
    const campos = {
      servicio: 'AGUA',
      mes: mes(),
      valor_centavos: VALOR,
      ...datos,
    };
    for (const [c, v] of Object.entries(campos))
      void peticion.field(c, String(v));
    for (const campo of archivos) {
      void peticion.attach(campo, archivoDePrueba('png', campo), {
        filename: 'f.png',
        contentType: 'image/png',
      });
    }
    return peticion;
  }
  const subir = (
    rol: 'A' | 'I',
    datos: Record<string, string | number> = {},
    archivos: string[] = [],
    clave?: string,
  ) =>
    subirEn(
      `${ruta(rol)}/facturas-servicio`,
      token(rol),
      datos,
      archivos,
      clave,
    );
  const alDia = async (rol: 'A' | 'I', deMes?: string) =>
    cuerpo<AlDiaDto>(
      await e
        .get(`${ruta(rol)}/al-dia${deMes ? `?mes=${deMes}` : ''}`, token(rol))
        .expect(200),
    );
  const agua = async (rol: 'A' | 'I' = 'I', deMes?: string) =>
    (await alDia(rol, deMes)).servicios.find((s) => s.servicio === 'AGUA');
  const sinUrls = (tablero: AlDiaDto) =>
    JSON.parse(
      JSON.stringify(tablero, (clave, valor: unknown) =>
        clave.endsWith('_url') ? valor !== null : valor,
      ),
    ) as unknown;
  const pagar = (rol: 'A' | 'I', id: string, datos: object = {}) =>
    e.post(
      rol === 'A'
        ? `/facturas-servicio/${id}/pago`
        : `${ruta('I')}/facturas-servicio/${id}/pago`,
      datos,
      token(rol),
    );
  const anular = (rol: 'A' | 'I', id: string, datos: object) =>
    e.post(
      rol === 'A'
        ? `/facturas-servicio/${id}/anular`
        : `${ruta('I')}/facturas-servicio/${id}/anular`,
      datos,
      token(rol),
    );

  describe('quién paga', () => {
    it('sin servicios configurados responde solo el arriendo', async () => {
      const tablero = await alDia('A');
      expect(tablero.servicios).toEqual([]);
      expect(tablero.mes).toBe(mes());
      expect(tablero.arriendo.dicho_por).toBeNull();
    });

    it('cambiar desde el mes que viene no cambia este, ni cuando ya pasó', async () => {
      await configurar({ AGUA: 'QUIEN_VIVE_AHI' }).expect(200);
      await subir('A').expect(201);
      const antes = await agua('I');
      expect(antes).toMatchObject({ modo: 'QUIEN_VIVE_AHI', estado: 'FALTA' });
      const vista = cuerpo<ServiciosDeUnidadDto>(
        await configurar({ AGUA: 'VA_EN_EL_ARRIENDO' }, mes(1)).expect(200),
      ).servicios.find((s) => s.servicio === 'AGUA');
      expect(vista?.actual?.modo).toBe('QUIEN_VIVE_AHI');
      expect(vista?.proximos).toEqual([
        { modo: 'VA_EN_EL_ARRIENDO', numero_cuenta: null, desde: mes(1) },
      ]);

      const despues = new Date(`${mes(1)}-15T15:00:00Z`);
      const esteMes = mes();
      const elQueViene = mes(1);
      jest.useFakeTimers({
        now: despues,
        doNotFake: [
          'hrtime',
          'nextTick',
          'performance',
          'queueMicrotask',
          'requestAnimationFrame',
          'cancelAnimationFrame',
          'requestIdleCallback',
          'cancelIdleCallback',
          'setImmediate',
          'clearImmediate',
          'setInterval',
          'clearInterval',
          'setTimeout',
          'clearTimeout',
        ],
      });
      // Las sesiones de antes ya vencieron.
      k = { ...k, inquilino: await entrar(k) };
      e = await otraSesion(e);
      const { facturas: f1, ...mesViejo } = (await agua('I', esteMes))!;
      const { facturas: f0, ...original } = antes!;
      expect(mesViejo).toEqual(original);
      expect(f1.map((f) => f.id)).toEqual(f0.map((f) => f.id));
      expect(await agua('I', elQueViene)).toMatchObject({
        modo: 'VA_EN_EL_ARRIENDO',
        estado: 'NO_LE_TOCA',
      });
    });

    it('rechaza un mes pasado, repartir la administración y un servicio repetido', async () => {
      expect(
        codigoDe(await configurar({ AGUA: 'NO_HAY' }, mes(-1)).expect(400)),
      ).toBe('MES_PASADO');
      expect(
        codigoDe(
          await configurar({ ADMINISTRACION: 'SE_REPARTE' }).expect(400),
        ),
      ).toBe('ADMINISTRACION_NO_SE_REPARTE');
      await e
        .post(`${unidad}/servicios`, {
          servicios: [
            { servicio: 'AGUA', modo: 'NO_HAY' },
            { servicio: 'AGUA', modo: 'SE_REPARTE' },
          ],
        })
        .expect(400);
      expect(await entorno.prisma.servicioUnidad.count()).toBe(
        await entorno.prisma.servicioUnidad.count({
          where: { unidad: { inmueble_id: { not: inmuebleId } } },
        }),
      );
    });

    it('repetir lo mismo no agrega nada, y el inquilino ve el número de cuenta solo de lo que paga', async () => {
      const servicios = [
        { servicio: 'AGUA', modo: 'QUIEN_VIVE_AHI', numero_cuenta: '12-34' },
        { servicio: 'LUZ', modo: 'VA_EN_EL_ARRIENDO', numero_cuenta: '99' },
      ];
      for (let i = 0; i < 2; i += 1) {
        await e.post(`${unidad}/servicios`, { servicios }).expect(200);
      }
      const filas = await entorno.prisma.servicioUnidad.count({
        where: { unidad: { inmueble_id: inmuebleId } },
      });
      expect(filas).toBe(2);
      const ver = async (rol: 'A' | 'I') =>
        cuerpo<ServiciosDeUnidadDto>(
          await e
            .get(
              rol === 'A' ? `${unidad}/servicios` : `${ruta('I')}/servicios`,
              token(rol),
            )
            .expect(200),
        ).servicios.map((s) => s.actual?.numero_cuenta ?? null);
      expect(await ver('A')).toEqual(['1234', '99', null, null, null]);
      expect(await ver('I')).toEqual(['1234', null, null, null, null]);
    });
  });

  describe('facturas', () => {
    beforeEach(() =>
      configurar({
        AGUA: 'QUIEN_VIVE_AHI',
        LUZ: 'SE_REPARTE',
        GAS: 'VA_EN_EL_ARRIENDO',
        INTERNET: 'NO_HAY',
      }).expect(200),
    );

    it('sin factura es «sin recibo», nunca una deuda; con ella sin pagar, falta', async () => {
      const estados = async () =>
        Object.fromEntries(
          (await alDia('I')).servicios.map((s) => [s.servicio, s.estado]),
        );
      expect(await estados()).toEqual({
        AGUA: 'SIN_RECIBO',
        LUZ: 'SIN_RECIBO',
        GAS: 'NO_LE_TOCA',
        INTERNET: 'NO_LE_TOCA',
      });
      expect((await agua())?.valor_centavos).toBeNull();
      await subir('A', { deuda_anterior_centavos: 5_000_000 }).expect(201);
      const falta = await agua();
      // La deuda vieja va aparte.
      expect(falta).toMatchObject({ estado: 'FALTA', valor_centavos: VALOR });
      expect(falta?.facturas[0].deuda_anterior_centavos).toBe(5_000_000);
      expect(sinUrls(await alDia('A'))).toEqual(sinUrls(await alDia('I')));
    });

    it('subirla ya pagada en un paso: con comprobante queda pagada y las dos partes lo ven', async () => {
      const factura = cuerpo<FacturaServicioDto>(
        await subir('I', { pagada_en: enDias(0) }, [
          'foto',
          'comprobante',
        ]).expect(201),
      );
      expect(factura).toMatchObject({
        estado: 'PAGADO',
        subida_por: 'INQUILINO',
        pago_anotado_por: 'INQUILINO',
        con_comprobante: true,
      });
      expect(factura.foto_url).toBeTruthy();
      expect(factura.comprobante_url).toBeTruthy();
      esperarSinCamposSensibles(factura);
      expect(await agua('A')).toMatchObject({
        estado: 'PAGADO',
        dicho_por: 'INQUILINO',
        con_comprobante: true,
      });
      expect(codigoDe(await pagar('I', factura.id, {}).expect(409))).toBe(
        'FACTURA_YA_PAGADA',
      );
    });

    it('lo que dice el inquilino sin comprobante queda por confirmar hasta que el arrendador lo confirma', async () => {
      const id = idDe(await subir('I').expect(201));
      expect(codigoDe(await pagar('I', id).expect(400))).toBe(
        'FECHA_DE_PAGO_REQUERIDA',
      );
      await pagar('I', id, { pagada_en: enDias(1) }).expect(400);
      await pagar('I', id, { pagada_en: enDias(0) }).expect(200);
      expect(await agua('A')).toMatchObject({
        estado: 'POR_CONFIRMAR',
        dicho_por: 'INQUILINO',
        con_comprobante: false,
      });
      await pagar('I', id, { pagada_en: enDias(0) }).expect(409);
      const confirmada = cuerpo<FacturaServicioDto>(
        await pagar('A', id).expect(200),
      );
      // Sigue diciendo quién lo dijo primero.
      expect(confirmada).toMatchObject({
        estado: 'PAGADO',
        pago_anotado_por: 'INQUILINO',
      });
      expect(
        codigoDe(await anular('I', id, { motivo: 'REPETIDA' }).expect(409)),
      ).toBe('FACTURA_NO_SE_PUEDE_ANULAR');
    });

    it('la misma factura no entra dos veces, ni al tiempo; una parecida pregunta', async () => {
      const datos = { numero_cuenta: '10-20', numero_factura: 'F 77' };
      const juntas = await Promise.all([
        subir('A', datos),
        subir('I', { ...datos, numero_cuenta: '1020' }),
      ]);
      expect(juntas.map((r) => r.status).sort()).toEqual([201, 409]);
      const repetida = await subir('A', {
        ...datos,
        valor_centavos: 1,
        confirmar_repetida: 'true',
      }).expect(409);
      expect(codigoDe(repetida)).toBe('FACTURA_REPETIDA');

      expect(codigoDe(await subir('I').expect(409))).toBe(
        'POSIBLE_FACTURA_REPETIDA',
      );
      await subir('I', { confirmar_repetida: 'true' }).expect(201);
      expect((await agua())?.valor_centavos).toBe(VALOR * 2);
      // Otro número es otra factura aunque valga lo mismo… salvo que haya una sin número.
      expect(
        codigoDe(await subir('A', { numero_factura: 'F78' }).expect(409)),
      ).toBe('POSIBLE_FACTURA_REPETIDA');
    });

    it('el número sale como se escribió y se compara sin guiones; una de antes sale como estaba (BK4 J1)', async () => {
      const id = idDe(
        await subir('I', { numero_factura: ' G-1 ' }).expect(201),
      );
      const numeros = async () => [
        (await agua('A'))?.facturas[0].numero_factura,
        cuerpo<FacturaServicioDto[]>(
          await e.get(`/inmuebles/${inmuebleId}/facturas-servicio`).expect(200),
        )[0].numero_factura,
        // «Mis datos», de las dos partes.
        ...(await Promise.all(
          [
            e.get('/cuenta/mis-datos'),
            e.get('/cuenta/mis-datos', k.inquilino),
          ].map(
            async (r) =>
              /"numero_factura":"([^"]*)"/.exec(
                (await r.expect(200)).text,
              )?.[1],
          ),
        )),
      ];
      expect(await numeros()).toEqual(['G-1', 'G-1', 'G-1', 'G-1']);
      for (const igual of ['G1', 'g 1', 'G.1']) {
        expect(
          codigoDe(
            await subir('A', {
              numero_factura: igual,
              confirmar_repetida: 'true',
            }).expect(409),
          ),
        ).toBe('FACTURA_REPETIDA');
      }
      await entorno.prisma.facturaServicio.update({
        where: { id },
        data: { numero_factura_escrito: null },
      });
      expect(await numeros()).toEqual(['G1', 'G1', 'G1', 'G1']);
      // Solo signos no es un número.
      const nada = cuerpo<FacturaServicioDto>(
        await subir('A', {
          numero_factura: '-',
          confirmar_repetida: 'true',
        }).expect(201),
      );
      expect(nada.numero_factura).toBeNull();
    });

    it('con la misma clave no se duplica; con otro contenido, 422', async () => {
      const clave = `clave-${Date.now()}`;
      const una = await subir('I', {}, ['foto'], clave).expect(201);
      const otra = await subir('I', {}, ['foto'], clave).expect(201);
      expect(idDe(otra)).toBe(idDe(una));
      expect(otra.headers['idempotent-replayed']).toBe('true');
      await subir('I', { valor_centavos: 5 }, ['foto'], clave).expect(422);
      expect((await agua())?.facturas).toHaveLength(1);
    });

    it('anular no borra: sale del tablero, se puede volver a subir y queda en la lista del inmueble', async () => {
      const datos = { numero_factura: 'X1' };
      const id = idDe(await subir('I', datos).expect(201));
      expect(
        codigoDe(await anular('I', id, { motivo: 'OTRO' }).expect(400)),
      ).toBe('MENSAJE_REQUERIDO');
      await anular('I', id, { motivo: 'VALOR_EQUIVOCADO' }).expect(200);
      expect((await agua())?.estado).toBe('SIN_RECIBO');
      expect(codigoDe(await pagar('A', id).expect(409))).toBe(
        'FACTURA_ANULADA',
      );
      await subir('I', datos).expect(201);
      const lista = cuerpo<FacturaServicioDto[]>(
        await e.get(`/inmuebles/${inmuebleId}/facturas-servicio`).expect(200),
      );
      expect(lista.map((f) => f.motivo_anulacion)).toEqual([
        null,
        'VALOR_EQUIVOCADO',
      ]);
    });

    it('un archivo que no es lo que dice no sube nada, y si la base no acepta no quedan archivos', async () => {
      const archivos = bucket.archivos.size;
      await e
        .subir(`${ruta('I')}/facturas-servicio`, k.inquilino)
        .field('servicio', 'AGUA')
        .field('mes', mes())
        .field('valor_centavos', '100')
        .attach('foto', TEXTO_PLANO, {
          filename: 'f.png',
          contentType: 'image/png',
        })
        .expect(415);
      expect(codigoDe(await subir('I', {}, ['comprobante']).expect(400))).toBe(
        'FECHA_DE_PAGO_REQUERIDA',
      );
      const id = idDe(await subir('A', { pagada_en: enDias(0) }).expect(201));
      await e
        .subir(`/facturas-servicio/${id}/pago`)
        .attach('comprobante', archivoDePrueba('png', 'x'), {
          filename: 'c.png',
          contentType: 'image/png',
        })
        .expect(409);
      expect(bucket.archivos.size).toBe(archivos);
    });
  });

  describe('quién puede', () => {
    it('el inquilino solo sube la de su unidad y solo lo que le toca', async () => {
      await configurar({
        AGUA: 'SE_REPARTE',
        GAS: 'VA_EN_EL_ARRIENDO',
      }).expect(200);
      for (const servicio of ['AGUA', 'GAS', 'LUZ']) {
        expect(codigoDe(await subir('I', { servicio }).expect(409))).toBe(
          'SERVICIO_NO_CORRESPONDE',
        );
      }
      await subir('A', { servicio: 'GAS' }).expect(201);
      await subir('A', { servicio: 'AGUA' }).expect(409);
      const compartidas = `/inmuebles/${inmuebleId}/facturas-servicio`;
      const compartida = cuerpo<FacturaServicioDto>(
        await subirEn(compartidas, e.token).expect(201),
      );
      expect(compartida.compartida).toBe(true);
      await subirEn(compartidas, e.token, { servicio: 'LUZ' }).expect(409);
      await subirEn(compartidas, k.inquilino).expect(401);
      // Compartida y sin repartir: a quien vive ahí todavía no se le dice que falte nada.
      expect(await agua()).toMatchObject({
        estado: 'SIN_RECIBO',
        facturas: [],
      });
      const suya = `${ruta('I')}/facturas-servicio/${compartida.id}`;
      await e.post(`${suya}/pago`, {}, k.inquilino).expect(404);
      await e
        .post(`${suya}/anular`, { motivo: 'REPETIDA' }, k.inquilino)
        .expect(404);
    });

    it('nadie ve ni toca lo de otra unidad, otro arriendo u otro dueño', async () => {
      await configurar({ AGUA: 'QUIEN_VIVE_AHI' }).expect(200);
      const id = idDe(
        await subir('A', { numero_factura: 'SECRETA' }).expect(201),
      );
      const vecino = await e.vinculado();
      const lugar = await lugarDe(vecino.id);
      await configurar(
        { AGUA: 'QUIEN_VIVE_AHI' },
        undefined,
        lugar.unidad,
      ).expect(200);
      const otro = await Escenario.crear(entorno.app);

      await e.get(`${ruta('I')}/al-dia`, vecino.inquilino).expect(404);
      await e.get(`${ruta('I')}/servicios`, vecino.inquilino).expect(404);
      for (const base of [ruta('I'), ruta('I', vecino.id)]) {
        await e
          .post(
            `${base}/facturas-servicio/${id}/pago`,
            { pagada_en: enDias(0) },
            vecino.inquilino,
          )
          .expect(404);
      }
      const suyo = cuerpo<AlDiaDto>(
        await e
          .get(`${ruta('I', vecino.id)}/al-dia`, vecino.inquilino)
          .expect(200),
      );
      expect(suyo.servicios[0]).toMatchObject({
        estado: 'SIN_RECIBO',
        facturas: [],
      });
      for (const r of [
        `${ruta('A')}/al-dia`,
        `${unidad}/servicios`,
        `/inmuebles/${inmuebleId}/facturas-servicio`,
      ]) {
        await otro.get(r).expect(404);
      }
      await otro.post(`/facturas-servicio/${id}/pago`).expect(404);
      await otro
        .post(`/facturas-servicio/${id}/anular`, { motivo: 'REPETIDA' })
        .expect(404);
      await subirEn(`${ruta('A')}/facturas-servicio`, otro.token).expect(404);
    });

    it('un mes de antes de entrar, o que no ha llegado, no es de este arriendo', async () => {
      await configurar({ AGUA: 'QUIEN_VIVE_AHI' }).expect(200);
      const pedir = async (m: string) =>
        codigoDe(
          await e.get(`${ruta('I')}/al-dia?mes=${m}`, k.inquilino).expect(400),
        );
      expect(await pedir(mes(-6))).toBe('MES_FUERA_DEL_CONTRATO');
      expect(await pedir(mes(1))).toBe('MES_FUTURO');
      expect(await pedir('2026-13')).toBe('VALIDACION');
      expect(codigoDe(await subir('I', { mes: mes(-6) }).expect(400))).toBe(
        'MES_FUERA_DEL_CONTRATO',
      );
    });
  });

  it('el arriendo: por confirmar mientras no se apruebe o esté en desacuerdo, y pagado al aprobarse', async () => {
    const existente = await e.existenteVinculado();
    k = existente;
    const arriendo = async () => (await alDia('I')).arriendo;
    expect(await arriendo()).toMatchObject({
      estado: 'FALTA',
      valor_centavos: 1_000_000,
      pagado_centavos: 0,
    });
    const pago = idDe(
      await e.reportar(k, { medio: 'EFECTIVO', foto: false }).expect(201),
    );
    expect(await arriendo()).toMatchObject({
      estado: 'POR_CONFIRMAR',
      dicho_por: 'INQUILINO',
      con_comprobante: false,
      pagado_centavos: 0,
    });
    await e.patch(`/pagos/${pago}/aprobar`).expect(200);
    expect(await arriendo()).toMatchObject({
      estado: 'PAGADO',
      pagado_centavos: 1_000_000,
    });
    await entorno.prisma.desacuerdo.create({
      data: {
        contrato_id: k.id,
        pago_id: pago,
        tipo: 'NO_LO_ENTREGUE',
        abierto_por: 'INQUILINO',
      },
    });
    expect(await arriendo()).toMatchObject({
      estado: 'POR_CONFIRMAR',
      pagado_centavos: 0,
    });
  });

  it('una unidad con servicios y sin contratos se puede eliminar; un inmueble con facturas, no', async () => {
    const c = await e.contrato();
    const lugar = await lugarDe(c.id);
    const sola = idDe(
      await e
        .post(`/inmuebles/${lugar.inmuebleId}/unidades`, {
          nombre: 'Local 2',
          tipo: 'PARQUEADERO',
          canon_base_centavos: 100,
          acepta_mascotas: false,
          uso_permitido: 'COMERCIAL',
        })
        .expect(201),
    );
    const donde = `/inmuebles/${lugar.inmuebleId}/unidades/${sola}`;
    await configurar({ LUZ: 'SE_REPARTE' }, undefined, donde).expect(200);
    await subirEn(`/inmuebles/${lugar.inmuebleId}/facturas-servicio`, e.token, {
      servicio: 'LUZ',
    }).expect(201);
    await e.eliminar(donde).expect(200);
    const vacio = await entorno.prisma.inmueble.create({
      data: {
        arrendador_id: e.arrendadorId,
        direccion: 'Calle 9',
        ciudad: 'Tunja',
      },
    });
    await entorno.prisma.facturaServicio.create({
      data: {
        inmueble_id: vacio.id,
        servicio: 'LUZ',
        mes: new Date(`${mes()}-01T00:00:00Z`),
        valor_centavos: 1,
        subida_por: 'ARRENDADOR',
        creado_en: new Date(),
      },
    });
    expect(
      codigoDe(await e.eliminar(`/inmuebles/${vacio.id}`).expect(409)),
    ).toBe('INMUEBLE_CON_FACTURAS');
  });

  async function entrar({ id }: Vinculado) {
    const { inquilino } = await entorno.prisma.contrato.findUniqueOrThrow({
      where: { id },
      select: { inquilino: { select: { correo: true } } },
    });
    return sesion('/auth/inquilino/login', inquilino.correo!, 'clave1234');
  }
  async function otraSesion(escenario: Escenario) {
    const { correo } = await entorno.prisma.arrendador.findUniqueOrThrow({
      where: { id: escenario.arrendadorId },
      select: { correo: true },
    });
    const nuevo = await sesion('/auth/arrendador/login', correo, 'clave123');
    return Object.assign(Object.create(Escenario.prototype) as Escenario, {
      ...escenario,
      token: nuevo,
    });
  }
  async function sesion(r: string, correo: string, contrasena: string) {
    return (
      (await e.post(r, { correo, contrasena }).expect(200)).body as {
        access_token: string;
      }
    ).access_token;
  }
});
