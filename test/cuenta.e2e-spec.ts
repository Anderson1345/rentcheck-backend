import { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import request from 'supertest';
import { App } from 'supertest/types';
import { PrismaService } from '../src/prisma/prisma.service';
import { ReciboService } from '../src/recibo/recibo.service';
import {
  AppDePrueba,
  BucketEnMemoria,
  levantarApp,
} from './helpers/app-de-prueba';
import { archivoDePrueba } from './helpers/archivos.helper';
import { CanalCorreoFalso } from './helpers/canal-correo-falso';
import { Escenario, idDe, Vinculado } from './helpers/escenario';
import { enDias } from './helpers/fechas.helper';
import { esperarSinCamposSensibles } from './helpers/sin-campos-sensibles';
import { textoDelPdf } from './helpers/texto-pdf.helper';

const CLAVE = 'ClaveSegura123';
/** Las que ponen los helpers de prueba. */
const CLAVE_ARRENDADOR = 'clave123';
const CLAVE_INQUILINO = 'clave1234';
let n = 0;
const correoNuevo = () => `libre-${(n += 1)}@correo.com`;

interface Sesion {
  access_token: string;
  inquilino: { id: string; telefono: string | null };
  requiere_aceptar_politica: boolean;
}
const cuerpoDe = <T>(respuesta: { body: unknown }) => respuesta.body as T;
const codigoDe = (respuesta: { body: unknown }) =>
  (respuesta.body as { codigo: string }).codigo;

describe('Cuenta libre, datos personales y baja (BK1 F5)', () => {
  let entorno: AppDePrueba;
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let bucket: BucketEnMemoria;
  let e: Escenario;
  let version: string;

  beforeAll(async () => {
    entorno = await levantarApp();
    ({ app, prisma, bucket } = entorno);
    version = cuerpoDe<{ version: string }>(
      await request(app.getHttpServer()).get('/legal/politica/version'),
    ).version;
  });
  afterAll(() => entorno.cerrar());
  beforeEach(async () => {
    await prisma.intentoCodigo.deleteMany();
    e = await Escenario.crear(app);
  });

  const publico = (ruta: string, cuerpo: object) =>
    request(app.getHttpServer()).post(ruta).send(cuerpo);
  const cuerpoRegistro = (datos: Record<string, unknown> = {}) => ({
    nombre: 'Leocadia Buitrago',
    correo: correoNuevo(),
    contrasena: CLAVE,
    acepta_politica: true,
    politica_version: version,
    ...datos,
  });
  const cuentaLibre = async (datos: Record<string, unknown> = {}) =>
    cuerpoDe<Sesion>(
      await publico('/auth/inquilino/registro', cuerpoRegistro(datos)).expect(
        201,
      ),
    );
  const vincular = (token: string, codigo: string | undefined) =>
    e.post('/inquilino/contratos/vincular', { codigo }, token);
  const baja = (token: string, datos: Record<string, unknown> = {}) =>
    e.post(
      '/cuenta/baja',
      { contrasena: CLAVE, entiendo: true, ...datos },
      token,
    );
  const correoDeArrendador = async () =>
    (
      await prisma.arrendador.findUniqueOrThrow({
        where: { id: e.arrendadorId },
      })
    ).correo;
  /** Deja el contrato vencido: quien arrienda ya puede cerrar su cuenta. */
  const terminar = (id: string) =>
    prisma.contrato.update({ where: { id }, data: { estado: 'VENCIDO' } });
  const pagoAprobado = async (v: Vinculado) => {
    const id = idDe(await e.reportar(v).expect(201));
    await e.patch(`/pagos/${id}/aprobar`).expect(200);
    return id;
  };

  describe('Cuenta libre', () => {
    it('se crea sin cédula, sin código y sin teléfono; entra al portal sin contratos y ya aceptó la política', async () => {
      const sesion = await cuentaLibre();
      expect(sesion.inquilino.telefono).toBeNull();
      expect(sesion.requiere_aceptar_politica).toBe(false);
      const contratos = await e
        .get('/inquilino/contratos', sesion.access_token)
        .expect(200);
      expect(contratos.body).toEqual([]);
      const perfil = await e
        .get('/inquilino/perfil', sesion.access_token)
        .expect(200);
      expect(perfil.body).toMatchObject({
        nombre: 'Leocadia Buitrago',
        cedula: null,
        telefono: null,
        requiere_aceptar_politica: false,
      });
      expect(
        await prisma.aceptacionPolitica.findMany({
          where: { inquilino_id: sesion.inquilino.id },
          select: { version: true, medio: true },
        }),
      ).toEqual([{ version, medio: 'REGISTRO' }]);
    });

    it.each([
      ['sin aceptar', { acepta_politica: false }, 400, 'VALIDACION'],
      ['sin decirlo', { acepta_politica: undefined }, 400, 'VALIDACION'],
      [
        'otra versión',
        { politica_version: '2020-01-01' },
        409,
        'POLITICA_DESACTUALIZADA',
      ],
      ['clave débil', { contrasena: 'corta' }, 400, 'VALIDACION'],
      ['nombre vacío', { nombre: '  ' }, 400, 'VALIDACION'],
    ])('no se crea %s', async (_caso, datos, estado, codigo) => {
      const cuerpo = cuerpoRegistro(datos);
      const respuesta = await publico('/auth/inquilino/registro', cuerpo);
      expect(respuesta.status).toBe(estado);
      expect(codigoDe(respuesta)).toBe(codigo);
      expect(
        await prisma.inquilino.count({ where: { correo: cuerpo.correo } }),
      ).toBe(0);
    });

    it('con un código ve su contrato: solo pasa ESE contrato, sin copiar la cédula, y la otra persona conserva los suyos', async () => {
      const cedula = '71234567';
      const persona = { nombre: 'Ana Ruda', cedula, telefono: '3001112233' };
      const uno = await e.contrato({ inquilino_nuevo: persona });
      const otro = await e.contrato({ inquilino_nuevo: persona });
      expect(uno.inquilino.id).toBe(otro.inquilino.id);

      const { access_token: token, inquilino } = await cuentaLibre();
      await vincular(token, uno.codigo_acceso?.codigo).expect(200);

      const suyos = await e.get('/inquilino/contratos', token).expect(200);
      expect(cuerpoDe<{ id: string }[]>(suyos).map(({ id }) => id)).toEqual([
        uno.id,
      ]);
      await e.get(`/inquilino/contratos/${otro.id}`, token).expect(404);
      expect(
        await prisma.contrato.findUniqueOrThrow({
          where: { id: otro.id },
          select: { inquilino_id: true, vinculado_en: true },
        }),
      ).toEqual({ inquilino_id: uno.inquilino.id, vinculado_en: null });
      expect(
        (
          await prisma.inquilino.findUniqueOrThrow({
            where: { id: inquilino.id },
          })
        ).cedula,
      ).toBeNull();
      // El mismo código no le sirve a nadie más.
      const intruso = await cuentaLibre();
      await vincular(intruso.access_token, uno.codigo_acceso?.codigo).expect(
        404,
      );
    });

    it('una cuenta con otra cédula sigue recibiendo el rechazo de hoy, y no se le quita el contrato a quien ya tiene cuenta', async () => {
      const conCedula = await e.vinculado();
      const deOtraPersona = await e.contrato();
      await vincular(
        conCedula.inquilino,
        deOtraPersona.codigo_acceso?.codigo,
      ).expect(404);

      const { access_token: libre } = await cuentaLibre();
      const segundo = await e.contrato({
        inquilino_nuevo: {
          nombre: 'Fermin Zubizarreta',
          cedula: (
            await prisma.contrato.findUniqueOrThrow({
              where: { id: conCedula.id },
            })
          ).inquilino_cedula,
          telefono: '3114567890',
        },
      });
      await vincular(libre, segundo.codigo_acceso?.codigo).expect(404);
    });
  });

  describe('Política', () => {
    it('la página es pública y dice que es un borrador; no lleva datos de nadie', async () => {
      const pagina = await request(app.getHttpServer())
        .get('/legal/politica')
        .expect(200)
        .expect('Content-Type', /text\/html/);
      expect(pagina.text).toContain(version);
      expect(pagina.text).toContain('Borrador para revisión');
    });

    it('entrar y el perfil avisan que falta aceptarla, sin bloquear; aceptarla dos veces deja una sola fila', async () => {
      const correo = await correoDeArrendador();
      const entrar = () =>
        publico('/auth/arrendador/login', {
          correo,
          contrasena: CLAVE_ARRENDADOR,
        });
      expect((await entrar()).body).toMatchObject({
        requiere_aceptar_politica: true,
      });
      expect((await e.get('/arrendadores/perfil')).body).toMatchObject({
        requiere_aceptar_politica: true,
      });
      await e.get('/inmuebles').expect(200);

      const vieja = await e.post('/cuenta/politica/aceptar', { version: 'x' });
      expect([vieja.status, codigoDe(vieja)]).toEqual([
        409,
        'POLITICA_DESACTUALIZADA',
      ]);
      await e.post('/cuenta/politica/aceptar', { version }).expect(200);
      await e.post('/cuenta/politica/aceptar', { version }).expect(200);
      expect(
        await prisma.aceptacionPolitica.count({
          where: { arrendador_id: e.arrendadorId },
        }),
      ).toBe(1);
      expect((await entrar()).body).toMatchObject({
        requiere_aceptar_politica: false,
      });
    });

    it('la base no deja cambiar ni borrar una aceptación', async () => {
      await e.post('/cuenta/politica/aceptar', { version }).expect(200);
      const donde = { where: { arrendador_id: e.arrendadorId } };
      await expect(
        prisma.aceptacionPolitica.updateMany({
          ...donde,
          data: { version: 'x' },
        }),
      ).rejects.toThrow();
      await expect(
        prisma.aceptacionPolitica.deleteMany(donde),
      ).rejects.toThrow();
    });
  });

  describe('Mis datos', () => {
    it('cada quien ve lo suyo, sin rutas, sin lo que solo es de la otra parte', async () => {
      const v = await e.vinculado({
        datos_fiador_o_poliza: 'Fiador Eustaquio Peña',
      });
      await pagoAprobado(v);
      const ajeno = await Escenario.crear(app, 'Persona Ajena');
      await ajeno.contrato();

      const deInquilino = await e
        .get('/cuenta/mis-datos', v.inquilino)
        .expect(200);
      esperarSinCamposSensibles(deInquilino.body);
      expect(deInquilino.body).toMatchObject({
        rol: 'INQUILINO',
        inmuebles: [],
        contratos: [
          {
            inquilino: { nombre: 'Fermin Zubizarreta' },
            datos_para_pagar: null,
            fiador_o_poliza: null,
            pagos: [{ estado: 'APROBADO', recibo: 'R-000001' }],
          },
        ],
      });
      const texto = JSON.stringify(deInquilino.body);
      expect(texto).not.toContain('Eustaquio');
      expect(texto).not.toContain(await correoDeArrendador());

      const deArrendador = await e.get('/cuenta/mis-datos').expect(200);
      esperarSinCamposSensibles(deArrendador.body);
      expect(deArrendador.body).toMatchObject({
        rol: 'ARRENDADOR',
        contratos: [{ fiador_o_poliza: 'Fiador Eustaquio Peña' }],
      });
      expect(
        cuerpoDe<{ contratos: unknown[]; inmuebles: unknown[] }>(deArrendador)
          .contratos,
      ).toHaveLength(1);
      expect(JSON.stringify(deArrendador.body)).not.toContain('Persona Ajena');
    });

    it('un contrato que todavía no unió a su cuenta no aparece', async () => {
      const v = await e.vinculado();
      const cedula = (
        await prisma.contrato.findUniqueOrThrow({ where: { id: v.id } })
      ).inquilino_cedula;
      await e.contrato({
        inquilino_nuevo: { nombre: 'Fermin Z', cedula, telefono: '3114567890' },
      });
      const datos = cuerpoDe<{ contratos: unknown[] }>(
        await e.get('/cuenta/mis-datos', v.inquilino),
      );
      expect(datos.contratos).toHaveLength(1);
    });
  });

  describe('Sesiones', () => {
    it('cerrar sesiones deja sin servir los tokens de antes; el nuevo y los de otras personas sirven', async () => {
      const v = await e.vinculado();
      // El token se emitió hace rato: `iat` va en segundos.
      await new Promise((listo) => setTimeout(listo, 1100));
      const nuevo = cuerpoDe<{ access_token: string }>(
        await e.post('/cuenta/cerrar-sesiones').expect(200),
      ).access_token;
      await e.get('/inmuebles').expect(401);
      await e.get('/inmuebles', nuevo).expect(200);
      await e.get('/inquilino/contratos', v.inquilino).expect(200);
    });

    it('una cuenta que nunca cerró sesiones sigue como hoy, y un token de una cuenta que no existe da 401', async () => {
      await e.get('/inmuebles').expect(200);
      const { inquilino, access_token } = await cuentaLibre();
      await e.get('/inquilino/contratos', access_token).expect(200);
      await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT set_config('rentcheck.permitir_limpiar_hechos', 'si', true)`;
        await tx.aceptacionPolitica.deleteMany({
          where: { inquilino_id: inquilino.id },
        });
        await tx.inquilino.delete({ where: { id: inquilino.id } });
      });
      await e.get('/inquilino/contratos', access_token).expect(401);
    });
  });

  describe('Baja de quien vive en arriendo', () => {
    it('con contrato activo se puede: borra sus datos, avisa, no cambia vinculado_en y conserva contrato, pagos y recibo', async () => {
      const v = await e.vinculado();
      const pagoId = await pagoAprobado(v);
      await e
        .subir('/inquilino/perfil/foto-cedula', v.inquilino)
        .attach('foto', archivoDePrueba('png', 'cedula'), {
          filename: 'c.png',
          contentType: 'image/png',
        })
        .expect((r) => expect([200, 201]).toContain(r.status));
      const antes = await prisma.contrato.findUniqueOrThrow({
        where: { id: v.id },
      });
      const persona = await prisma.inquilino.findUniqueOrThrow({
        where: { id: antes.inquilino_id },
      });
      expect(bucket.archivos.has(persona.foto_cedula_url ?? '')).toBe(true);

      await baja(v.inquilino, { contrasena: CLAVE_INQUILINO }).expect(200, {
        cuenta_cerrada: true,
      });

      expect(
        await prisma.contrato.findUniqueOrThrow({ where: { id: v.id } }),
      ).toEqual(antes);
      expect(
        await prisma.inquilino.findUniqueOrThrow({ where: { id: persona.id } }),
      ).toMatchObject({
        nombre: 'Cuenta cerrada',
        correo: null,
        telefono: null,
        cedula: null,
        contrasena_hash: null,
        foto_cedula_url: null,
      });
      expect(bucket.archivos.has(persona.foto_cedula_url ?? '')).toBe(false);
      expect(
        await prisma.alerta.count({
          where: {
            arrendador_id: e.arrendadorId,
            tipo: 'INQUILINO_CERRO_CUENTA',
            contrato_id: v.id,
          },
        }),
      ).toBe(1);
      expect(
        await prisma.hecho.findMany({
          where: { contrato_id: v.id, tipo: 'CUENTA_CERRADA' },
          select: { actor: true, antes: true, despues: true },
        }),
      ).toEqual([{ actor: 'INQUILINO', antes: null, despues: null }]);

      // El otro lado sigue viendo el contrato con el nombre firmado y el recibo.
      expect(
        (await e.get(`/contratos/${v.id}`).expect(200)).body,
      ).toMatchObject({
        inquilino: { nombre: 'Fermin Zubizarreta' },
      });
      await e.get(`/pagos/${pagoId}/recibo`).expect(200);
      await e
        .patch(`/contratos/${v.id}`, { canon_centavos: 1 })
        .expect((r) => expect(codigoDe(r)).toBe('CONTRATO_YA_VINCULADO'));

      // No puede entrar, y la respuesta es la de cualquier correo que no existe.
      const entrar = (correo: string) =>
        publico('/auth/inquilino/login', {
          correo,
          contrasena: CLAVE_INQUILINO,
        });
      const cerrada = await entrar(persona.correo ?? '');
      const inventada = await entrar('nadie@correo.com');
      expect(cerrada.status).toBe(401);
      expect(cerrada.body).toEqual(inventada.body);
      // El correo queda libre.
      await cuentaLibre({ correo: persona.correo });
    });

    it('con la contraseña equivocada no pasa nada, y cinco seguidas la bloquean', async () => {
      const { access_token: token } = await cuentaLibre();
      for (let i = 0; i < 5; i += 1) {
        const r = await baja(token, { contrasena: 'OtraClave999' });
        expect([r.status, codigoDe(r)]).toEqual([403, 'CONTRASENA_INCORRECTA']);
      }
      const bloqueada = await baja(token);
      expect([bloqueada.status, codigoDe(bloqueada)]).toEqual([
        429,
        'DEMASIADOS_INTENTOS',
      ]);
      await e.get('/inquilino/contratos', token).expect(200);
    });

    it('sin «entiendo» no se cierra', async () => {
      const { access_token: token } = await cuentaLibre();
      await baja(token, { entiendo: false }).expect(400);
      await baja(token, { entiendo: undefined }).expect(400);
      await e.get('/inquilino/contratos', token).expect(200);
    });

    it('quien use un código pendiente de una cuenta cerrada recibe solo ese contrato, en una cuenta nueva', async () => {
      const v = await e.vinculado();
      const vieja = await prisma.contrato.findUniqueOrThrow({
        where: { id: v.id },
      });
      const pendiente = await e.contrato({
        inquilino_nuevo: {
          nombre: 'Fermin Zubizarreta',
          cedula: vieja.inquilino_cedula,
          telefono: '3114567890',
        },
      });
      await baja(v.inquilino, { contrasena: CLAVE_INQUILINO }).expect(200);

      const sesion = cuerpoDe<Sesion>(
        await publico('/auth/inquilino/completar-registro', {
          codigo: pendiente.codigo_acceso?.codigo,
          correo: correoNuevo(),
          contrasena: CLAVE,
        }).expect(200),
      );
      expect(sesion.inquilino.id).not.toBe(vieja.inquilino_id);
      const suyos = await e.get('/inquilino/contratos', sesion.access_token);
      expect(cuerpoDe<{ id: string }[]>(suyos).map(({ id }) => id)).toEqual([
        pendiente.id,
      ]);
      await e
        .get(`/inquilino/contratos/${v.id}`, sesion.access_token)
        .expect(404);
    });
  });

  describe('Baja de quien arrienda', () => {
    it('con contratos activos o programados responde 409 con la lista y no cambia nada', async () => {
      const activo = await e.contrato();
      const programado = await e.contrato({
        fecha_inicio: enDias(20),
        fecha_fin: enDias(380),
      });
      const r = await baja(e.token, { contrasena: CLAVE_ARRENDADOR });
      expect([r.status, codigoDe(r)]).toEqual([
        409,
        'TIENE_CONTRATOS_VIGENTES',
      ]);
      expect(
        (r.body as { detalles: { contratos: object[] } }).detalles.contratos,
      ).toMatchObject([
        { id: activo.id, estado: 'ACTIVO' },
        { id: programado.id, estado: 'PROGRAMADO' },
      ]);
      await e.get('/inmuebles').expect(200);
    });

    it('emite antes los recibos y documentos que faltan, con su nombre; el inquilino los sigue abriendo', async () => {
      const v = await e.vinculado();
      const emitir = jest
        .spyOn(ReciboService.prototype, 'generarSinPropagarErrores')
        .mockResolvedValue();
      const pagoId = await pagoAprobado(v);
      emitir.mockRestore();
      expect(
        await prisma.documentoEmitido.count({ where: { pago_id: pagoId } }),
      ).toBe(0);
      await terminar(v.id);

      await baja(e.token, { contrasena: CLAVE_ARRENDADOR }).expect(200);

      const recibo = await prisma.documentoEmitido.findUniqueOrThrow({
        where: { pago_id: pagoId },
      });
      const texto = textoDelPdf(await bucket.descargarArchivo(recibo.ruta));
      expect(texto).toContain('Rosalba Quintanilla');
      await e
        .get(`/inquilino/contratos/${v.id}/pagos/${pagoId}/recibo`, v.inquilino)
        .expect(200);
      const detalle = await e
        .get(`/inquilino/contratos/${v.id}`, v.inquilino)
        .expect(200);
      expect(JSON.stringify(detalle.body)).not.toContain('Rosalba');
      expect(
        cuerpoDe<{ documentos: { url_firmada: string | null }[] }>(detalle)
          .documentos.length,
      ).toBeGreaterThan(0);
      expect(
        await prisma.hecho.findMany({
          where: { arrendador_id: e.arrendadorId, tipo: 'CUENTA_CERRADA' },
          select: { actor: true, contrato_id: true },
        }),
      ).toEqual([{ actor: 'ARRENDADOR', contrato_id: null }]);
    });

    it('si un documento falla, la baja no sigue y la cuenta queda igual', async () => {
      const v = await e.vinculado();
      const emitir = jest
        .spyOn(ReciboService.prototype, 'generarSinPropagarErrores')
        .mockResolvedValue();
      await pagoAprobado(v);
      emitir.mockRestore();
      await terminar(v.id);
      const antes = await prisma.arrendador.findUniqueOrThrow({
        where: { id: e.arrendadorId },
      });
      const subir = jest
        .spyOn(bucket, 'subirArchivo')
        .mockRejectedValue(new Error('storage caído'));

      const r = await baja(e.token, { contrasena: CLAVE_ARRENDADOR });
      subir.mockRestore();
      expect([r.status, codigoDe(r)]).toEqual([503, 'DOCUMENTOS_SIN_GENERAR']);
      expect(
        await prisma.arrendador.findUniqueOrThrow({
          where: { id: e.arrendadorId },
        }),
      ).toEqual(antes);
      await e.get('/inmuebles').expect(200);
    });

    it('después de la baja, su token y el de la otra persona dan 401 en todas las rutas con sesión, y el correo queda libre', async () => {
      const v = await e.vinculado();
      const correo = await correoDeArrendador();
      await e.get('/arrendadores/perfil').expect(200);
      await baja(v.inquilino, { contrasena: CLAVE_INQUILINO }).expect(200);
      await terminar(v.id);
      await baja(e.token, { contrasena: CLAVE_ARRENDADOR }).expect(200);

      const { paths } = SwaggerModule.createDocument(
        app,
        new DocumentBuilder().addBearerAuth().build(),
      );
      const conSesion = Object.entries(paths).flatMap(([ruta, metodos]) =>
        Object.entries(metodos as Record<string, { security?: unknown[] }>)
          .filter(([, operacion]) => (operacion.security ?? []).length > 0)
          .map(([metodo]) => ({
            metodo: metodo as 'get' | 'post' | 'patch' | 'put' | 'delete',
            ruta: ruta.replace(/\{\w+\}/g, v.id),
          })),
      );
      expect(conSesion.length).toBeGreaterThan(90);
      const abiertas: string[] = [];
      for (const { metodo, ruta } of conSesion) {
        for (const token of [e.token, v.inquilino]) {
          const { status } = await request(app.getHttpServer())
            [metodo](ruta)
            .set('Authorization', `Bearer ${token}`);
          if (status !== 401) abiertas.push(`${metodo} ${ruta}: ${status}`);
        }
      }
      expect(abiertas).toEqual([]);

      await publico('/auth/arrendador/login', {
        correo,
        contrasena: CLAVE_ARRENDADOR,
      }).expect(401);
      await publico('/auth/arrendador/registro', {
        nombre: 'Otra Persona',
        correo,
        telefono: '3000000000',
        contrasena: CLAVE,
      }).expect(201);
    });
  });
});

describe('Cuenta libre con proveedor de correo (BK1 F5)', () => {
  const correo = new CanalCorreoFalso();
  let entorno: AppDePrueba;
  let app: INestApplication<App>;
  let version: string;

  beforeAll(async () => {
    entorno = await levantarApp({ correo });
    app = entorno.app;
    version = cuerpoDe<{ version: string }>(
      await request(app.getHttpServer()).get('/legal/politica/version'),
    ).version;
  });
  afterAll(() => entorno.cerrar());

  const publico = (ruta: string, cuerpo: object) =>
    request(app.getHttpServer()).post(ruta).send(cuerpo);
  const registrar = (direccion: string) =>
    publico('/auth/inquilino/registro', {
      nombre: 'Leocadia Buitrago',
      correo: direccion,
      contrasena: CLAVE,
      acepta_politica: true,
      politica_version: version,
    });

  it('un correo nuevo y uno con cuenta (de cualquier rol) reciben la misma respuesta; a quien ya tiene cuenta se le avisa sin código', async () => {
    await publico('/auth/arrendador/registro', {
      nombre: 'Rosalba Quintanilla',
      correo: 'duena@correo.com',
      telefono: '3000000000',
      contrasena: CLAVE,
    });
    const nuevo = await registrar('nuevo@correo.com');
    const repetido = await registrar('nuevo@correo.com');
    const deOtroRol = await registrar('duena@correo.com');
    for (const [r, direccion] of [
      [nuevo, 'nuevo@correo.com'],
      [repetido, 'nuevo@correo.com'],
      [deOtroRol, 'duena@correo.com'],
    ] as const) {
      expect(r.status).toBe(201);
      expect(r.body).toEqual({
        requiere_verificacion: true,
        correo: direccion,
      });
    }
    const avisos = correo.para('duena@correo.com');
    expect(avisos.at(-1)?.asunto).toBe('Ya tienes una cuenta en RentCheck');
    expect(avisos.at(-1)?.texto).not.toMatch(/\d{6}/);
    expect(await entorno.prisma.inquilino.count()).toBe(1);

    // Repetir no llena de correos a nadie.
    const enviados = correo.mensajes.length;
    await registrar('duena@correo.com');
    expect(correo.mensajes).toHaveLength(enviados);
  });

  it('no entra hasta verificar el correo; al recuperar la contraseña, los tokens de antes dejan de servir', async () => {
    const direccion = 'verifica@correo.com';
    await registrar(direccion);
    const entrar = (contrasena = CLAVE) =>
      publico('/auth/inquilino/login', { correo: direccion, contrasena });
    expect(codigoDe(await entrar())).toBe('CORREO_NO_VERIFICADO');
    await publico('/auth/verificar-correo', {
      correo: direccion,
      codigo: correo.ultimoCodigo(direccion),
    }).expect((r) => expect(r.status).toBeLessThan(300));
    const viejo = cuerpoDe<Sesion>(await entrar()).access_token;
    await request(app.getHttpServer())
      .post('/avisos/dispositivos')
      .set('Authorization', `Bearer ${viejo}`)
      .send({ codigo: 'ExponentPushToken[abcdefghij0123456789]' })
      .expect(200);

    await new Promise((listo) => setTimeout(listo, 1100));
    await publico('/auth/recuperar-contrasena', { correo: direccion });
    await publico('/auth/restablecer-contrasena', {
      correo: direccion,
      codigo: correo.ultimoCodigo(direccion),
      nueva_contrasena: 'ClaveNueva456',
    }).expect((r) => expect(r.status).toBeLessThan(300));
    const perfil = (token: string) =>
      request(app.getHttpServer())
        .get('/inquilino/perfil')
        .set('Authorization', `Bearer ${token}`);
    await perfil(viejo).expect(401);
    // Tampoco sigue recibiendo avisos el celular de quien tenía la contraseña de antes (BK1 F7).
    expect(await entorno.prisma.dispositivoPush.count()).toBe(0);
    const reciente = cuerpoDe<Sesion>(await entrar('ClaveNueva456'));
    await perfil(reciente.access_token).expect(200);

    // Cerrada la cuenta, pedir recuperarla responde lo mismo y no envía nada.
    await request(app.getHttpServer())
      .post('/cuenta/baja')
      .set('Authorization', `Bearer ${reciente.access_token}`)
      .send({ contrasena: 'ClaveNueva456', entiendo: true })
      .expect(200);
    const enviados = correo.mensajes.length;
    const cerrada = await publico('/auth/recuperar-contrasena', {
      correo: direccion,
    });
    const inventada = await publico('/auth/recuperar-contrasena', {
      correo: 'nadie@correo.com',
    });
    expect(cerrada.status).toBe(inventada.status);
    expect(cerrada.body).toEqual(inventada.body);
    expect(correo.mensajes).toHaveLength(enviados);
  });
});
