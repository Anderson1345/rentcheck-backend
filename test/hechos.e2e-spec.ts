import { HttpStatus, INestApplication } from '@nestjs/common';
import { Prisma, TipoHecho } from '@prisma/client';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import request from 'supertest';
import { App } from 'supertest/types';
import { AlertaSchedulerService } from '../src/alerta/alerta-scheduler.service';
import { hoyEnBogota } from '../src/common/hoy-bogota.util';
import { PaginaHechosDto } from '../src/hecho/dto/hechos.dto';
import { elArrendador, registrarHecho } from '../src/hecho/registrar-hecho';
import { IdempotenciaService } from '../src/idempotencia/idempotencia.service';
import { CAMPOS_FICHA } from '../src/inmueble/ficha/ficha.util';
import { PrismaService } from '../src/prisma/prisma.service';
import { levantarApp } from './helpers/app-de-prueba';
import { archivoDePrueba } from './helpers/archivos.helper';
import {
  autenticarInquilino,
  crearContrato,
  crearInmueble,
  registrarArrendador,
  RespuestaCrearContrato,
} from './helpers/crear-datos.helper';
import { enDias, primerDiaDelMes } from './helpers/fechas.helper';

const NOMBRE_ARRENDADOR = 'Rosalba Quintanilla';
const NOMBRE_INQUILINO = 'Fermin Zubizarreta';
const TELEFONO = '3114567890';
const DIRECCION = 'Calle 123 # 45-67';
const MOTIVO_LIBRE = 'Me voy para Villa de Leyva con mi hermana';

describe('Registro de hechos (e2e, BK1 F1)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let cerrar: () => Promise<void>;
  let cron: AlertaSchedulerService;
  let token: string;
  let arrendadorId: string;
  let otroToken: string;
  let matricula = 0;
  let cedula = 70_000_000;

  beforeAll(async () => {
    ({ app, prisma, cerrar } = await levantarApp());
    cron = app.get(AlertaSchedulerService);
    const sesion = await registrarArrendador(
      app,
      NOMBRE_ARRENDADOR,
      'rosalba-hechos@correo.com',
    );
    token = sesion.access_token;
    arrendadorId = sesion.arrendador.id;
    otroToken = (
      await registrarArrendador(app, 'Otra Persona', 'otra-hechos@correo.com')
    ).access_token;
    await prisma.configuracionIpc.create({
      data: { anio: hoyEnBogota().getUTCFullYear() - 1, porcentaje: 5.2 },
    });
  });

  afterAll(() => cerrar());

  const servidor = () => app.getHttpServer();
  const como = (t: string) => ({ Authorization: `Bearer ${t}` });
  const leer = (ruta: string, t: string) =>
    request(servidor()).get(ruta).set(como(t));
  const post = (ruta: string, t = token, cuerpo: object = {}) =>
    request(servidor()).post(ruta).set(como(t)).send(cuerpo);
  const patch = (ruta: string, t = token, cuerpo: object = {}) =>
    request(servidor()).patch(ruta).set(como(t)).send(cuerpo);

  async function nuevoContrato(
    datos: Record<string, unknown> = {},
  ): Promise<RespuestaCrearContrato> {
    matricula += 1;
    cedula += 1;
    const inmueble = await crearInmueble(app, token, `HE-${matricula}`);
    return crearContrato(app, token, inmueble.unidades[0].id, '', {
      inquilino_id: undefined,
      inquilino_nuevo: {
        nombre: NOMBRE_INQUILINO,
        cedula: String(cedula),
        telefono: TELEFONO,
      },
      ...datos,
    });
  }

  async function vinculado(datos: Record<string, unknown> = {}) {
    const contrato = await nuevoContrato(datos);
    const inquilino = await autenticarInquilino(
      app,
      contrato.codigo_acceso?.codigo ?? '',
      `inq-${cedula}@correo.com`,
    );
    return { contrato, inquilino, id: contrato.id };
  }

  function reportar(inquilino: string, id: string, clave?: string) {
    const peticion = request(servidor()).post('/pagos').set(como(inquilino));
    if (clave) {
      void peticion.set('Idempotency-Key', clave);
    }
    return peticion
      .field('contratoId', id)
      .field('monto_centavos', '1000000')
      .field('fecha_reportada', enDias(0))
      .attach('comprobante', archivoDePrueba('png', 'hechos'), {
        filename: 'recibo de Fermin.png',
        contentType: 'image/png',
      });
  }

  function pedirArreglo(inquilino: string, unidadId: string, clave?: string) {
    const peticion = request(servidor())
      .post('/solicitudes-mantenimiento')
      .set(como(inquilino));
    if (clave) {
      void peticion.set('Idempotency-Key', clave);
    }
    return peticion
      .field('unidadId', unidadId)
      .field('descripcion', `Gotera en ${DIRECCION}, llamar al ${TELEFONO}`)
      .field('urgencia', 'ALTO');
  }

  /** Los tipos de hecho de un contrato, del más viejo al más nuevo. */
  async function tiposDe(contratoId: string): Promise<TipoHecho[]> {
    const hechos = await prisma.hecho.findMany({
      where: { contrato_id: contratoId },
      orderBy: { secuencia: 'asc' },
      select: { tipo: true },
    });
    return hechos.map((h) => h.tipo);
  }

  const cuantos = (tipo: TipoHecho, contratoId: string) =>
    prisma.hecho.count({ where: { tipo, contrato_id: contratoId } });

  const id = (respuesta: { body: unknown }) =>
    (respuesta.body as { id: string }).id;

  it('pagos: cada cambio deja un hecho, con quién lo hizo y cómo estaba antes', async () => {
    const { inquilino, id: contratoId } = await vinculado();
    const primero = id(
      await reportar(inquilino, contratoId).expect(HttpStatus.CREATED),
    );
    const segundo = id(
      await reportar(inquilino, contratoId).expect(HttpStatus.CREATED),
    );
    const noAprobado = await patch(`/pagos/${segundo}/rechazar`, token, {
      motivo: 'OTRO',
      mensaje: `Hola ${NOMBRE_INQUILINO}, no lo veo`,
    }).expect(HttpStatus.OK);
    expect(
      (noAprobado.body as { resuelto_en: string | null }).resuelto_en,
    ).not.toBeNull();
    const tercero = await reportar(inquilino, contratoId).expect(
      HttpStatus.CREATED,
    );
    expect(tercero.body).toMatchObject({ resuelto_en: null });
    const aprobado = await patch(`/pagos/${id(tercero)}/aprobar`).expect(
      HttpStatus.OK,
    );
    expect(
      (aprobado.body as { resuelto_en: string | null }).resuelto_en,
    ).not.toBeNull();

    expect(await tiposDe(contratoId)).toEqual([
      'CONTRATO_CREADO',
      'CONTRATO_VINCULADO',
      'PAGO_REPORTADO',
      'PAGO_REEMPLAZADO',
      'PAGO_REPORTADO',
      'PAGO_NO_APROBADO',
      'PAGO_REPORTADO',
      'PAGO_APROBADO',
      'RECIBO_EMITIDO',
    ]);
    const reemplazado = await prisma.hecho.findFirstOrThrow({
      where: { tipo: 'PAGO_REEMPLAZADO', contrato_id: contratoId },
    });
    expect(reemplazado).toMatchObject({
      pago_id: primero,
      actor: 'INQUILINO',
      medio: 'APP',
      antes: { estado: 'PENDIENTE' },
      despues: { estado: 'REEMPLAZADO' },
    });
    const rechazo = await prisma.hecho.findFirstOrThrow({
      where: { tipo: 'PAGO_NO_APROBADO', contrato_id: contratoId },
    });
    expect(rechazo).toMatchObject({
      actor: 'ARRENDADOR',
      actor_id: arrendadorId,
      despues: { estado: 'RECHAZADO', motivo: 'OTRO', monto_centavos: 1000000 },
    });
    const recibo = await prisma.hecho.findFirstOrThrow({
      where: { tipo: 'RECIBO_EMITIDO', contrato_id: contratoId },
    });
    expect(recibo).toMatchObject({
      actor: 'SISTEMA',
      actor_id: null,
      medio: 'SISTEMA',
    });
    expect(recibo.documento_emitido_id).not.toBeNull();
    // Pedir el recibo otra vez no lo emite de nuevo.
    await request(servidor())
      .get(`/pagos/${id(tercero)}/recibo`)
      .set(como(token))
      .expect(HttpStatus.OK);
    expect(await cuantos('RECIBO_EMITIDO', contratoId)).toBe(1);
  });

  it('contrato: crear, corregir, código nuevo, aviso, terminación, paz y salvo y fotos', async () => {
    const contrato = await nuevoContrato();
    await patch(`/contratos/${contrato.id}`, token, {
      canon_centavos: 1_100_000,
      forma_pago: 'Efectivo en la casa',
    }).expect(HttpStatus.OK);
    // Sin cambios reales no hay hecho.
    await patch(`/contratos/${contrato.id}`, token, {
      canon_centavos: 1_100_000,
    }).expect(HttpStatus.OK);
    await patch(`/contratos/${contrato.id}/inquilino`, token, {
      telefono: '3000000001',
    }).expect(HttpStatus.OK);
    const nuevo = await post(`/contratos/${contrato.id}/regenerar-codigo`);
    const inquilino = await autenticarInquilino(
      app,
      (nuevo.body as { codigo: string }).codigo,
      'contrato-hechos@correo.com',
    );
    await post(`/contratos/${contrato.id}/aviso-no-renovacion`, token, {
      motivo: MOTIVO_LIBRE,
    }).expect(HttpStatus.CREATED);
    await post(`/contratos/${contrato.id}/cancelar-aviso-no-renovacion`).expect(
      HttpStatus.CREATED,
    );
    const terminacion = { motivo: MOTIVO_LIBRE, fecha_efectiva: enDias(0) };
    const base = `/inquilino/contratos/${contrato.id}`;
    await post(
      `${base}/solicitar-terminacion-anticipada`,
      inquilino,
      terminacion,
    ).expect(HttpStatus.CREATED);
    await post(`${base}/cancelar-terminacion-anticipada`, inquilino).expect(
      HttpStatus.CREATED,
    );
    await post(
      `${base}/solicitar-terminacion-anticipada`,
      inquilino,
      terminacion,
    ).expect(HttpStatus.CREATED);
    await post(
      `/contratos/${contrato.id}/confirmar-terminacion-anticipada`,
    ).expect(HttpStatus.CREATED);
    await request(servidor())
      .post(`/contratos/${contrato.id}/fotos-inventario`)
      .set(como(token))
      .field('momento', 'DEVOLUCION')
      .field('zona', `Cuarto de ${NOMBRE_INQUILINO}`)
      .attach('foto', archivoDePrueba('jpeg'), {
        filename: 'foto.jpg',
        contentType: 'image/jpeg',
      })
      .expect(HttpStatus.CREATED);

    expect(await tiposDe(contrato.id)).toEqual([
      'CONTRATO_CREADO',
      'CONTRATO_CORREGIDO',
      'CONTRATO_CORREGIDO',
      'CODIGO_ACCESO_REGENERADO',
      'CONTRATO_VINCULADO',
      'AVISO_NO_RENOVACION_DADO',
      'AVISO_NO_RENOVACION_CANCELADO',
      'TERMINACION_SOLICITADA',
      'TERMINACION_CANCELADA',
      'TERMINACION_SOLICITADA',
      'TERMINACION_CONFIRMADA',
      'CONTRATO_TERMINADO',
      'FOTO_INVENTARIO_AGREGADA',
    ]);
    const correccion = await prisma.hecho.findFirstOrThrow({
      where: { tipo: 'CONTRATO_CORREGIDO', contrato_id: contrato.id },
      orderBy: { secuencia: 'asc' },
    });
    expect(correccion).toMatchObject({
      antes: { canon_centavos: 1_000_000 },
      despues: {
        canon_centavos: 1_100_000,
        campos: ['canon_centavos', 'forma_pago'],
      },
    });
  });

  it('paz y salvo, incremento y prórroga manual', async () => {
    const contrato = await nuevoContrato({
      fecha_inicio: enDias(-400),
      fecha_fin: enDias(30),
    });
    await post(`/contratos/${contrato.id}/aplicar-incremento`).expect(
      HttpStatus.CREATED,
    );
    await post(`/contratos/${contrato.id}/prorrogar`, token, {
      meses: 6,
    }).expect(HttpStatus.CREATED);
    const nuevo = await nuevoContrato({
      fecha_inicio: enDias(0),
      fecha_fin: enDias(364),
      dia_pago: hoyEnBogota().getUTCDate(),
    });
    await post(`/contratos/${nuevo.id}/paz-y-salvo`).expect(HttpStatus.CREATED);
    await post(`/contratos/${nuevo.id}/paz-y-salvo`).expect(HttpStatus.OK);

    expect(await tiposDe(contrato.id)).toEqual([
      'CONTRATO_CREADO',
      'INCREMENTO_APLICADO',
      'PRORROGA_APLICADA',
    ]);
    expect(await tiposDe(nuevo.id)).toEqual([
      'CONTRATO_CREADO',
      'PAZ_Y_SALVO_EMITIDO',
    ]);
    const prorroga = await prisma.hecho.findFirstOrThrow({
      where: { tipo: 'PRORROGA_APLICADA', contrato_id: contrato.id },
    });
    expect(prorroga).toMatchObject({
      actor: 'ARRENDADOR',
      antes: { fecha_fin: enDias(30) },
      despues: { meses: 6, tipo: 'MANUAL' },
    });
    expect(prorroga.prorroga_id).not.toBeNull();
  });

  it('arreglos: pedido y cambios de estado, con resuelta_en', async () => {
    const { contrato, inquilino } = await vinculado();
    const pedido = await pedirArreglo(inquilino, contrato.unidad.id).expect(
      HttpStatus.CREATED,
    );
    expect(pedido.body).toMatchObject({ resuelta_en: null });
    const ruta = `/solicitudes-mantenimiento/${id(pedido)}/estado`;
    const enProceso = await patch(ruta, token, { estado: 'EN_PROCESO' });
    expect(enProceso.status).toBe(HttpStatus.OK);
    expect(enProceso.body).toMatchObject({ resuelta_en: null });
    const [uno, dos] = await Promise.all([
      patch(ruta, token, { estado: 'RESUELTO' }),
      patch(ruta, token, { estado: 'RESUELTO' }),
    ]);
    expect([uno.status, dos.status].sort()).toEqual([200, 409]);
    const resuelta = uno.status === 200 ? uno : dos;
    expect(
      (resuelta.body as { resuelta_en: string | null }).resuelta_en,
    ).not.toBeNull();

    const hechos = await prisma.hecho.findMany({
      where: { solicitud_id: id(pedido) },
      orderBy: { secuencia: 'asc' },
      select: { tipo: true, antes: true, despues: true, contrato_id: true },
    });
    expect(hechos).toEqual([
      {
        tipo: 'ARREGLO_PEDIDO',
        contrato_id: contrato.id,
        antes: null,
        despues: { estado: 'PENDIENTE', urgencia: 'ALTO' },
      },
      {
        tipo: 'ARREGLO_CAMBIO_ESTADO',
        contrato_id: contrato.id,
        antes: { estado: 'PENDIENTE' },
        despues: { estado: 'EN_PROCESO' },
      },
      {
        tipo: 'ARREGLO_CAMBIO_ESTADO',
        contrato_id: contrato.id,
        antes: { estado: 'EN_PROCESO' },
        despues: { estado: 'RESUELTO' },
      },
    ]);
  });

  it('el cron registra como SISTEMA, y dos corridas a la vez dejan un solo hecho por cambio', async () => {
    const vence = await nuevoContrato();
    const prorroga = await nuevoContrato();
    const termina = await nuevoContrato();
    const activa = await nuevoContrato({
      fecha_inicio: enDias(5),
      fecha_fin: enDias(370),
    });
    const cancela = await nuevoContrato({
      fecha_inicio: enDias(5),
      fecha_fin: enDias(370),
    });
    await post(`/contratos/${cancela.id}/cancelar-programado`).expect(
      HttpStatus.CREATED,
    );
    await post(`/contratos/${vence.id}/aviso-no-renovacion`).expect(
      HttpStatus.CREATED,
    );
    const ayer = new Date(`${enDias(-1)}T00:00:00Z`);
    const inicio = new Date(`${enDias(-366)}T00:00:00Z`);
    await prisma.contrato.updateMany({
      where: { id: { in: [vence.id, prorroga.id] } },
      data: { fecha_inicio: inicio, fecha_fin: ayer },
    });
    await prisma.contrato.update({
      where: { id: termina.id },
      data: {
        terminacionAnticipadaSolicitada: true,
        terminacionAnticipadaSolicitadaPor: 'INQUILINO',
        terminacionAnticipadaConfirmadaEn: new Date(),
        terminacion_fecha_efectiva: ayer,
      },
    });
    await prisma.contrato.update({
      where: { id: activa.id },
      data: { fecha_inicio: ayer },
    });

    await Promise.all([
      cron.ejecutarTransicionesDeEstado(),
      cron.ejecutarTransicionesDeEstado(),
    ]);
    await cron.ejecutarTransicionesDeEstado();

    expect((await tiposDe(vence.id)).slice(-1)).toEqual(['CONTRATO_VENCIDO']);
    expect(await cuantos('CONTRATO_VENCIDO', vence.id)).toBe(1);
    expect(await cuantos('PRORROGA_APLICADA', prorroga.id)).toBe(1);
    expect(await cuantos('CONTRATO_TERMINADO', termina.id)).toBe(1);
    expect(await cuantos('CONTRATO_ACTIVADO', activa.id)).toBe(1);
    expect(await cuantos('CONTRATO_CANCELADO', cancela.id)).toBe(1);
    const delSistema = await prisma.hecho.findMany({
      where: {
        contrato_id: { in: [vence.id, prorroga.id, termina.id, activa.id] },
        tipo: {
          in: [
            'CONTRATO_VENCIDO',
            'PRORROGA_APLICADA',
            'CONTRATO_TERMINADO',
            'CONTRATO_ACTIVADO',
          ],
        },
      },
    });
    expect(delSistema).toHaveLength(4);
    for (const hecho of delSistema) {
      expect(hecho).toMatchObject({
        actor: 'SISTEMA',
        actor_id: null,
        medio: 'SISTEMA',
      });
    }
  });

  it('BK1 F4: crear y anular un enlace', async () => {
    const { id: contratoId } = await vinculado();
    const pago = id(
      await post(`/contratos/${contratoId}/pagos`, token, {
        monto_centavos: 1_000_000,
        fecha: enDias(0),
        medio: 'EFECTIVO',
      }).expect(HttpStatus.CREATED),
    );
    const enlace = id(
      await post(`/pagos/${pago}/enlaces`, token, {
        proposito: 'RESPONDER_PAGO',
      }).expect(HttpStatus.CREATED),
    );
    await post(`/enlaces/${enlace}/anular`).expect(HttpStatus.OK);
    expect((await tiposDe(contratoId)).slice(-2)).toEqual([
      'ENLACE_CREADO',
      'ENLACE_ANULADO',
    ]);
  });

  it('BK1 F6: la ficha, sus fotos y la entrega', async () => {
    const contrato = await nuevoContrato();
    const { unidad_id, unidad } = await prisma.contrato.findUniqueOrThrow({
      where: { id: contrato.id },
      select: { unidad_id: true, unidad: { select: { inmueble_id: true } } },
    });
    const base = `/inmuebles/${unidad.inmueble_id}/unidades/${unidad_id}`;
    await patch(`${base}/ficha`, token, { piso: 3, amoblado: true }).expect(
      HttpStatus.OK,
    );
    const foto = id(
      await request(app.getHttpServer())
        .post(`${base}/fotos`)
        .set(como(token))
        .field('espacio', NOMBRE_INQUILINO)
        .attach('foto', archivoDePrueba('png', 'ficha'), {
          filename: 'f.png',
          contentType: 'image/png',
        })
        .expect(HttpStatus.CREATED),
    );
    await patch(`${base}/fotos/${foto}`, token, { visible: false }).expect(
      HttpStatus.OK,
    );
    await post(
      `/contratos/${contrato.id}/fotos-inventario/desde-ficha`,
      token,
      { ids: [foto] },
    ).expect(HttpStatus.CREATED);
    await request(servidor())
      .delete(`${base}/fotos/${foto}`)
      .set(como(token))
      .expect(HttpStatus.OK);
    expect((await tiposDe(contrato.id)).slice(-1)).toEqual([
      'FOTO_INVENTARIO_AGREGADA',
    ]);
    const deLaFicha = await prisma.hecho.findMany({
      where: { despues: { path: ['unidad'], equals: unidad_id } },
      orderBy: { secuencia: 'asc' },
    });
    expect(deLaFicha.map(({ tipo }) => tipo)).toEqual([
      'FICHA_CAMBIADA',
      'FOTO_FICHA_AGREGADA',
      'FOTO_FICHA_CAMBIADA',
      'FOTO_FICHA_RETIRADA',
    ]);
  });

  it('BK1 F9: servicios y facturas, sin números de cuenta ni textos', async () => {
    const { inquilino, id: contratoId } = await vinculado();
    const { unidad_id, unidad } = await prisma.contrato.findUniqueOrThrow({
      where: { id: contratoId },
      select: { unidad_id: true, unidad: { select: { inmueble_id: true } } },
    });
    const inmueble = `/inmuebles/${unidad.inmueble_id}`;
    await post(`${inmueble}/unidades/${unidad_id}/servicios`, token, {
      servicios: [
        { servicio: 'AGUA', modo: 'QUIEN_VIVE_AHI', numero_cuenta: '555-1' },
        { servicio: 'LUZ', modo: 'SE_REPARTE' },
      ],
    }).expect(HttpStatus.OK);
    const factura = {
      servicio: 'AGUA',
      mes: primerDiaDelMes(0).slice(0, 7),
      valor_centavos: 5_000_000,
      numero_factura: 'FAC-9',
      vence: enDias(5),
    };
    const facturas = `/inquilino/contratos/${contratoId}/facturas-servicio`;
    const subida = id(
      await post(facturas, inquilino, factura).expect(HttpStatus.CREATED),
    );
    await post(`${facturas}/${subida}/pago`, inquilino, {
      pagada_en: enDias(0),
    }).expect(HttpStatus.OK);
    await post(`/facturas-servicio/${subida}/pago`, token, {}).expect(
      HttpStatus.OK,
    );
    await post(`/facturas-servicio/${subida}/anular`, token, {
      motivo: 'OTRO',
      mensaje: MOTIVO_LIBRE,
    }).expect(HttpStatus.OK);
    expect(await tiposDe(contratoId)).toEqual([
      'CONTRATO_CREADO',
      'CONTRATO_VINCULADO',
      'SERVICIO_CONFIGURADO',
      'SERVICIO_CONFIGURADO',
      'FACTURA_SUBIDA',
      'FACTURA_PAGO_ANOTADO',
      'FACTURA_PAGO_CONFIRMADO',
      'FACTURA_ANULADA',
    ]);
    // La compartida no es de ningún contrato: su hecho es de quien arrienda.
    await post(`${inmueble}/facturas-servicio`, token, {
      ...factura,
      servicio: 'LUZ',
    }).expect(HttpStatus.CREATED);
    expect((await tiposDe(contratoId)).slice(-1)).toEqual(['FACTURA_ANULADA']);
    const todos = JSON.stringify(
      await prisma.hecho.findMany({ select: { antes: true, despues: true } }),
    );
    expect(todos).not.toMatch(/FAC-?9|555-?1/);
  });

  it('BK1 F10: la regla, el reparto y el reclamo, sin nada de los demás', async () => {
    const { inquilino, id: contratoId } = await vinculado();
    const { unidad_id, unidad } = await prisma.contrato.findUniqueOrThrow({
      where: { id: contratoId },
      select: { unidad_id: true, unidad: { select: { inmueble_id: true } } },
    });
    const inmueble = `/inmuebles/${unidad.inmueble_id}`;
    await post(`${inmueble}/unidades/${unidad_id}/servicios`, token, {
      servicios: [{ servicio: 'AGUA', modo: 'SE_REPARTE' }],
    }).expect(HttpStatus.OK);
    const participantes = [{ unidad_id, peso: 3 }, { peso: 1 }];
    await post(`${inmueble}/reglas-reparto`, token, {
      servicio: 'AGUA',
      metodo: 'PERSONAS',
      participantes,
    }).expect(HttpStatus.OK);
    const recibo = `/facturas-servicio/${id(
      await post(`${inmueble}/facturas-servicio`, token, {
        servicio: 'AGUA',
        mes: primerDiaDelMes(0).slice(0, 7),
        valor_centavos: 4_000_000,
      }).expect(HttpStatus.CREATED),
    )}/reparto`;
    const conHuella = async (ajuste: object) => ({
      ...ajuste,
      huella: (
        (
          await post(`${recibo}/vista-previa`, token, ajuste).expect(
            HttpStatus.OK,
          )
        ).body as { huella: string }
      ).huella,
    });
    await post(recibo, token, await conHuella({})).expect(HttpStatus.OK);
    const parte = async () =>
      (
        (
          await leer(
            `/inquilino/contratos/${contratoId}/partes`,
            inquilino,
          ).expect(HttpStatus.OK)
        ).body as { id: string; reclamos: { id: string }[] }[]
      )[0];
    const mia = `/inquilino/contratos/${contratoId}/partes/${(await parte()).id}`;
    await post(`${mia}/dada`, inquilino, {}).expect(HttpStatus.OK);
    await post(
      `/partes-factura/${(await parte()).id}/no-recibida`,
      token,
      {},
    ).expect(HttpStatus.OK);
    await post(`${mia}/reclamo`, inquilino, {
      motivo: 'OTRO',
      texto: MOTIVO_LIBRE,
    }).expect(HttpStatus.OK);
    await post(
      `/reclamos-parte/${(await parte()).reclamos[0].id}/aceptar`,
      token,
      await conHuella({ valor_centavos: 3_600_000 }),
    ).expect(HttpStatus.OK);
    await post(
      `/partes-factura/${(await parte()).id}/recibida`,
      token,
      {},
    ).expect(HttpStatus.OK);
    expect((await tiposDe(contratoId)).slice(2)).toEqual([
      'SERVICIO_CONFIGURADO',
      'REGLA_REPARTO_CAMBIADA',
      'PARTE_ENVIADA',
      'PARTE_DADA',
      'PARTE_NO_RECIBIDA',
      'PARTE_RECLAMADA',
      'PARTE_ENVIADA',
      'RECLAMO_RESUELTO',
      'PARTE_RECIBIDA',
    ]);
    expect(
      await prisma.hecho.count({ where: { tipo: 'FACTURA_VALOR_CORREGIDO' } }),
    ).toBe(1);
  });

  it('BK1 F11: aceptar el resumen de un mes', async () => {
    const { id: contratoId } = await vinculado();
    const cierre = `/contratos/${contratoId}/meses/${primerDiaDelMes(-1).slice(0, 7)}/cierre`;
    const { huella } = (await leer(cierre, token).expect(HttpStatus.OK))
      .body as { huella: string };
    await post(`${cierre}/conforme`, token, { huella }).expect(HttpStatus.OK);
    expect((await tiposDe(contratoId)).slice(-1)).toEqual(['CIERRE_ACEPTADO']);
  });

  it('BK2 G1: pedir, retirar, no aceptar y anular un paz y salvo', async () => {
    const { inquilino, id: contratoId } = await vinculado({
      fecha_inicio: enDias(0),
      fecha_fin: enDias(365),
    });
    const emitido = await post(
      `/contratos/${contratoId}/paz-y-salvo`,
      token,
      {},
    );
    expect(emitido.status).toBe(HttpStatus.CREATED);
    const ruta = `/contratos/${contratoId}/paz-y-salvo/${id(emitido)}`;
    const pedir = () =>
      post(`${ruta}/pedir-anulacion`, token, {
        motivo: 'OTRO',
        mensaje: MOTIVO_LIBRE,
      }).expect(HttpStatus.OK);
    const responder = (respuesta: string) =>
      post(`/inquilino${ruta}/responder-anulacion`, inquilino, {
        respuesta,
      }).expect(HttpStatus.OK);
    await pedir();
    await post(`${ruta}/retirar-anulacion`, token, {}).expect(HttpStatus.OK);
    await pedir();
    await responder('NO_ACEPTO');
    await pedir();
    await responder('ACEPTO');
    expect((await tiposDe(contratoId)).slice(3)).toEqual([
      'ANULACION_PAZ_Y_SALVO_PEDIDA',
      'ANULACION_PAZ_Y_SALVO_RETIRADA',
      'ANULACION_PAZ_Y_SALVO_PEDIDA',
      'ANULACION_PAZ_Y_SALVO_NO_ACEPTADA',
      'ANULACION_PAZ_Y_SALVO_PEDIDA',
      'PAZ_Y_SALVO_ANULADO',
    ]);
  });

  it('BK2 G2: lo que cada parte hace con un arreglo', async () => {
    const { contrato, inquilino, id: contratoId } = await vinculado();
    await post(`/contratos/${contratoId}/arreglos`, token, {
      descripcion: MOTIVO_LIBRE,
      lo_arreglo_nombre: NOMBRE_ARRENDADOR,
      lo_arreglo_telefono: TELEFONO,
    }).expect(HttpStatus.CREATED);
    const arreglo = id(await pedirArreglo(inquilino, contrato.unidad.id));
    const mio = `/solicitudes-mantenimiento/${arreglo}`;
    const suyo = `/inquilino/solicitudes/${arreglo}`;
    await patch(mio, token, {
      titulo: MOTIVO_LIBRE,
      lo_arreglo_nombre: NOMBRE_ARRENDADOR,
      visita_en: enDias(1),
      visita_franja: 'TARDE',
    }).expect(HttpStatus.OK);
    await request(servidor())
      .post(`${suyo}/seguimientos`)
      .set(como(inquilino))
      .field('tipo', 'NOTA')
      .field('texto', MOTIVO_LIBRE)
      .expect(HttpStatus.CREATED);
    const resolver = () =>
      patch(`${mio}/estado`, token, { estado: 'RESUELTO' }).expect(200);
    await resolver();
    await post(`${suyo}/respuesta`, inquilino, {
      respuesta: 'SIGUE_DANADO',
      texto: MOTIVO_LIBRE,
    }).expect(HttpStatus.OK);
    await resolver();
    await post(`${suyo}/respuesta`, inquilino, {
      respuesta: 'QUEDO_BIEN',
    }).expect(HttpStatus.OK);
    expect((await tiposDe(contratoId)).slice(2)).toEqual([
      'ARREGLO_ANOTADO',
      'ARREGLO_PEDIDO',
      'ARREGLO_DATOS_CAMBIADOS',
      'ARREGLO_VISITA',
      'ARREGLO_SEGUIMIENTO',
      'ARREGLO_CAMBIO_ESTADO',
      'ARREGLO_REABIERTO',
      'ARREGLO_CAMBIO_ESTADO',
      'ARREGLO_QUEDO_BIEN',
    ]);
  });

  it('BK2 G3: quién paga un arreglo', async () => {
    const { contrato, inquilino, id: contratoId } = await vinculado();
    const arreglo = id(await pedirArreglo(inquilino, contrato.unidad.id));
    const mio = `/solicitudes-mantenimiento/${arreglo}/cobros`;
    const suyo = `/inquilino/solicitudes/${arreglo}/cobros`;
    const ultimoCobro = (r: { body: unknown }) =>
      (r.body as { cobros: { id: string }[] }).cobros.at(-1)?.id ?? '';
    await patch(`/solicitudes-mantenimiento/${arreglo}`, token, {
      costo_centavos: 100_000,
    }).expect(HttpStatus.OK);
    const propuesto = await post(mio, token, {
      valor_centavos: 50_000,
      motivo: MOTIVO_LIBRE,
    }).expect(HttpStatus.CREATED);
    await post(`${mio}/${ultimoCobro(propuesto)}/retirar`, token, {}).expect(
      200,
    );
    const pedido = await request(servidor())
      .post(suyo)
      .set(como(inquilino))
      .field('valor_centavos', '3000000')
      .field('motivo', MOTIVO_LIBRE)
      .attach('factura', archivoDePrueba('pdf'), {
        filename: 'f.pdf',
        contentType: 'application/pdf',
      })
      .expect(HttpStatus.CREATED);
    const cobro = ultimoCobro(pedido);
    await post(`${mio}/${cobro}/respuesta`, token, {
      respuesta: 'ACEPTO',
    }).expect(HttpStatus.OK);
    await post(`${mio}/${cobro}/quitar-descuento`, token, {}).expect(200);
    await post(`${suyo}/${cobro}/quitar-descuento/respuesta`, inquilino, {
      respuesta: 'ACEPTO',
    }).expect(HttpStatus.OK);
    expect((await tiposDe(contratoId)).slice(4)).toEqual([
      'COBRO_ARREGLO_PROPUESTO',
      'COBRO_ARREGLO_RETIRADO',
      'COBRO_ARREGLO_PROPUESTO',
      'COBRO_ARREGLO_RESPONDIDO',
      'DESCUENTO_QUITAR_PEDIDO',
      'DESCUENTO_QUITAR_RESPONDIDO',
    ]);
  });

  it('BK2 G4: enviar y aceptar una entrega', async () => {
    const { inquilino, id: contratoId } = await vinculado();
    const base = `contratos/${contratoId}/entrega`;
    await patch(`/${base}/ENTREGA`, token, {
      juegos_de_llaves: 2,
      observacion: MOTIVO_LIBRE,
    }).expect(HttpStatus.OK);
    const enviada = await post(`/${base}/ENTREGA/enviar`, token, {}).expect(
      200,
    );
    const acta = `/inquilino/${base}/actas/${id(enviada)}`;
    await request(servidor())
      .post(`${acta}/fotos`)
      .set(como(inquilino))
      .field('zona', MOTIVO_LIBRE)
      .attach('foto', archivoDePrueba('jpeg'), {
        filename: 'f.jpg',
        contentType: 'image/jpeg',
      })
      .expect(HttpStatus.CREATED);
    await post(`${acta}/aceptar`, inquilino, {
      notas: [{ texto: MOTIVO_LIBRE }],
    }).expect(HttpStatus.OK);
    expect((await tiposDe(contratoId)).slice(2)).toEqual([
      'ENTREGA_ENVIADA',
      'FOTO_INVENTARIO_AGREGADA',
      'ENTREGA_RESPONDIDA',
    ]);
  });

  it('BK2 G5: proponer, aceptar y terminar un acuerdo de pago', async () => {
    const { inquilino, id: contratoId } = await vinculado({
      fecha_inicio: enDias(-70),
    });
    const base = `/contratos/${contratoId}/acuerdos`;
    const { se_puede_cubrir } = (
      await request(servidor()).get(base).set(como(token)).expect(200)
    ).body as { se_puede_cubrir: { concepto: string; periodo: string }[] };
    const propuesta = await post(`/inquilino${base}`, inquilino, {
      cubre: se_puede_cubrir.map(({ concepto, periodo }) => ({
        concepto,
        periodo,
      })),
      iguales: { cantidad: 2, primera: enDias(3) },
    }).expect(HttpStatus.CREATED);
    const acuerdo = `${base}/${id(propuesta)}`;
    await post(`${acuerdo}/aceptar`, token, { entiendo: true }).expect(200);
    for (const respuesta of ['NO_ACEPTO', 'ACEPTO']) {
      await post(`${acuerdo}/terminar`, token, {}).expect(200);
      await post(`/inquilino${acuerdo}/terminar/respuesta`, inquilino, {
        respuesta,
      }).expect(HttpStatus.OK);
    }
    expect((await tiposDe(contratoId)).slice(2)).toEqual([
      'ACUERDO_PROPUESTO',
      'ACUERDO_CAMBIO_ESTADO',
      'ACUERDO_TERMINAR_PEDIDO',
      'ACUERDO_TERMINAR_NO_ACEPTADO',
      'ACUERDO_TERMINAR_PEDIDO',
      'ACUERDO_CAMBIO_ESTADO',
    ]);
  });

  it('BK2 G6: aviso de cobro, soportes y expediente', async () => {
    const { inquilino, id: contratoId } = await vinculado();
    const base = `/contratos/${contratoId}`;
    await post(`${base}/avisos-cobro`, token, {
      medio: 'WHATSAPP',
      mes: primerDiaDelMes().slice(0, 7),
    }).expect(HttpStatus.CREATED);
    const soporte = await request(servidor())
      .post(`/inquilino${base}/soportes`)
      .set(como(inquilino))
      .field('tipo', 'COMUNICACION')
      .field('titulo', MOTIVO_LIBRE)
      .field('fecha_documento', enDias(-1))
      .attach('archivo', archivoDePrueba('pdf'), {
        filename: 'c.pdf',
        contentType: 'application/pdf',
      })
      .expect(HttpStatus.CREATED);
    await post(`/inquilino${base}/soportes/${id(soporte)}/retirar`, inquilino, {
      motivo: MOTIVO_LIBRE,
    }).expect(HttpStatus.OK);
    await request(servidor())
      .get(`${base}/expediente/pdf`)
      .set(como(token))
      .expect(HttpStatus.OK);
    expect((await tiposDe(contratoId)).slice(2)).toEqual([
      'AVISO_COBRO_ABIERTO',
      'SOPORTE_GUARDADO',
      'SOPORTE_RETIRADO',
      'EXPEDIENTE_PEDIDO',
    ]);
  });

  it('BK1 F5: cerrar la cuenta', async () => {
    const { inquilino, id: contratoId } = await vinculado();
    await post('/cuenta/baja', inquilino, {
      contrasena: 'clave1234',
      entiendo: true,
    }).expect(HttpStatus.OK);
    expect((await tiposDe(contratoId)).slice(-1)).toEqual(['CUENTA_CERRADA']);
  });

  it('BK1 F2: anotar, responder, desacuerdo, versión, cerrar y anular', async () => {
    const { inquilino, id: contratoId } = await vinculado();
    const anotado = await post(`/contratos/${contratoId}/pagos`, token, {
      monto_centavos: 1_000_000,
      fecha: enDias(0),
      medio: 'EFECTIVO',
      entregado_por: NOMBRE_INQUILINO,
    }).expect(HttpStatus.CREATED);
    const ruta = `/pagos/${id(anotado)}`;
    await post(`/inquilino${ruta}/respuesta`, inquilino, {
      respuesta: 'NO_FUE_ASI',
      texto: MOTIVO_LIBRE,
    }).expect(HttpStatus.OK);
    await request(servidor())
      .post(`${ruta}/desacuerdo/versiones`)
      .set(como(token))
      .field('texto', `Fue en ${DIRECCION}`)
      .expect(HttpStatus.CREATED);
    await post(`${ruta}/anular`, token, {
      motivo: 'OTRO',
      mensaje: `Perdón, ${NOMBRE_INQUILINO}`,
    }).expect(HttpStatus.OK);
    expect(await tiposDe(contratoId)).toEqual([
      'CONTRATO_CREADO',
      'CONTRATO_VINCULADO',
      'PAGO_ANOTADO',
      'RECIBO_EMITIDO',
      'PAGO_RESPONDIDO',
      'DESACUERDO_ABIERTO',
      'DESACUERDO_VERSION_AGREGADA',
      'DESACUERDO_RESUELTO',
      'PAGO_ANULADO',
    ]);
  });

  it('BK1 F3: arriendo existente, saldo de antes y contrato aportado', async () => {
    const creado = await post('/contratos/existente', token, {
      lugar_nuevo: {
        nombre: 'Apto F3',
        direccion: DIRECCION,
        ciudad: 'Tunja',
        tipo: 'APARTAMENTO',
      },
      inquilino_nuevo: { nombre: NOMBRE_INQUILINO, telefono: TELEFONO },
      canon_centavos: 1_000_000,
      dia_pago: 5,
      fecha_inicio: enDias(-900),
      acuerdo: 'ESCRITO',
      cuentas_desde: primerDiaDelMes(),
      saldo_anterior_centavos: 500_000,
    }).expect(HttpStatus.CREATED);
    const contratoId = id(creado);
    const inquilino = await autenticarInquilino(
      app,
      (creado.body as { codigo_acceso: { codigo: string } }).codigo_acceso
        .codigo,
      'hechos-f3@correo.com',
    );
    await request(servidor())
      .post(`/contratos/${contratoId}/contrato-aportado`)
      .set(como(token))
      .attach('archivo', archivoDePrueba('png'), {
        filename: 'pagina.png',
        contentType: 'image/png',
      })
      .expect(HttpStatus.CREATED);
    await post(
      `/inquilino/contratos/${contratoId}/saldo-anterior/desacuerdo`,
      inquilino,
      { texto: MOTIVO_LIBRE },
    ).expect(HttpStatus.CREATED);
    await post(
      `/contratos/${contratoId}/saldo-anterior/desacuerdo/resolver`,
      token,
      { saldo_anterior_centavos: 300_000 },
    ).expect(HttpStatus.OK);
    await post(`/contratos/${contratoId}/pagos`, token, {
      monto_centavos: 300_000,
      fecha: enDias(0),
      medio: 'EFECTIVO',
      concepto: 'SALDO_ANTERIOR',
    }).expect(HttpStatus.CREATED);
    expect(await tiposDe(contratoId)).toEqual([
      'CONTRATO_CREADO',
      'CONTRATO_VINCULADO',
      'CONTRATO_APORTADO',
      'DESACUERDO_ABIERTO',
      'DESACUERDO_RESUELTO',
      'SALDO_ANTERIOR_CORREGIDO',
      'PAGO_ANOTADO',
      'RECIBO_EMITIDO',
    ]);
  });

  it('doble toque: la misma clave dos veces, y aprobar contra no aprobar, dejan un hecho', async () => {
    const { contrato, inquilino, id: contratoId } = await vinculado();
    const [a, b] = await Promise.all([
      reportar(inquilino, contratoId, 'doble-toque-1'),
      reportar(inquilino, contratoId, 'doble-toque-1'),
    ]);
    expect([a.status, b.status]).toContain(HttpStatus.CREATED);
    expect(await cuantos('PAGO_REPORTADO', contratoId)).toBe(1);

    const pagoId = id(a.status === Number(HttpStatus.CREATED) ? a : b);
    const [si, no] = await Promise.all([
      patch(`/pagos/${pagoId}/aprobar`),
      patch(`/pagos/${pagoId}/rechazar`),
    ]);
    expect([si.status, no.status].sort()).toEqual([200, 409]);
    expect(
      (await cuantos('PAGO_APROBADO', contratoId)) +
        (await cuantos('PAGO_NO_APROBADO', contratoId)),
    ).toBe(1);

    await Promise.all([
      pedirArreglo(inquilino, contrato.unidad.id, 'doble-toque-2'),
      pedirArreglo(inquilino, contrato.unidad.id, 'doble-toque-2'),
    ]);
    expect(await cuantos('ARREGLO_PEDIDO', contratoId)).toBe(1);
  });

  it('si la transacción falla, no queda ni el cambio ni el hecho', async () => {
    const { contrato, inquilino, id: contratoId } = await vinculado();
    const espia = jest
      .spyOn(app.get(IdempotenciaService), 'asociarRecurso')
      .mockRejectedValue(new Error('fallo a propósito'));
    try {
      await pedirArreglo(inquilino, contrato.unidad.id, 'clave-falla-1').expect(
        500,
      );
      await reportar(inquilino, contratoId, 'clave-falla-2').expect(500);
    } finally {
      espia.mockRestore();
    }
    expect(await tiposDe(contratoId)).toEqual([
      'CONTRATO_CREADO',
      'CONTRATO_VINCULADO',
    ]);
  });

  it('la base rechaza cambiar, borrar o vaciar los hechos', async () => {
    const hecho = await prisma.hecho.findFirstOrThrow();
    const total = await prisma.hecho.count();
    await expect(
      prisma.hecho.update({
        where: { id: hecho.id },
        data: { actor: 'SISTEMA' },
      }),
    ).rejects.toThrow(/HECHO_INMUTABLE/);
    await expect(
      prisma.hecho.delete({ where: { id: hecho.id } }),
    ).rejects.toThrow(/HECHO_INMUTABLE/);
    await expect(
      prisma.$executeRaw`DELETE FROM "Hecho" WHERE id = ${hecho.id}::uuid`,
    ).rejects.toThrow(/HECHO_INMUTABLE/);
    await expect(prisma.$executeRaw`TRUNCATE "Hecho"`).rejects.toThrow(
      /HECHO_INMUTABLE/,
    );
    // Ni con la variable puesta se puede cambiar uno: solo limpiar.
    await expect(
      prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT set_config('rentcheck.permitir_limpiar_hechos', 'si', true)`;
        await tx.hecho.update({
          where: { id: hecho.id },
          data: { actor: 'SISTEMA' },
        });
      }),
    ).rejects.toThrow(/HECHO_INMUTABLE/);
    expect(await prisma.hecho.count()).toBe(total);
  });

  it('ningún archivo de src/ menciona la variable que permite limpiar', () => {
    const archivos = readdirSync(join(__dirname, '..', 'src'), {
      recursive: true,
      encoding: 'utf8',
    }).filter((ruta) => ruta.endsWith('.ts'));
    expect(archivos.length).toBeGreaterThan(200);
    const culpables = archivos.filter((ruta) =>
      readFileSync(join(__dirname, '..', 'src', ruta), 'utf8').includes(
        'permitir_limpiar_hechos',
      ),
    );
    expect(culpables).toEqual([]);
  });

  it('las rutas: orden, cursor, filtro del inquilino y 404 de lo ajeno', async () => {
    const { inquilino, id: contratoId } = await vinculado();
    const pago = id(await reportar(inquilino, contratoId));
    await patch(`/pagos/${pago}/aprobar`).expect(HttpStatus.OK);
    await post(`/contratos/${contratoId}/regenerar-codigo`).expect(
      HttpStatus.CREATED,
    );

    const recorridos: string[] = [];
    let cursor: string | null = null;
    do {
      const respuesta = await leer(
        `/contratos/${contratoId}/hechos?limite=2${cursor ? `&cursor=${cursor}` : ''}`,
        token,
      ).expect(HttpStatus.OK);
      const pagina = respuesta.body as PaginaHechosDto;
      expect(pagina.items.length).toBeLessThanOrEqual(2);
      recorridos.push(...pagina.items.map((h) => h.tipo));
      cursor = pagina.siguiente_cursor;
    } while (cursor);
    expect(recorridos).toEqual([
      'CODIGO_ACCESO_REGENERADO',
      'RECIBO_EMITIDO',
      'PAGO_APROBADO',
      'PAGO_REPORTADO',
      'CONTRATO_VINCULADO',
      'CONTRATO_CREADO',
    ]);

    const ruta = `/inquilino/contratos/${contratoId}/hechos`;
    const delInquilino = (await leer(ruta, inquilino).expect(HttpStatus.OK))
      .body as PaginaHechosDto;
    expect(delInquilino.items.map((h) => h.tipo)).toEqual(recorridos.slice(1));
    expect(JSON.stringify(delInquilino)).not.toContain('actor_id');

    await leer(`/contratos/${contratoId}/hechos`, otroToken).expect(404);
    await leer(`/contratos/${contratoId}/hechos?cursor=xx`, token).expect(400);
    await leer(`/contratos/${contratoId}/hechos`, inquilino).expect(401);
    const { inquilino: ajeno } = await vinculado();
    await leer(ruta, ajeno).expect(404);
  });

  it('ningún hecho lleva datos personales: se recorren TODOS los tipos', async () => {
    const hechos = await prisma.hecho.findMany();
    const vistos = new Set(hechos.map((h) => h.tipo));
    // Los del portal (BK3) no son de un contrato: los recorre test/portal-hechos.e2e-spec.ts. Los de BK4, etapa6-hechos.
    const delPortal =
      /^(ANUNCIO|CONVERSACION|VISITA|WHATSAPP|GASTO|AYUDANTE|OPINION|HISTORIAL|PAGO_EN_LINEA)_|^COBRO_ARREGLO_PERDONADO$/;
    expect(
      Object.values(TipoHecho).filter(
        (t) => !vistos.has(t) && !delPortal.test(t),
      ),
    ).toEqual([]);

    const permitidas = new Set([
      'estado',
      'monto_centavos',
      'periodo',
      'fecha_reportada',
      'motivo',
      'canon_centavos',
      'dia_pago',
      'deposito_centavos',
      'fecha_inicio',
      'fecha_fin',
      'campos',
      'porcentaje',
      'desde',
      'meses',
      'tipo',
      'fecha_efectiva',
      'urgencia',
      'momento',
      'numero',
      'fecha_corte',
      'medio',
      'respuesta',
      'con_foto',
      'resolucion',
      'concepto',
      'origen',
      'cuentas_desde',
      'saldo_anterior_centavos',
      'version',
      'proposito',
      'vence',
      'desde_ficha',
      'unidad',
      'servicio',
      'modo',
      'factura',
      'mes',
      'valor_centavos',
      'compartida',
      'con_comprobante',
      'metodo',
      'huella',
      'alcance',
      'visita_en',
      'visita_franja',
      'sentido',
      'fotos',
      'notas',
      'cuotas',
      'total_centavos',
      'formato',
      'quitado',
      'peso',
      ...CAMPOS_FICHA,
    ]);
    const cuentas = await prisma.inquilino.findMany();
    const codigos = await prisma.codigoAcceso.findMany();
    const prohibidos = [
      NOMBRE_ARRENDADOR,
      NOMBRE_INQUILINO,
      'Fermin',
      TELEFONO,
      DIRECCION,
      MOTIVO_LIBRE,
      '@correo.com',
      'Efectivo en la casa',
      '/',
      ...cuentas.flatMap((c) => c.cedula ?? []),
      ...codigos.map((c) => c.codigo),
    ];
    for (const hecho of hechos) {
      for (const lado of [hecho.antes, hecho.despues]) {
        const claves = Object.keys((lado as Prisma.JsonObject | null) ?? {});
        expect(claves.filter((c) => !permitidas.has(c))).toEqual([]);
        const texto = JSON.stringify(lado);
        expect(prohibidos.filter((p) => texto.includes(p))).toEqual([]);
      }
    }
  });

  it('registrarHecho exige el cliente de una transacción', async () => {
    const contrato = await prisma.contrato.findFirstOrThrow();
    const escribir = () =>
      // @ts-expect-error el cliente normal no sirve: el hecho iría suelto.
      registrarHecho(prisma, {
        tipo: 'CONTRATO_VINCULADO',
        contrato_id: contrato.id,
        quien: elArrendador(arrendadorId),
        antes: null,
        despues: null,
      });
    await expect(escribir()).rejects.toThrow(/transacción/);
  });
});
