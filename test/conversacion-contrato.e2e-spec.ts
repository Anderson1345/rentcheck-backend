import { DocumentoContratoService } from '../src/contrato/documento-contrato.service';
import { enFila } from './conversacion-contrato.datos';
import {
  CELULAR_DE_QUIEN_BUSCA,
  Conversando,
  enHoras,
} from './conversacion.datos';
import {
  anuncioPublicado,
  LUGAR_PRIVADO,
  quienBusca,
  unidadConFicha,
} from './helpers/anuncio.helper';
import { type AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import {
  autenticarInquilino,
  contratoValido,
  vincularContrato,
} from './helpers/crear-datos.helper';
import { Escenario, idDe } from './helpers/escenario';
import { enDias } from './helpers/fechas.helper';
import { limpiarBd } from './helpers/limpiar-bd';

type Json = Record<string, unknown>;
const cuerpo = <T = Json>(r: { body: unknown }) => r.body as T;
const codigo = (r: { body: unknown }) => cuerpo(r).codigo;

const RECAUDO = 'Bancolombia ahorros 987654321';
const FUTURO = { fecha_inicio: enDias(10), fecha_fin: enDias(375) };

interface ContratoVisto {
  id: string;
  estado: string;
  aceptado_en: string | null;
  canon_centavos: number;
  documento: { version: number; url_firmada: string | null } | null;
}

describe('De la conversación al contrato (BK3 H7)', () => {
  let prueba: AppDePrueba;
  let e: Escenario;
  let n = 80_000_000;

  beforeAll(async () => {
    prueba = await levantarApp();
  });
  afterAll(() => prueba.cerrar());
  beforeEach(async () => {
    await limpiarBd(prueba.prisma);
    e = await Escenario.crear(prueba.app);
  });

  const cedulaNueva = () => String((n += 1));
  const crear = (
    unidadId: string,
    cedula: string,
    datos: Json = {},
    quien = e,
  ) =>
    quien.post(
      '/contratos',
      contratoValido(unidadId, '', {
        inquilino_id: undefined,
        inquilino_nuevo: {
          nombre: 'Hermenegildo Tibaduiza',
          cedula,
          telefono: CELULAR_DE_QUIEN_BUSCA,
        },
        datos_recaudo: RECAUDO,
        ...datos,
      }),
    );
  /** Una conversación con su contrato ya hecho. */
  async function conContrato(datos: Json = {}) {
    const c = await Conversando.crear(prueba, e);
    const cedula = cedulaNueva();
    const r = cuerpo<{ id: string; codigo_acceso: { codigo: string } }>(
      await crear(c.anuncio.unidadId, cedula, {
        conversacion_id: c.id,
        ...datos,
      }).expect(201),
    );
    return { c, cedula, contratoId: r.id, codigo: r.codigo_acceso.codigo };
  }
  const ver = (c: Conversando, token = c.persona.token) =>
    e.get(`/inquilino/conversaciones/${c.id}/contrato`, token);
  const visto = async (c: Conversando) =>
    cuerpo<ContratoVisto>(await ver(c).expect(200));
  const aceptar = (
    c: Conversando,
    cedula: string,
    datos: Json = {},
    token = c.persona.token,
  ) =>
    e.post(
      `/inquilino/conversaciones/${c.id}/aceptar-contrato`,
      { cedula, entiendo: true, ...datos },
      token,
    );
  const enLaBase = (id: string) =>
    prueba.prisma.contrato.findUniqueOrThrow({ where: { id } });
  const avisosDeQuienArrienda = () =>
    prueba.prisma.alerta.findMany({
      where: {
        arrendador_id: e.arrendadorId,
        tipo: 'CONTRATO_VINCULADO_POR_INQUILINO',
      },
    });

  describe('GET /conversaciones/:id/contrato-lleno', () => {
    const lleno = (c: Conversando, token = e.token) =>
      e.get(`/conversaciones/${c.id}/contrato-lleno`, token);
    const SIEMPRE_FALTA = [
      'nombre_completo',
      'cedula',
      'dia_pago',
      'forma_pago',
      'datos_recaudo',
      'fecha_inicio',
      'fecha_fin',
    ];

    it('trae lo que ya se sabe y dice lo que falta; el celular, solo si lo compartió', async () => {
      const c = await Conversando.crear(prueba, e);
      const antes = cuerpo(await lleno(c).expect(200));
      expect(antes).toEqual({
        contrato: {
          conversacion_id: c.id,
          unidad_id: c.anuncio.unidadId,
          tipo_plantilla: 'VIVIENDA_URBANA_LEY_820',
          canon_centavos: 120_000_000,
          inquilino_nuevo: { nombre: 'Hermenegildo', telefono: null },
        },
        faltan: expect.any(Array) as string[],
      });
      expect([...(antes.faltan as string[])].sort()).toEqual(
        [...SIEMPRE_FALTA, 'telefono'].sort(),
      );
      expect(JSON.stringify(antes)).not.toContain(CELULAR_DE_QUIEN_BUSCA);
      expect(JSON.stringify(antes)).not.toContain('Tibaduiza');

      await c.post('busca', '/whatsapp').expect(200);
      const despues = cuerpo<{ contrato: Json; faltan: string[] }>(
        await lleno(c).expect(200),
      );
      expect(despues.contrato.inquilino_nuevo).toEqual({
        nombre: 'Hermenegildo',
        telefono: CELULAR_DE_QUIEN_BUSCA,
      });
      expect(despues.faltan.sort()).toEqual([...SIEMPRE_FALTA].sort());
      expect(await prueba.prisma.contrato.count()).toBe(0);
    });

    it('con lo que falta, el cuerpo sirve tal cual para crear el contrato', async () => {
      const c = await Conversando.crear(prueba, e);
      const { contrato } = cuerpo<{
        contrato: Json & { inquilino_nuevo: Json };
      }>(await lleno(c).expect(200));
      await e
        .post('/contratos', {
          ...contrato,
          inquilino_nuevo: {
            nombre: 'Hermenegildo Tibaduiza',
            telefono: '3001112233',
            cedula: cedulaNueva(),
          },
          dia_pago: 5,
          forma_pago: 'Transferencia',
          datos_recaudo: RECAUDO,
          ...FUTURO,
        })
        .expect(201);
      expect((await c.ver('arrienda')) as unknown as Json).toMatchObject({
        contrato: { estado: 'PROGRAMADO', aceptado_en: null },
      });
    });

    it('la plantilla es la de la unidad, y un arriendo en cero falta', async () => {
      const anuncio = await anuncioPublicado(
        e,
        {},
        await unidadConFicha(e, {
          unidad: { tipo: 'LOCAL', uso_permitido: 'COMERCIAL' },
        }),
      );
      const c = await Conversando.crear(prueba, e, { anuncio });
      await prueba.prisma.unidad.update({
        where: { id: anuncio.unidadId },
        data: { canon_base_centavos: 0 },
      });
      expect(cuerpo(await lleno(c).expect(200))).toMatchObject({
        contrato: { tipo_plantilla: 'LOCAL_COMERCIAL', canon_centavos: null },
        faltan: expect.arrayContaining(['canon_centavos']) as string[],
      });
    });

    it('ajena 404; cerrada 409; con contrato vigente 409 con su id', async () => {
      const { c, contratoId } = await conContrato(FUTURO);
      const otro = await Escenario.crear(prueba.app);
      await lleno(c, otro.token).expect(404);
      await lleno(c, c.persona.token).expect(401);
      const r = await lleno(c).expect(409);
      expect(cuerpo(r)).toMatchObject({
        codigo: 'CONVERSACION_CON_CONTRATO',
        detalles: { contrato_id: contratoId },
      });
      await e.post(`/contratos/${contratoId}/cancelar-programado`).expect(201);
      await lleno(c).expect(200);
      await c.post('busca', '/cerrar').expect(200);
      expect(codigo(await lleno(c).expect(409))).toBe('NO_PUEDES_ESCRIBIR');
    });
  });

  describe('POST /contratos con conversacion_id', () => {
    it('las une, deja esa conversación abierta con su visita, cierra las demás y le avisa', async () => {
      const anuncio = await anuncioPublicado(e);
      const c = await Conversando.crear(prueba, e, { anuncio });
      const otra = await Conversando.crear(prueba, e, { anuncio });
      await c.confirmada([enHoras(24)]);
      const contratoId = idDe(
        await crear(anuncio.unidadId, cedulaNueva(), {
          conversacion_id: c.id,
        }).expect(201),
      );
      for (const lado of ['arrienda', 'busca'] as const) {
        expect(await c.ver(lado)).toMatchObject({
          estado: 'ABIERTA',
          contrato: { id: contratoId, estado: 'ACTIVO', aceptado_en: null },
          visita: { estado: 'CONFIRMADA' },
        });
      }
      expect((await c.ver('busca')).toca).toBe('ACEPTAR_CONTRATO');
      expect(await otra.ver('busca')).toMatchObject({
        estado: 'CERRADA',
        motivo_cierre: 'SE_ARRENDO',
        contrato: null,
      });
      const avisos = await c.avisos('busca', true);
      expect(avisos.map(({ tipo }) => tipo)).toEqual(['CONTRATO_PARA_ACEPTAR']);
      for (const dato of ['Rosalba', 'Gertrudis', LUGAR_PRIVADO.direccion]) {
        expect(avisos[0].mensaje).not.toContain(dato);
      }
      // Siguen hablando: «Hay algo mal» es escribir.
      await c.escribir('busca', 'El día de pago está mal').expect(201);
      expect((await enLaBase(contratoId)).vinculado_en).toBeNull();
    });

    it('ajena 404, de otra unidad 409, cerrada o con un bloqueo 409: y no queda nada escrito', async () => {
      const c = await Conversando.crear(prueba, e);
      const { unidadId } = c.anuncio;
      const intentar = (datos: Json, quien = e, unidad = unidadId) =>
        crear(unidad, cedulaNueva(), datos, quien);
      const otro = await Escenario.crear(prueba.app);
      const deOtro = await Conversando.crear(prueba, otro);

      await intentar({ conversacion_id: deOtro.id }).expect(404);
      await intentar({ conversacion_id: 'no-es-un-id' }).expect(400);
      const libre = await unidadConFicha(e);
      expect(
        codigo(
          await intentar({ conversacion_id: c.id }, e, libre.unidadId).expect(
            409,
          ),
        ),
      ).toBe('CONVERSACION_DE_OTRA_UNIDAD');
      await c.post('busca', '/bloqueo').expect(200);
      expect(
        codigo(await intentar({ conversacion_id: c.id }).expect(409)),
      ).toBe('NO_PUEDES_ESCRIBIR');
      await prueba.prisma.bloqueo.deleteMany({});
      await c.post('busca', '/cerrar').expect(200);
      expect(
        codigo(await intentar({ conversacion_id: c.id }).expect(409)),
      ).toBe('NO_PUEDES_ESCRIBIR');

      expect(await prueba.prisma.contrato.count()).toBe(0);
      expect(
        await prueba.prisma.anuncio.count({ where: { cerrado_en: null } }),
      ).toBe(2);
    });

    it('una por contrato: con uno vigente 409; cancelado, se une al nuevo', async () => {
      const { c, contratoId } = await conContrato(FUTURO);
      const despues = {
        fecha_inicio: enDias(400),
        fecha_fin: enDias(765),
        conversacion_id: c.id,
      };
      const r = await crear(c.anuncio.unidadId, cedulaNueva(), despues).expect(
        409,
      );
      expect(cuerpo(r)).toMatchObject({
        codigo: 'CONVERSACION_CON_CONTRATO',
        detalles: { contrato_id: contratoId },
      });
      await e.post(`/contratos/${contratoId}/cancelar-programado`).expect(201);
      expect(await c.ver('busca')).toMatchObject({ contrato: null });
      await ver(c).expect(404);
      const cedula = cedulaNueva();
      expect(codigo(await aceptar(c, cedula).expect(404))).toBe('SIN_CONTRATO');

      // Publicado otra vez, también se cierra; la conversación viene del anuncio anterior.
      const nuevo = idDe(await e.post(`${c.anuncio.ruta}/anuncio`).expect(201));
      const otroId = idDe(
        await crear(c.anuncio.unidadId, cedula, {
          ...FUTURO,
          conversacion_id: c.id,
        }).expect(201),
      );
      expect(
        await prueba.prisma.anuncio.findUniqueOrThrow({ where: { id: nuevo } }),
      ).toMatchObject({ estado: 'CERRADO', contrato_id: otroId });
      await aceptar(c, cedula).expect(200);
      expect((await enLaBase(otroId)).inquilino_id).toBe(c.persona.id);
    });

    it('dos contratos a la vez desde la misma conversación: queda uno', async () => {
      for (let i = 0; i < 6; i += 1) {
        const c = await Conversando.crear(prueba, e);
        const r = await Promise.all([
          crear(c.anuncio.unidadId, cedulaNueva(), {
            ...FUTURO,
            conversacion_id: c.id,
          }),
          crear(c.anuncio.unidadId, cedulaNueva(), {
            fecha_inicio: enDias(400),
            fecha_fin: enDias(765),
            conversacion_id: c.id,
          }),
        ]);
        expect(r.map(({ status }) => status).sort()).toEqual([201, 409]);
        const [contrato, ...mas] = await prueba.prisma.contrato.findMany({
          where: { unidad_id: c.anuncio.unidadId },
        });
        expect(mas).toEqual([]);
        expect(await c.ver('busca')).toMatchObject({
          contrato: { id: contrato.id },
        });
      }
    });
  });

  describe('GET /inquilino/conversaciones/:id/contrato', () => {
    it('quien preguntó ve el PDF y lo esencial; sin datos de recaudo, rutas ni cédula', async () => {
      const { c, contratoId, cedula } = await conContrato();
      const r = await ver(c).expect(200);
      expect(cuerpo(r)).toEqual({
        id: contratoId,
        estado: 'ACTIVO',
        aceptado_en: null,
        tipo_plantilla: 'VIVIENDA_URBANA_LEY_820',
        canon_centavos: 1_000_000,
        deposito_centavos: null,
        dia_pago: 5,
        fecha_inicio: enDias(-30),
        fecha_fin: enDias(335),
        documento: {
          version: 1,
          generado_en: expect.any(String) as string,
          url_firmada: expect.stringContaining('https://') as string,
        },
      });
      const texto = JSON.stringify(r.body);
      for (const dato of [
        RECAUDO,
        cedula,
        `contratos/${contratoId}`,
        LUGAR_PRIVADO.direccion,
        LUGAR_PRIVADO.unidad,
        'Quintanilla',
      ]) {
        expect(texto).not.toContain(dato);
      }
      // Antes de aceptar, por ningún otro lado.
      await e
        .get(`/inquilino/contratos/${contratoId}`, c.persona.token)
        .expect(404);
      expect(
        (await e.get('/inquilino/contratos', c.persona.token).expect(200)).body,
      ).toEqual([]);
    });

    it('nadie más: ni otra cuenta, ni quien preguntó por lo mismo, ni sin contrato', async () => {
      const anuncio = await anuncioPublicado(e);
      const c = await Conversando.crear(prueba, e, { anuncio });
      const otra = await Conversando.crear(prueba, e, { anuncio });
      expect(codigo(await ver(c).expect(404))).toBe('SIN_CONTRATO');
      await crear(anuncio.unidadId, cedulaNueva(), {
        conversacion_id: c.id,
      }).expect(201);
      await ver(c).expect(200);
      await ver(c, otra.persona.token).expect(404);
      expect(codigo(await ver(otra).expect(404))).toBe('SIN_CONTRATO');
      await ver(c, (await quienBusca(e)).token).expect(404);
    });

    it('si el archivo no está, la dirección es null y lo demás sale', async () => {
      const { c } = await conContrato();
      const espia = jest
        .spyOn(prueba.bucket, 'generarUrlFirmada')
        .mockRejectedValue(new Error('caído'));
      try {
        expect(await visto(c)).toMatchObject({
          canon_centavos: 1_000_000,
          documento: { version: 1, url_firmada: null },
        });
      } finally {
        espia.mockRestore();
      }
    });
  });

  describe('POST /inquilino/conversaciones/:id/aceptar-contrato', () => {
    it('queda en su cuenta, el código se gasta y quien arrienda se entera una vez', async () => {
      const { c, cedula, contratoId, codigo: cod } = await conContrato();
      const { documento } = await visto(c);
      const conPuntos = `${cedula.slice(0, 2)}.${cedula.slice(2, 5)}.${cedula.slice(5)}`;
      const r = await aceptar(c, conPuntos, {
        documento_version: documento!.version,
      }).expect(200);
      expect(cuerpo(r)).toMatchObject({
        id: contratoId,
        aceptado_en: expect.any(String) as string,
      });
      const contrato = await enLaBase(contratoId);
      expect(contrato.inquilino_id).toBe(c.persona.id);
      expect(contrato.vinculado_en).not.toBeNull();
      expect(
        await prueba.prisma.inquilino.findUniqueOrThrow({
          where: { id: c.persona.id },
          select: { cedula: true },
        }),
      ).toEqual({ cedula: null });

      // Repetirlo no hace nada.
      await aceptar(c, cedula).expect(200);
      const avisos = await avisosDeQuienArrienda();
      expect(avisos).toHaveLength(1);
      expect(avisos[0].mensaje).toContain('aceptó el contrato');
      expect(avisos[0].mensaje).not.toContain('código');
      expect(
        await prueba.prisma.hecho.count({
          where: { contrato_id: contratoId, tipo: 'CONTRATO_VINCULADO' },
        }),
      ).toBe(1);
      expect(await c.avisos('busca', true)).toEqual([]);
      for (const { mensaje } of await prueba.prisma.alerta.findMany()) {
        expect(mensaje).not.toContain(cedula);
      }
      expect(
        JSON.stringify(
          await prueba.prisma.hecho.findMany({
            select: { antes: true, despues: true },
          }),
        ),
      ).not.toContain(cedula);

      const otra = await quienBusca(e);
      const gastado = await vincularContrato(
        prueba.app,
        otra.token,
        cod,
      ).expect(404);
      expect(cuerpo(gastado).mensaje).toBe('Código de acceso no válido');

      // Ya es un arriendo suyo como cualquier otro.
      await e
        .get(`/inquilino/contratos/${contratoId}`, c.persona.token)
        .expect(200);
      for (const lado of ['arrienda', 'busca'] as const) {
        expect(await c.ver(lado)).toMatchObject({
          contrato: {
            id: contratoId,
            aceptado_en: expect.any(String) as string,
          },
        });
      }
      expect((await c.ver('busca')).toca).not.toBe('ACEPTAR_CONTRATO');
    });

    it('sin entenderlo, sin cédula o con una versión que no es un número: 400', async () => {
      const { c, cedula } = await conContrato();
      for (const datos of [
        { entiendo: false },
        { entiendo: undefined },
        { cedula: '' },
        { cedula: 'x'.repeat(200) },
        { documento_version: 'uno' },
      ]) {
        await aceptar(c, cedula, datos).expect(400);
      }
    });

    it('con otra cédula, la misma respuesta de siempre; a la quinta se bloquea, junto con los códigos', async () => {
      const { c, cedula, contratoId } = await conContrato();
      const r = await aceptar(c, '99999999').expect(404);
      expect(cuerpo(r)).toMatchObject({
        codigo: 'NO_ENCONTRADO',
        mensaje: 'Código de acceso no válido',
      });
      await aceptar(c, '99999998').expect(404);
      // Comparten el tope: probar códigos también cuenta.
      for (const cod of ['RC-AAAA-2222', 'RC-AAAA-3333', 'RC-AAAA-4444']) {
        await vincularContrato(prueba.app, c.persona.token, cod).expect(404);
      }
      expect(codigo(await aceptar(c, cedula).expect(429))).toBe(
        'DEMASIADOS_INTENTOS',
      );
      expect((await enLaBase(contratoId)).vinculado_en).toBeNull();
    });

    it('quien no preguntó no puede aceptar, aunque sepa la cédula y el código esté vivo', async () => {
      const anuncio = await anuncioPublicado(e);
      const c = await Conversando.crear(prueba, e, { anuncio });
      const otra = await Conversando.crear(prueba, e, { anuncio });
      const cedula = cedulaNueva();
      const contratoId = idDe(
        await crear(anuncio.unidadId, cedula, {
          conversacion_id: c.id,
        }).expect(201),
      );
      const nadie = await quienBusca(e);
      await aceptar(c, cedula, {}, nadie.token).expect(404);
      await aceptar(c, cedula, {}, otra.persona.token).expect(404);
      expect(codigo(await aceptar(otra, cedula).expect(404))).toBe(
        'SIN_CONTRATO',
      );
      await aceptar(c, cedula, {}, e.token).expect(401);
      expect(await enLaBase(contratoId)).toMatchObject({ vinculado_en: null });
      // Un contrato hecho sin decir de cuál conversación salió tampoco se acepta desde ninguna.
      const suelta = await Conversando.crear(prueba, e);
      const otraCedula = cedulaNueva();
      await crear(suelta.anuncio.unidadId, otraCedula).expect(201);
      expect(codigo(await aceptar(suelta, otraCedula).expect(404))).toBe(
        'SIN_CONTRATO',
      );
    });

    it('con el código vencido también se acepta', async () => {
      const { c, cedula, contratoId } = await conContrato();
      await prueba.prisma.codigoAcceso.updateMany({
        where: { contrato_id: contratoId },
        data: { expira_en: new Date(Date.now() - 1000) },
      });
      await aceptar(c, cedula).expect(200);
    });

    it('si otra cuenta ya lo tomó con el código, para quien preguntó ya no está', async () => {
      const { c, cedula, codigo: cod } = await conContrato();
      await autenticarInquilino(prueba.app, cod, 'otra-cuenta@correo.com');
      await ver(c).expect(404);
      expect(codigo(await aceptar(c, cedula).expect(404))).toBe('SIN_CONTRATO');
      expect(await c.ver('busca')).toMatchObject({ contrato: null });
    });

    it('la cédula de una persona que ya tiene otra cuenta: la misma respuesta, sin decir por qué', async () => {
      const previo = await e.vinculado();
      const { inquilino_cedula } = await enLaBase(previo.id);
      const c = await Conversando.crear(prueba, e);
      const contratoId = idDe(
        await crear(c.anuncio.unidadId, inquilino_cedula!, {
          conversacion_id: c.id,
        }).expect(201),
      );
      const r = await aceptar(c, inquilino_cedula!).expect(404);
      expect(cuerpo(r).mensaje).toBe('Código de acceso no válido');
      expect((await enLaBase(contratoId)).vinculado_en).toBeNull();
    });

    it('si se corrigió después de verlo, 409; con el PDF pendiente, 409; y vale la cédula de ahora', async () => {
      const { c, cedula, contratoId } = await conContrato();
      const { documento } = await visto(c);
      await e
        .patch(`/contratos/${contratoId}`, { canon_centavos: 1_100_000 })
        .expect(200);
      expect(
        codigo(
          await aceptar(c, cedula, {
            documento_version: documento!.version,
          }).expect(409),
        ),
      ).toBe('CONTRATO_CAMBIO');
      expect(await visto(c)).toMatchObject({
        canon_centavos: 1_100_000,
        documento: { version: 2 },
      });

      const otra = cedulaNueva();
      const espia = jest
        .spyOn(DocumentoContratoService.prototype, 'generarPdf')
        .mockRejectedValue(new Error('sin PDF'));
      try {
        await e
          .patch(`/contratos/${contratoId}/inquilino`, { cedula: otra })
          .expect(200);
      } finally {
        espia.mockRestore();
      }
      expect((await visto(c)).documento).toBeNull();
      expect(codigo(await aceptar(c, otra).expect(409))).toBe(
        'CONTRATO_SIN_DOCUMENTO',
      );
      await e.post(`/contratos/${contratoId}/documentos/regenerar`).expect(201);
      await aceptar(c, cedula, { documento_version: 3 }).expect(404);
      await aceptar(c, otra, { documento_version: 3 }).expect(200);
    });

    it('dos aceptaciones a la vez: se vincula una vez y avisa una vez', async () => {
      const { c, cedula, contratoId } = await conContrato();
      const r = await Promise.all([1, 2, 3].map(() => aceptar(c, cedula)));
      expect(r.map(({ status }) => status)).toEqual([200, 200, 200]);
      expect(await avisosDeQuienArrienda()).toHaveLength(1);
      expect((await enLaBase(contratoId)).inquilino_id).toBe(c.persona.id);
    });

    describe('mientras quien arrienda lo corrige', () => {
      const CORRECCIONES = [
        [
          'la cédula',
          (id: string) =>
            e.patch(`/contratos/${id}/inquilino`, { cedula: cedulaNueva() }),
        ],
        [
          'el arriendo',
          (id: string) =>
            e.patch(`/contratos/${id}`, { canon_centavos: 2_000_000 }),
        ],
      ] as const;

      it.each(CORRECCIONES)(
        'si %s se corrige primero, no se acepta lo que no vio',
        async (_que, corregir) => {
          const { c, cedula, contratoId } = await conContrato();
          const [corregida, aceptada] = await enFila(
            prueba.prisma,
            { tabla: 'Contrato', id: contratoId },
            () => corregir(contratoId),
            () => aceptar(c, cedula, { documento_version: 1 }),
          );
          expect(corregida.status).toBe(200);
          expect([404, 409]).toContain(aceptada.status);
          expect((await enLaBase(contratoId)).vinculado_en).toBeNull();
        },
      );

      it.each(CORRECCIONES)(
        'si se acepta primero, %s ya no se corrige',
        async (_que, corregir) => {
          const { c, cedula, contratoId } = await conContrato();
          const [aceptada, corregida] = await enFila(
            prueba.prisma,
            { tabla: 'Contrato', id: contratoId },
            () => aceptar(c, cedula, { documento_version: 1 }),
            () => corregir(contratoId),
          );
          expect(aceptada.status).toBe(200);
          expect(codigo(corregida)).toBe('CONTRATO_YA_VINCULADO');
          expect(await enLaBase(contratoId)).toMatchObject({
            inquilino_id: c.persona.id,
            inquilino_cedula: cedula,
            canon_centavos: 1_000_000,
          });
        },
      );

      it('un PDF que se estaba haciendo con lo de antes no cuenta como el vigente', async () => {
        const c = await Conversando.crear(prueba, e);
        const cedula = cedulaNueva();
        const servicio = prueba.app.get<DocumentoContratoService>(
          DocumentoContratoService,
          { strict: false },
        );
        const generar = servicio.generarPdf.bind(servicio) as (
          texto: string,
        ) => Promise<Buffer>;
        let corregido: Promise<unknown> | undefined;
        const espia = jest
          .spyOn(servicio, 'generarPdf')
          .mockImplementationOnce(async (texto) => {
            // Lo corrigen justo mientras se hace el primero, y el PDF de la corrección falla.
            const { id } = await prueba.prisma.contrato.findFirstOrThrow({
              where: { unidad_id: c.anuncio.unidadId },
            });
            corregido = e
              .patch(`/contratos/${id}`, { canon_centavos: 1_300_000 })
              .expect(200);
            await corregido;
            return generar(texto);
          })
          .mockRejectedValueOnce(new Error('sin PDF'));
        try {
          const contratoId = idDe(
            await crear(c.anuncio.unidadId, cedula, {
              conversacion_id: c.id,
            }).expect(201),
          );
          expect(await visto(c)).toMatchObject({
            canon_centavos: 1_300_000,
            documento: null,
          });
          expect(codigo(await aceptar(c, cedula).expect(409))).toBe(
            'CONTRATO_SIN_DOCUMENTO',
          );
          await e
            .post(`/contratos/${contratoId}/documentos/regenerar`)
            .expect(201);
          await aceptar(c, cedula, { documento_version: 2 }).expect(200);
        } finally {
          espia.mockRestore();
        }
      });
    });

    it('aceptar mientras escriben, cancelan la visita o cierran la conversación: nadie se traba', async () => {
      for (let i = 0; i < 6; i += 1) {
        const c = await Conversando.crear(prueba, e);
        const visita = await c.confirmada([enHoras(24)]);
        const cedula = cedulaNueva();
        await crear(c.anuncio.unidadId, cedula, {
          conversacion_id: c.id,
        }).expect(201);
        const r = await Promise.all([
          aceptar(c, cedula),
          c.escribir('arrienda', 'uno'),
          c.escribir('busca', 'dos'),
          c.cancelar('arrienda', visita),
          ...(i % 2 ? [c.post('arrienda', '/cerrar')] : []),
        ]);
        expect(r.filter(({ status }) => status >= 500)).toEqual([]);
        expect(r[0].status).toBe(200);
      }
    }, 60_000);
  });
});
