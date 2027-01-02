import { Test } from '@nestjs/testing';
import type { TipoAlerta, TipoHecho } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { PagosEnLineaService } from '../src/pagos-en-linea/pagos-en-linea.service';
import { type AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { Escenario, idDe, type Vinculado } from './helpers/escenario';
import { enDias, primerDiaDelMes } from './helpers/fechas.helper';
import {
  codigoDe,
  configurar,
  encender,
  Pagina,
  type PagoEnLinea,
  QuienPaga,
} from './pago-en-linea.datos';

const CANON = 1_000_000;
const SALDO = 500_000;

const TIPOS: TipoHecho[] = [
  'PAGO_EN_LINEA_EMPEZADO',
  'PAGO_EN_LINEA_NO_PASO',
  'PAGO_EN_LINEA_APROBADO',
  'PAGO_EN_LINEA_POR_ACLARAR',
  'PAGO_EN_LINEA_DEVUELTO',
];

describe('Pago en línea de prueba, con la pasarela de mentira (BK4 J6)', () => {
  let prueba: AppDePrueba;
  /** El mismo servidor y la misma base, con PAGOS_EN_LINEA sin definir. */
  let apagada: AppDePrueba;
  let e: Escenario;

  beforeAll(async () => {
    configurar();
    apagada = await levantarApp();
    configurar('de_mentira');
    prueba = await levantarApp();
    e = await Escenario.crear(prueba.app);
    await encender(e);
  });
  afterAll(async () => {
    configurar();
    await apagada.cerrar();
    await prueba.cerrar();
  });

  /** Debe un saldo de antes y por lo menos tres meses. */
  const conDeuda = () =>
    e.existenteVinculado({
      cuentas_desde: primerDiaDelMes(-3),
      saldo_anterior_centavos: SALDO,
    });
  const paga = (v: Vinculado) => new QuienPaga(e, v);
  const pagina = (p: PagoEnLinea, app = prueba.app) =>
    new Pagina(app, p.direccion_para_pagar!);
  const intento = (id: string) =>
    prueba.prisma.intentoPagoEnLinea.findUniqueOrThrow({ where: { id } });
  const pagosDe = (contrato_id: string) =>
    prueba.prisma.pago.findMany({
      where: { contrato_id },
      orderBy: { creado_en: 'asc' },
    });
  const anotar = (v: Vinculado, datos: object) =>
    e.post(`/contratos/${v.id}/pagos`, {
      fecha: enDias(0),
      medio: 'EFECTIVO',
      ...datos,
    });
  const cuenta = async (v: Vinculado) =>
    (await e.get(`/contratos/${v.id}/estado-cuenta`).expect(200)).body as {
      estadoPago: string;
      periodos: { periodo: string; estado: string; aPagarCentavos: number }[];
      saldo_anterior: { pendiente: number } | null;
    };
  const vencer = (id: string) =>
    prueba.prisma.intentoPagoEnLinea.update({
      where: { id },
      data: { vence_en: new Date(Date.now() - 1000) },
    });
  const hechos = async (contrato_id: string) =>
    (
      await prueba.prisma.hecho.findMany({
        where: { contrato_id, tipo: { in: TIPOS } },
        orderBy: { secuencia: 'asc' },
      })
    ).map((h) => h.tipo);
  const alertas = (contrato_id: string, tipo: TipoAlerta) =>
    prueba.prisma.alerta.findMany({
      where: { contrato_id, tipo },
    });

  it('el valor lo pone el servidor, y al aprobarse queda un pago de prueba con recibo, hecho y avisos', async () => {
    const v = await conDeuda();
    const mes = primerDiaDelMes(-3);
    await anotar(v, { periodo: mes, monto_centavos: 300_000 }).expect(201);
    const p = await paga(v).empezar({
      periodo: mes,
      monto_centavos: 1,
      valor_centavos: 1,
      es_de_prueba: false,
    });
    expect(p).toMatchObject({
      estado: 'CREADO',
      concepto: 'CANON',
      periodo: mes,
      valor_centavos: CANON - 300_000,
      se_puede_cancelar: true,
      pago_id: null,
      de_prueba: true,
    });
    const faltan = new Date(p.vence_en).getTime() - Date.now();
    expect(faltan).toBeGreaterThan(29 * 60_000);
    expect(faltan).toBeLessThanOrEqual(30 * 60_000);

    await pagina(p).enviar().expect(303).expect('Location', '/pago-de-prueba');
    const visto = await paga(v).ver(p.id);
    expect(visto).toMatchObject({ estado: 'APROBADO', por_aclarar: null });
    const pago = await prueba.prisma.pago.findUniqueOrThrow({
      where: { id: visto.pago_id! },
      include: { documento_emitido: true },
    });
    expect(pago).toMatchObject({
      estado: 'APROBADO',
      medio: 'EN_LINEA',
      es_de_prueba: true,
      monto_centavos: 700_000,
      concepto: 'CANON',
      registrado_por: 'INQUILINO',
    });
    expect(pago.documento_emitido).not.toBeNull();
    const estado = (await cuenta(v)).periodos.find((x) =>
      x.periodo.startsWith(mes),
    );
    expect(estado?.estado).toBe('PAGADO');
    expect(await hechos(v.id)).toEqual([
      'PAGO_EN_LINEA_EMPEZADO',
      'PAGO_EN_LINEA_APROBADO',
    ]);
    const avisos = await alertas(v.id, 'PAGO_EN_LINEA_APROBADO');
    expect(avisos.map((a) => a.arrendador_id !== null).sort()).toEqual([
      false,
      true,
    ]);
    expect(avisos[0].mensaje).toContain('no entró plata de verdad');
    for (const ruta of [`/pagos/${pago.id}`, `/pagos?contratoId=${v.id}`]) {
      expect(JSON.stringify((await e.get(ruta).expect(200)).body)).toContain(
        '"es_de_prueba":true',
      );
    }
  });

  it('se paga cualquiera de las cuatro cosas, por lo que falta de cada una', async () => {
    const v = await conDeuda();
    const saldo = await paga(v).empezar({ concepto: 'SALDO_ANTERIOR' });
    expect(saldo.valor_centavos).toBe(SALDO);
    await pagina(saldo).enviar().expect(303);
    expect((await cuenta(v)).saldo_anterior?.pendiente).toBe(0);

    // Un cobro de un arreglo que aceptó.
    const solicitud = idDe(
      await e
        .post(`/contratos/${v.id}/arreglos`, {
          descripcion: 'Se cambió la chapa',
          costo_centavos: 80_000,
          resuelta_el: enDias(0),
        })
        .expect(201),
    );
    await e
      .post(`/solicitudes-mantenimiento/${solicitud}/cobros`, {
        sentido: 'LO_PAGA_EL_INQUILINO',
        valor_centavos: 50_000,
        motivo: 'Fue un descuido',
      })
      .expect(201);
    const cobro = await prueba.prisma.cobroArreglo.findFirstOrThrow({
      where: { solicitud_id: solicitud },
    });
    await e
      .post(
        `/inquilino/solicitudes/${solicitud}/cobros/${cobro.id}/respuesta`,
        { respuesta: 'ACEPTO' },
        v.inquilino,
      )
      .expect(200);
    const arreglo = await paga(v).empezar({
      concepto: 'ARREGLO',
      cobro_arreglo_id: cobro.id,
    });
    expect(arreglo.valor_centavos).toBe(50_000);
    await pagina(arreglo).enviar().expect(303);

    // Una cuota de un acuerdo por lo demás. La última lo cumple.
    const cubre = (
      (await e.get(`/contratos/${v.id}/acuerdos`).expect(200)).body as {
        se_puede_cubrir: { concepto: string; periodo: string | null }[];
      }
    ).se_puede_cubrir.map(({ concepto, periodo }) => ({ concepto, periodo }));
    const acuerdo = (
      await e
        .post(
          `/inquilino/contratos/${v.id}/acuerdos`,
          { cubre, iguales: { cantidad: 2, primera: enDias(5) } },
          v.inquilino,
        )
        .expect(201)
    ).body as {
      id: string;
      cuotas: { id: string; valor_centavos: number }[];
    };
    await e
      .post(`/contratos/${v.id}/acuerdos/${acuerdo.id}/aceptar`, {
        entiendo: true,
      })
      .expect(200);
    const enOrden = { concepto: 'CUOTA_ACUERDO' };
    expect(
      codigoDe(
        await paga(v)
          .pedir({ ...enOrden, cuota_id: acuerdo.cuotas[1].id })
          .expect(409),
      ),
    ).toBe('CUOTA_ANTERIOR_PENDIENTE');
    expect(
      codigoDe(
        await paga(v)
          .pedir({ periodo: primerDiaDelMes(-3) })
          .expect(409),
      ),
    ).toBe('MES_EN_ACUERDO');
    for (const { id, valor_centavos } of acuerdo.cuotas) {
      const cuota = await paga(v).empezar({ ...enOrden, cuota_id: id });
      expect(cuota.valor_centavos).toBe(valor_centavos);
      await pagina(cuota).enviar().expect(303);
    }
    expect(
      await prueba.prisma.acuerdoPago.findUniqueOrThrow({
        where: { id: acuerdo.id },
      }),
    ).toMatchObject({ estado: 'CUMPLIDO' });
    expect((await cuenta(v)).estadoPago).not.toBe('en_mora');
    expect((await paga(v).lista()).pagos).toHaveLength(4);
  });

  it('los mismos errores que `POST /pagos`', async () => {
    const v = await conDeuda();
    const otro = await conDeuda();
    for (const [cuerpo, estado, codigo] of [
      [{ periodo: '2001-01-01' }, 400, 'PERIODO_INVALIDO'],
      [{ concepto: 'ARREGLO' }, 400, 'COBRO_INVALIDO'],
      [{ concepto: 'CUOTA_ACUERDO' }, 400, 'CUOTA_INVALIDA'],
      [{ concepto: 'NADA' }, 400, 'VALIDACION'],
      [
        {
          concepto: 'ARREGLO',
          cobro_arreglo_id: '7b0f0b1e-0000-4000-8000-000000000000',
        },
        409,
        'SIN_COBRO_POR_PAGAR',
      ],
    ] as const) {
      const aqui = await paga(v).pedir(cuerpo).expect(estado);
      expect(codigoDe(aqui)).toBe(codigo);
      const alla = await e.reportar(v, {
        monto_centavos: '1',
        ...cuerpo,
      } as Record<string, string>);
      expect([alla.status, codigoDe(alla)]).toEqual([estado, codigo]);
    }
    await paga(v).empezar({ concepto: 'SALDO_ANTERIOR' });
    const ajeno = `/inquilino/contratos/${v.id}/pago-en-linea`;
    const inventado = `/inquilino/contratos/${v.id.replace(/^./, (c) => (c === 'a' ? 'b' : 'a'))}/pago-en-linea`;
    const cuerpos = new Set<string>();
    for (const ruta of [ajeno, inventado]) {
      for (const r of [
        await e.post(ruta, {}, otro.inquilino),
        await e.get(ruta, otro.inquilino),
      ]) {
        cuerpos.add(`${r.status} ${JSON.stringify(r.body)}`);
      }
    }
    expect([...cuerpos]).toHaveLength(1);
    expect([...cuerpos][0]).toMatch(/^404/);
    const { pagos } = await paga(v).lista();
    for (const [metodo, ruta] of [
      ['get', `/inquilino/pagos-en-linea/${pagos[0].id}`],
      ['post', `/inquilino/pagos-en-linea/${pagos[0].id}/cancelar`],
    ] as const) {
      const r = await (metodo === 'get'
        ? e.get(ruta, otro.inquilino)
        : e.post(ruta, {}, otro.inquilino));
      expect(r.status).toBe(404);
    }
  });

  it('con la misma clave es el mismo pago, también a la vez; con otro contenido, 422', async () => {
    const v = await conDeuda();
    const clave = 'pago-en-linea-1';
    const primera = (await paga(v).pedir({}, clave).expect(201))
      .body as PagoEnLinea;
    const segunda = await paga(v).pedir({}, clave).expect(201);
    expect(segunda.headers['idempotent-replayed']).toBe('true');
    const repetida = segunda.body as PagoEnLinea;
    expect(repetida.id).toBe(primera.id);
    // La dirección nueva sirve y la anterior ya no.
    await pagina(primera).abrir().expect(404);
    await pagina(repetida).abrir().expect(200);
    expect(
      codigoDe(
        await paga(v).pedir({ concepto: 'SALDO_ANTERIOR' }, clave).expect(422),
      ),
    ).toBe('IDEMPOTENCY_KEY_REUTILIZADA');

    const todas = await Promise.all(
      Array.from({ length: 6 }, () =>
        paga(v).pedir({ concepto: 'SALDO_ANTERIOR' }, 'pago-en-linea-2'),
      ),
    );
    const ids = new Set(
      todas.filter((r) => r.status === 201).map((r) => idDe(r)),
    );
    expect(ids.size).toBe(1);
    expect(
      await prueba.prisma.intentoPagoEnLinea.count({
        where: { contrato_id: v.id },
      }),
    ).toBe(2);
    expect(await hechos(v.id)).toHaveLength(2);
  });

  describe('mientras hay uno sin terminar', () => {
    it('ni otro intento, ni un comprobante, ni lo que anote quien arrienda para lo mismo; lo demás sí', async () => {
      const v = await conDeuda();
      const mes = primerDiaDelMes(-3);
      const otroMes = primerDiaDelMes(-2);
      const p = await paga(v).empezar({ periodo: mes });
      for (const r of [
        await paga(v).pedir({ periodo: mes }),
        await paga(v).pedir({}),
        await e.reportar(v, { periodo: mes }),
        await e.reportar(v, { periodo: mes, medio: 'EFECTIVO', foto: false }),
        await anotar(v, { periodo: mes, monto_centavos: 100 }),
      ]) {
        expect([r.status, codigoDe(r)]).toEqual([
          409,
          'PAGO_EN_LINEA_EN_CURSO',
        ]);
        // A quien arrienda no se le dice nada del intento.
        expect(JSON.stringify(r.body)).not.toContain(p.id);
      }
      expect(await pagosDe(v.id)).toEqual([]);
      await e.reportar(v, { periodo: otroMes }).expect(201);
      await anotar(v, {
        concepto: 'SALDO_ANTERIOR',
        monto_centavos: 100,
      }).expect(201);
    });

    it('a la vez con un comprobante o con lo que anota quien arrienda, queda uno solo', async () => {
      for (let vuelta = 0; vuelta < 4; vuelta += 1) {
        const v = await conDeuda();
        const mes = primerDiaDelMes(-3);
        const todas = await Promise.all([
          paga(v).pedir({ periodo: mes }),
          e.reportar(v, { periodo: mes }),
          paga(v).pedir({ periodo: mes }),
          anotar(v, { periodo: mes, monto_centavos: CANON }),
        ]);
        const pasaron = todas.filter((r) => r.status === 201);
        // Lo que anota quien arrienda paga el mes: lo que llegue después ya no procede.
        expect(pasaron).toHaveLength(1);
        expect(
          todas.filter((r) => r.status !== 201).map((r) => r.status),
        ).toEqual([409, 409, 409]);
        const intentos = await prueba.prisma.intentoPagoEnLinea.count({
          where: { contrato_id: v.id },
        });
        expect(intentos + (await pagosDe(v.id)).length).toBe(1);
      }
    });

    it('con un comprobante por revisar no se empieza: no se reemplaza, porque puede ser plata de verdad', async () => {
      const v = await conDeuda();
      const mes = primerDiaDelMes(-3);
      const reporte = idDe(await e.reportar(v, { periodo: mes }).expect(201));
      const r = await paga(v).pedir({ periodo: mes }).expect(409);
      expect(r.body).toMatchObject({
        codigo: 'PAGO_POR_REVISAR',
        detalles: { pago_id: reporte },
      });
      await e.patch(`/pagos/${reporte}/rechazar`).expect(200);
      await paga(v).empezar({ periodo: mes });
    });

    it('uno que ya pasó su hora no bloquea a nadie, aunque no haya corrido la tarea', async () => {
      const mes = primerDiaDelMes(-3);
      for (const siguiente of [
        (v: Vinculado) => paga(v).pedir({ periodo: mes }),
        (v: Vinculado) => e.reportar(v, { periodo: mes }),
        (v: Vinculado) => anotar(v, { periodo: mes, monto_centavos: CANON }),
      ]) {
        const v = await conDeuda();
        const p = await paga(v).empezar({ periodo: mes });
        await vencer(p.id);
        expect((await intento(p.id)).estado).toBe('CREADO');
        expect((await siguiente(v)).status).toBe(201);
        // Y la página ya no lo aprueba.
        await pagina(p).enviar().expect(404);
        expect(await paga(v).ver(p.id)).toMatchObject({
          estado: 'VENCIDO',
          cancelado: false,
          direccion_para_pagar: null,
        });
      }
    });

    it('se cancela si no ha terminado, y deja libre lo que pagaba', async () => {
      const v = await conDeuda();
      const p = await paga(v).empezar();
      const r = await paga(v).cancelar(p.id).expect(200);
      expect(r.body).toMatchObject({
        estado: 'VENCIDO',
        cancelado: true,
        se_puede_cancelar: false,
      });
      await paga(v).cancelar(p.id).expect(200);
      expect(await hechos(v.id)).toEqual([
        'PAGO_EN_LINEA_EMPEZADO',
        'PAGO_EN_LINEA_NO_PASO',
      ]);
      await pagina(p).enviar().expect(404);
      const otro = await paga(v).empezar();
      await pagina(otro).enviar().expect(303);
      expect(codigoDe(await paga(v).cancelar(otro.id).expect(409))).toBe(
        'PAGO_EN_LINEA_NO_SE_CANCELA',
      );
    });
  });

  describe('la página de prueba', () => {
    it('lo dice en grande, sin JavaScript, sin datos de nadie y con las cabeceras de siempre', async () => {
      const v = await conDeuda();
      const p = await paga(v).empezar();
      const r = await pagina(p).abrir().expect(200);
      expect(r.text).toContain(
        '<h1 class="prueba">Pago de prueba. No mueve plata</h1>',
      );
      expect(r.text).not.toMatch(/<script|onclick|https?:/i);
      expect(r.text).not.toMatch(/Saturnino|Rosalba|Calle|@/);
      expect(r.headers).toMatchObject({
        'cache-control': 'no-store',
        'x-robots-tag': 'noindex, nofollow',
        'referrer-policy': 'no-referrer',
        'content-security-policy': expect.stringContaining(
          "default-src 'none'",
        ) as string,
      });
      expect(r.headers['content-security-policy']).toContain(
        "form-action 'self'",
      );
    });

    it('abrirla no escribe nada, y del código solo se guarda la huella', async () => {
      const v = await conDeuda();
      const p = await paga(v).empezar();
      const antes = await intento(p.id);
      for (let i = 0; i < 3; i += 1) await pagina(p).abrir().expect(200);
      await pagina(p).enviar('OTRA COSA').expect(400);
      expect(await intento(p.id)).toEqual(antes);
      expect(JSON.stringify(antes)).not.toContain(pagina(p).codigo);
      expect(pagina(p).codigo).toMatch(/^[\w-]{43}$/);
    });

    it('vencida, usada, cancelada, apagada, de otro pago o inventada: la misma página y el mismo 404', async () => {
      const nuevo = async () => {
        const v = await conDeuda();
        return { v, p: await paga(v).empezar() };
      };
      const usada = await nuevo();
      await pagina(usada.p).enviar('RECHAZADO').expect(303);
      const vencida = await nuevo();
      await vencer(vencida.p.id);
      const cancelada = await nuevo();
      await paga(cancelada.v).cancelar(cancelada.p.id).expect(200);
      const viva = await nuevo();
      const otra = await nuevo();
      const respuestas = [
        ...[usada, vencida, cancelada].flatMap(({ p }) => [
          () => pagina(p).abrir(),
          () => pagina(p).enviar(),
        ]),
        () => pagina(viva.p).abrir(pagina(otra.p).codigo),
        () => pagina(viva.p).enviar('APROBADO', pagina(otra.p).codigo),
        () => pagina(viva.p).abrir(''),
        () => pagina(viva.p).abrir('x'.repeat(43)),
        () => pagina(viva.p).enviar('APROBADO', ''),
        () =>
          pagina(viva.p).abrir(
            pagina(viva.p).codigo,
            '/pago-de-prueba/RC-nada-1',
          ),
        () => pagina(viva.p, apagada.app).abrir(),
        () => pagina(viva.p, apagada.app).enviar(),
      ];
      const paginas = new Set<string>();
      for (const pedir of respuestas) {
        const r = await pedir();
        paginas.add(`${r.status} ${r.text}`);
      }
      expect([...paginas]).toHaveLength(1);
      expect([...paginas][0]).toMatch(/^404 <!doctype html>/);
      expect((await intento(viva.p.id)).estado).toBe('CREADO');
      await pagina(viva.p).enviar().expect(303);
    });

    it('diez envíos a la vez dejan un pago y un recibo; rechazado, ninguno', async () => {
      const v = await conDeuda();
      const p = await paga(v).empezar();
      await Promise.all([
        ...Array.from({ length: 10 }, () => pagina(p).enviar()),
        pagina(p).enviar('RECHAZADO'),
        paga(v).ver(p.id),
      ]);
      const quedo = await paga(v).ver(p.id);
      const pagos = await pagosDe(v.id);
      if (quedo.estado === 'RECHAZADO') expect(pagos).toHaveLength(0);
      else expect(pagos).toHaveLength(1);
      expect(
        await prueba.prisma.documentoEmitido.count({
          where: { contrato_id: v.id },
        }),
      ).toBe(pagos.length);
      expect(await hechos(v.id)).toHaveLength(2);

      const otro = await paga(v).empezar({ concepto: 'SALDO_ANTERIOR' });
      await pagina(otro).enviar('RECHAZADO').expect(303);
      expect(await paga(v).ver(otro.id)).toMatchObject({
        estado: 'RECHAZADO',
        pago_id: null,
      });
      expect(await pagosDe(v.id)).toHaveLength(pagos.length);
      await paga(v).empezar({ concepto: 'SALDO_ANTERIOR' });
    });
  });

  describe('apagado', () => {
    it('sin la variable no se empieza nada, y lo que estaba en camino no se aprueba por ningún lado', async () => {
      const aceptaAlla = new Escenario_(apagada, e);
      const v = await conDeuda();
      const p = await paga(v).empezar();
      const r = await aceptaAlla
        .post(
          `/inquilino/contratos/${v.id}/pago-en-linea`,
          {
            concepto: 'SALDO_ANTERIOR',
          },
          v.inquilino,
        )
        .expect(409);
      expect(codigoDe(r)).toBe('PAGO_EN_LINEA_NO_DISPONIBLE');
      await pagina(p, apagada.app).enviar().expect(404);
      await aceptaAlla
        .get(`/inquilino/pagos-en-linea/${p.id}`, v.inquilino)
        .expect(200);
      await apagada.app.get(PagosEnLineaService).revisar();
      expect((await intento(p.id)).estado).toBe('CREADO');
      // A su hora, solo se vence.
      await vencer(p.id);
      expect(
        (await apagada.app.get(PagosEnLineaService).revisar()).vencidos,
      ).toBeGreaterThanOrEqual(1);
      expect((await intento(p.id)).estado).toBe('VENCIDO');
      expect(await pagosDe(v.id)).toEqual([]);
      const capacidades = async (app: AppDePrueba) =>
        (
          (await new Escenario_(app, e).get('/auth/capacidades').expect(200))
            .body as { pagos_en_linea: object }
        ).pagos_en_linea;
      // La misma variable la leen las dos aquí: lo apagado se comprueba en `capacidades` y en la unitaria.
      expect(await capacidades(prueba)).toEqual({
        activo: true,
        de_prueba: true,
      });
    });

    it('quien arrienda lo tiene apagado al principio, le explican qué es y si lo apaga a mitad de camino no se aprueba', async () => {
      const otra = await Escenario.crear(prueba.app, 'Otra Persona');
      const perfil = (await otra.get('/arrendadores/perfil').expect(200))
        .body as {
        acepta_pago_en_linea: boolean;
        explicacion_pago_en_linea: string;
      };
      expect(perfil.acepta_pago_en_linea).toBe(false);
      expect(perfil.explicacion_pago_en_linea).toMatch(
        /demostración.*no te entra plata de verdad/,
      );
      await otra
        .patch('/arrendadores/perfil', { acepta_pago_en_linea: 'si' })
        .expect(400);
      await otra
        .patch('/arrendadores/perfil', { acepta_pago_en_linea: null })
        .expect(400);
      const v = await otra.existenteVinculado({
        cuentas_desde: primerDiaDelMes(-3),
      });
      const quien = new QuienPaga(otra, v);
      expect(codigoDe(await quien.pedir().expect(409))).toBe(
        'PAGO_EN_LINEA_NO_DISPONIBLE',
      );
      expect((await quien.lista()).disponible).toBe(false);

      await encender(otra);
      expect((await quien.lista()).disponible).toBe(true);
      const p = await quien.empezar();
      await encender(otra, false);
      await pagina(p).abrir().expect(404);
      await pagina(p).enviar().expect(404);
      await quien.ver(p.id);
      await prueba.app.get(PagosEnLineaService).revisar();
      expect((await intento(p.id)).estado).toBe('CREADO');
      expect(await pagosDe(v.id)).toEqual([]);
      // Encendido otra vez antes de su hora, sigue donde iba.
      await encender(otra);
      await pagina(p).enviar().expect(303);
      expect((await quien.ver(p.id)).estado).toBe('APROBADO');
    });

    it('aprobar y apagar a la vez: o quedó aprobado antes, o no quedó nada', async () => {
      const otra = await Escenario.crear(prueba.app, 'Alguien Más');
      const v = await otra.existenteVinculado({
        cuentas_desde: primerDiaDelMes(-3),
      });
      const quien = new QuienPaga(otra, v);
      for (let i = 0; i < 4; i += 1) {
        await encender(otra);
        const p = await quien.empezar();
        await Promise.all([pagina(p).enviar(), encender(otra, false)]);
        const { estado, pago_id } = await intento(p.id);
        expect([
          ['APROBADO', true],
          ['CREADO', false],
        ]).toContainEqual([estado, pago_id !== null]);
        if (estado === 'CREADO') {
          await pagina(p).enviar().expect(404);
          await quien.cancelar(p.id).expect(200);
        }
      }
    });
  });

  describe('lo que ya no se puede aplicar queda por aclarar, y lo ven los dos', () => {
    const porAclarar = async (v: Vinculado) =>
      (await e.get(`/contratos/${v.id}/pagos-en-linea/por-aclarar`).expect(200))
        .body as PagoEnLinea[];

    it.each([
      [
        'se pagó por otro lado',
        'YA_ESTABA_PAGADO',
        async (v: Vinculado, p: PagoEnLinea) => {
          // Como si se hubiera anotado por un camino que no mira el intento.
          const c = await prueba.prisma.contrato.findUniqueOrThrow({
            where: { id: v.id },
          });
          await prueba.prisma.pago.create({
            data: {
              arrendador_id: c.arrendador_id,
              contrato_id: v.id,
              monto_centavos: p.valor_centavos,
              fecha_reportada: new Date(enDias(0)),
              periodo: new Date(p.periodo!),
              estado: 'APROBADO',
              resuelto_en: new Date(),
            },
          });
        },
      ],
      [
        'cambió lo que falta',
        'CAMBIO_LO_QUE_FALTA',
        async (v: Vinculado) => {
          await prueba.prisma.contrato.update({
            where: { id: v.id },
            data: { canon_centavos: CANON + 1 },
          });
        },
      ],
      [
        'el contrato se canceló',
        'CONTRATO_NO_SIGUE',
        async (v: Vinculado) => {
          await prueba.prisma.contrato.update({
            where: { id: v.id },
            data: { estado: 'CANCELADO' },
          });
        },
      ],
    ])('%s', async (_que, motivo, cambiar) => {
      const v = await conDeuda();
      const p = await paga(v).empezar({ periodo: primerDiaDelMes(-3) });
      await cambiar(v, p);
      const antes = await pagosDe(v.id);
      await pagina(p).enviar().expect(303);
      expect(await pagosDe(v.id)).toEqual(antes);
      expect(await paga(v).ver(p.id)).toMatchObject({
        estado: 'APROBADO',
        pago_id: null,
        por_aclarar: { motivo },
      });
      const suyos = await porAclarar(v);
      expect(suyos).toHaveLength(1);
      expect(suyos[0]).toMatchObject({ por_aclarar: { motivo } });
      const { referencia } = await intento(p.id);
      const texto = JSON.stringify(suyos);
      for (const secreto of [p.id, referencia, pagina(p).codigo]) {
        expect(texto).not.toContain(secreto);
      }
      expect(Object.keys(suyos[0]).sort()).toEqual([
        'cobro_arreglo_id',
        'concepto',
        'cuota_id',
        'de_prueba',
        'devuelto_en',
        'pago_id',
        'periodo',
        'por_aclarar',
        'valor_centavos',
      ]);
      expect(await hechos(v.id)).toEqual([
        'PAGO_EN_LINEA_EMPEZADO',
        'PAGO_EN_LINEA_POR_ACLARAR',
      ]);
      expect(await alertas(v.id, 'PAGO_EN_LINEA_POR_ACLARAR')).toHaveLength(2);
      const historia = JSON.stringify(
        (await e.get(`/contratos/${v.id}/historia`).expect(200)).body,
      );
      expect(historia).toContain('quedó por aclarar');
      expect(historia).not.toContain(p.id);
    });

    it('los que están en camino no los ve quien arrienda, y lo ajeno es 404', async () => {
      const v = await conDeuda();
      await paga(v).empezar();
      expect(await porAclarar(v)).toEqual([]);
      const otra = await Escenario.crear(prueba.app, 'De Otro Lado');
      const ruta = `/contratos/${v.id}/pagos-en-linea/por-aclarar`;
      await otra.get(ruta).expect(404);
      await e.get(ruta, v.inquilino).expect(401);
    });
  });

  it('un pago en línea se anula como cualquiera y vuelve a deberse', async () => {
    const v = await conDeuda();
    const p = await paga(v).empezar({ periodo: primerDiaDelMes(-3) });
    await pagina(p).enviar().expect(303);
    const { pago_id } = await paga(v).ver(p.id);
    await e
      .post(`/pagos/${pago_id}/anular`, { motivo: 'PAGO_REPETIDO' })
      .expect(200);
    expect((await cuenta(v)).estadoPago).toBe('en_mora');
    const otro = await paga(v).empezar({ periodo: primerDiaDelMes(-3) });
    expect(otro.valor_centavos).toBe(CANON);
  });

  describe('cerrar la cuenta con uno en camino', () => {
    it('quien vive ahí: no se aprueba y deja de bloquear a su hora', async () => {
      const v = await conDeuda();
      const p = await paga(v).empezar();
      await e
        .post(
          '/cuenta/baja',
          { contrasena: 'clave1234', entiendo: true },
          v.inquilino,
        )
        .expect(200);
      await pagina(p).abrir().expect(404);
      await pagina(p).enviar().expect(404);
      await vencer(p.id);
      await prueba.app.get(PagosEnLineaService).revisar();
      expect((await intento(p.id)).estado).toBe('VENCIDO');
      expect(await pagosDe(v.id)).toEqual([]);
      await anotar(v, {
        periodo: primerDiaDelMes(-3),
        monto_centavos: CANON,
      }).expect(201);
    });

    it('quien arrienda: la baja lo apaga', async () => {
      const otra = await Escenario.crear(prueba.app, 'Quien Se Va');
      await encender(otra);
      const v = await otra.existenteVinculado({
        cuentas_desde: primerDiaDelMes(-3),
      });
      const quien = new QuienPaga(otra, v);
      const p = await quien.empezar();
      await prueba.prisma.contrato.update({
        where: { id: v.id },
        data: {
          estado: 'VENCIDO',
          fecha_fin: new Date(enDias(-1)),
        },
      });
      const [, baja] = await Promise.all([
        pagina(p).enviar(),
        otra.post('/cuenta/baja', { contrasena: 'clave123', entiendo: true }),
      ]);
      expect([200, 503]).toContain(baja.status);
      if (baja.status === 503) {
        await otra
          .post('/cuenta/baja', { contrasena: 'clave123', entiendo: true })
          .expect(200);
      }
      await pagina(p).enviar().expect(404);
      const { estado, pago_id } = await intento(p.id);
      const pagos = await pagosDe(v.id);
      expect(pagos).toHaveLength(pago_id ? 1 : 0);
      expect(estado).toBe(pago_id ? 'APROBADO' : 'CREADO');
      // Si alcanzó a aprobarse, la cuenta no se cerró dejando un recibo sin hacer.
      expect(
        await prueba.prisma.documentoEmitido.count({
          where: { contrato_id: v.id, tipo: 'RECIBO' },
        }),
      ).toBe(pagos.length);
      expect(
        codigoDe(await quien.pedir({ concepto: 'CANON' }).expect(409)),
      ).toBe('PAGO_EN_LINEA_NO_DISPONIBLE');
    });
  });

  it('una llave que no es de prueba o un valor raro no dejan arrancar, y el error no los muestra', async () => {
    for (const [variable, valor] of [
      ['PAGOS_EN_LINEA', 'produccion'],
      ['WOMPI_LLAVE_PRIVADA', 'prv_prod_inventada'],
      ['WOMPI_SECRETO_EVENTOS', 'prod_events_inventado'],
    ]) {
      configurar('wompi_pruebas');
      process.env[variable] = valor;
      const arranque = Test.createTestingModule({
        imports: [AppModule],
      }).compile();
      const error = await arranque.then(
        () => new Error('Arrancó.'),
        (x: Error) => x,
      );
      expect(error.message).toContain(variable);
      expect(error.message).not.toContain(valor);
    }
    configurar('de_mentira');
  });
});

/** Las mismas peticiones con el mismo token, pero a otra aplicación. */
class Escenario_ {
  constructor(
    private readonly donde: AppDePrueba,
    private readonly e: Escenario,
  ) {}
  get(...args: Parameters<Escenario['get']>) {
    return Escenario.prototype.get.apply(this.como(), args);
  }
  post(...args: Parameters<Escenario['post']>) {
    return Escenario.prototype.post.apply(this.como(), args);
  }
  private como(): Escenario {
    return Object.assign(
      Object.create(Escenario.prototype) as Escenario,
      this.e,
      { app: this.donde.app },
    );
  }
}
