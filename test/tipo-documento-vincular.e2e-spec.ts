import request from 'supertest';
import { identidadPorCedula } from '../src/contrato/reglas-contrato';
import { Conversando } from './conversacion.datos';
import { anuncioPublicado } from './helpers/anuncio.helper';
import { type AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import {
  contratoValido,
  type RespuestaCrearContrato,
} from './helpers/crear-datos.helper';
import { Escenario, idDe, type Vinculado } from './helpers/escenario';
import { enDias, primerDiaDelMes } from './helpers/fechas.helper';
import { limpiarBd } from './helpers/limpiar-bd';
import {
  codigoDe,
  conDocumento,
  cuerpo,
  type Json,
  numeroNuevo,
  persona,
  unidadLibre,
} from './tipo-documento.datos';

/** La identidad es tipo y número: por ningún camino se vincula alguien con su número y otro tipo (BK4 J5). */
describe('Nadie se vincula con el mismo número y otro tipo (e2e, BK4 J5)', () => {
  let prueba: AppDePrueba;
  let e: Escenario;

  beforeAll(async () => {
    prueba = await levantarApp();
  });
  afterAll(() => prueba.cerrar());
  beforeEach(async () => {
    await limpiarBd(prueba.prisma);
    e = await Escenario.crear(prueba.app);
  });

  const contrato = (id: string) =>
    prueba.prisma.contrato.findUniqueOrThrow({
      where: { id },
      include: { inquilino: true },
    });
  const sinVincular = async (id: string) =>
    expect((await contrato(id)).vinculado_en).toBeNull();
  const vincular = (codigo: string, token: string) =>
    e.post('/inquilino/contratos/vincular', { codigo }, token);
  /** La respuesta de un código inventado: la única que se puede dar. */
  const comoUnoInventado = async (r: { status: number; body: unknown }) => {
    const otra = await e.vinculado();
    const inventado = await vincular('RC-ABCD-EFGH', otra.inquilino);
    expect(inventado.status).toBe(404);
    expect(r.status).toBe(404);
    expect(r.body).toEqual(inventado.body);
  };
  /** Una cuenta con cédula de ciudadanía, hecha con su código. */
  async function conCuenta(numero: string, tipo?: string): Promise<Vinculado> {
    return e.vinculado({ inquilino_nuevo: persona(numero, tipo) });
  }
  /** Una cuenta a la que nadie le ha escrito un documento. */
  async function sinDocumento(): Promise<Vinculado> {
    return e.existenteVinculado();
  }

  describe('crear', () => {
    it('a la vez, con el mismo número y distinto tipo quedan dos personas; con la misma pareja, una', async () => {
      const numero = numeroNuevo();
      const unidades = await Promise.all(
        Array.from({ length: 6 }, () => unidadLibre(e)),
      );
      const tipos = ['CC', 'CE', undefined, 'CE', 'CC', undefined];
      const creados = await Promise.all(
        unidades.map((unidad, i) =>
          e.post(
            '/contratos',
            contratoValido(unidad, '', {
              inquilino_id: undefined,
              inquilino_nuevo: persona(numero, tipos[i]),
            }),
          ),
        ),
      );
      expect(creados.map((r) => r.status)).toEqual(Array(6).fill(201));
      const ids = creados.map(
        (r) => cuerpo<RespuestaCrearContrato>(r).inquilino.id,
      );
      expect(new Set([ids[0], ids[2], ids[4], ids[5]]).size).toBe(1);
      expect(ids[1]).toBe(ids[3]);
      expect(ids[1]).not.toBe(ids[0]);
      expect(
        await prueba.prisma.inquilino.count({ where: { cedula: numero } }),
      ).toBe(2);
    });

    it('la identidad que ya existía no cambia, ni su tipo', async () => {
      const numero = numeroNuevo();
      const primero = await conDocumento(e, numero);
      await conDocumento(e, numero, 'CC', {
        inquilino_nuevo: { ...persona(numero, 'CC'), nombre: 'Otro Nombre' },
      });
      const [unica, ...resto] = await prueba.prisma.inquilino.findMany({
        where: { cedula: numero },
      });
      expect(resto).toEqual([]);
      expect(unica).toMatchObject({
        id: primero.inquilino.id,
        nombre: 'Fermin Zubizarreta',
        tipo_documento: null,
      });
    });

    it('el mismo NIT escrito de dos maneras es la misma empresa', async () => {
      const con = await conDocumento(e, '890.903.938-8', 'NIT');
      const sin = await conDocumento(e, '8909039388', 'NIT');
      expect(sin.inquilino).toMatchObject({
        id: con.inquilino.id,
        cedula: '890903938-8',
        tipo_documento: 'NIT',
      });
    });

    it('un arriendo que ya existía: igual, y dos personas sin documento nunca son la misma', async () => {
      const numero = numeroNuevo();
      const crear = async (...documento: [string?, string?]) =>
        cuerpo<RespuestaCrearContrato>(
          await e
            .existente({ inquilino_nuevo: persona(...documento) })
            .expect(201),
        ).inquilino.id;
      const cc = await crear(numero);
      expect(await crear(numero, 'CC')).toBe(cc);
      expect(await crear(numero, 'PPT')).not.toBe(cc);
      expect(await crear()).not.toBe(await crear());
    });
  });

  it('con el código: su número con otro tipo recibe lo mismo que un código inventado', async () => {
    const numero = numeroNuevo();
    const cuenta = await conCuenta(numero);
    const ajeno = await conDocumento(e, numero, 'CE');
    await comoUnoInventado(await vincular(codigoDe(ajeno), cuenta.inquilino));
    await sinVincular(ajeno.id);
    // Y el suyo sí.
    const suyo = await conDocumento(e, numero, 'CC');
    await vincular(codigoDe(suyo), cuenta.inquilino).expect(200);
  });

  it('con el código: tampoco si la copia del contrato dice otro tipo que su cuenta', async () => {
    const numero = numeroNuevo();
    const cuenta = await conCuenta(numero);
    const { inquilino_id } = await contrato(cuenta.id);
    // Así queda el contrato de alguien que cerró su cuenta: la identidad ya no tiene documento y la copia sí.
    const ajeno = await conDocumento(e, numero, 'CE');
    await prueba.prisma.inquilino.update({
      where: { id: ajeno.inquilino.id },
      data: { cedula: null, tipo_documento: null },
    });
    await comoUnoInventado(await vincular(codigoDe(ajeno), cuenta.inquilino));
    expect(await contrato(ajeno.id)).toMatchObject({
      vinculado_en: null,
      inquilino_id: ajeno.inquilino.id,
    });
    expect(inquilino_id).not.toBe(ajeno.inquilino.id);
  });

  it('al registrarse con el código nace la cuenta de esa pareja, no la de quien tiene el mismo número', async () => {
    const numero = numeroNuevo();
    const colombiana = await conCuenta(numero);
    const extranjera = await conCuenta(numero, 'CE');
    const [a, b] = [
      await contrato(colombiana.id),
      await contrato(extranjera.id),
    ];
    expect(a.inquilino_id).not.toBe(b.inquilino_id);
    expect(b.inquilino).toMatchObject({ cedula: numero, tipo_documento: 'CE' });
    await e
      .get(`/inquilino/contratos/${b.id}`, colombiana.inquilino)
      .expect(404);
  });

  it('al registrarse con el código: tampoco si la copia dice otro tipo, y no queda cuenta', async () => {
    const numero = numeroNuevo();
    const ajeno = await conDocumento(e, numero);
    await prueba.prisma.contrato.update({
      where: { id: ajeno.id },
      data: { inquilino_tipo_documento: 'PPT' },
    });
    await request(prueba.app.getHttpServer())
      .post('/auth/inquilino/completar-registro')
      .send({
        codigo: codigoDe(ajeno),
        correo: 'otro-tipo@correo.com',
        contrasena: 'clave123',
      })
      .expect(404);
    await sinVincular(ajeno.id);
    expect((await contrato(ajeno.id)).inquilino.correo).toBeNull();
  });

  describe('desde la conversación', () => {
    async function conContrato(numero: string, tipo?: string) {
      const c = await Conversando.crear(prueba, e);
      const { id } = cuerpo<RespuestaCrearContrato>(
        await e
          .post(
            '/contratos',
            contratoValido(c.anuncio.unidadId, '', {
              inquilino_id: undefined,
              inquilino_nuevo: persona(numero, tipo),
              conversacion_id: c.id,
            }),
          )
          .expect(201),
      );
      const aceptar = (datos: Json) =>
        e.post(
          `/inquilino/conversaciones/${c.id}/aceptar-contrato`,
          { entiendo: true, ...datos },
          c.persona.token,
        );
      return { c, id, aceptar };
    }

    it('el número correcto con otro tipo, o sin decirlo, es como otro número', async () => {
      const numero = numeroNuevo();
      const { id, aceptar } = await conContrato(numero, 'CE');
      const malo = await aceptar({ cedula: numeroNuevo() }).expect(404);
      for (const tipo_documento of [undefined, 'CC', 'PPT']) {
        const r = await aceptar({ cedula: numero, tipo_documento }).expect(404);
        expect(r.body).toEqual(malo.body);
      }
      await sinVincular(id);
      await aceptar({ cedula: numero, tipo_documento: 'CE' }).expect(200);
      expect((await contrato(id)).vinculado_en).not.toBeNull();
    });

    it('sin tipo sigue sirviendo para una cédula de ciudadanía, y un NIT con o sin guion', async () => {
      const numero = numeroNuevo();
      const cc = await conContrato(numero, 'CC');
      await cc.aceptar({ cedula: numero }).expect(200);
      const nit = await conContrato('890.903.938-8', 'NIT');
      await nit
        .aceptar({ cedula: '8909039388', tipo_documento: 'NIT' })
        .expect(200);
    });

    it('una cuenta con ese número y otro tipo ni siquiera ve el contrato', async () => {
      const numero = numeroNuevo();
      const { c, id, aceptar } = await conContrato(numero, 'CE');
      await prueba.prisma.inquilino.update({
        where: { id: c.persona.id },
        data: { cedula: numero, tipo_documento: 'CC' },
      });
      await e
        .get(`/inquilino/conversaciones/${c.id}/contrato`, c.persona.token)
        .expect(404);
      await aceptar({ cedula: numero, tipo_documento: 'CE' }).expect(404);
      await sinVincular(id);
    });

    it('ninguna respuesta de la conversación ni del anuncio dice el tipo', async () => {
      const numero = numeroNuevo();
      const { c, aceptar } = await conContrato(numero, 'CE');
      const { codigo } = await anuncioPublicado(e);
      const respuestas = [
        await aceptar({ cedula: numero, tipo_documento: 'CE' }).expect(200),
        await e.get(c.ruta('busca'), c.persona.token).expect(200),
        await e.get(c.ruta('arrienda')).expect(200),
        await e.get('/conversaciones').expect(200),
        await e.get('/inquilino/conversaciones', c.persona.token).expect(200),
        await e.get(`/portal/anuncios/${codigo}`).expect(200),
      ];
      for (const { body } of respuestas) {
        expect(JSON.stringify(body)).not.toMatch(/tipo_documento|"CE"/);
      }
    });
  });

  describe('desde una invitación de «Mi arriendo»', () => {
    async function invitada(quien: Vinculado) {
      const arriendo = idDe(
        await e
          .post(
            '/inquilino/mi-arriendo',
            {
              lugar: 'Mi apartamento',
              nombre_arrendador: 'Doña Rosa',
              valor_centavos: 1_000_000,
              dia_pago: 5,
              desde: primerDiaDelMes().slice(0, 7),
            },
            quien.inquilino,
          )
          .expect(201),
      );
      const ruta = `/inquilino/mi-arriendo/${arriendo}/invitaciones`;
      const { id, url } = cuerpo<{ id: string; url: string }>(
        await e
          .post(ruta, { con_fotos: false, con_danos: false }, quien.inquilino)
          .expect(201),
      );
      const tomar = (documento: [string?, string?]) =>
        e.post(`/invitaciones-arriendo/${id}/tomar`, {
          ...e.cuerpoExistente({ inquilino_nuevo: persona(...documento) }),
          codigo: url.split('/i/')[1],
          pagos_recibidos: [],
        });
      const propuesta = async () =>
        cuerpo<{ propuesta: { huella: string; condiciones: Json } }>(
          await e.get(`${ruta}/${id}`, quien.inquilino).expect(200),
        ).propuesta;
      const aceptar = async () =>
        e.post(
          `${ruta}/${id}/respuesta`,
          {
            respuesta: 'ES_QUIEN_ME_ARRIENDA',
            huella: (await propuesta()).huella,
          },
          quien.inquilino,
        );
      return { tomar, propuesta, aceptar };
    }

    it('su número con otro tipo no crea nada hasta que lo corrijan, y solo se entera quien vive ahí', async () => {
      const numero = numeroNuevo();
      const cuenta = await conCuenta(numero);
      const { tomar, propuesta, aceptar } = await invitada(cuenta);
      const antes = await prueba.prisma.contrato.count();
      await tomar([numero, 'CE']).expect(200);
      expect((await propuesta()).condiciones).toMatchObject({
        inquilino_cedula: numero,
        inquilino_tipo_documento: 'CE',
      });
      expect(await aceptar()).toMatchObject({
        status: 409,
        body: { codigo: 'DOCUMENTO_DE_OTRO_TIPO' },
      });
      expect(await prueba.prisma.contrato.count()).toBe(antes);

      await tomar([numero]).expect(200);
      expect((await propuesta()).condiciones).toMatchObject({
        inquilino_tipo_documento: 'CC',
      });
      expect((await aceptar()).status).toBe(200);
      expect(await prueba.prisma.contrato.count()).toBe(antes + 1);
    });

    it('a una cuenta sin documento no le estorba, y el tipo queda en el contrato', async () => {
      const { tomar, aceptar } = await invitada(await sinDocumento());
      const numero = numeroNuevo();
      await tomar([numero, 'CE']).expect(200);
      expect((await aceptar()).status).toBe(200);
      expect(
        await prueba.prisma.contrato.findFirstOrThrow({
          where: { inquilino_cedula: numero },
          include: { inquilino: true },
        }),
      ).toMatchObject({
        inquilino_tipo_documento: 'CE',
        inquilino: { cedula: null, tipo_documento: null },
      });
    });

    it('un documento que no es de su tipo no se puede proponer', async () => {
      const { tomar } = await invitada(await sinDocumento());
      for (const [documento, codigo] of [
        [['AB12345', 'CE'], 'DOCUMENTO_INVALIDO'],
        [[undefined, 'CE'], 'DOCUMENTO_SIN_NUMERO'],
      ] as const) {
        const r = await tomar([...documento]).expect(400);
        expect(r.body).toMatchObject({ codigo });
      }
    });
  });

  it('al corregir el tipo cambia la persona y el código; la cuenta de antes ya no puede entrar', async () => {
    const numero = numeroNuevo();
    const cuenta = await conCuenta(numero);
    const otro = await conDocumento(e, numero);
    const viejo = codigoDe(otro);
    const corregido = cuerpo<RespuestaCrearContrato>(
      await e
        .patch(`/contratos/${otro.id}/inquilino`, { tipo_documento: 'CE' })
        .expect(200),
    );
    const nuevo = codigoDe(corregido);
    expect(nuevo).not.toBe(viejo);
    await comoUnoInventado(await vincular(viejo, cuenta.inquilino));
    await comoUnoInventado(await vincular(nuevo, cuenta.inquilino));
    await sinVincular(otro.id);
    expect(await contrato(otro.id)).toMatchObject({
      inquilino_cedula: numero,
      inquilino_tipo_documento: 'CE',
      inquilino: { cedula: numero, tipo_documento: 'CE', correo: null },
    });
  });

  it('la cuenta entra con el código mientras cambian el tipo: nunca queda en un contrato de otro tipo', async () => {
    for (let i = 0; i < 5; i += 1) {
      const numero = numeroNuevo();
      const cuenta = await conCuenta(numero);
      const otro = await conDocumento(e, numero, 'CC', {
        fecha_inicio: enDias(-20 - i),
      });
      const [entro, cambio] = await Promise.all([
        vincular(codigoDe(otro), cuenta.inquilino),
        e.patch(`/contratos/${otro.id}/inquilino`, { tipo_documento: 'CE' }),
      ]);
      const queda = await contrato(otro.id);
      expect([
        entro.status,
        cambio.status,
        queda.inquilino_tipo_documento,
      ]).toEqual(queda.vinculado_en ? [200, 409, 'CC'] : [404, 200, 'CE']);
    }
  });

  it('dos identidades con la misma pareja a la vez: una sola, también sin tipo', async () => {
    const numero = numeroNuevo();
    const datos = { nombre: 'Alguien', cedula: numero, telefono: '3001' };
    const ids = await Promise.all(
      (['PASAPORTE', 'PASAPORTE', 'CC', null] as const).map((tipo_documento) =>
        prueba.prisma.$transaction((tx) =>
          identidadPorCedula(tx, { ...datos, tipo_documento }),
        ),
      ),
    );
    expect(ids[0]).toBe(ids[1]);
    expect(ids[2]).toBe(ids[3]);
    expect(ids[0]).not.toBe(ids[2]);
  });
});
