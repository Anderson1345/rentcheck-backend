import { Logger } from '@nestjs/common';
import { PagosEnLineaService } from '../src/pagos-en-linea/pagos-en-linea.service';
import { type AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { Escenario, type Vinculado } from './helpers/escenario';
import { enDias, primerDiaDelMes } from './helpers/fechas.helper';
import {
  avisar,
  avisoDe,
  codigoDe,
  configurar,
  encender,
  LLAVES,
  type PagoEnLinea,
  QuienPaga,
  WompiFalso,
} from './pago-en-linea.datos';

const CANON = 1_000_000;

// Ninguna prueba sale a la red: `WompiFalso` contesta por la dirección de pruebas de Wompi.
describe('Pago en línea con la pasarela de pruebas de Wompi (BK4 J6)', () => {
  let prueba: AppDePrueba;
  let apagada: AppDePrueba;
  let e: Escenario;
  let wompi: WompiFalso;

  beforeAll(async () => {
    wompi = new WompiFalso();
    configurar();
    apagada = await levantarApp();
    configurar('wompi_pruebas');
    prueba = await levantarApp();
    e = await Escenario.crear(prueba.app);
    await encender(e);
  });
  afterAll(async () => {
    configurar();
    await apagada.cerrar();
    await prueba.cerrar();
    wompi.quitar();
  });
  beforeEach(() => {
    wompi.caido = false;
    wompi.pedidos.length = 0;
  });

  const conDeuda = () =>
    e.existenteVinculado({ cuentas_desde: primerDiaDelMes(-3) });
  const paga = (v: Vinculado) => new QuienPaga(e, v);
  const empezado = async (cuerpo: object = {}) => {
    const v = await conDeuda();
    const p = await paga(v).empezar(cuerpo);
    return { v, p };
  };
  const revisar = () => prueba.app.get(PagosEnLineaService).revisar();
  const intento = (id: string) =>
    prueba.prisma.intentoPagoEnLinea.findUniqueOrThrow({ where: { id } });
  const pagosDe = (contrato_id: string) =>
    prueba.prisma.pago.findMany({ where: { contrato_id } });
  const recibosDe = (contrato_id: string) =>
    prueba.prisma.documentoEmitido.findMany({
      where: { contrato_id, tipo: 'RECIBO' },
    });
  /** Todo lo que un aviso podría cambiar. */
  const foto = async (contrato_id: string) =>
    JSON.stringify({
      intentos: await prueba.prisma.intentoPagoEnLinea.findMany({
        where: { contrato_id },
      }),
      pagos: await pagosDe(contrato_id),
      hechos: await prueba.prisma.hecho.count({ where: { contrato_id } }),
      alertas: await prueba.prisma.alerta.count({ where: { contrato_id } }),
    });
  const sinPausa = (id: string) =>
    prueba.prisma.intentoPagoEnLinea.update({
      where: { id },
      data: { consultado_en: null },
    });

  it('la dirección lleva el valor y la referencia firmados, y ninguna llave secreta', async () => {
    const { p } = await empezado();
    const url = new URL(p.direccion_para_pagar!);
    expect(`${url.origin}${url.pathname}`).toBe('https://checkout.wompi.co/p/');
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      'public-key': LLAVES.WOMPI_LLAVE_PUBLICA,
      currency: 'COP',
      'amount-in-cents': String(CANON),
      reference: `RC-${p.id}-1`,
      'signature:integrity': expect.stringMatching(/^[0-9a-f]{64}$/) as string,
      'redirect-url': expect.stringMatching(/\/pago-de-prueba$/) as string,
    });
    for (const llave of [
      LLAVES.WOMPI_LLAVE_PRIVADA,
      LLAVES.WOMPI_SECRETO_EVENTOS,
      LLAVES.WOMPI_SECRETO_INTEGRIDAD,
    ]) {
      expect(p.direccion_para_pagar).not.toContain(llave);
    }
  });

  it('el mismo aviso diez veces a la vez, mezclado con la consulta de la app y la tarea: un pago y un recibo', async () => {
    for (let vuelta = 0; vuelta < 3; vuelta += 1) {
      const { v, p } = await empezado();
      const t = wompi.pagar(p.direccion_para_pagar!);
      const aviso = avisoDe(t);
      const respuestas = await Promise.all([
        ...Array.from({ length: 10 }, () => avisar(prueba.app, aviso)),
        ...Array.from({ length: 5 }, () => paga(v).ver(p.id)),
        revisar(),
        // Otro aviso distinto de la misma transacción.
        avisar(prueba.app, avisoDe(t, { timestamp: 1_900_000_001 })),
      ]);
      for (const r of respuestas.slice(0, 10) as { body: object }[]) {
        expect(r.body).toEqual({ recibido: true });
      }
      expect(await paga(v).ver(p.id)).toMatchObject({ estado: 'APROBADO' });
      expect(await pagosDe(v.id)).toHaveLength(1);
      expect(await recibosDe(v.id)).toHaveLength(1);
      expect(
        await prueba.prisma.hecho.count({
          where: { contrato_id: v.id, tipo: 'PAGO_EN_LINEA_APROBADO' },
        }),
      ).toBe(1);
      expect(
        await prueba.prisma.alerta.count({
          where: { contrato_id: v.id, tipo: 'PAGO_EN_LINEA_APROBADO' },
        }),
      ).toBe(2);
    }
  });

  it('un aviso que no es de fiar no cambia nada, contesta lo mismo y no deja rastro en los registros', async () => {
    const registrado: string[] = [];
    const espias = (['log', 'warn', 'error', 'debug'] as const).map((nivel) =>
      jest.spyOn(Logger.prototype, nivel).mockImplementation((...x) => {
        registrado.push(x.map(String).join(' '));
      }),
    );
    const { v, p } = await empezado();
    const t = wompi.pagar(p.direccion_para_pagar!);
    const otro = await empezado();
    const bueno = avisoDe(t);
    const firmado = (cambios: Partial<typeof t>) =>
      avisoDe({ ...t, ...cambios });
    const malos: object[] = [
      // Firma mala, ausente o de otro secreto.
      avisoDe(t, { secreto: 'test_events_otro' }),
      { ...bueno, signature: undefined },
      { ...bueno, signature: { ...bueno.signature, checksum: '' } },
      { ...bueno, signature: { ...bueno.signature, checksum: 7 } },
      { ...bueno, signature: { ...bueno.signature, properties: [] } },
      { ...bueno, timestamp: bueno.timestamp + 1 },
      // Bien firmado, pero con otro valor, otra moneda u otra referencia.
      firmado({ amount_in_cents: CANON - 1 }),
      firmado({ currency: 'USD' }),
      firmado({ reference: `RC-${otro.p.id}-1` }),
      firmado({ reference: 'RC-7b0f0b1e-0000-4000-8000-000000000000-1' }),
      firmado({ reference: 'cualquiera' }),
      firmado({ id: 'no-existe' }),
      { ...bueno, event: 'nequi_token.updated' },
      // Raros.
      {},
      [],
      { event: 'transaction.updated' },
      { ...bueno, data: null },
      { ...bueno, data: { transaction: 'x'.repeat(50_000) } },
    ];
    const antes = [await foto(v.id), await foto(otro.v.id)];
    const respuestas = new Set<string>();
    for (const malo of malos) {
      const r = await avisar(prueba.app, malo);
      respuestas.add(`${r.status} ${r.text}`);
    }
    const conFirmaAparte = await avisar(prueba.app, bueno).set(
      'X-Event-Checksum',
      'no-es-esta',
    );
    respuestas.add(`${conFirmaAparte.status} ${conFirmaAparte.text}`);
    expect([await foto(v.id), await foto(otro.v.id)]).toEqual(antes);

    // El proveedor dice otra cosa de la misma transacción: tampoco.
    for (const cambio of [
      { amount_in_cents: 1 },
      { currency: 'USD' },
      { reference: `RC-${otro.p.id}-1` },
    ]) {
      const original = { ...t };
      Object.assign(t, cambio);
      const r = await avisar(
        prueba.app,
        avisoDe(original, {
          timestamp: 1_800_000_000 + Object.keys(cambio)[0].length,
        }),
      );
      respuestas.add(`${r.status} ${r.text}`);
      await sinPausa(p.id);
      await paga(v).ver(p.id);
      Object.assign(t, original);
      expect(await pagosDe(v.id)).toEqual([]);
      expect(await pagosDe(otro.v.id)).toEqual([]);
      expect((await intento(p.id)).estado).toBe('CREADO');
    }
    espias.forEach((espia) => espia.mockRestore());

    // Y el bueno contesta exactamente lo mismo.
    const r = await avisar(prueba.app, bueno).set(
      'X-Event-Checksum',
      bueno.signature.checksum,
    );
    respuestas.add(`${r.status} ${r.text}`);
    expect([...respuestas]).toEqual(['200 {"recibido":true}']);
    expect(await pagosDe(v.id)).toHaveLength(1);

    const todo = registrado.join('\n');
    for (const secreto of [
      ...Object.values(LLAVES),
      bueno.signature.checksum,
      t.id,
      t.reference,
    ]) {
      expect(todo).not.toContain(secreto);
    }
    const guardado = JSON.stringify(
      await prueba.prisma.eventoPagoEnLinea.findMany(),
    );
    expect(guardado).not.toContain(bueno.signature.checksum);
    expect(guardado).not.toContain(t.id);
  });

  it('un cuerpo enorme o que no es JSON no llega a nada', async () => {
    const registrado: string[] = [];
    const espia = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation((...x) => void registrado.push(x.map(String).join()));
    // Lo para el servidor antes de llegar aquí, con el error de siempre: no depende de la firma ni repite lo que llegó.
    const enorme = await avisar(prueba.app, { x: 'x'.repeat(300_000) });
    expect(enorme.status).toBeGreaterThanOrEqual(400);
    expect(enorme.text).not.toContain('xxx');
    const roto = await avisar(prueba.app, {})
      .set('Content-Type', 'application/json')
      .send('{"firma-secreta": ');
    expect(roto.status).toBe(400);
    espia.mockRestore();
    expect(registrado.join()).not.toMatch(/xxx|firma-secreta/);
    expect(wompi.pedidos).toEqual([]);
  });

  it('en desorden: primero que se aprobó y después que estaba pendiente', async () => {
    const { v, p } = await empezado();
    const t = wompi.pagar(p.direccion_para_pagar!);
    const pendiente = avisoDe({ ...t, status: 'PENDING' });
    await avisar(prueba.app, avisoDe(t));
    await avisar(prueba.app, pendiente);
    await avisar(prueba.app, avisoDe({ ...t, status: 'DECLINED' }));
    expect(await paga(v).ver(p.id)).toMatchObject({ estado: 'APROBADO' });
    expect(await pagosDe(v.id)).toHaveLength(1);
  });

  it('la verdad es la consulta: la app se entera sin que llegue ningún aviso, y no pregunta de más', async () => {
    const { v, p } = await empezado();
    await Promise.all(Array.from({ length: 8 }, () => paga(v).ver(p.id)));
    expect(wompi.pedidos).toHaveLength(1);
    expect(wompi.pedidos[0]).toEqual({
      url: `https://sandbox.wompi.co/v1/transactions?reference=RC-${p.id}-1`,
      llave: `Bearer ${LLAVES.WOMPI_LLAVE_PRIVADA}`,
    });
    const t = wompi.pagar(p.direccion_para_pagar!, 'PENDING');
    expect((await paga(v).ver(p.id)).estado).toBe('CREADO');
    await sinPausa(p.id);
    expect(await paga(v).ver(p.id)).toMatchObject({
      estado: 'EN_PROCESO',
      se_puede_cancelar: false,
      direccion_para_pagar: null,
    });
    expect(codigoDe(await paga(v).cancelar(p.id).expect(409))).toBe(
      'PAGO_EN_LINEA_NO_SE_CANCELA',
    );
    wompi.cambiar(t, 'APPROVED');
    await sinPausa(p.id);
    expect((await paga(v).ver(p.id)).estado).toBe('APROBADO');
    // Ya terminó: no se vuelve a preguntar.
    const hasta = wompi.pedidos.length;
    await paga(v).ver(p.id);
    expect(wompi.pedidos).toHaveLength(hasta);
  });

  it('si la pasarela no contesta no cambia nada, y el mismo aviso repetido sí se procesa después', async () => {
    const { v, p } = await empezado();
    const t = wompi.pagar(p.direccion_para_pagar!);
    wompi.caido = true;
    // Wompi repite un aviso solo si no le contestan 200. Con la firma mala no hay nada que repetir.
    await avisar(prueba.app, avisoDe(t)).expect(503, { recibido: false });
    await avisar(prueba.app, avisoDe(t, { secreto: 'otro' })).expect(200);
    expect((await paga(v).ver(p.id)).estado).toBe('CREADO');
    expect(codigoDe(await paga(v).cancelar(p.id).expect(503))).toBe(
      'PASARELA_SIN_RESPUESTA',
    );
    expect((await revisar()).errores).toBeGreaterThanOrEqual(1);
    expect((await intento(p.id)).estado).toBe('CREADO');
    wompi.caido = false;
    await avisar(prueba.app, avisoDe(t)).expect(200);
    expect((await intento(p.id)).estado).toBe('APROBADO');
  });

  it('cancelar comprueba primero: si ya pagó, no se cancela', async () => {
    const { v, p } = await empezado();
    wompi.pagar(p.direccion_para_pagar!);
    await paga(v).cancelar(p.id).expect(409);
    expect((await intento(p.id)).estado).toBe('APROBADO');
    expect(await pagosDe(v.id)).toHaveLength(1);
  });

  it('uno que venció aquí y se aprobó allá: se aplica si todavía se debe, y si no, queda por aclarar', async () => {
    const mes = primerDiaDelMes(-3);
    const vencido = async () => {
      const { v, p } = await empezado({ periodo: mes });
      await prueba.prisma.intentoPagoEnLinea.update({
        where: { id: p.id },
        data: { vence_en: new Date(Date.now() - 1000) },
      });
      await revisar();
      expect((await intento(p.id)).estado).toBe('VENCIDO');
      return { v, p };
    };
    const uno = await vencido();
    wompi.pagar(uno.p.direccion_para_pagar!);
    await revisar();
    expect((await intento(uno.p.id)).estado).toBe('APROBADO');
    expect(await pagosDe(uno.v.id)).toHaveLength(1);

    const dos = await vencido();
    await e.reportar(dos.v, { periodo: mes }).expect(201);
    const t = wompi.pagar(dos.p.direccion_para_pagar!);
    await avisar(prueba.app, avisoDe(t));
    expect(await paga(dos.v).ver(dos.p.id)).toMatchObject({
      estado: 'APROBADO',
      pago_id: null,
      por_aclarar: { motivo: 'OTRO' },
    });
    expect((await pagosDe(dos.v.id)).map((x) => x.estado)).toEqual([
      'PENDIENTE',
    ]);

    // Cancelado por la persona, y aun así lo pagó.
    const tres = await empezado();
    await paga(tres.v).cancelar(tres.p.id).expect(200);
    await avisar(
      prueba.app,
      avisoDe(wompi.pagar(tres.p.direccion_para_pagar!)),
    );
    expect(await paga(tres.v).ver(tres.p.id)).toMatchObject({
      cancelado: false,
      por_aclarar: { motivo: 'OTRO' },
    });
    expect(await pagosDe(tres.v.id)).toEqual([]);
  });

  it('apagado en el servidor o por quien arrienda: ni el aviso, ni la consulta, ni la tarea aprueban', async () => {
    const { v, p } = await empezado();
    const t = wompi.pagar(p.direccion_para_pagar!);
    const nada = async () => {
      expect((await intento(p.id)).estado).toBe('CREADO');
      expect(await pagosDe(v.id)).toEqual([]);
    };
    await avisar(apagada.app, avisoDe(t)).expect(200, { recibido: true });
    await apagada.app.get(PagosEnLineaService).revisar();
    expect(wompi.pedidos).toEqual([]);
    await nada();

    await encender(e, false);
    await avisar(prueba.app, avisoDe(t)).expect(200, { recibido: true });
    await sinPausa(p.id);
    await paga(v).ver(p.id);
    await revisar();
    await nada();
    await encender(e);
    await revisar();
    expect((await intento(p.id)).estado).toBe('APROBADO');
  });

  it('cerró su cuenta y el aviso llegó después: queda por aclarar y no cuenta', async () => {
    const { v, p } = await empezado();
    const t = wompi.pagar(p.direccion_para_pagar!);
    await e
      .post(
        '/cuenta/baja',
        { contrasena: 'clave1234', entiendo: true },
        v.inquilino,
      )
      .expect(200);
    await avisar(prueba.app, avisoDe(t));
    expect(await intento(p.id)).toMatchObject({
      estado: 'APROBADO',
      pago_id: null,
      motivo_por_aclarar: 'OTRO',
    });
    expect(await pagosDe(v.id)).toEqual([]);
    expect(
      (await e.get(`/contratos/${v.id}/pagos-en-linea/por-aclarar`).expect(200))
        .body,
    ).toHaveLength(1);
  });

  describe('cuando lo devuelven', () => {
    const aprobado = async (cuerpo: object = {}) => {
      const { v, p } = await empezado(cuerpo);
      const t = wompi.pagar(p.direccion_para_pagar!);
      await avisar(prueba.app, avisoDe(t));
      const visto = await paga(v).ver(p.id);
      expect(visto.estado).toBe('APROBADO');
      return { v, p, t, pagoId: visto.pago_id! };
    };
    const devolver = (t: Parameters<typeof avisoDe>[0], timestamp?: number) =>
      avisar(
        prueba.app,
        avisoDe(wompi.cambiar(t, 'VOIDED'), { timestamp }),
      ).expect(200);

    it('el pago queda anulado con su recibo, se vuelve a deber y se avisa; repetirlo no hace nada', async () => {
      const { v, p, t, pagoId } = await aprobado({
        periodo: primerDiaDelMes(-3),
      });
      await Promise.all([
        devolver(t),
        devolver(t),
        devolver(t, 7),
        devolver(t, 8),
      ]);
      const pago = await prueba.prisma.pago.findUniqueOrThrow({
        where: { id: pagoId },
        include: { documento_emitido: true },
      });
      expect(pago.estado).toBe('ANULADO');
      expect(pago.documento_emitido?.anulado_en).not.toBeNull();
      const visto = await paga(v).ver(p.id);
      expect(visto.devuelto_en).not.toBeNull();
      expect(visto.por_aclarar).toBeNull();
      expect(
        await prueba.prisma.hecho.count({
          where: { contrato_id: v.id, tipo: 'PAGO_EN_LINEA_DEVUELTO' },
        }),
      ).toBe(1);
      expect(
        await prueba.prisma.alerta.count({
          where: { contrato_id: v.id, tipo: 'PAGO_EN_LINEA_DEVUELTO' },
        }),
      ).toBe(2);
      expect(
        (await e.get(`/contratos/${v.id}/estado-cuenta`).expect(200)).body,
      ).toMatchObject({ estadoPago: 'en_mora' });
      // Nadie lo anuló a mano: no hay con quién estar en desacuerdo.
      expect(
        codigoDe(
          await e
            .post(`/inquilino/pagos/${pagoId}/desacuerdo`, {}, v.inquilino)
            .expect(409),
        ),
      ).toBe('PAGO_NO_ADMITE_DESACUERDO');
      await paga(v).empezar({ periodo: primerDiaDelMes(-3) });
    });

    it('una cuota devuelta reabre su acuerdo', async () => {
      const v = await conDeuda();
      const { se_puede_cubrir } = (
        await e.get(`/contratos/${v.id}/acuerdos`).expect(200)
      ).body as {
        se_puede_cubrir: { concepto: string; periodo: string | null }[];
      };
      const acuerdo = (
        await e
          .post(
            `/inquilino/contratos/${v.id}/acuerdos`,
            {
              cubre: se_puede_cubrir.map(({ concepto, periodo }) => ({
                concepto,
                periodo,
              })),
              iguales: { cantidad: 2, primera: enDias(5) },
            },
            v.inquilino,
          )
          .expect(201)
      ).body as { id: string; cuotas: { id: string }[] };
      await e
        .post(`/contratos/${v.id}/acuerdos/${acuerdo.id}/aceptar`, {
          entiendo: true,
        })
        .expect(200);
      let ultima!: Parameters<typeof avisoDe>[0];
      for (const { id } of acuerdo.cuotas) {
        const p = await paga(v).empezar({
          concepto: 'CUOTA_ACUERDO',
          cuota_id: id,
        });
        ultima = wompi.pagar(p.direccion_para_pagar!);
        await avisar(prueba.app, avisoDe(ultima));
      }
      const estado = async () =>
        (
          await prueba.prisma.acuerdoPago.findUniqueOrThrow({
            where: { id: acuerdo.id },
          })
        ).estado;
      expect(await estado()).toBe('CUMPLIDO');
      await devolver(ultima);
      expect(await estado()).toBe('VIGENTE');
    });

    it.each(['CANONES', 'COMPLETO'])(
      'con un paz y salvo %s que lo cubre no se anula: queda por aclarar',
      async (alcance) => {
        const v = await e.existenteVinculado({
          cuentas_desde: primerDiaDelMes(),
        });
        const p = await paga(v).empezar();
        const t = wompi.pagar(p.direccion_para_pagar!);
        await avisar(prueba.app, avisoDe(t));
        await e
          .post(
            `/contratos/${v.id}/paz-y-salvo`,
            alcance === 'COMPLETO'
              ? {
                  alcance,
                  estado_del_lugar: 'Todo en orden',
                  llaves_devueltas: true,
                }
              : {},
          )
          .expect(201);
        await devolver(t);
        const visto = await paga(v).ver(p.id);
        expect(visto).toMatchObject({
          estado: 'APROBADO',
          por_aclarar: { motivo: 'DEVUELTO_CON_PAZ_Y_SALVO' },
        });
        expect(visto.pago_id).not.toBeNull();
        expect((await pagosDe(v.id)).map((x) => x.estado)).toEqual([
          'APROBADO',
        ]);
        expect(
          await prueba.prisma.alerta.count({
            where: { contrato_id: v.id, tipo: 'PAGO_EN_LINEA_POR_ACLARAR' },
          }),
        ).toBe(2);
      },
    );
  });
});
