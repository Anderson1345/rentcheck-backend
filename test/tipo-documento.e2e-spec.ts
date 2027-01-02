import { Ayudante } from './ayudante.datos';
import { type AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import type { RespuestaCrearContrato } from './helpers/crear-datos.helper';
import { Escenario } from './helpers/escenario';
import { enDias } from './helpers/fechas.helper';
import { limpiarBd } from './helpers/limpiar-bd';
import { textoVisibleDelPdf } from './helpers/texto-pdf.helper';
import {
  codigoDe,
  conDocumento,
  cuerpo,
  type Json,
  numeroNuevo,
  papeles,
  pegado,
  persona,
} from './tipo-documento.datos';

const NIT = '890903938-8';

describe('Tipo de documento (e2e, BK4 J5)', () => {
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

  const perfil = (datos: Json) => e.patch('/arrendadores/perfil', datos);
  const enBase = (id: string) =>
    prueba.prisma.contrato.findUniqueOrThrow({ where: { id } });
  const malo = async (
    peticion: PromiseLike<{ status: number; body: unknown }>,
    codigo: string,
  ) => {
    const { status, body } = await peticion;
    expect({ status, body }).toMatchObject({ status: 400, body: { codigo } });
  };
  const pdf = async (ruta: string, token = e.token) =>
    textoVisibleDelPdf(
      (
        await e
          .get(ruta, token)
          .buffer(true)
          .parse((res, listo) => {
            const partes: Buffer[] = [];
            res.on('data', (p: Buffer) => partes.push(p));
            res.on('end', () => listo(null, Buffer.concat(partes)));
          })
          .expect(200)
      ).body as Buffer,
    );

  describe('crear', () => {
    it('sin tipo todo sigue como antes, también las letras; se lee como CC y en la base queda sin decir', async () => {
      const c = await conDocumento(e, ' ab-123.45 ');
      expect(c.inquilino).toMatchObject({
        cedula: 'AB12345',
        tipo_documento: 'CC',
      });
      expect(await enBase(c.id)).toMatchObject({
        inquilino_cedula: 'AB12345',
        inquilino_tipo_documento: null,
      });
      const [{ texto }] = await papeles(prueba, c.id);
      expect(texto).toContain(
        pegado(
          'Fermin Zubizarreta, identificado(a) con cédula de ciudadanía No. AB12345, quien en adelante',
        ),
      );
    });

    it('con tipo se valida según el tipo, y lo que no sirve no deja nada', async () => {
      const antes = await prueba.prisma.inquilino.count();
      for (const [cedula, tipo] of [
        ['AB12345', 'CC'],
        ['AB12345', 'CE'],
        ['12', 'PASAPORTE'],
        ['890903938-7', 'NIT'],
        ['890903938', 'NIT'],
      ]) {
        const cuerpoExistente = e.cuerpoExistente({
          inquilino_nuevo: persona(cedula, tipo),
        });
        await malo(
          e.post('/contratos/existente', cuerpoExistente),
          'DOCUMENTO_INVALIDO',
        );
      }
      await malo(
        e.existente({ inquilino_nuevo: persona(undefined, 'CE') }),
        'DOCUMENTO_SIN_NUMERO',
      );
      await malo(
        e.existente({ inquilino_nuevo: persona('123456', 'TI') }),
        'VALIDACION',
      );
      expect(await prueba.prisma.inquilino.count()).toBe(antes);
    });

    it.each([
      ['CE', '345.678', '345678', 'cédula de extranjería n.º 345678'],
      [
        'PPT',
        '4567890',
        '4567890',
        'permiso por protección temporal n.º 4567890',
      ],
      ['PASAPORTE', 'ab 123456', 'AB123456', 'pasaporte n.º AB123456'],
    ])(
      '%s: el contrato escribe el documento completo',
      async (tipo, escrito, guardado, completo) => {
        const c = await conDocumento(e, escrito, tipo);
        expect(c.inquilino).toMatchObject({
          cedula: guardado,
          tipo_documento: tipo,
        });
        const [{ texto }] = await papeles(prueba, c.id);
        expect(texto).toContain(
          pegado(
            `Fermin Zubizarreta, identificado(a) con ${completo}, quien en adelante se denominará EL ARRENDATARIO`,
          ),
        );
      },
    );

    it('por `inquilino_id` conserva el tipo que se escribió', async () => {
      const c = await conDocumento(e, '345678', 'CE');
      const otro = await e.contrato({
        inquilino_nuevo: undefined,
        inquilino_id: c.inquilino.id,
      });
      expect(otro.inquilino).toMatchObject({
        id: c.inquilino.id,
        cedula: '345678',
        tipo_documento: 'CE',
      });
      const existente = await e
        .existente({
          inquilino_nuevo: undefined,
          inquilino_id: c.inquilino.id,
        })
        .expect(201);
      expect(existente.body).toMatchObject({
        inquilino: { tipo_documento: 'CE' },
      });
    });
  });

  describe('una empresa que arrienda', () => {
    it('la plantilla y los otrosíes dicen NIT y no suponen una persona', async () => {
      expect(
        (await perfil({ cedula: '8909039388', tipo_documento: 'NIT' })).body,
      ).toMatchObject({ cedula: NIT, tipo_documento: 'NIT' });
      const c = await conDocumento(e, '345678', 'CE', {
        fecha_inicio: enDias(-400),
        fecha_fin: enDias(30),
      });
      await e
        .post(`/contratos/${c.id}/prorrogar`, { meses: 12 })
        .expect((r) => expect(r.status).toBeLessThan(300));
      const todos = await papeles(prueba, c.id);
      expect(todos.map((p) => p.tipo)).toEqual([
        'CONTRATO_ORIGINAL',
        'OTROSI_PRORROGA',
      ]);
      for (const { texto } of todos) {
        expect(texto).toContain(
          pegado(
            `Rosalba Quintanilla, con NIT n.º ${NIT}, que en adelante se denominará EL ARRENDADOR`,
          ),
        );
        expect(texto).toContain(pegado('cédula de extranjería n.º 345678'));
        expect(texto).not.toMatch(/mayordeedad|céduladeciudadanía/i);
      }
    });

    it('lo que ya se emitió no cambia, ni su huella, cuando cambia el tipo del perfil', async () => {
      const c = await conDocumento(e, numeroNuevo());
      const antes = await papeles(prueba, c.id);
      await perfil({ cedula: NIT, tipo_documento: 'NIT' }).expect(200);
      await e
        .post(`/contratos/${c.id}/documentos/regenerar`)
        .expect((r) => expect(r.status).toBeLessThan(300));
      expect(await papeles(prueba, c.id)).toEqual(antes);
      expect(antes[0].texto).toContain(
        pegado('cédula de ciudadanía No. 900123456'),
      );
    });
  });

  describe('el perfil de quien arrienda', () => {
    it('el número y el tipo se revisan juntos, aunque llegue uno solo', async () => {
      // Como hoy: sin tipo se guarda como se escribió.
      expect((await perfil({ cedula: '52.123.456' })).body).toMatchObject({
        cedula: '52.123.456',
        tipo_documento: 'CC',
      });
      await malo(perfil({ tipo_documento: 'NIT' }), 'DOCUMENTO_INVALIDO');
      expect((await perfil({ tipo_documento: 'CE' })).body).toMatchObject({
        cedula: '52123456',
        tipo_documento: 'CE',
      });
      // Solo el número: sigue siendo cédula de extranjería, y se revisa como tal.
      await malo(perfil({ cedula: 'AB12345' }), 'DOCUMENTO_INVALIDO');
      expect((await perfil({ cedula: '345.678' })).body).toMatchObject({
        cedula: '345678',
        tipo_documento: 'CE',
      });
      expect((await perfil({ nombre: 'Rosalba' })).body).toMatchObject({
        cedula: '345678',
        tipo_documento: 'CE',
      });
    });

    it('borrar el número borra el tipo; un tipo sin número no se guarda', async () => {
      await perfil({ cedula: NIT, tipo_documento: 'NIT' }).expect(200);
      expect((await perfil({ cedula: '' })).body).toMatchObject({
        tipo_documento: null,
      });
      await malo(perfil({ tipo_documento: 'CC' }), 'DOCUMENTO_SIN_NUMERO');
      await malo(
        perfil({ cedula: '', tipo_documento: 'CC' }),
        'DOCUMENTO_SIN_NUMERO',
      );
      const { tipo_documento } =
        await prueba.prisma.arrendador.findUniqueOrThrow({
          where: { id: e.arrendadorId },
        });
      expect(tipo_documento).toBeNull();
    });

    it('el número y el tipo a la vez, en dos peticiones, nunca dejan una pareja que no sirve', async () => {
      for (let i = 0; i < 5; i += 1) {
        await perfil({ cedula: 'AB12345', tipo_documento: 'PASAPORTE' }).expect(
          200,
        );
        await Promise.all([
          perfil({ cedula: 'XY98765' }),
          perfil({ tipo_documento: 'CC' }),
          perfil({ cedula: '123456' }),
        ]);
        const { cedula, tipo_documento } =
          await prueba.prisma.arrendador.findUniqueOrThrow({
            where: { id: e.arrendadorId },
          });
        if (tipo_documento === 'CC') expect(cedula).toMatch(/^\d+$/);
        else expect(tipo_documento).toBe('PASAPORTE');
      }
    });
  });

  describe('corregir el contrato', () => {
    const corregir = (id: string, datos: Json) =>
      e.patch(`/contratos/${id}/inquilino`, datos);

    it('solo el tipo: el mismo número, otra persona, otro código y otra versión del contrato', async () => {
      const c = await conDocumento(e, '345678');
      const r = cuerpo<RespuestaCrearContrato>(
        await corregir(c.id, { tipo_documento: 'CE' }).expect(200),
      );
      expect(r.inquilino).toMatchObject({
        cedula: '345678',
        tipo_documento: 'CE',
      });
      expect(r.inquilino.id).not.toBe(c.inquilino.id);
      expect(codigoDe(r)).not.toBe(codigoDe(c));
      const [v1, v2] = await papeles(prueba, c.id);
      expect(v1.texto).toContain(pegado('cédula de ciudadanía No. 345678'));
      expect(v2.texto).toContain(pegado('cédula de extranjería n.º 345678'));
      const hecho = await prueba.prisma.hecho.findFirstOrThrow({
        where: { contrato_id: c.id, tipo: 'CONTRATO_CORREGIDO' },
      });
      expect(hecho.despues).toEqual({ campos: ['inquilino_tipo_documento'] });
    });

    it('solo el número: el tipo sigue, y el número tiene que ser de ese tipo', async () => {
      const c = await conDocumento(e, '345678', 'CE');
      await malo(corregir(c.id, { cedula: 'AB12345' }), 'DOCUMENTO_INVALIDO');
      expect(
        (await corregir(c.id, { cedula: '345.679' }).expect(200)).body,
      ).toMatchObject({
        inquilino: { cedula: '345679', tipo_documento: 'CE' },
      });
    });

    it('solo el tipo, y el número no sirve para ese tipo: no cambia nada', async () => {
      const c = await conDocumento(e, 'AB12345', 'PASAPORTE');
      for (const tipo_documento of ['CC', 'NIT']) {
        await malo(corregir(c.id, { tipo_documento }), 'DOCUMENTO_INVALIDO');
      }
      expect(await enBase(c.id)).toMatchObject({
        inquilino_cedula: 'AB12345',
        inquilino_tipo_documento: 'PASAPORTE',
        inquilino_id: c.inquilino.id,
      });
    });

    it('decir CC en uno que no lo decía, o repetir lo que ya tiene, no cambia nada', async () => {
      const c = await conDocumento(e, '345678');
      for (const datos of [
        { tipo_documento: 'CC' },
        { cedula: '345.678', tipo_documento: 'CC' },
        { cedula: '345678' },
      ]) {
        const r = cuerpo<RespuestaCrearContrato>(
          await corregir(c.id, datos).expect(200),
        );
        // Sin código en la respuesta: no se hizo otro.
        expect([r.inquilino.id, r.codigo_acceso]).toEqual([
          c.inquilino.id,
          undefined,
        ]);
      }
      expect(await papeles(prueba, c.id)).toHaveLength(1);
      const nit = await conDocumento(e, NIT, 'NIT');
      await corregir(nit.id, { cedula: NIT, tipo_documento: 'NIT' }).expect(
        200,
      );
      expect(await papeles(prueba, nit.id)).toHaveLength(1);
    });

    it('a quien se registró sin documento se le agrega con su tipo, también ya vinculado', async () => {
      const v = await e.existenteVinculado();
      await corregir(v.id, { tipo_documento: 'CE' }).expect(409);
      expect(
        (
          await corregir(v.id, {
            cedula: '345678',
            tipo_documento: 'CE',
          }).expect(200)
        ).body,
      ).toMatchObject({
        inquilino: { cedula: '345678', tipo_documento: 'CE' },
      });
      const libre = cuerpo<RespuestaCrearContrato>(
        await e.existente().expect(201),
      );
      expect(libre.inquilino).toMatchObject({
        cedula: null,
        tipo_documento: null,
      });
      await malo(
        corregir(libre.id, { tipo_documento: 'CE' }),
        'DOCUMENTO_SIN_NUMERO',
      );
    });

    it('si falla el PDF de la corrección, se hace después con el tipo guardado', async () => {
      const c = await conDocumento(e, '345678');
      await prueba.prisma.contrato.update({
        where: { id: c.id },
        data: { inquilino_tipo_documento: 'PPT', pdf_contrato_ruta: null },
      });
      await e
        .post(`/contratos/${c.id}/documentos/regenerar`)
        .expect((r) => expect(r.status).toBeLessThan(300));
      const [, v2] = await papeles(prueba, c.id);
      expect(v2.texto).toContain(
        pegado('permiso por protección temporal n.º 345678, quien'),
      );
    });
  });

  describe('lo que se lee', () => {
    it('donde sale la cédula sale el tipo, y cada quien ve el suyo en su perfil', async () => {
      const v = await e.vinculado({ inquilino_nuevo: persona('345678', 'CE') });
      await e.reportar(v).expect(201);
      const personaId = v.contrato.inquilino.id;
      const junto = { cedula: '345678', tipo_documento: 'CE' };
      expect(
        (await e.get(`/contratos/${v.id}`).expect(200)).body,
      ).toMatchObject({ inquilino: junto });
      expect((await e.get('/inquilinos').expect(200)).body).toMatchObject([
        junto,
      ]);
      expect(
        (await e.get(`/inquilinos/${personaId}`).expect(200)).body,
      ).toMatchObject(junto);
      expect((await e.get('/pagos').expect(200)).body).toMatchObject([
        { contrato: { inquilino: junto } },
      ]);
      expect(
        (await e.get('/inquilino/perfil', v.inquilino).expect(200)).body,
      ).toMatchObject(junto);
      // En la lista no sale la cédula: tampoco el tipo.
      const lista = await e.get('/contratos').expect(200);
      expect(JSON.stringify(lista.body)).not.toContain('tipo_documento');
    });

    it('quien vive ahí no cambia su tipo', async () => {
      const v = await e.vinculado();
      const r = await e
        .patch('/inquilino/perfil', { tipo_documento: 'CE' }, v.inquilino)
        .expect(400);
      expect(r.body).toMatchObject({ codigo: 'CAMPO_NO_EDITABLE' });
    });

    it('a quien ayuda no le sale el tipo por ninguna parte, ni en un error', async () => {
      const c = await conDocumento(e, '345678', 'CE');
      const paola = await Ayudante.crear(prueba.app, e);
      const respuestas = [
        await paola.get(`/contratos/${c.id}`).expect(200),
        await paola.get('/contratos').expect(200),
        await paola.patch(`/contratos/${c.id}/inquilino`, { nombre: 'Otro' }),
        await paola.patch(`/contratos/${c.id}/inquilino`, {
          cedula: 'AB12345',
        }),
      ];
      expect(respuestas.map((r) => r.status)).toEqual([200, 200, 200, 400]);
      for (const { body } of respuestas) {
        expect(JSON.stringify(body)).not.toMatch(/"CE"|extranjer|345678/);
      }
      // Y puede escribirlo.
      await paola
        .patch(`/contratos/${c.id}/inquilino`, {
          cedula: 'AB12345',
          tipo_documento: 'PASAPORTE',
        })
        .expect(200);
      expect(await enBase(c.id)).toMatchObject({
        inquilino_tipo_documento: 'PASAPORTE',
      });
    });

    it('la hoja para la empresa y el expediente escriben el documento completo', async () => {
      const v = await e.vinculado({ inquilino_nuevo: persona('345678', 'CE') });
      const hoja = `/contratos/${v.id}/hoja-empresa/pdf`;
      const expediente = `/contratos/${v.id}/expediente/pdf`;
      const suyo = 'édula de extranjería n.º 345678';
      for (const ruta of [hoja, expediente]) {
        const texto = await pdf(ruta);
        expect(texto).toContain(suyo);
        // Nadie ha dicho si es cédula o NIT: no se asegura.
        expect(texto).toMatch(/[Cc]édula o NIT n\.º 900123456/);
      }
      await perfil({ cedula: NIT, tipo_documento: 'NIT' }).expect(200);
      for (const ruta of [hoja, expediente]) {
        expect(await pdf(ruta)).toContain(`NIT n.º ${NIT}`);
      }
      // El documento de quien arrienda solo sale en el suyo.
      const delInquilino = await pdf(`/inquilino${expediente}`, v.inquilino);
      expect(delInquilino).toContain(suyo);
      expect(delInquilino).not.toContain('890903938');
    });
  });
});
