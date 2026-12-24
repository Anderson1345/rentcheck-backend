import { INestApplication } from '@nestjs/common';
import { App } from 'supertest/types';
import { AlertaSchedulerService } from '../src/alerta/alerta-scheduler.service';
import { armarPrecargaInquilino } from '../src/asistente/precarga';
import { LecturasAsistenteService } from '../src/asistente/herramientas/lecturas-asistente.service';
import { hoyEnBogota } from '../src/common/hoy-bogota.util';
import { recalcularEstadoPagoContrato } from '../src/common/recalcular-estado-pago';
import { PrismaService } from '../src/prisma/prisma.service';
import { BucketEnMemoria, levantarApp } from './helpers/app-de-prueba';
import { archivoDePrueba } from './helpers/archivos.helper';
import { autenticarInquilino } from './helpers/crear-datos.helper';
import { Escenario, idDe } from './helpers/escenario';
import { enDias, primerDiaDelMes } from './helpers/fechas.helper';
import { textoDelPdf } from './helpers/texto-pdf.helper';

type Json = Record<string, unknown>;
const cuerpo = (r: { body: unknown }) => r.body as Json;
const codigo = (r: { body: unknown }) => cuerpo(r).codigo;
const dia = (texto: unknown) => String(texto).slice(0, 10);

interface Cuenta {
  estadoPago: string;
  periodos: { periodo: string; estado: string }[];
  saldo_anterior: Json | null;
}

describe('Arriendo que ya existe (e2e, BK1 F3)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let bucket: BucketEnMemoria;
  let cerrar: () => Promise<void>;
  let e: Escenario;
  let otro: Escenario;

  beforeAll(async () => {
    ({ app, prisma, bucket, cerrar } = await levantarApp());
    e = await Escenario.crear(app);
    otro = await Escenario.crear(app, 'Otra Persona');
  });

  afterAll(() => cerrar());

  const crear = async (datos: Json = {}) =>
    cuerpo(await e.existente(datos).expect(201));
  const cuenta = async (id: unknown) =>
    (await e.get(`/contratos/${String(id)}/estado-cuenta`).expect(200))
      .body as Cuenta;
  const enBase = (id: unknown) =>
    prisma.contrato.findUniqueOrThrow({ where: { id: String(id) } });
  const anotar = (id: unknown, datos: Json = {}) =>
    e.post(`/contratos/${String(id)}/pagos`, {
      monto_centavos: 1_000_000,
      fecha: enDias(0),
      medio: 'TRANSFERENCIA',
      ...datos,
    });
  const codigoDe = (contrato: Json) =>
    (contrato.codigo_acceso as { codigo: string }).codigo;

  describe('crear', () => {
    it('un arriendo viejo con cuentas desde este mes no debe nada de antes, y crea lugar, unidad y código sin PDF', async () => {
      const contrato = await crear();
      expect(contrato).toMatchObject({
        estado: 'ACTIVO',
        origen: 'YA_EXISTIA',
        acuerdo: 'DE_PALABRA',
        termino_meses: 12,
        saldo_anterior: null,
        supera_tope: false,
        vinculado: false,
        pdf_contrato_url: null,
        inquilino: { nombre: 'Saturnino Echavarria', cedula: null },
        unidad: { acepta_mascotas: null, canon_base_centavos: 1_000_000 },
      });
      expect(codigoDe(contrato)).toMatch(/^RC-/);
      const { periodos } = await cuenta(contrato.id);
      expect(periodos.map((p) => dia(p.periodo))[0]).toBe(primerDiaDelMes());
      expect(periodos.every((p) => dia(p.periodo) >= primerDiaDelMes())).toBe(
        true,
      );
      expect(
        await prisma.documentoContrato.count({
          where: { contrato_id: String(contrato.id) },
        }),
      ).toBe(0);
      const inmueble = await prisma.inmueble.findFirstOrThrow({
        where: {
          unidades: {
            some: { contratos: { some: { id: String(contrato.id) } } },
          },
        },
      });
      expect(inmueble.matricula_inmobiliaria).toBeNull();
      const [hecho] = await prisma.hecho.findMany({
        where: { contrato_id: String(contrato.id) },
      });
      expect(hecho.tipo).toBe('CONTRATO_CREADO');
    });

    it('la fecha de fin es el próximo aniversario que no ha pasado', async () => {
      const contrato = await crear({ fecha_inicio: enDias(-1000) });
      const fin = new Date(String(contrato.fecha_fin));
      const hoy = hoyEnBogota();
      expect(fin.getTime()).toBeGreaterThan(hoy.getTime());
      expect((fin.getTime() - hoy.getTime()) / 86_400_000).toBeLessThan(367);
      const siguiente = new Date(fin.getTime() + 86_400_000);
      expect(siguiente.toISOString().slice(5, 10)).toBe(
        enDias(-1000).slice(5, 10),
      );
    });

    it('en una unidad que ya hay, con las reglas de siempre: ajena 404 y ocupada 409', async () => {
      const contrato = await crear();
      const unidad_id = (contrato.unidad as Json).id;
      const enUnidad = { lugar_nuevo: undefined, unidad_id };
      await e.existente(enUnidad).expect(409);
      await otro.existente(enUnidad).expect(404);
    });

    it('sin fecha de fin, un local pide FECHA_FIN_REQUERIDA y no deja un lugar a medias', async () => {
      const lugar_nuevo = {
        nombre: 'Local 1',
        direccion: 'Carrera sin local',
        ciudad: 'Tunja',
        tipo: 'LOCAL',
      };
      expect(codigo(await e.existente({ lugar_nuevo }).expect(400))).toBe(
        'FECHA_FIN_REQUERIDA',
      );
      expect(
        await prisma.inmueble.count({
          where: { direccion: 'Carrera sin local' },
        }),
      ).toBe(0);
      await e.existente({ lugar_nuevo, fecha_fin: enDias(200) }).expect(201);
    });

    it.each([
      ['LUGAR_REQUERIDO', { lugar_nuevo: undefined }],
      ['INQUILINO_REQUERIDO', { inquilino_nuevo: undefined }],
      ['FECHA_INICIO_FUTURA', { fecha_inicio: enDias(3) }],
      ['CUENTAS_DESDE_INVALIDA', { cuentas_desde: primerDiaDelMes(2) }],
      ['CUENTAS_DESDE_INVALIDA', { cuentas_desde: primerDiaDelMes(-40) }],
      ['ULTIMO_AUMENTO_INVALIDO', { ultimo_aumento: enDias(-1200) }],
      ['DEPOSITO_NO_PERMITIDO_VIVIENDA', { deposito_centavos: 500_000 }],
      ['FECHA_FIN_PASADA', { fecha_fin: enDias(-5) }],
    ])('400 %s', async (esperado, datos) => {
      expect(codigo(await e.existente(datos).expect(400))).toBe(esperado);
    });

    it('la misma clave devuelve el mismo arriendo', async () => {
      const datos = e.cuerpoExistente();
      const enviar = () =>
        e
          .post('/contratos/existente', datos)
          .set('Idempotency-Key', 'arriendo-existente-1');
      const primero = await enviar().expect(201);
      const segundo = await enviar().expect(201);
      expect(idDe(segundo)).toBe(idDe(primero));
      expect(segundo.headers['idempotent-replayed']).toBe('true');
    });

    it('si supera el tope legal lo advierte y lo crea', async () => {
      const inmueble = cuerpo(
        await e
          .post('/inmuebles', {
            direccion: 'Calle del tope 1',
            ciudad: 'Tunja',
            estrato: 3,
            matricula_inmobiliaria: 'TOPE-1',
            avaluo_catastral_centavos: 1_000_000,
            avaluo_anio: hoyEnBogota().getUTCFullYear(),
          })
          .expect(201),
      );
      const [unidad] = inmueble.unidades as { id: string }[];
      expect(
        await crear({ lugar_nuevo: undefined, unidad_id: unidad.id }),
      ).toMatchObject({ supera_tope: true, estado: 'ACTIVO' });
    });
  });

  describe('prórroga y aumento', () => {
    it('la prórroga automática es de 12 meses y no genera otrosí', async () => {
      const { id } = await crear();
      const inicio = enDias(-1100);
      await prisma.contrato.update({
        where: { id: String(id) },
        data: {
          fecha_inicio: new Date(inicio),
          fecha_fin: new Date(enDias(-5)),
        },
      });
      await app
        .get(AlertaSchedulerService)
        .ejecutarVencimientosYProrrogas(hoyEnBogota());
      const prorrogas = await prisma.prorroga.findMany({
        where: { contrato_id: String(id) },
      });
      expect(prorrogas.map((p) => [p.tipo, p.meses])).toEqual([
        ['AUTOMATICA', 12],
      ]);
      expect(
        await prisma.documentoContrato.count({
          where: { contrato_id: String(id) },
        }),
      ).toBe(0);
    });

    it('la manual y su vista previa también, y dicen que no hay otrosí', async () => {
      const { id } = await crear();
      await prisma.contrato.update({
        where: { id: String(id) },
        data: { fecha_fin: new Date(enDias(20)) },
      });
      const previa = await e
        .get(`/contratos/${String(id)}/prorroga/vista-previa`)
        .expect(200);
      expect(cuerpo(previa)).toMatchObject({ meses: 12 });
      const aplicada = await e
        .post(`/contratos/${String(id)}/prorrogar`)
        .expect(201);
      expect(cuerpo(aplicada)).toMatchObject({
        prorroga: { meses: 12 },
        genera_otrosi: false,
      });
      const regenerar = await e
        .post(`/contratos/${String(id)}/documentos/regenerar`)
        .expect(201);
      expect(cuerpo(regenerar)).toEqual({
        generados: [],
        ya_existian: 0,
        genera_otrosi: false,
      });
    });

    it('el aumento se cuenta desde el último que se hizo antes de RentCheck', async () => {
      await prisma.configuracionIpc.upsert({
        where: { anio: hoyEnBogota().getUTCFullYear() - 1 },
        create: { anio: hoyEnBogota().getUTCFullYear() - 1, porcentaje: 5 },
        update: {},
      });
      const reciente = await crear({ ultimo_aumento: enDias(-60) });
      expect(
        codigo(
          await e
            .get(`/contratos/${String(reciente.id)}/incremento/vista-previa`)
            .expect(409),
        ),
      ).toBe('INCREMENTO_ANTES_DE_12_MESES');
      const viejo = await crear({ ultimo_aumento: enDias(-400) });
      expect(
        cuerpo(
          await e
            .post(`/contratos/${String(viejo.id)}/aplicar-incremento`)
            .expect(201),
        ),
      ).toMatchObject({ genera_otrosi: false });
    });
  });

  describe('saldo de antes', () => {
    const conSaldo = (datos: Json = {}) =>
      e.existenteVinculado({
        saldo_anterior_centavos: 700_000,
        cuentas_desde: primerDiaDelMes(1),
        ...datos,
      });

    it('no cambia la mora ni los ingresos hasta que se abona, y nunca paga un mes', async () => {
      const panel = async () =>
        cuerpo(await e.get('/arrendadores/panel').expect(200)) as {
          ingresos_mes_centavos: number;
          mora: unknown;
        };
      const antes = await panel();
      const v = await conSaldo();
      expect((await cuenta(v.id)).saldo_anterior).toEqual({
        inicial: 700_000,
        pagado: 0,
        pendiente: 700_000,
        en_desacuerdo: false,
      });
      await prisma.$transaction((tx) => recalcularEstadoPagoContrato(tx, v.id));
      expect((await enBase(v.id)).estado_pago).toBe('PENDIENTE');
      const conDeuda = await panel();
      expect(conDeuda.mora).toEqual(antes.mora);
      expect(conDeuda.ingresos_mes_centavos).toBe(antes.ingresos_mes_centavos);

      const abono = cuerpo(
        await anotar(v.id, {
          concepto: 'SALDO_ANTERIOR',
          monto_centavos: 500_000,
        }).expect(201),
      );
      expect(abono).toMatchObject({
        concepto: 'SALDO_ANTERIOR',
        estado: 'APROBADO',
      });
      expect(dia(abono.periodo)).toBe(primerDiaDelMes(0));
      const despues = await cuenta(v.id);
      expect(despues.saldo_anterior).toMatchObject({
        pagado: 500_000,
        pendiente: 200_000,
      });
      expect((await panel()).ingresos_mes_centavos).toBe(
        antes.ingresos_mes_centavos + 500_000,
      );
      const recibo = await e.get(`/pagos/${String(abono.id)}/recibo`);
      expect(recibo.status).toBe(200);
      const documento = await prisma.documentoEmitido.findFirstOrThrow({
        where: { pago_id: String(abono.id) },
      });
      const pdf = bucket.archivos.get(documento.ruta);
      expect(textoDelPdf(pdf ?? Buffer.alloc(0))).toContain('Saldo de antes');
      const pagina = await e
        .get(`/verificar/recibo/${documento.codigo_verificacion}`)
        .expect(200);
      expect(pagina.text).toContain('Saldo de antes');
    });

    it('el inquilino lo reporta igual y ningún abono pasa de lo pendiente, ni al aprobar', async () => {
      const v = await conSaldo();
      const demas = await e
        .reportar(v, { concepto: 'SALDO_ANTERIOR', monto_centavos: '700001' })
        .expect(409);
      expect(codigo(demas)).toBe('SUPERA_EL_SALDO');
      expect(cuerpo(demas).detalles).toEqual({ pendiente_centavos: 700_000 });
      const reporte = await e
        .reportar(v, { concepto: 'SALDO_ANTERIOR', monto_centavos: '400000' })
        .expect(201);
      await prisma.pago.create({
        data: {
          arrendador_id: e.arrendadorId,
          contrato_id: v.id,
          monto_centavos: 600_000,
          fecha_reportada: hoyEnBogota(),
          periodo: new Date(primerDiaDelMes(0)),
          estado: 'APROBADO',
          concepto: 'SALDO_ANTERIOR',
        },
      });
      expect(
        codigo(await e.patch(`/pagos/${idDe(reporte)}/aprobar`).expect(409)),
      ).toBe('SUPERA_EL_SALDO');
    });

    it('sin saldo de antes: 409 SIN_SALDO_ANTERIOR', async () => {
      const { id } = await crear();
      expect(
        codigo(await anotar(id, { concepto: 'SALDO_ANTERIOR' }).expect(409)),
      ).toBe('SIN_SALDO_ANTERIOR');
    });

    it('el paz y salvo no procede mientras quede saldo', async () => {
      const v = await conSaldo();
      const no = await e.post(`/contratos/${v.id}/paz-y-salvo`).expect(409);
      expect(cuerpo(no)).toMatchObject({
        codigo: 'PAZ_Y_SALVO_NO_PROCEDE',
        detalles: { motivo: 'SALDO_ANTERIOR_PENDIENTE' },
      });
      await anotar(v.id, {
        concepto: 'SALDO_ANTERIOR',
        monto_centavos: 700_000,
      }).expect(201);
      await e.post(`/contratos/${v.id}/paz-y-salvo`).expect(201);
    });

    it('el inquilino lo ve, dice que no está de acuerdo, las dos partes cuentan y el arrendador lo corrige', async () => {
      const v = await conSaldo();
      const mia = `/inquilino/contratos/${v.id}/saldo-anterior`;
      const suya = `/contratos/${v.id}/saldo-anterior`;
      const cuentaMia = await e
        .get(`/inquilino/contratos/${v.id}/estado-cuenta`, v.inquilino)
        .expect(200);
      expect(cuerpo(cuentaMia).saldo_anterior).toMatchObject({
        pendiente: 700_000,
      });
      const abierto = await e
        .post(`${mia}/desacuerdo`, { texto: 'Eran 300' }, v.inquilino)
        .expect(201);
      expect(cuerpo(abierto)).toMatchObject({
        pendiente: 700_000,
        en_desacuerdo: true,
        desacuerdo: { tipo: 'SALDO_NO_ES_ASI', abierto_por: 'INQUILINO' },
      });
      expect(
        codigo(await e.post(`${mia}/desacuerdo`, {}, v.inquilino).expect(409)),
      ).toBe('DESACUERDO_YA_ABIERTO');
      await e
        .subir(`${suya}/desacuerdo/versiones`)
        .field('texto', 'Aquí está el cuaderno')
        .attach('foto', archivoDePrueba('png'), {
          filename: 'c.png',
          contentType: 'image/png',
        })
        .expect(201);
      await otro.get(suya).expect(404);
      expect(
        codigo(
          await e
            .post(`${suya}/desacuerdo/resolver`, {
              saldo_anterior_centavos: 900_000_000_000,
            })
            .expect(400),
        ),
      ).toBe('VALIDACION');
      const resuelto = await e
        .post(`${suya}/desacuerdo/resolver`, {
          saldo_anterior_centavos: 300_000,
        })
        .expect(200);
      expect(cuerpo(resuelto)).toMatchObject({
        inicial: 300_000,
        pendiente: 300_000,
        en_desacuerdo: false,
        desacuerdo: { resolucion: 'SALDO_CORREGIDO' },
      });
      expect(
        (cuerpo(resuelto).desacuerdo as { versiones: unknown[] }).versiones,
      ).toHaveLength(2);
      expect(
        await prisma.alerta.count({
          where: { contrato_id: v.id, tipo: 'DESACUERDO_RESUELTO' },
        }),
      ).toBe(1);
      const tipos = (
        await prisma.hecho.findMany({
          where: { contrato_id: v.id },
          orderBy: { secuencia: 'asc' },
        })
      ).map((h) => h.tipo);
      expect(tipos.slice(-4)).toEqual([
        'DESACUERDO_ABIERTO',
        'DESACUERDO_VERSION_AGREGADA',
        'DESACUERDO_RESUELTO',
        'SALDO_ANTERIOR_CORREGIDO',
      ]);
    });

    it('el inquilino también puede ceder, y el saldo no baja de lo ya abonado', async () => {
      const v = await conSaldo();
      const mia = `/inquilino/contratos/${v.id}/saldo-anterior/desacuerdo`;
      await anotar(v.id, {
        concepto: 'SALDO_ANTERIOR',
        monto_centavos: 500_000,
      }).expect(201);
      await e.post(mia, {}, v.inquilino).expect(201);
      expect(
        codigo(
          await e
            .post(`/contratos/${v.id}/saldo-anterior/desacuerdo/resolver`, {
              saldo_anterior_centavos: 400_000,
            })
            .expect(409),
        ),
      ).toBe('SALDO_MENOR_QUE_LO_ABONADO');
      const cedido = await e
        .post(`${mia}/resolver`, {}, v.inquilino)
        .expect(200);
      expect(cuerpo(cedido)).toMatchObject({
        inicial: 700_000,
        desacuerdo: { resolucion: 'ESTA_BIEN' },
      });
    });
  });

  describe('identidad sin cédula', () => {
    it('dos personas sin cédula, con dos arrendadores, nunca quedan mezcladas', async () => {
      const uno = await e.existenteVinculado();
      const dos = await otro.existenteVinculado();
      const [a, b] = [await enBase(uno.id), await enBase(dos.id)];
      expect(a.inquilino_id).not.toBe(b.inquilino_id);
      for (const [v, ajeno] of [
        [uno, dos],
        [dos, uno],
      ]) {
        const lista = await e
          .get('/inquilino/contratos', v.inquilino)
          .expect(200);
        expect((lista.body as { id: string }[]).map((c) => c.id)).toEqual([
          v.id,
        ]);
        await e
          .get(`/inquilino/contratos/${ajeno.id}`, v.inquilino)
          .expect(404);
      }
    });

    it('quien ya tiene cuenta vincula el código y el contrato pasa a su cuenta; la identidad vacía se conserva', async () => {
      const cuentaPropia = await e.vinculado();
      const contrato = await crear();
      const antes = await enBase(contrato.id);
      const vincular = (token: string) =>
        e.post(
          '/inquilino/contratos/vincular',
          { codigo: codigoDe(contrato) },
          token,
        );
      await vincular(cuentaPropia.inquilino).expect(200);
      await vincular(cuentaPropia.inquilino).expect(200);
      const despues = await enBase(contrato.id);
      expect(despues.inquilino_id).toBe(
        (await enBase(cuentaPropia.id)).inquilino_id,
      );
      expect(despues.inquilino_cedula).toBeNull();
      expect(
        await prisma.inquilino.count({ where: { id: antes.inquilino_id } }),
      ).toBe(1);
      // El código ya usado responde lo de siempre a otra cuenta.
      const tercera = await e.vinculado();
      const usado = await vincular(tercera.inquilino).expect(404);
      const inventado = await e
        .post(
          '/inquilino/contratos/vincular',
          { codigo: 'RC-ABCD-EFGH' },
          tercera.inquilino,
        )
        .expect(404);
      expect(cuerpo(usado).codigo).toBe(cuerpo(inventado).codigo);
    });

    it('dos cuentas con el mismo código a la vez: solo una se queda con el contrato', async () => {
      const cuentas = [await e.vinculado(), await e.vinculado()];
      const contrato = await crear();
      const estados = await Promise.all(
        cuentas.map((c) =>
          e
            .post(
              '/inquilino/contratos/vincular',
              { codigo: codigoDe(contrato) },
              c.inquilino,
            )
            .then((r) => r.status),
        ),
      );
      expect(estados.sort()).toEqual([200, 404]);
    });

    it('con cédula todo sigue igual: el código de otra persona no se vincula', async () => {
      const cuentaPropia = await e.vinculado();
      const contrato = await crear({
        inquilino_nuevo: {
          nombre: 'Con Cédula',
          telefono: '3000000000',
          cedula: '52.111.222',
        },
      });
      expect(contrato.inquilino).toMatchObject({ cedula: '52111222' });
      await e
        .post(
          '/inquilino/contratos/vincular',
          { codigo: codigoDe(contrato) },
          cuentaPropia.inquilino,
        )
        .expect(404);
    });

    it('la cédula se puede agregar después de vincular, y solo eso', async () => {
      const v = await e.existenteVinculado();
      const ruta = `/contratos/${v.id}/inquilino`;
      const identidad = (await enBase(v.id)).inquilino_id;
      expect(
        codigo(
          await e
            .patch(ruta, { cedula: '80111222', nombre: 'Otro' })
            .expect(409),
        ),
      ).toBe('CONTRATO_YA_VINCULADO');
      const puesta = await e.patch(ruta, { cedula: '80.111.222' }).expect(200);
      expect(cuerpo(puesta)).toMatchObject({
        inquilino: { cedula: '80111222' },
      });
      expect(cuerpo(puesta)).not.toHaveProperty('codigo_acceso');
      expect((await enBase(v.id)).inquilino_id).toBe(identidad);
      expect(
        codigo(await e.patch(ruta, { cedula: '80111223' }).expect(409)),
      ).toBe('CONTRATO_YA_VINCULADO');
    });

    it('un contrato de RentCheck pide la cédula a quien se registró sin ella', async () => {
      const existente = await crear();
      const { inquilino_id } = await enBase(existente.id);
      const nuevo = await e.contrato();
      const intento = await e
        .post('/contratos', {
          unidad_id: nuevo.unidad.id,
          inquilino_id,
          tipo_plantilla: 'VIVIENDA_URBANA_LEY_820',
          canon_centavos: 1_000_000,
          dia_pago: 5,
          forma_pago: 'Transferencia',
          datos_recaudo: 'Cuenta',
          fecha_inicio: enDias(400),
          fecha_fin: enDias(700),
        })
        .expect(409);
      expect(codigo(intento)).toBe('CEDULA_INQUILINO_REQUERIDA');
    });
  });

  describe('contrato escrito', () => {
    const aportar = (id: unknown, texto: string, tipo: 'png' | 'pdf' = 'png') =>
      e
        .subir(`/contratos/${String(id)}/contrato-aportado`)
        .attach('archivo', archivoDePrueba(tipo, texto), {
          filename: `pagina.${tipo}`,
          contentType: tipo === 'pdf' ? 'application/pdf' : 'image/png',
        });

    it('cada foto es una página con su huella; repetir la misma no la duplica y los dos la ven', async () => {
      const v = await e.existenteVinculado({ acuerdo: 'ESCRITO' });
      const una = await aportar(v.id, 'uno').expect(201);
      expect(cuerpo(una)).toMatchObject({
        tipo: 'CONTRATO_APORTADO',
        version: 1,
      });
      expect(cuerpo(una).hash_sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(cuerpo(una)).not.toHaveProperty('ruta');
      expect(idDe(await aportar(v.id, 'uno').expect(200))).toBe(idDe(una));
      await aportar(v.id, 'dos', 'pdf').expect(201);
      const lista = await e
        .get(`/inquilino/contratos/${v.id}/documentos`, v.inquilino)
        .expect(200);
      expect((lista.body as Json[]).map((d) => [d.tipo, d.version])).toEqual([
        ['CONTRATO_APORTADO', 1],
        ['CONTRATO_APORTADO', 2],
      ]);
    });

    it('ajeno 404, sin archivo 400 y en un contrato de RentCheck 409', async () => {
      const { id } = await crear();
      await otro
        .subir(`/contratos/${String(id)}/contrato-aportado`)
        .attach('archivo', archivoDePrueba('png'), {
          filename: 'p.png',
          contentType: 'image/png',
        })
        .expect(404);
      await e.subir(`/contratos/${String(id)}/contrato-aportado`).expect(400);
      const normal = await e.contrato();
      expect(codigo(await aportar(normal.id, 'x').expect(409))).toBe(
        'CONTRATO_NO_ADMITE_APORTADO',
      );
    });
  });

  it('con cédula, matrícula y mascotas en null responden el ZIP, el Panel, las personas y el asistente', async () => {
    const v = await e.existenteVinculado({
      cuentas_desde: primerDiaDelMes(1),
      saldo_anterior_centavos: 700_000,
    });
    const { unidad_id } = await enBase(v.id);
    const lecturas = app.get(LecturasAsistenteService);
    const inquilinoId = (await enBase(v.id)).inquilino_id;
    expect(
      await lecturas.contratoDelArrendador(e.arrendadorId, String(v.id)),
    ).toMatchObject({ unidad: expect.any(String) as string });
    expect(
      await lecturas.contratoDelInquilino(inquilinoId, String(v.id)),
    ).toMatchObject({ unidad: expect.any(String) as string });
    const [resumen] = armarPrecargaInquilino(
      await lecturas.contratosDelInquilino(inquilinoId),
      hoyEnBogota(),
    ).datos.contratos as Json[];
    expect(resumen).toMatchObject({
      saldo_en_mora_cop: '$0',
      saldo_de_antes_por_pagar_cop: '$7.000',
    });
    const { inmueble_id } = await prisma.unidad.findUniqueOrThrow({
      where: { id: unidad_id },
    });
    await e.get(`/inmuebles/${inmueble_id}`).expect(200);
    await e.get(`/inmuebles/${inmueble_id}/descargar-documentos`).expect(200);
    await e.get('/arrendadores/panel').expect(200);
    await e.get('/inquilinos').expect(200);
    await e.get(`/contratos/${v.id}`).expect(200);
    await e.get(`/unidades/${unidad_id}/tope-canon`).expect(200);
    await e.get('/inquilino/perfil', v.inquilino).expect(200);
    await e.get(`/inquilino/contratos/${v.id}/panel`, v.inquilino).expect(200);
  });

  it('con cuentas desde el mes entrante hay un próximo mes por pagar', async () => {
    const v = await e.existenteVinculado({
      cuentas_desde: primerDiaDelMes(1),
      dia_pago: 28,
    });
    const { periodos } = await cuenta(v.id);
    expect(periodos.every((p) => dia(p.periodo) >= primerDiaDelMes(1))).toBe(
      true,
    );
  });

  it('un código de un arriendo sin cédula sirve para crear la cuenta', async () => {
    const contrato = await crear();
    await autenticarInquilino(app, codigoDe(contrato), 'sin-cedula@correo.com');
    expect((await enBase(contrato.id)).vinculado_en).not.toBeNull();
  });

  describe('corregir el saldo y desde cuándo van las cuentas (BK1-C)', () => {
    const corregir = (id: unknown, datos: Json, token = e.token) =>
      e.patch(`/contratos/${String(id)}/saldo-anterior`, datos, token);
    const hechosDe = (id: unknown) =>
      prisma.hecho.findMany({
        where: { contrato_id: String(id), tipo: 'SALDO_ANTERIOR_CORREGIDO' },
        orderBy: { secuencia: 'asc' },
      });
    const noEditable = async (id: unknown) => {
      const antes = await enBase(id);
      expect(
        codigo(
          await corregir(id, { saldo_anterior_centavos: 77_000 }).expect(409),
        ),
      ).toBe('SALDO_NO_EDITABLE');
      expect(await enBase(id)).toEqual(antes);
      expect(await hechosDe(id)).toEqual([]);
    };

    it('cambia los dos, recalcula la cuenta y deja un hecho con antes y después; repetirlo no hace nada', async () => {
      const contrato = await crear({ saldo_anterior_centavos: 800_000 });
      const datos = {
        saldo_anterior_centavos: 300_000,
        cuentas_desde: primerDiaDelMes(-2),
      };
      for (let i = 0; i < 2; i += 1) {
        const respuesta = cuerpo(
          await corregir(contrato.id, datos).expect(200),
        );
        expect(respuesta).toMatchObject({
          id: contrato.id,
          saldo_anterior: { inicial: 300_000, pagado: 0, pendiente: 300_000 },
          supera_tope: false,
        });
        expect(dia(respuesta.cuentas_desde)).toBe(primerDiaDelMes(-2));
      }
      const { periodos, saldo_anterior } = await cuenta(contrato.id);
      expect(dia(periodos[0].periodo)).toBe(primerDiaDelMes(-2));
      expect(saldo_anterior).toMatchObject({ pendiente: 300_000 });
      expect((await enBase(contrato.id)).estado_pago).toBe('EN_MORA');
      expect(
        (await hechosDe(contrato.id)).map((h) => [h.antes, h.despues]),
      ).toEqual([
        [
          {
            saldo_anterior_centavos: 800_000,
            cuentas_desde: primerDiaDelMes(),
          },
          {
            saldo_anterior_centavos: 300_000,
            cuentas_desde: primerDiaDelMes(-2),
          },
        ],
      ]);
    });

    it('se puede uno solo; un saldo de 0 es que no había', async () => {
      const contrato = await crear({ saldo_anterior_centavos: 800_000 });
      await corregir(contrato.id, { saldo_anterior_centavos: 0 }).expect(200);
      expect((await enBase(contrato.id)).saldo_anterior_centavos).toBeNull();
      const con = cuerpo(
        await corregir(contrato.id, {
          cuentas_desde: primerDiaDelMes(1),
        }).expect(200),
      );
      expect(con.saldo_anterior).toBeNull();
      const textos = (
        cuerpo(
          await e.get(`/contratos/${String(contrato.id)}/historia`).expect(200),
        ).items as { texto: string }[]
      ).map((h) => h.texto);
      expect(textos).toContain('El saldo de antes quedó en $0.');
      expect(textos.some((t) => /^Las cuentas empiezan en /.test(t))).toBe(
        true,
      );
    });

    it('con las validaciones de creación', async () => {
      const { id } = await crear({ fecha_inicio: enDias(-70) });
      const mal = async (datos: Json) =>
        codigo(await corregir(id, datos).expect(400));
      expect(await mal({})).toBe('SIN_CAMPOS');
      expect(await mal({ saldo_anterior_centavos: -1 })).toBe('VALIDACION');
      expect(await mal({ saldo_anterior_centavos: 900_000_000_000 })).toBe(
        'VALIDACION',
      );
      for (const cuentas_desde of [
        primerDiaDelMes(2),
        primerDiaDelMes(-12),
        primerDiaDelMes().replace(/01$/, '02'),
      ]) {
        expect(await mal({ cuentas_desde })).toBe('CUENTAS_DESDE_INVALIDA');
      }
      expect(await hechosDe(id)).toEqual([]);
    });

    it('no se puede vinculado, con cualquier pago (también anulado) ni en un contrato hecho en RentCheck', async () => {
      const vinculado = await e.existenteVinculado();
      await noEditable(vinculado.id);

      const conPago = await crear();
      const pago = idDe(await anotar(conPago.id).expect(201));
      await e
        .post(`/pagos/${pago}/anular`, { motivo: 'PAGO_REPETIDO' })
        .expect(200);
      await noEditable(conPago.id);

      await noEditable((await e.contrato()).id);
    });

    it('sí se puede en cualquier estado, y solo quien arrienda', async () => {
      const { id } = await crear();
      for (const estado of [
        'VENCIDO',
        'TERMINADO_ANTICIPADAMENTE',
        'CANCELADO',
      ] as const) {
        await prisma.contrato.update({
          where: { id: String(id) },
          data: { estado },
        });
        const saldo_anterior_centavos = 10_000 + estado.length;
        await corregir(id, { saldo_anterior_centavos }).expect(200);
        expect(await enBase(id)).toMatchObject({
          estado,
          saldo_anterior_centavos,
        });
      }
      const datos = { saldo_anterior_centavos: 1 };
      await corregir(id, datos, otro.token).expect(404);
      const v = await e.existenteVinculado();
      await corregir(id, datos, v.inquilino).expect(401);
    });

    it('si el inquilino entra al mismo tiempo, gana uno solo y nada queda a medias', async () => {
      const contrato = await crear();
      const [entrada, correccion] = await Promise.all([
        autenticarInquilino(
          app,
          codigoDe(contrato),
          `carrera-saldo-${Date.now()}@correo.com`,
        ),
        corregir(contrato.id, { saldo_anterior_centavos: 55_000 }),
      ]);
      expect(entrada).toBeTruthy();
      const quedo = await enBase(contrato.id);
      expect(quedo.vinculado_en).not.toBeNull();
      expect([200, 409]).toContain(correccion.status);
      expect(quedo.saldo_anterior_centavos).toBe(
        correccion.status === 200 ? 55_000 : null,
      );
      expect(await hechosDe(contrato.id)).toHaveLength(
        correccion.status === 200 ? 1 : 0,
      );
    });
  });
});
