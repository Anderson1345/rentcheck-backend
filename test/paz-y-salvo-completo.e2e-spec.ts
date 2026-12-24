import type {
  GruposPazYSalvoDto,
  VistaPreviaPazYSalvoDto,
} from '../src/recibo/completo/completo.dto';
import {
  AppDePrueba,
  BucketEnMemoria,
  levantarApp,
} from './helpers/app-de-prueba';
import { archivoDePrueba } from './helpers/archivos.helper';
import { Escenario, idDe, Vinculado } from './helpers/escenario';
import { enDias, primerDiaDelMes } from './helpers/fechas.helper';
import { textoVisibleDelPdf } from './helpers/texto-pdf.helper';

const cuerpo = <T>(respuesta: { body: unknown }) => respuesta.body as T;
const mes = primerDiaDelMes().slice(0, 7);
const ESTADO = 'Pintura buena; Fermin Zubizarreta dejó una mancha en la sala.';

interface Documento {
  id: string;
  numero: number;
  alcance: string;
  grupos: GruposPazYSalvoDto | null;
  url_verificacion: string;
  codigo_verificacion: string;
}

describe('Paz y salvo completo y hoja para la empresa (BK1 F13)', () => {
  let entorno: AppDePrueba;
  let bucket: BucketEnMemoria;
  let e: Escenario;
  let k: Vinculado;
  let inmueble: string;
  let unidad: string;

  beforeAll(async () => {
    entorno = await levantarApp();
    ({ bucket } = entorno);
  });
  afterAll(() => entorno.cerrar());
  beforeEach(async () => {
    e = await Escenario.crear(entorno.app);
    // Empieza hoy: nada vencido.
    k = await e.vinculado({ fecha_inicio: enDias(0), fecha_fin: enDias(365) });
    const c = await entorno.prisma.contrato.findUniqueOrThrow({
      where: { id: k.id },
      select: { unidad: { select: { id: true, inmueble_id: true } } },
    });
    inmueble = `/inmuebles/${c.unidad.inmueble_id}`;
    unidad = c.unidad.id;
  });

  const configurar = (modos: Record<string, string>) =>
    e
      .post(`${inmueble}/unidades/${unidad}/servicios`, {
        servicios: Object.entries(modos).map(([servicio, modo]) => ({
          servicio,
          modo,
        })),
      })
      .expect(200);
  const factura = async (
    donde: string,
    servicio: string,
    pagada: 'NO' | 'DE_PALABRA' | 'CON_COMPROBANTE' = 'NO',
  ) => {
    const peticion = e
      .subir(`${donde}/facturas-servicio`)
      .field('servicio', servicio)
      .field('mes', mes)
      .field('valor_centavos', '9000000');
    if (pagada !== 'NO') void peticion.field('pagada_en', enDias(0));
    if (pagada === 'CON_COMPROBANTE') {
      void peticion.attach('comprobante', archivoDePrueba('png', servicio), {
        filename: 'f.png',
        contentType: 'image/png',
      });
    }
    return idDe(await peticion.expect(201));
  };
  const propia = (servicio: string, pagada?: Parameters<typeof factura>[2]) =>
    factura(`/contratos/${k.id}`, servicio, pagada);
  const pagarArriendo = async () => {
    const pago = idDe(await e.reportar(k).expect(201));
    await e.patch(`/pagos/${pago}/aprobar`).expect(200);
    return pago;
  };
  const previa = async () =>
    cuerpo<VistaPreviaPazYSalvoDto>(
      await e.get(`/contratos/${k.id}/paz-y-salvo/vista-previa`).expect(200),
    );
  const completo = (datos: object = {}) =>
    e.post(`/contratos/${k.id}/paz-y-salvo`, {
      alcance: 'COMPLETO',
      estado_del_lugar: ESTADO,
      llaves_devueltas: true,
      ...datos,
    });
  const conceptos = (renglones: { concepto: string }[]) =>
    renglones.map((r) => r.concepto);
  const pdfDe = async (id: string) => {
    const { ruta } = await entorno.prisma.documentoEmitido.findUniqueOrThrow({
      where: { id },
      select: { ruta: true },
    });
    return textoVisibleDelPdf(bucket.archivos.get(ruta)!);
  };
  const noProcede = async () => {
    const vista = await previa();
    expect(vista.procede).toBe(false);
    const respuesta = await completo().expect(409);
    expect(respuesta.body).toMatchObject({
      codigo: 'PAZ_Y_SALVO_NO_PROCEDE',
      detalles: { motivo: vista.motivo },
    });
    return vista.motivo;
  };
  /** Un recibo de agua compartido con quien arrienda, ya enviado. */
  const repartida = async (pagada?: Parameters<typeof factura>[2]) => {
    await configurar({ AGUA: 'SE_REPARTE' });
    await e
      .post(`${inmueble}/reglas-reparto`, {
        servicio: 'AGUA',
        metodo: 'PARTES_IGUALES',
        participantes: [{ unidad_id: unidad }, {}],
      })
      .expect(200);
    const id = await factura(inmueble, 'AGUA', pagada);
    const { huella } = cuerpo<{ huella: string }>(
      await e
        .post(`/facturas-servicio/${id}/reparto/vista-previa`, {})
        .expect(200),
    );
    await e.post(`/facturas-servicio/${id}/reparto`, { huella }).expect(200);
    const [parte] = cuerpo<{ id: string }[]>(
      await e
        .get(`/inquilino/contratos/${k.id}/partes`, k.inquilino)
        .expect(200),
    );
    return parte.id;
  };

  it('tres grupos: solo tiene respaldo lo que tiene comprobante', async () => {
    await configurar({
      AGUA: 'QUIEN_VIVE_AHI',
      LUZ: 'QUIEN_VIVE_AHI',
      GAS: 'QUIEN_VIVE_AHI',
      INTERNET: 'NO_HAY',
    });
    await pagarArriendo();
    await propia('AGUA', 'CON_COMPROBANTE');
    await propia('LUZ', 'DE_PALABRA');
    // GAS: nadie subió el recibo.
    const vista = await previa();
    expect(vista).toMatchObject({ procede: true, motivo: null, mensaje: null });
    expect(vista.grupos.dice_arrendador).toBeNull();
    expect(conceptos(vista.grupos.con_respaldo)).toEqual(['ARRIENDO', 'AGUA']);
    expect(conceptos(vista.grupos.sin_comprobar)).toEqual([
      'LUZ',
      'GAS',
      'EMPRESAS_DE_SERVICIOS',
      'DEPOSITO',
    ]);
    // El mes que corre, y ninguno que no haya llegado.
    expect(vista.grupos.sin_comprobar.map((r) => r.meses)).toEqual([
      [mes],
      [mes],
      [],
      [],
    ]);

    const documento = cuerpo<Documento>(await completo().expect(201));
    expect(documento.alcance).toBe('COMPLETO');
    expect(documento.grupos).toEqual({
      ...vista.grupos,
      dice_arrendador: { estado_del_lugar: ESTADO, llaves_devueltas: true },
    });

    // El PDF y la página dicen lo mismo, en el mismo orden y sin mezclar los grupos.
    const pagina = (
      await e.get(new URL(documento.url_verificacion).pathname, '').expect(200)
    ).text;
    for (const texto of [await pdfDe(documento.id), pagina]) {
      const [respaldo, dice, sin] = [
        'Con respaldo en RentCheck',
        'Lo dice quien arrienda',
        'Sin comprobar',
      ].map((t) => texto.indexOf(t));
      expect(respaldo).toBeGreaterThan(0);
      expect(dice).toBeGreaterThan(respaldo);
      expect(sin).toBeGreaterThan(dice);
      expect(texto.slice(respaldo, dice)).toMatch(/Arriendo: .*Agua: /s);
      expect(texto.slice(respaldo, dice)).not.toMatch(/Luz|Gas/);
      expect(texto.slice(sin)).toMatch(/Luz: .*Gas: .*empresas de servicios/s);
    }
    expect(await pdfDe(documento.id)).toContain('mancha en la sala');
    // Ni lo que escribió quien arrienda ni datos de nadie.
    expect(pagina).not.toMatch(/mancha|Pintura|Fermin|Zubizarreta|Calle/);
  });

  it('una parte sin dar, o sin confirmar, no deja emitir el completo; el de cánones sí', async () => {
    const parte = await repartida('CON_COMPROBANTE');
    expect(await noProcede()).toBe('PARTES_SIN_DAR');
    // Decir que ya la dio no basta.
    await e
      .post(
        `/inquilino/contratos/${k.id}/partes/${parte}/dada`,
        {},
        k.inquilino,
      )
      .expect(200);
    expect(await noProcede()).toBe('PARTES_SIN_DAR');
    // El de siempre no mira los servicios, sin cuerpo como lo manda la app.
    const canones = cuerpo<Documento>(
      await e.post(`/contratos/${k.id}/paz-y-salvo`).expect(201),
    );
    expect(canones).toMatchObject({ alcance: 'CANONES', grupos: null });

    await e.post(`/partes-factura/${parte}/recibida`, {}).expect(200);
    const vista = await previa();
    expect(vista.procede).toBe(true);
    expect(conceptos(vista.grupos.con_respaldo)).toEqual(['AGUA']);
  });

  it('dar la parte no prueba que se le pagó a la empresa', async () => {
    const parte = await repartida();
    await e.post(`/partes-factura/${parte}/recibida`, {}).expect(200);
    const { procede, grupos } = await previa();
    expect(procede).toBe(true);
    expect(grupos.con_respaldo).toEqual([]);
    expect(conceptos(grupos.sin_comprobar)[0]).toBe('AGUA');
  });

  it('un reclamo o un desacuerdo abierto no dejan emitirlo', async () => {
    const parte = await repartida();
    await e
      .post(
        `/inquilino/contratos/${k.id}/partes/${parte}/reclamo`,
        { motivo: 'VALOR_NO_COINCIDE' },
        k.inquilino,
      )
      .expect(200);
    expect(await noProcede()).toBe('DESACUERDO_ABIERTO');
  });

  it('pide el estado del lugar y las llaves, y no guarda nada si faltan', async () => {
    for (const mal of [
      { estado_del_lugar: undefined },
      { estado_del_lugar: '   ' },
      { llaves_devueltas: undefined },
      { llaves_devueltas: 'sí' },
      { alcance: 'TODO' },
    ]) {
      await completo(mal).expect(400);
    }
    expect(
      await entorno.prisma.documentoEmitido.count({
        where: { contrato_id: k.id },
      }),
    ).toBe(0);
  });

  it('repetirlo igual es el mismo; si algo cambia es otro, y los dos se conservan', async () => {
    const primero = cuerpo<Documento>(await completo().expect(201));
    expect(cuerpo<Documento>(await completo().expect(200)).id).toBe(primero.id);
    const [a, b] = await Promise.all([
      completo({ llaves_devueltas: false }),
      completo({ llaves_devueltas: false }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    expect(cuerpo<Documento>(a).id).toBe(cuerpo<Documento>(b).id);
    expect(cuerpo<Documento>(a).id).not.toBe(primero.id);

    // Un recibo pagado con comprobante después: el de antes ya no dice lo mismo.
    await configurar({ LUZ: 'QUIEN_VIVE_AHI' });
    await propia('LUZ', 'CON_COMPROBANTE');
    const tercero = cuerpo<Documento>(await completo().expect(201));
    expect(tercero.numero).toBe(primero.numero + 2);
    // Quien vive ahí los ve.
    const ajeno = await Escenario.crear(entorno.app);
    await ajeno.get(`/contratos/${k.id}/paz-y-salvo/vista-previa`).expect(404);
    await ajeno
      .post(`/contratos/${k.id}/paz-y-salvo`, {
        alcance: 'COMPLETO',
        estado_del_lugar: ESTADO,
        llaves_devueltas: true,
      })
      .expect(404);
    await e
      .get(`/contratos/${k.id}/paz-y-salvo/vista-previa`, k.inquilino)
      .expect(401);
  });

  describe('hoja para la empresa', () => {
    const hoja = async (id = k.id) => {
      const respuesta = await e
        .get(`/contratos/${id}/hoja-empresa/pdf`)
        .buffer(true)
        .parse((res, listo) => {
          const partes: Buffer[] = [];
          res.on('data', (p: Buffer) => partes.push(p));
          res.on('end', () => listo(null, Buffer.concat(partes)));
        })
        .expect(200)
        .expect('Content-Type', 'application/pdf');
      return textoVisibleDelPdf(respuesta.body as Buffer);
    };

    it('dice primero que no reemplaza nada, trae los datos y deja en blanco lo que falta', async () => {
      const antes = [
        bucket.archivos.size,
        await entorno.prisma.documentoEmitido.count(),
        await entorno.prisma.hecho.count(),
      ];
      const texto = await hoja();
      const nota = texto.indexOf('No reemplaza el formato de la empresa');
      expect(nota).toBeGreaterThan(0);
      expect(nota).toBeLessThan(texto.indexOf('Quien arrienda'));
      expect(texto).toContain('Decreto 1077 de 2015');
      expect(texto).toContain('Fermin Zubizarreta');
      expect(texto).toMatch(/Matrícula inmobiliaria: ESC-/);
      expect(texto).toMatch(/Agua: _{10}/);
      expect([
        bucket.archivos.size,
        await entorno.prisma.documentoEmitido.count(),
        await entorno.prisma.hecho.count(),
      ]).toEqual(antes);
    });

    it('sin matrícula ni cédula quedan en blanco', async () => {
      const { id } = await e.existenteVinculado();
      const texto = await hoja(id);
      expect(texto).toMatch(/Matrícula inmobiliaria: _{10}/);
      expect(texto).toMatch(/Cédula: _{10}/);
    });

    it('solo vivienda, y solo de quien arrienda', async () => {
      const ruta = `/contratos/${k.id}/hoja-empresa/pdf`;
      const otro = await Escenario.crear(entorno.app);
      await otro.get(ruta).expect(404);
      await e.get(ruta, k.inquilino).expect(401);
      await entorno.prisma.contrato.update({
        where: { id: k.id },
        data: { tipo_plantilla: 'LOCAL_COMERCIAL' },
      });
      const respuesta = await e.get(ruta).expect(409);
      expect(respuesta.body).toMatchObject({ codigo: 'SOLO_VIVIENDA' });
    });
  });
});
