import { randomUUID } from 'crypto';
import request from 'supertest';
import { NovedadesDeAnuncio } from '../src/anuncio/novedades-anuncio';
import {
  anuncioPublicado,
  LUGAR_PRIVADO,
  quienBusca,
  type UnidadConFicha,
  unidadConFicha,
} from './helpers/anuncio.helper';
import { type AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { crearContrato } from './helpers/crear-datos.helper';
import { Escenario, idDe } from './helpers/escenario';
import { enDias } from './helpers/fechas.helper';
import { limpiarBd } from './helpers/limpiar-bd';

interface Propio {
  id: string;
  codigo: string;
  situacion: string;
  se_ve: boolean;
  no_se_ve_por: string[];
  titulo: string;
  titulo_escrito: string | null;
  descripcion: string | null;
  foto: { url: string } | null;
  al_mes: { total_centavos: number };
  libre_desde: string | null;
  confirmado_en: string;
  vence_en: string | null;
  motivo_cierre: string | null;
  revision: unknown;
  preguntaron: number;
  esperan_respuesta: number;
}
interface DeUnidad {
  anuncio: Propio | null;
  faltan: string[];
  ocupada: boolean;
  libre_desde: string | null;
  aviso_matricula: string | null;
}
const cuerpo = <T>(r: { body: unknown }) => r.body as T;
const codigoDe = (r: { body: unknown }) => cuerpo<{ codigo: string }>(r).codigo;

const APELLIDO = 'Quintanilla';

describe('Publicar un anuncio (BK3 H2)', () => {
  let prueba: AppDePrueba;
  let e: Escenario;
  let lugar: UnidadConFicha;
  let hubo: jest.SpyInstance<Promise<void>, [string]>;

  beforeAll(async () => {
    prueba = await levantarApp();
    hubo = jest.spyOn(
      prueba.app.get(NovedadesDeAnuncio, { strict: false }),
      'hubo',
    );
  });
  afterAll(() => prueba.cerrar());
  beforeEach(async () => {
    await limpiarBd(prueba.prisma);
    e = await Escenario.crear(prueba.app, `Rosalba ${APELLIDO}`);
    lugar = await unidadConFicha(e);
    hubo.mockClear();
  });

  const ver = async (donde = lugar) =>
    cuerpo<DeUnidad>(await e.get(`${donde.ruta}/anuncio`).expect(200));
  const publicar = (textos: object = {}, donde = lugar) =>
    e.post(`${donde.ruta}/anuncio`, textos);
  const publicado = async (textos: object = {}, donde = lugar) =>
    cuerpo<Propio>(await publicar(textos, donde).expect(201));
  const previa = async (donde = lugar) =>
    cuerpo<Record<string, unknown>>(
      await e.get(`${donde.ruta}/anuncio/vista-previa`).expect(200),
    );
  const accion = (id: string, cual: string) =>
    e.post(`/anuncios/${id}/${cual}`);
  const ficha = (datos: object, donde = lugar) =>
    e.patch(`${donde.ruta}/ficha`, datos).expect(200);
  const sinCanon = (donde = lugar) =>
    prueba.prisma.unidad.update({
      where: { id: donde.unidadId },
      data: { canon_base_centavos: 0 },
    });
  /** Los contratos de prueba empezaron hace 30 días: la foto es de antes, cuando no vivía nadie. */
  const fotoDeAntes = (donde: UnidadConFicha) =>
    prueba.prisma.fotoUnidad.updateMany({
      where: { unidad_id: donde.unidadId },
      data: { tomada_en: new Date(enDias(-60)) },
    });
  let cedula = 70_000_000;
  const contrato = async (donde = lugar, datos: object = {}) => {
    cedula += 1;
    await fotoDeAntes(donde);
    return crearContrato(prueba.app, e.token, donde.unidadId, '', {
      inquilino_id: undefined,
      inquilino_nuevo: {
        nombre: 'Nepomuceno Tibaduiza',
        cedula: String(cedula),
        telefono: '3114567890',
      },
      ...datos,
    });
  };
  /** Con la unidad bloqueada mientras llegan todas: así compiten de verdad al soltarla. */
  const aLaVez = async <T>(unidadId: string, peticiones: () => Promise<T>) => {
    let todas!: Promise<T>;
    await prueba.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Unidad" WHERE id = ${unidadId}::uuid FOR UPDATE`;
      todas = peticiones();
      await new Promise((listo) => setTimeout(listo, 400));
    });
    return todas;
  };
  const hechos = async () =>
    (
      await prueba.prisma.hecho.findMany({
        where: {
          arrendador_id: e.arrendadorId,
          tipo: {
            in: [
              'ANUNCIO_PUBLICADO',
              'ANUNCIO_CAMBIADO',
              'ANUNCIO_PAUSADO',
              'ANUNCIO_ACTIVADO',
              'ANUNCIO_CONFIRMADO',
              'ANUNCIO_CERRADO',
            ],
          },
        },
        orderBy: { secuencia: 'asc' },
      })
    ).map(({ tipo, despues }) => [tipo, despues]);

  describe('qué hace falta', () => {
    it('con la ficha completa no falta nada, y se publica', async () => {
      expect(await ver()).toEqual({
        anuncio: null,
        faltan: [],
        ocupada: false,
        libre_desde: null,
        aviso_matricula: null,
        fotos_que_no_salen: [],
      });
      const anuncio = await publicado({
        titulo: '  Cerca   de la calle 80 ',
        descripcion: 'A dos cuadras de la carrera 15.\nTiene 54 m2.',
      });
      expect(anuncio).toMatchObject({
        situacion: 'VISIBLE',
        se_ve: true,
        no_se_ve_por: [],
        titulo: 'Cerca de la calle 80',
        titulo_escrito: 'Cerca de la calle 80',
        descripcion: 'A dos cuadras de la carrera 15.\nTiene 54 m2.',
        al_mes: { total_centavos: 153_000_000 },
        preguntaron: 0,
        esperan_respuesta: 0,
        revision: null,
        motivo_cierre: null,
      });
      expect(anuncio.codigo).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
      expect(anuncio.foto?.url).toEqual(expect.any(String));
      expect(
        Date.parse(anuncio.vence_en!) - Date.parse(anuncio.confirmado_en),
      ).toBe(15 * 86_400_000);
      expect((await ver()).anuncio).toEqual(anuncio);
      expect(hubo.mock.calls).toEqual([[anuncio.id]]);
      expect(await hechos()).toEqual([
        ['ANUNCIO_PUBLICADO', { anuncio: anuncio.id, unidad: lugar.unidadId }],
      ]);
    });

    it('lo que falta en la ficha, el arriendo en cero y las fotos', async () => {
      await ficha({ amoblado: null, servicios_estimado_centavos: null });
      await sinCanon();
      await e.eliminar(`${lugar.ruta}/fotos/${lugar.fotoId}`).expect(200);
      const faltan = [
        'canon_base_centavos',
        'amoblado',
        'servicios_estimado_centavos',
        'fotos',
      ];
      expect((await ver()).faltan).toEqual(faltan);
      const r = await publicar().expect(409);
      expect(r.body).toMatchObject({
        codigo: 'ANUNCIO_INCOMPLETO',
        detalles: { faltan, aviso_matricula: null },
      });
      expect(await prueba.prisma.anuncio.count()).toBe(0);
      expect(hubo).not.toHaveBeenCalled();
    });

    it('el ascensor se puede decir, pero nunca falta', async () => {
      const ascensor = async () =>
        cuerpo<{ datos: { ascensor: unknown } }>(
          await e.get(`${lugar.ruta}/ficha`).expect(200),
        ).datos.ascensor;
      expect(await ascensor()).toBeNull();
      expect((await ver()).faltan).toEqual([]);
      expect((await previa()).ascensor).toBeNull();
      await ficha({ ascensor: false });
      expect(await ascensor()).toBe(false);
      expect((await previa()).ascensor).toBe(false);
      const { id } = await contrato();
      const { ficha_al_crear } = await prueba.prisma.contrato.findUniqueOrThrow(
        { where: { id } },
      );
      expect(ficha_al_crear).toMatchObject({ ascensor: false });
    });

    it('la matrícula de arrendador: con cinco contratos de vivienda no, con el sexto sí', async () => {
      const ocupar = async () => {
        const otra = await unidadConFicha(e);
        await contrato(otra);
        return otra;
      };
      const otras: UnidadConFicha[] = [];
      for (let i = 0; i < 4; i += 1) otras.push(await ocupar());
      // Uno de parqueadero no es de vivienda.
      const garaje = await unidadConFicha(e, {
        unidad: { tipo: 'PARQUEADERO' },
      });
      await contrato(garaje, { tipo_plantilla: 'PARQUEADERO' });
      // Con esta serían cinco.
      expect((await ver()).faltan).toEqual([]);
      // Con esta serían seis: más de cinco.
      await ocupar();
      const { faltan, aviso_matricula } = await ver();
      expect(faltan).toEqual(['matricula_arrendador']);
      expect(aviso_matricula).toContain('alcaldía');
      expect(aviso_matricula).toContain('RentCheck no lo comprueba');
      const r = await publicar().expect(409);
      expect(r.body).toMatchObject({
        codigo: 'ANUNCIO_INCOMPLETO',
        detalles: { faltan: ['matricula_arrendador'], aviso_matricula },
      });
      // A un parqueadero no se le pide.
      await prueba.prisma.contrato.updateMany({
        where: { unidad_id: garaje.unidadId },
        data: { estado: 'VENCIDO' },
      });
      expect((await ver(garaje)).faltan).toEqual([]);

      const perfil = await e
        .patch('/arrendadores/perfil', { matricula_arrendador: ' 2027  0145 ' })
        .expect(200);
      expect(perfil.body).toMatchObject({ matricula_arrendador: '2027 0145' });
      await publicado();

      // Si ya tiene una de las seis, la suya no se cuenta dos veces: la que se va deja de sumar.
      await e
        .patch('/arrendadores/perfil', { matricula_arrendador: '' })
        .expect(200);
      const { id } = await prueba.prisma.contrato.findFirstOrThrow({
        where: { unidad_id: otras[0].unidadId },
      });
      await e.post(`/contratos/${id}/aviso-no-renovacion`).expect(201);
      expect((await ver(otras[0])).faltan).toEqual([]);
    });

    it('el perfil no acepta cualquier cosa como matrícula, y se puede borrar', async () => {
      for (const mala of ['x'.repeat(41), 'rosa@correo.com', 12]) {
        await e
          .patch('/arrendadores/perfil', { matricula_arrendador: mala })
          .expect(400);
      }
      await e
        .patch('/arrendadores/perfil', { matricula_arrendador: 'M-2027/01' })
        .expect(200);
      await e.patch('/arrendadores/perfil', { telefono: '300' }).expect(200);
      const perfil = async () =>
        cuerpo<{ matricula_arrendador: unknown }>(
          await e.get('/arrendadores/perfil').expect(200),
        ).matricula_arrendador;
      expect(await perfil()).toBe('M-2027/01');
      await e
        .patch('/arrendadores/perfil', { matricula_arrendador: null })
        .expect(200);
      expect(await perfil()).toBeNull();
    });
  });

  describe('cuándo se puede', () => {
    it('con un contrato en curso o programado, no', async () => {
      await contrato();
      expect(await ver()).toMatchObject({ ocupada: true, libre_desde: null });
      expect(codigoDe(await publicar().expect(409))).toBe('UNIDAD_OCUPADA');
      const otra = await unidadConFicha(e);
      await contrato(otra, {
        fecha_inicio: enDias(20),
        fecha_fin: enDias(385),
      });
      expect(codigoDe(await publicar({}, otra).expect(409))).toBe(
        'UNIDAD_OCUPADA',
      );
    });

    it('con aviso de no renovación vigente, sí: libre desde el día siguiente', async () => {
      const { id } = await contrato();
      await e.post(`/contratos/${id}/aviso-no-renovacion`).expect(201);
      const anuncio = await publicado();
      expect(anuncio).toMatchObject({
        se_ve: true,
        libre_desde: enDias(336),
      });
      expect((await previa()).libre_desde).toBe(enDias(336));
      // Se arrepiente: la unidad vuelve a estar ocupada y el anuncio no se ve, sin que nadie lo toque.
      await e.post(`/contratos/${id}/cancelar-aviso-no-renovacion`).expect(201);
      expect((await ver()).anuncio).toMatchObject({
        situacion: 'VISIBLE',
        se_ve: false,
        no_se_ve_por: ['UNIDAD_OCUPADA'],
        libre_desde: null,
      });
      expect(codigoDe(await accion(anuncio.id, 'sigue-libre'))).toBe(
        'UNIDAD_OCUPADA',
      );
    });

    it('con una terminación confirmada, desde el día siguiente a la fecha acordada', async () => {
      const { id } = await contrato();
      const terminar = (confirmada: Date | null) =>
        prueba.prisma.contrato.update({
          where: { id },
          data: {
            terminacionAnticipadaSolicitada: true,
            terminacion_fecha_efectiva: new Date(enDias(10)),
            terminacionAnticipadaConfirmadaEn: confirmada,
          },
        });
      await terminar(null);
      expect((await ver()).ocupada).toBe(true);
      await terminar(new Date());
      expect((await publicado()).libre_desde).toBe(enDias(11));
    });
  });

  describe('un solo anuncio', () => {
    it('dos publicaciones a la vez dejan uno', async () => {
      const respuestas = await aLaVez(lugar.unidadId, () =>
        Promise.all([
          publicar({ titulo: 'Uno' }),
          publicar({ titulo: 'Dos' }),
          publicar({ titulo: 'Tres' }),
        ]),
      );
      const estados = respuestas.map(({ status }) => status).sort();
      expect(estados).toEqual([201, 409, 409]);
      const creado = respuestas.find(({ status }) => status === 201)!;
      for (const r of respuestas.filter(({ status }) => status === 409)) {
        expect(r.body).toMatchObject({
          codigo: 'ANUNCIO_YA_PUBLICADO',
          detalles: { anuncio_id: idDe(creado) },
        });
      }
      expect(await prueba.prisma.anuncio.count()).toBe(1);
      expect(await hechos()).toHaveLength(1);
    });

    it('con la misma clave de idempotencia devuelve el mismo', async () => {
      const clave = randomUUID();
      const con = (textos: object, donde = lugar) =>
        publicar(textos, donde).set('Idempotency-Key', clave);
      const primero = await con({ titulo: 'Uno' }).expect(201);
      const otra = await con({ titulo: ' Uno ' }).expect(201);
      expect(otra.headers['idempotent-replayed']).toBe('true');
      expect(idDe(otra)).toBe(idDe(primero));
      await con({ titulo: 'Otro' }).expect(422);
      await con({ titulo: 'Uno' }, await unidadConFicha(e)).expect(422);
      expect(hubo).toHaveBeenCalledTimes(1);
    });

    it('publicar y crear un contrato a la vez: nunca queda a la vista una unidad ocupada', async () => {
      for (let i = 0; i < 4; i += 1) {
        const donde = await unidadConFicha(e);
        await fotoDeAntes(donde);
        const [r] = await aLaVez(donde.unidadId, () =>
          Promise.all([publicar({}, donde), contrato(donde)]),
        );
        if (r.status !== 201) {
          expect([r.status, codigoDe(r)]).toEqual([409, 'UNIDAD_OCUPADA']);
        }
        const { anuncio, ocupada } = await ver(donde);
        expect(ocupada).toBe(true);
        expect(anuncio?.se_ve ?? false).toBe(false);
      }
    });

    it('publicar mientras se cierra la cuenta: no queda un anuncio de una cuenta cerrada', async () => {
      let publicando!: Promise<{ status: number }>;
      // Lo que hace la baja: bloquea la cuenta y la cierra al final.
      await prueba.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Arrendador" WHERE id = ${e.arrendadorId}::uuid FOR UPDATE`;
        publicando = Promise.resolve(publicar());
        await new Promise((listo) => setTimeout(listo, 400));
        await tx.arrendador.update({
          where: { id: e.arrendadorId },
          data: { baja_en: new Date() },
        });
      });
      expect((await publicando).status).toBe(404);
      expect(await prueba.prisma.anuncio.count()).toBe(0);
    });
  });

  describe('R15: el anuncio no guarda copia', () => {
    it('cambiar el arriendo cambia el anuncio sin tocarlo', async () => {
      const { id } = await publicado();
      const antes = await prueba.prisma.anuncio.findUniqueOrThrow({
        where: { id },
      });
      const total = async () =>
        (await previa()).al_mes as { total_centavos: number };
      expect((await total()).total_centavos).toBe(153_000_000);
      await e
        .patch(lugar.ruta, { canon_base_centavos: 125_000_000 })
        .expect(200);
      expect((await total()).total_centavos).toBe(158_000_000);
      expect((await ver()).anuncio?.al_mes.total_centavos).toBe(158_000_000);
      expect(
        await prueba.prisma.anuncio.findUniqueOrThrow({ where: { id } }),
      ).toEqual(antes);
    });

    it('si la ficha queda incompleta no se ve, y dice por qué; al completarla vuelve sola', async () => {
      await publicado();
      await ficha({ amoblado: null });
      await e.eliminar(`${lugar.ruta}/fotos/${lugar.fotoId}`).expect(200);
      expect((await ver()).anuncio).toMatchObject({
        situacion: 'VISIBLE',
        se_ve: false,
        no_se_ve_por: ['FICHA_INCOMPLETA', 'SIN_FOTOS_PARA_MOSTRAR'],
        foto: null,
      });
      await ficha({ amoblado: true });
      expect((await ver()).anuncio?.no_se_ve_por).toEqual([
        'SIN_FOTOS_PARA_MOSTRAR',
      ]);
    });

    it('si después se arrienda, se cierra', async () => {
      const { id } = await publicado();
      await contrato();
      expect((await ver()).anuncio).toBeNull();
      expect(
        await prueba.prisma.anuncio.findUniqueOrThrow({ where: { id } }),
      ).toMatchObject({ estado: 'CERRADO', motivo_cierre: 'SE_ARRENDO' });
    });

    it('bajar el arriendo es una novedad; subirlo o cambiar el nombre, no', async () => {
      const { id } = await publicado();
      hubo.mockClear();
      const cambiar = (datos: object) => e.patch(lugar.ruta, datos).expect(200);
      await cambiar({ canon_base_centavos: 130_000_000 });
      await cambiar({ nombre: 'Otro nombre' });
      expect(hubo).not.toHaveBeenCalled();
      await cambiar({ canon_base_centavos: 129_000_000 });
      expect(hubo.mock.calls).toEqual([[id]]);
    });

    it('bajar el total es una novedad; subirlo, cambiar otra cosa o tenerlo pausado, no', async () => {
      const { id } = await publicado();
      const novedad = async () =>
        (
          await prueba.prisma.anuncio.findUniqueOrThrow({ where: { id } })
        ).novedad_en.getTime();
      const inicial = await novedad();
      hubo.mockClear();
      await ficha({ administracion_centavos: 19_000_000 });
      await ficha({ piso: 4 });
      await ficha({ administracion_centavos: null });
      await ficha({ administracion_centavos: 19_000_000 });
      expect(await novedad()).toBe(inicial);
      expect(hubo).not.toHaveBeenCalled();

      await ficha({ administracion: 'INCLUIDA' });
      expect(await novedad()).toBeGreaterThan(inicial);
      expect(hubo.mock.calls).toEqual([[id]]);

      await accion(id, 'pausar').expect(200);
      const pausado = await novedad();
      await ficha({ servicios_estimado_centavos: 1_000 });
      expect(await novedad()).toBe(pausado);
      expect(hubo).toHaveBeenCalledTimes(1);
    });
  });

  describe('vive o se esconde solo', () => {
    const envejecer = (id: string, dias: number) =>
      prueba.prisma.anuncio.update({
        where: { id },
        data: {
          confirmado_en: new Date(Date.now() - dias * 86_400_000),
          recordado_en: new Date(),
        },
      });

    it('a los 15 días deja de verse hasta que se confirme, y confirmar lo renueva', async () => {
      const { id } = await publicado();
      await envejecer(id, 14.9);
      expect((await ver()).anuncio?.se_ve).toBe(true);
      await envejecer(id, 15);
      expect((await ver()).anuncio).toMatchObject({
        situacion: 'POR_CONFIRMAR',
        se_ve: false,
        no_se_ve_por: [],
      });
      hubo.mockClear();
      const otra = cuerpo<Propio>(await accion(id, 'sigue-libre').expect(200));
      expect(otra).toMatchObject({ situacion: 'VISIBLE', se_ve: true });
      expect(Date.now() - Date.parse(otra.confirmado_en)).toBeLessThan(60_000);
      const { recordado_en } = await prueba.prisma.anuncio.findUniqueOrThrow({
        where: { id },
      });
      expect(recordado_en).toBeNull();
      // Decirlo otra vez el mismo día no escribe nada, y no es una novedad para quien busca.
      await accion(id, 'sigue-libre').expect(200);
      expect((await hechos()).map(([tipo]) => tipo)).toEqual([
        'ANUNCIO_PUBLICADO',
        'ANUNCIO_CONFIRMADO',
      ]);
      expect(hubo).not.toHaveBeenCalled();
    });

    it('pausar y activar: un doble toque no es un error, y activar lo renueva', async () => {
      const { id } = await publicado();
      await envejecer(id, 20);
      hubo.mockClear();
      const [a, b] = await Promise.all([
        accion(id, 'pausar'),
        accion(id, 'pausar'),
      ]);
      expect([a.status, b.status]).toEqual([200, 200]);
      expect(b.body).toMatchObject({ situacion: 'PAUSADO', vence_en: null });
      expect(codigoDe(await accion(id, 'sigue-libre').expect(409))).toBe(
        'ANUNCIO_PAUSADO',
      );
      const respuestas = await Promise.all([
        accion(id, 'activar'),
        accion(id, 'activar'),
      ]);
      for (const { status, body } of respuestas) {
        expect(status).toBe(200);
        expect(body).toMatchObject({ situacion: 'VISIBLE', se_ve: true });
      }
      expect(hubo.mock.calls).toEqual([[id]]);
      expect((await hechos()).map(([tipo]) => tipo)).toEqual([
        'ANUNCIO_PUBLICADO',
        'ANUNCIO_PAUSADO',
        'ANUNCIO_ACTIVADO',
      ]);
    });

    it('activar pide lo mismo que publicar', async () => {
      const { id } = await publicado();
      await accion(id, 'pausar').expect(200);
      await ficha({ piso: null });
      const r = await accion(id, 'activar').expect(409);
      expect(r.body).toMatchObject({
        codigo: 'ANUNCIO_INCOMPLETO',
        detalles: { faltan: ['piso'] },
      });
      await ficha({ piso: 2 });
      await contrato();
      // Arrendarla lo cierra (BK3 H7); UNIDAD_OCUPADA al activar está en anuncio-contrato.
      expect(codigoDe(await accion(id, 'activar').expect(409))).toBe(
        'ANUNCIO_CERRADO',
      );
    });

    it('quitar lo cierra, no se deshace y se puede publicar otro', async () => {
      const { id } = await publicado();
      const quitado = await accion(id, 'quitar').expect(200);
      expect(quitado.body).toMatchObject({
        situacion: 'CERRADO',
        se_ve: false,
        motivo_cierre: 'LO_QUITO',
      });
      await accion(id, 'quitar').expect(200);
      for (const r of [
        await accion(id, 'pausar'),
        await accion(id, 'activar'),
        await accion(id, 'sigue-libre'),
        await e.patch(`/anuncios/${id}`, { titulo: 'Otro' }),
      ]) {
        expect([r.status, codigoDe(r)]).toEqual([409, 'ANUNCIO_CERRADO']);
      }
      expect((await ver()).anuncio).toBeNull();
      const otro = await publicado();
      expect(otro.id).not.toBe(id);
      const lista = cuerpo<Propio[]>(await e.get('/anuncios').expect(200));
      expect(lista.map((a) => a.id)).toEqual([otro.id, id]);
    });

    it('en revisión: lo dice, no se ve y no cuenta nada de quien reportó', async () => {
      const { id } = await publicado();
      const persona = await quienBusca(e, { nombre: 'Eustaquio Mondragon' });
      await prueba.prisma.reporteAnuncio.create({
        data: {
          anuncio_id: id,
          inquilino_id: persona.id,
          motivo: 'NO_EXISTE',
          texto: 'No existe ese lugar',
        },
      });
      await prueba.prisma.anuncio.update({
        where: { id },
        data: { oculto_en: new Date() },
      });
      const estado = await ver();
      expect(estado.anuncio).toMatchObject({
        situacion: 'EN_REVISION',
        se_ve: false,
        revision: { explicacion: null, puede_explicar: true },
      });
      const texto = JSON.stringify([
        estado,
        (await e.get('/anuncios').expect(200)).body,
      ]);
      for (const dato of [
        persona.id,
        'Eustaquio',
        'NO_EXISTE',
        'No existe',
        'report',
      ]) {
        expect(texto).not.toContain(dato);
      }
      // Quitarlo y publicar otro no se salta la revisión.
      await accion(id, 'quitar').expect(200);
      expect(codigoDe(await publicar().expect(409))).toBe(
        'ANUNCIO_EN_REVISION',
      );
      await prueba.prisma.reporteAnuncio.updateMany({
        data: { estado: 'DESCARTADO' },
      });
      await publicado();
    });
  });

  describe('los textos', () => {
    it('con un celular, un correo, una web o una dirección: 400, al publicar y al cambiarlos', async () => {
      const r = await publicar({
        titulo: 'Llama al 300 123 4567',
        descripcion: 'Calle 80 # 12-34, o rosa arroba correo punto com',
      }).expect(400);
      expect(r.body).toMatchObject({
        codigo: 'TEXTO_CON_DATOS',
        detalles: {
          campos: [
            { campo: 'titulo', trae: ['CELULAR'] },
            { campo: 'descripcion', trae: ['CORREO', 'WEB', 'DIRECCION'] },
          ],
        },
      });
      expect(await prueba.prisma.anuncio.count()).toBe(0);
      const { id } = await publicado();
      const cambio = await e
        .patch(`/anuncios/${id}`, { descripcion: 'Escribe a www.ejemplo.com' })
        .expect(400);
      expect(codigoDe(cambio)).toBe('TEXTO_CON_DATOS');
    });

    it('se cambian y se borran; sin título se arma uno', async () => {
      const { id } = await publicado({ titulo: 'Con vista' });
      const cambiar = async (datos: object) =>
        cuerpo<Propio>(await e.patch(`/anuncios/${id}`, datos).expect(200));
      expect(await cambiar({ descripcion: 'Muy claro' })).toMatchObject({
        titulo: 'Con vista',
        descripcion: 'Muy claro',
      });
      expect(await cambiar({ titulo: '  ' })).toMatchObject({
        titulo: 'Apartamento de 2 habitaciones',
        titulo_escrito: null,
        descripcion: 'Muy claro',
      });
      await cambiar({ titulo: null });
      expect(codigoDe(await e.patch(`/anuncios/${id}`, {}).expect(400))).toBe(
        'SIN_CAMPOS',
      );
      await e.patch(`/anuncios/${id}`, { titulo: 'x'.repeat(61) }).expect(400);
      await e
        .patch(`/anuncios/${id}`, { descripcion: 'x '.repeat(301) })
        .expect(400);
      expect((await hechos()).slice(1)).toEqual([
        ['ANUNCIO_CAMBIADO', { anuncio: id, campos: ['descripcion'] }],
        ['ANUNCIO_CAMBIADO', { anuncio: id, campos: ['titulo'] }],
      ]);
    });
  });

  describe('R16: el cuerpo público no trae nada privado', () => {
    const LLAVES = [
      'codigo',
      'titulo',
      'descripcion',
      'tipo',
      'ciudad',
      'localidad',
      'barrio',
      'fotos',
      'url',
      'miniatura_url',
      'espacio',
      'metros_cuadrados',
      'numero_habitaciones',
      'numero_banos',
      'piso',
      'ascensor',
      'acepta_mascotas',
      'amoblado',
      'parqueadero',
      'administracion',
      'servicios_incluidos',
      'respaldo_pedido',
      'libre_desde',
      'al_mes',
      'total_centavos',
      'renglones',
      'concepto',
      'valor_centavos',
      'incluido',
      'origen',
      'sin_deposito',
      'arrienda',
      'con_historia',
      'publicado_en',
    ];
    /** Todas las llaves y todos los valores sueltos, a cualquier profundidad. */
    const recorrer = (
      valor: unknown,
      llaves = new Set<string>(),
      valores: string[] = [],
    ) => {
      if (valor !== null && typeof valor === 'object') {
        for (const [llave, dentro] of Object.entries(valor)) {
          if (!Array.isArray(valor)) llaves.add(llave);
          recorrer(dentro, llaves, valores);
        }
      } else {
        valores.push(String(valor));
      }
      return { llaves, valores };
    };

    it('ni en las llaves ni en los valores, publicado o sin publicar', async () => {
      // Un inquilino anterior, con cosas escritas por él.
      const v = await e.vinculado();
      await prueba.prisma.contrato.update({
        where: { id: v.id },
        data: { unidad_id: lugar.unidadId, estado: 'VENCIDO' },
      });
      await fotoDeAntes(lugar);
      await e
        .patch('/arrendadores/perfil', {
          matricula_arrendador: 'MAT-778899',
          llave_breb: 'rosalba-llave',
        })
        .expect(200);
      // El espacio de una foto lo escribe una persona y tampoco sale.
      await e
        .patch(`${lugar.ruta}/fotos/${lugar.fotoId}`, {
          espacio: 'Cuarto de Eufrasia 3001234567',
        })
        .expect(200);
      const cuenta = await prueba.prisma.arrendador.findUniqueOrThrow({
        where: { id: e.arrendadorId },
      });
      const prohibidos = [
        LUGAR_PRIVADO.direccion,
        'Transversal',
        '131-29',
        LUGAR_PRIVADO.matricula_inmobiliaria,
        String(LUGAR_PRIVADO.avaluo_catastral_centavos),
        'Gertrudis',
        'Eufrasia',
        'Fermin',
        'Zubizarreta',
        APELLIDO,
        cuenta.correo,
        cuenta.telefono,
        cuenta.cedula!,
        'MAT-778899',
        'rosalba-llave',
        cuenta.id,
        lugar.unidadId,
        lugar.inmuebleId,
      ];
      const revisar = async () => {
        const publico = await previa();
        const { llaves, valores } = recorrer(publico);
        expect([...llaves].filter((l) => !LLAVES.includes(l))).toEqual([]);
        for (const valor of valores) {
          // La dirección firmada lleva la ruta del archivo, con ids; lo demás no puede traer nada de esto.
          if (valor.startsWith('https://bucket.invalid/')) continue;
          expect(prohibidos.filter((p) => valor.includes(p))).toEqual([]);
        }
        return publico;
      };
      expect(await revisar()).toMatchObject({
        codigo: '',
        arrienda: 'Rosalba',
        publicado_en: null,
      });
      const { codigo } = await publicado();
      const publico = await revisar();
      expect(publico).toEqual({
        codigo,
        titulo: 'Apartamento de 2 habitaciones',
        descripcion: null,
        tipo: 'APARTAMENTO',
        ciudad: 'Bogotá',
        localidad: 'Suba',
        barrio: 'Niza',
        fotos: [
          {
            url: expect.any(String) as string,
            miniatura_url: expect.any(String) as string,
            // «Cuarto de Eufrasia 3001234567» no es de la lista.
            espacio: null,
          },
        ],
        metros_cuadrados: 54,
        numero_habitaciones: 2,
        numero_banos: 1,
        piso: 3,
        ascensor: null,
        acepta_mascotas: true,
        amoblado: false,
        parqueadero: 'NO_TIENE',
        administracion: 'APARTE',
        servicios_incluidos: false,
        respaldo_pedido: 'CODEUDOR',
        libre_desde: null,
        al_mes: {
          total_centavos: 153_000_000,
          renglones: expect.any(Array) as unknown[],
        },
        sin_deposito: true,
        arrienda: 'Rosalba',
        // Alguien vivió ahí; cuándo, no lo dice aquí.
        con_historia: true,
        publicado_en: expect.any(String) as string,
      });
    });

    it('un barrio con un celular o una dirección no sale', async () => {
      await e
        .patch(`/inmuebles/${lugar.inmuebleId}`, {
          barrio: 'Niza 300 123 4567',
          localidad: 'Suba, Calle 127 # 70-20',
        })
        .expect(200);
      expect(await previa()).toMatchObject({
        barrio: null,
        localidad: null,
        ciudad: 'Bogotá',
      });
    });
  });

  it('la lista cuenta quién preguntó y quién espera respuesta', async () => {
    const { id } = await anuncioPublicado(e, {}, lugar);
    const otro = await anuncioPublicado(e);
    const preguntar = async (
      autores: ('ARRENDADOR' | 'INQUILINO')[],
      cerrada = false,
    ) => {
      const persona = await quienBusca(e);
      const conversacion = await prueba.prisma.conversacion.create({
        data: {
          anuncio_id: id,
          inquilino_id: persona.id,
          ...(cerrada
            ? {
                estado: 'CERRADA',
                cerrada_en: new Date(),
                motivo_cierre: 'LA_CERRO_QUIEN_BUSCA',
              }
            : {}),
        },
      });
      for (const autor of autores) {
        await prueba.prisma.mensajeConversacion.create({
          data: { conversacion_id: conversacion.id, autor, texto: 'Hola' },
        });
      }
    };
    await preguntar(['INQUILINO']);
    await preguntar(['INQUILINO', 'ARRENDADOR', 'INQUILINO']);
    await preguntar(['INQUILINO', 'ARRENDADOR']);
    await preguntar(['INQUILINO'], true);
    const lista = cuerpo<Propio[]>(await e.get('/anuncios').expect(200));
    const conteo = (cual: string) => {
      const a = lista.find((x) => x.id === cual)!;
      return [a.preguntaron, a.esperan_respuesta];
    };
    expect(lista).toHaveLength(2);
    expect(conteo(id)).toEqual([4, 2]);
    expect(conteo(otro.id)).toEqual([0, 0]);
  });

  it('lo ajeno y lo inexistente dan el mismo 404; un inquilino no entra', async () => {
    const { id } = await publicado();
    const otra = await Escenario.crear(prueba.app, 'Otra Persona');
    const inventado = randomUUID();
    const rutas = (anuncio: string, unidad: string) =>
      [
        ['get', `/inmuebles/${lugar.inmuebleId}/unidades/${unidad}/anuncio`],
        [
          'get',
          `/inmuebles/${lugar.inmuebleId}/unidades/${unidad}/anuncio/vista-previa`,
        ],
        ['post', `/inmuebles/${lugar.inmuebleId}/unidades/${unidad}/anuncio`],
        ['patch', `/anuncios/${anuncio}`],
        ['post', `/anuncios/${anuncio}/pausar`],
        ['post', `/anuncios/${anuncio}/activar`],
        ['post', `/anuncios/${anuncio}/sigue-libre`],
        ['post', `/anuncios/${anuncio}/quitar`],
      ] as const;
    const pedir = (
      [metodo, ruta]: readonly ['get' | 'post' | 'patch', string],
      token: string,
    ) =>
      request(prueba.app.getHttpServer())
        [metodo](ruta)
        .set('Authorization', `Bearer ${token}`)
        .send(metodo === 'patch' ? { titulo: 'Mío' } : undefined);
    const mensajes = async (anuncio: string, unidad: string, token: string) => {
      const salida: string[] = [];
      for (const ruta of rutas(anuncio, unidad)) {
        const r = await pedir(ruta, token);
        expect([ruta, r.status]).toEqual([ruta, 404]);
        salida.push(cuerpo<{ message: string }>(r).message);
      }
      return salida;
    };
    expect(await mensajes(id, lugar.unidadId, otra.token)).toEqual(
      await mensajes(inventado, inventado, e.token),
    );
    expect((await otra.get('/anuncios').expect(200)).body).toEqual([]);
    const busca = await quienBusca(e);
    for (const ruta of rutas(id, lugar.unidadId)) {
      expect([401, 403]).toContain((await pedir(ruta, busca.token)).status);
    }
    expect((await ver()).anuncio?.situacion).toBe('VISIBLE');

    // Con el portal apagado no existe ninguna, ni para quien publica; la ficha sigue igual.
    const antes = process.env.PORTAL_ACTIVO;
    process.env.PORTAL_ACTIVO = 'no';
    try {
      await mensajes(id, lugar.unidadId, e.token);
      await e.get('/anuncios').expect(404);
      await request(prueba.app.getHttpServer()).get('/anuncios').expect(404);
      await e.get(`${lugar.ruta}/ficha`).expect(200);
      await ficha({ piso: 1 });
    } finally {
      if (antes === undefined) delete process.env.PORTAL_ACTIVO;
      else process.env.PORTAL_ACTIVO = antes;
    }
  });
});
