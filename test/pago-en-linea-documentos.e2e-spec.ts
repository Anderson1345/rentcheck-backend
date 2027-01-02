import request from 'supertest';
import { HerramientasAsistenteService } from '../src/asistente/herramientas/herramientas-asistente.service';
import {
  armarHistoria,
  SELECT_ARRIENDO,
} from '../src/portal/historia/armar-historia';
import type { PagosPorMes } from './pago-en-linea.datos';
import { type AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { Escenario, idDe, type Vinculado } from './helpers/escenario';
import { enDias, primerDiaDelMes } from './helpers/fechas.helper';
import { textoDelPdf, textoVisibleDelPdf } from './helpers/texto-pdf.helper';
import { leerZip } from './helpers/zip.helper';
import { configurar, encender, Pagina, QuienPaga } from './pago-en-linea.datos';

const CANON = 1_000_000;
const SALDO = 250_000;
/** Lo que tiene que decir, y lo que no puede decir de nada que no sea de prueba. */
const EN_GRANDE = /PAGOS? DE PRUEBA/;
const NO_ENTRO = /no entró plata/i;
const ALGO_DE_PRUEBA = /de prueba|no entró plata/i;

const enBuffer = (
  res: NodeJS.ReadableStream,
  listo: (error: Error | null, cuerpo: Buffer) => void,
) => {
  const partes: Buffer[] = [];
  res.on('data', (parte: Buffer) => partes.push(parte));
  res.on('end', () => listo(null, Buffer.concat(partes)));
};

/**
 * Dos arriendos iguales de dos personas distintas: en uno todo se pagó en línea de prueba y en el otro, de verdad. Ningún
 * documento del primero puede confundirse con uno del segundo (BK4 J6, R25).
 */
describe('Ningún documento de un pago de prueba se confunde con uno real (BK4 J6)', () => {
  let prueba: AppDePrueba;
  let dePrueba: Lado;
  let deVerdad: Lado;

  interface Lado {
    e: Escenario;
    v: Vinculado;
    pagos: string[];
  }
  const meses = [-2, -1, 0].map((m) => primerDiaDelMes(m));

  async function lado(nombre: string, enLinea: boolean): Promise<Lado> {
    const e = await Escenario.crear(prueba.app, nombre);
    await encender(e);
    const v = await e.existenteVinculado({
      cuentas_desde: meses[0],
      saldo_anterior_centavos: SALDO,
    });
    const quien = new QuienPaga(e, v);
    const pagos: string[] = [];
    for (const [cuerpo, monto_centavos] of [
      [{ concepto: 'SALDO_ANTERIOR' }, SALDO],
      ...meses.map((periodo) => [{ periodo }, CANON] as const),
    ] as const) {
      if (enLinea) {
        const p = await quien.empezar(cuerpo);
        await new Pagina(prueba.app, p.direccion_para_pagar!)
          .enviar()
          .expect(303);
        pagos.push((await quien.ver(p.id)).pago_id!);
      } else {
        pagos.push(
          idDe(
            await e
              .post(`/contratos/${v.id}/pagos`, {
                ...cuerpo,
                monto_centavos,
                fecha: enDias(0),
                medio: 'TRANSFERENCIA',
              })
              .expect(201),
          ),
        );
      }
    }
    return { e, v, pagos };
  }

  beforeAll(async () => {
    configurar('de_mentira');
    prueba = await levantarApp();
    dePrueba = await lado('Rosalba Quintanilla', true);
    deVerdad = await lado('Gonzalo Peñaranda', false);
  });
  afterAll(async () => {
    configurar();
    await prueba.cerrar();
  });

  const archivo = (ruta: string) => prueba.bucket.archivos.get(ruta)!;
  const bajar = async ({ e }: Lado, ruta: string, token = e.token) =>
    (
      await e
        .get(ruta, token)
        .buffer(true)
        .parse(enBuffer as never)
        .expect(200)
    ).body as Buffer;
  const documento = (where: object) =>
    prueba.prisma.documentoEmitido.findFirstOrThrow({
      where,
      orderBy: { emitido_en: 'desc' },
    });
  const publica = async (ruta: string) =>
    (await request(prueba.app.getHttpServer()).get(ruta).expect(200)).text;
  const paginas = (pdf: Buffer) =>
    (pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length;
  const limpio = (texto: string) => expect(texto).not.toMatch(ALGO_DE_PRUEBA);
  const marcado = (texto: string) => {
    expect(texto).toMatch(EN_GRANDE);
    expect(texto).toMatch(NO_ENTRO);
  };

  it('el recibo lo dice de lado a lado, en una sola hoja, y no habla de plata recibida', async () => {
    for (const pago_id of dePrueba.pagos) {
      const { ruta, codigo_verificacion } = await documento({ pago_id });
      const pdf = archivo(ruta);
      const texto = textoVisibleDelPdf(pdf);
      marcado(texto);
      expect(texto).toContain('PAGO DE PRUEBA');
      expect(texto).not.toMatch(/Monto recibido|aprobado por el arrendador/);
      expect(textoDelPdf(pdf)).toMatch(/\(PAGO DE PRUEBA/);
      expect(paginas(pdf)).toBe(1);
      const html = await publica(`/verificar/recibo/${codigo_verificacion}`);
      marcado(html);
      expect(html).toContain('<p class="prueba">PAGO DE PRUEBA</p>');
      expect(html).not.toMatch(/Auténtico|auténtico/);
    }
    const real = await documento({ pago_id: deVerdad.pagos[1] });
    limpio(textoDelPdf(archivo(real.ruta)));
    expect(textoVisibleDelPdf(archivo(real.ruta))).toContain('Monto recibido');
    limpio(await publica(`/verificar/recibo/${real.codigo_verificacion}`));
    for (const [l, es_de_prueba] of [
      [dePrueba, true],
      [deVerdad, false],
    ] as const) {
      expect(
        (await l.e.get(`/pagos/${l.pagos[0]}/recibo`).expect(200)).body,
      ).toMatchObject({ es_de_prueba });
      const lista = (
        await l.e
          .get(`/inquilino/contratos/${l.v.id}/recibos`, l.v.inquilino)
          .expect(200)
      ).body as { es_de_prueba: boolean }[];
      expect(lista.map((r) => r.es_de_prueba)).toEqual(
        l.pagos.map(() => es_de_prueba),
      );
    }
  });

  it('el enlace privado del recibo también, antes de cualquier cifra', async () => {
    const pagina = async ({ e, pagos }: Lado) => {
      const { url } = (
        await e
          .post(`/pagos/${pagos[1]}/enlaces`, { proposito: 'VER_RECIBO' })
          .expect(201)
      ).body as { url: string };
      return publica(new URL(url).pathname);
    };
    const html = await pagina(dePrueba);
    marcado(html);
    expect(html.indexOf('PAGO DE PRUEBA')).toBeLessThan(html.indexOf('<dl>'));
    expect(html).not.toContain('Quién recibió');
    limpio(await pagina(deVerdad));
  });

  it('los dos paz y salvo y sus páginas públicas: salen marcados y nada de prueba queda con respaldo', async () => {
    for (const cuerpo of [
      {},
      {
        alcance: 'COMPLETO',
        estado_del_lugar: 'Todo en orden',
        llaves_devueltas: true,
      },
    ]) {
      for (const l of [dePrueba, deVerdad]) {
        const r = (
          await l.e.post(`/contratos/${l.v.id}/paz-y-salvo`, cuerpo).expect(201)
        ).body as {
          id: string;
          con_pagos_de_prueba: boolean;
          grupos: Record<
            'con_respaldo' | 'sin_comprobar',
            { concepto: string; meses: string[] }[]
          > | null;
        };
        const { ruta, codigo_verificacion } = await documento({ id: r.id });
        const pdf = archivo(ruta);
        const html = await publica(
          `/verificar/paz-y-salvo/${codigo_verificacion}`,
        );
        const esDePrueba = l === dePrueba;
        expect(r.con_pagos_de_prueba).toBe(esDePrueba);
        if (esDePrueba) {
          marcado(textoVisibleDelPdf(pdf));
          expect(html).toContain('<p class="prueba">CON PAGOS DE PRUEBA</p>');
          expect(html).not.toMatch(/auténtico/i);
        } else {
          limpio(textoDelPdf(pdf));
          limpio(html);
        }
        if (!cuerpo.alcance) expect(paginas(pdf)).toBe(1);
        if (r.grupos) {
          const deArriendo = (g: 'con_respaldo' | 'sin_comprobar') =>
            r
              .grupos![g].filter((x) => x.concepto === 'ARRIENDO')
              .flatMap((x) => x.meses);
          const todos = meses.map((m) => m.slice(0, 7));
          expect([
            deArriendo('con_respaldo'),
            deArriendo('sin_comprobar'),
          ]).toEqual(esDePrueba ? [[], todos] : [todos, []]);
        }
      }
    }
  });

  it('el expediente, su ZIP, la historia y el resumen del mes, para los dos roles', async () => {
    const mes = meses[1].slice(0, 7);
    for (const l of [dePrueba, deVerdad]) {
      for (const [base, token] of [
        [`/contratos/${l.v.id}`, l.e.token],
        [`/inquilino/contratos/${l.v.id}`, l.v.inquilino],
      ]) {
        const revisar = l === dePrueba ? marcado : limpio;
        for (const ruta of [
          'expediente/pdf',
          'historia/pdf',
          `meses/${mes}/cierre/pdf`,
        ]) {
          const pdf = await bajar(l, `${base}/${ruta}`, token);
          revisar(textoVisibleDelPdf(pdf));
        }
        const zip = leerZip(await bajar(l, `${base}/expediente/zip`, token));
        const indice = zip.get('INDICE.csv')!.toString('utf8');
        const recibos = indice.split('\r\n').filter((f) => /Recibo R-/.test(f));
        expect(recibos).toHaveLength(l.pagos.length);
        for (const renglon of recibos) {
          expect(renglon.includes('PAGO DE PRUEBA')).toBe(l === dePrueba);
        }
        const pazYSalvos = indice
          .split('\r\n')
          .filter((f) => /Paz y salvo PS-/.test(f));
        for (const renglon of pazYSalvos) {
          expect(renglon.includes('CON PAGOS DE PRUEBA')).toBe(l === dePrueba);
        }
        const cierre = (
          await l.e.get(`${base}/meses/${mes}/cierre`, token).expect(200)
        ).body as {
          con_pagos_de_prueba: boolean;
          pagos: { es_de_prueba: boolean }[];
        };
        expect(cierre.con_pagos_de_prueba).toBe(l === dePrueba);
        expect(cierre.pagos.map((p) => p.es_de_prueba)).toEqual([
          l === dePrueba,
        ]);
        const { items } = (
          await l.e.get(`${base}/historia?limite=50`, token).expect(200)
        ).body as { items: { tipo: string; texto: string }[] };
        for (const { tipo, texto } of items) {
          // Los meses a tiempo, los recibos, los pagos y los paz y salvo: todos lo dicen.
          if (/PAGO|RECIBO|PAZ_Y_SALVO/.test(tipo)) {
            expect(ALGO_DE_PRUEBA.test(texto)).toBe(l === dePrueba);
          }
        }
      }
    }
  });

  it('el recibo de un pago de prueba anulado lleva las dos marcas', async () => {
    const e = await Escenario.crear(prueba.app, 'Otra Persona');
    await encender(e);
    const v = await e.existenteVinculado({ cuentas_desde: meses[0] });
    const quien = new QuienPaga(e, v);
    const p = await quien.empezar();
    await new Pagina(prueba.app, p.direccion_para_pagar!).enviar().expect(303);
    const { pago_id } = await quien.ver(p.id);
    await e
      .post(`/pagos/${pago_id}/anular`, { motivo: 'PAGO_REPETIDO' })
      .expect(200);
    const pdf = await bajar(
      { e, v, pagos: [] },
      `/pagos/${pago_id}/recibo/anulado/pdf`,
    );
    const texto = textoVisibleDelPdf(pdf);
    marcado(texto);
    expect(texto).toContain('ANULADO');
    expect(paginas(pdf)).toBe(1);
  });

  it('un acuerdo con cuotas de prueba: su documento, su página, el expediente y el paz y salvo', async () => {
    const acuerdoDe = async (enLinea: boolean) => {
      const e = await Escenario.crear(prueba.app, 'Quien Acuerda');
      await encender(e);
      const v = await e.existenteVinculado({ cuentas_desde: meses[0] });
      const quien = new QuienPaga(e, v);
      const pagar = async (cuerpo: object, monto_centavos: number) => {
        if (!enLinea) {
          await e
            .post(`/contratos/${v.id}/pagos`, {
              ...cuerpo,
              monto_centavos,
              fecha: enDias(0),
              medio: 'TRANSFERENCIA',
            })
            .expect(201);
          return;
        }
        const p = await quien.empezar(cuerpo);
        await new Pagina(prueba.app, p.direccion_para_pagar!)
          .enviar()
          .expect(303);
      };
      // Un mes directo antes del acuerdo, y el resto por cuotas.
      await pagar({ periodo: meses[0] }, CANON);
      const acuerdo = (
        await e
          .post(
            `/inquilino/contratos/${v.id}/acuerdos`,
            {
              cubre: [{ concepto: 'CANON', periodo: meses[1] }],
              iguales: { cantidad: 2, primera: enDias(5) },
            },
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
      for (const c of acuerdo.cuotas) {
        await pagar(
          { concepto: 'CUOTA_ACUERDO', cuota_id: c.id },
          c.valor_centavos,
        );
      }
      const d = await documento({ acuerdo_id: acuerdo.id });
      const l = { e, v, pagos: [] };
      const r = (
        await e.post(`/contratos/${v.id}/paz-y-salvo`, {
          alcance: 'COMPLETO',
          estado_del_lugar: 'Todo en orden',
          llaves_devueltas: true,
        })
      ).body as { grupos?: { con_respaldo: { concepto: string }[] } };
      return {
        pdf: textoVisibleDelPdf(archivo(d.ruta)),
        html: await publica(
          `/verificar/acuerdo-de-pago/${d.codigo_verificacion}`,
        ),
        expediente: textoVisibleDelPdf(
          await bajar(
            l,
            `/contratos/${v.id}/expediente/pdf?secciones=ACUERDOS`,
          ),
        ),
        cierre: textoVisibleDelPdf(
          await bajar(
            l,
            `/contratos/${v.id}/meses/${meses[1].slice(0, 7)}/cierre/pdf`,
          ),
        ),
        conRespaldo: (r.grupos?.con_respaldo ?? []).filter(
          (x) => x.concepto === 'ARRIENDO',
        ),
      };
    };
    const conCuotas = await acuerdoDe(true);
    for (const texto of [
      conCuotas.pdf,
      conCuotas.html,
      conCuotas.expediente,
      conCuotas.cierre,
    ]) {
      marcado(texto);
    }
    expect(conCuotas.conRespaldo).toEqual([]);
    const real = await acuerdoDe(false);
    for (const texto of [real.pdf, real.html, real.expediente, real.cierre]) {
      limpio(texto);
    }
  });

  it('Ingresos y el resumen de gastos: la cifra de siempre, y cuánto de ella es de prueba', async () => {
    const TOTAL = SALDO + 3 * CANON;
    interface Panel {
      ingresos_mes_centavos: number;
      recaudo: { aprobado_centavos: number };
      anio: { total_actual_centavos: number };
      de_prueba: {
        ingresos_mes_centavos: number;
        recaudo_aprobado_centavos: number;
        total_anio_centavos: number;
        ultimos_12_meses: { actual_centavos: number }[];
        por_inmueble: { ingresos_anio_centavos: number }[];
      };
    }
    interface Resumen {
      recibido_centavos: number;
      recibido_de_prueba_centavos: number;
      por_inmueble: PagosPorMes[];
      por_mes: PagosPorMes[];
    }
    for (const l of [dePrueba, deVerdad]) {
      const suyo = l === dePrueba ? TOTAL : 0;
      const panel = (await l.e.get('/arrendadores/panel').expect(200))
        .body as Panel;
      expect(panel.ingresos_mes_centavos).toBe(TOTAL);
      expect(panel.de_prueba).toMatchObject({
        ingresos_mes_centavos: suyo,
        total_anio_centavos: suyo,
        recaudo_aprobado_centavos:
          l === dePrueba ? panel.recaudo.aprobado_centavos : 0,
      });
      expect(panel.de_prueba.ultimos_12_meses).toHaveLength(12);
      expect(panel.de_prueba.ultimos_12_meses[11].actual_centavos).toBe(suyo);
      expect(panel.de_prueba.por_inmueble[0].ingresos_anio_centavos).toBe(suyo);

      const resumen = (await l.e.get('/gastos/resumen').expect(200))
        .body as Resumen;
      expect(resumen.recibido_centavos).toBe(panel.anio.total_actual_centavos);
      expect(resumen.recibido_de_prueba_centavos).toBe(suyo);
      for (const parte of [resumen.por_inmueble, resumen.por_mes]) {
        expect(
          parte.reduce((s, x) => s + x.recibido_de_prueba_centavos, 0),
        ).toBe(suyo);
      }
      const pdf = textoVisibleDelPdf(await bajar(l, '/gastos/resumen/pdf'));
      const csv = (await bajar(l, '/gastos/resumen/csv')).toString('utf8');
      if (l === dePrueba) {
        marcado(pdf);
        marcado(csv);
        expect(csv).not.toContain('Pagos aprobados');
      } else {
        limpio(pdf);
        limpio(csv);
      }
    }
  });

  it('en el historial que se comparte, un mes de prueba no cuenta como pagado a tiempo ni tarde', async () => {
    const pagosDe = async ({ e, v }: Lado) => {
      const { arriendos } = (
        await e.get('/inquilino/historial', v.inquilino).expect(200)
      ).body as {
        arriendos: { pagos: Record<string, number> | null }[];
      };
      return arriendos[0].pagos;
    };
    // Con menos de tres meses vencidos todavía no hay datos: se corre el inicio de las cuentas.
    for (const l of [dePrueba, deVerdad]) {
      await prueba.prisma.contrato.update({
        where: { id: l.v.id },
        data: { cuentas_desde: new Date(primerDiaDelMes(-5)) },
      });
    }
    const real = await pagosDe(deVerdad);
    const conPrueba = await pagosDe(dePrueba);
    expect(real).toMatchObject({ de_prueba: 0 });
    const vencidos = real!.a_tiempo + real!.tarde;
    expect(vencidos).toBeGreaterThanOrEqual(2);
    expect(conPrueba).toMatchObject({
      a_tiempo: 0,
      tarde: 0,
      de_prueba: vencidos,
      debe: real!.debe,
    });
  });

  it('en la historia pública del lugar, un paz y salvo con pagos de prueba no cuenta', async () => {
    const conPazYSalvo = async ({ e, v }: Lado) => {
      const arriendos = await prueba.prisma.contrato.findMany({
        where: { id: v.id },
        select: SELECT_ARRIENDO,
      });
      expect(arriendos[0].documentos_emitidos.length).toBeGreaterThan(0);
      // Como si hubiera terminado este mes.
      const terminado = arriendos.map((a) => ({
        ...a,
        estado: 'VENCIDO' as const,
        fecha_fin: new Date(enDias(0)),
      }));
      const h = armarHistoria(
        { arriendos: terminado, arreglos: [] },
        { correo_verificado_en: null, arriendos: terminado, arreglos: [] },
      );
      expect(e.arrendadorId).toBeTruthy();
      return [
        h.arriendos[0].con_paz_y_salvo,
        h.quien_arrienda.arriendos_con_paz_y_salvo,
      ];
    };
    expect(await conPazYSalvo(deVerdad)).toEqual([true, 1]);
    expect(await conPazYSalvo(dePrueba)).toEqual([null, null]);
  });

  it('el asistente no cuenta lo de prueba como plata recibida, y lo dice aparte', async () => {
    const preguntar = async ({ e }: Lado, herramienta: string) =>
      JSON.stringify(
        await prueba.app
          .get(HerramientasAsistenteService, { strict: false })
          .ejecutar(
            herramienta,
            {},
            { rol: 'ARRENDADOR', arrendadorId: e.arrendadorId },
          ),
      );
    for (const herramienta of ['ingresos_del_anio', 'resumen_panel']) {
      const conPrueba = await preguntar(dePrueba, herramienta);
      expect(conPrueba).toMatch(
        herramienta === 'resumen_panel'
          ? /"ingresos_mes_cop":"\$0"/
          : /"total_anio_cop":"\$0"/,
      );
      expect(conPrueba).toContain('no son plata de verdad');
      const real = await preguntar(deVerdad, herramienta);
      expect(real).toContain('$32.500');
      limpio(real);
    }
  });
});
