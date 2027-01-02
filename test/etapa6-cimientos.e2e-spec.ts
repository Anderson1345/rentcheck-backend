import type { Prisma } from '@prisma/client';
import { PREGUNTAS } from '../src/opinion/preguntas';
import { empezarAAyudar, abrirContexto } from '../src/ayudante/contexto';
import { elArrendador, registrarHecho } from '../src/hecho/registrar-hecho';
import { identidadPorCedula } from '../src/contrato/reglas-contrato';
import { AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { Escenario } from './helpers/escenario';
import { enDias } from './helpers/fechas.helper';
import { limpiarBd } from './helpers/limpiar-bd';

// BK4 J0: lo que las demás fases dan por hecho.
describe('Etapa 6: cimientos (e2e, BK4 J0)', () => {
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

  const acceso = (
    duenoId: string,
    ayudanteId: string | null,
    datos: Partial<Prisma.AccesoAyudanteUncheckedCreateInput> = {},
  ) =>
    prueba.prisma.accesoAyudante.create({
      data: {
        arrendador_id: duenoId,
        ayudante_id: ayudanteId,
        nombre: 'Paola',
        permisos: ['PAGOS'],
        codigo_hash: `${Math.random()}`,
        vence_en: new Date(),
        aceptado_en: ayudanteId ? new Date() : null,
        ...datos,
      },
    });

  describe('la identidad es tipo y número', () => {
    const crear = (tipo_documento: 'CC' | 'CE' | null, cedula = '900800700') =>
      prueba.prisma.inquilino.create({
        data: { nombre: 'Alguien', cedula, tipo_documento },
      });

    it('el mismo número con otro tipo es otra persona; sin tipo es CC', async () => {
      await crear(null);
      await crear('CE');
      await expect(crear('CC')).rejects.toThrow();
      await expect(crear(null)).rejects.toThrow();
      await expect(crear('CE')).rejects.toThrow();
    });

    it('dos personas sin número siguen sin ser la misma', async () => {
      const sinNumero = { nombre: 'Alguien', cedula: null };
      await prueba.prisma.inquilino.createMany({
        data: [sinNumero, sinNumero],
      });
      expect(await prueba.prisma.inquilino.count()).toBe(2);
    });

    it('un contrato con cédula no toma la identidad de una cédula de extranjería con ese número', async () => {
      const extranjeria = await crear('CE');
      const datos = { nombre: 'Otra', cedula: '900800700', telefono: '3001' };
      const [a, b] = await Promise.all(
        [1, 2].map(() =>
          prueba.prisma.$transaction((tx) => identidadPorCedula(tx, datos)),
        ),
      );
      expect(a).toBe(b);
      expect(a).not.toBe(extranjeria.id);
    });
  });

  it('un pago en línea siempre es de prueba, y nadie lo puede escribir', async () => {
    const { id, inquilino } = await e.vinculado();
    await expect(
      prueba.prisma.pago.create({
        data: {
          arrendador_id: e.arrendadorId,
          contrato_id: id,
          monto_centavos: 1,
          fecha_reportada: new Date(enDias(0)),
          periodo: new Date(enDias(0)),
          medio: 'EN_LINEA',
        },
      }),
    ).rejects.toThrow('pago_en_linea_es_de_prueba');
    for (const [ruta, token] of [
      ['/pagos', inquilino],
      [`/contratos/${id}/pagos`, e.token],
    ]) {
      const no = await e
        .subir(ruta, token)
        .field('contrato_id', id)
        .field('monto_centavos', '1000')
        .field('fecha_reportada', enDias(0))
        .field('periodo', enDias(0))
        .field('medio', 'EN_LINEA')
        .expect(400);
      expect(JSON.stringify(no.body)).toContain(
        'medio must be one of the following values: EFECTIVO, TRANSFERENCIA, CONSIGNACION, OTRO',
      );
    }
  });

  it('un lugar con gastos no se elimina; sin ellos, sí', async () => {
    const inmueble = (
      await e
        .post('/inmuebles', {
          direccion: 'Calle 1 # 2-3',
          ciudad: 'Bogotá',
          matricula_inmobiliaria: '50C-1',
          estrato: 3,
        })
        .expect(201)
    ).body as { id: string; unidades: { id: string }[] };
    const unidad = inmueble.unidades[0].id;
    const gasto = (unidad_id: string | null) =>
      prueba.prisma.gasto.create({
        data: {
          arrendador_id: e.arrendadorId,
          inmueble_id: inmueble.id,
          unidad_id,
          categoria: 'SEGURO',
          en_que: 'La póliza',
          valor_centavos: 5_000,
          dia: new Date(enDias(-1)),
        },
      });
    const codigo = async (ruta: string) =>
      ((await e.eliminar(ruta).expect(409)).body as { codigo: string }).codigo;
    const rutaUnidad = `/inmuebles/${inmueble.id}/unidades/${unidad}`;
    await gasto(unidad);
    expect(await codigo(rutaUnidad)).toBe('UNIDAD_CON_GASTOS');
    await prueba.prisma.gasto.updateMany({ data: { unidad_id: null } });
    await e.eliminar(rutaUnidad).expect(200);
    expect(await codigo(`/inmuebles/${inmueble.id}`)).toBe(
      'INMUEBLE_CON_GASTOS',
    );
    await prueba.prisma.gasto.deleteMany();
    await e.eliminar(`/inmuebles/${inmueble.id}`).expect(200);
  });

  it('un solo acceso vivo por pareja, y nadie se ayuda a sí mismo', async () => {
    const otra = await Escenario.crear(prueba.app, 'Paola Ríos');
    await expect(acceso(e.arrendadorId, e.arrendadorId)).rejects.toThrow(
      'acceso_no_es_uno_mismo',
    );
    const primero = await acceso(e.arrendadorId, otra.arrendadorId);
    await expect(acceso(e.arrendadorId, otra.arrendadorId)).rejects.toThrow();
    await acceso(otra.arrendadorId, e.arrendadorId);
    await expect(
      prueba.prisma.accesoAyudante.update({
        where: { id: primero.id },
        data: { quitado_en: new Date() },
      }),
    ).rejects.toThrow('acceso_quitado_con_quien');
    await prueba.prisma.accesoAyudante.update({
      where: { id: primero.id },
      data: { quitado_en: new Date(), quitado_por: 'DUENO' },
    });
    await acceso(e.arrendadorId, otra.arrendadorId);
  });

  describe('un hecho de alguien que ayuda', () => {
    /** Dentro de una petición en la que ayuda por ese acceso. */
    const ayudando = <T>(
      a: { id: string; ayudante_id: string | null },
      hacer: () => Promise<T>,
    ) =>
      new Promise<T>((resolver, fallar) => {
        abrirContexto(null as never, null as never, () => {
          empezarAAyudar({
            acceso_id: a.id,
            ayudante_id: a.ayudante_id!,
            dueno_id: e.arrendadorId,
            nombre: 'Paola',
            permisos: ['PAGOS'],
          });
          hacer().then(resolver, fallar);
        });
      });
    const anotar = (contratoId: string) =>
      prueba.prisma.$transaction((tx) =>
        registrarHecho(tx, {
          tipo: 'CODIGO_ACCESO_REGENERADO',
          contrato_id: contratoId,
          quien: elArrendador(e.arrendadorId),
          antes: null,
          despues: null,
        }),
      );
    const ultimo = () =>
      prueba.prisma.hecho.findFirstOrThrow({ orderBy: { secuencia: 'desc' } });

    it('dice por cuál acceso; el del dueño, no', async () => {
      const contrato = await e.contrato();
      const otra = await Escenario.crear(prueba.app, 'Paola Ríos');
      const suyo = await acceso(e.arrendadorId, otra.arrendadorId);
      await ayudando(suyo, () => anotar(contrato.id));
      expect(await ultimo()).toMatchObject({
        ayudante_id: suyo.id,
        actor_id: e.arrendadorId,
      });
      await anotar(contrato.id);
      expect((await ultimo()).ayudante_id).toBeNull();
    });

    it('si le quitaron el acceso a mitad de camino, la transacción completa se cae', async () => {
      const contrato = await e.contrato();
      const otra = await Escenario.crear(prueba.app, 'Paola Ríos');
      const quitado = await acceso(e.arrendadorId, otra.arrendadorId, {
        quitado_en: new Date(),
        quitado_por: 'DUENO',
      });
      const antes = await prueba.prisma.hecho.count();
      await expect(
        ayudando(quitado, () => anotar(contrato.id)),
      ).rejects.toThrow();
      expect(await prueba.prisma.hecho.count()).toBe(antes);
    });
  });

  it('cada quien opina de lo suyo, una vez', async () => {
    const { id } = await e.contrato();
    const opinar = (
      autor: 'INQUILINO' | 'ARRENDADOR',
      datos: Partial<Prisma.OpinionUncheckedCreateInput>,
    ) =>
      prueba.prisma.opinion.create({
        data: { contrato_id: id, autor, ...datos },
      });
    for (const pregunta of PREGUNTAS.ARRENDADOR) {
      await expect(opinar('INQUILINO', { [pregunta]: 'BIEN' })).rejects.toThrow(
        'opinion_de_lo_suyo',
      );
    }
    for (const pregunta of PREGUNTAS.INQUILINO) {
      await expect(
        opinar('ARRENDADOR', { [pregunta]: 'BIEN' }),
      ).rejects.toThrow('opinion_de_lo_suyo');
    }
    await opinar('INQUILINO', { agua: 'BIEN' });
    await opinar('ARRENDADOR', { convivencia: 'REGULAR' });
    await expect(opinar('INQUILINO', { agua: 'MAL' })).rejects.toThrow();
  });

  describe('pagos en línea', () => {
    const intento = async (
      contratoId: string,
      datos: Partial<Prisma.IntentoPagoEnLineaUncheckedCreateInput>,
    ) => {
      const { inquilino_id } = await prueba.prisma.contrato.findUniqueOrThrow({
        where: { id: contratoId },
      });
      return prueba.prisma.intentoPagoEnLinea.create({
        data: {
          contrato_id: contratoId,
          inquilino_id,
          concepto: 'CANON',
          valor_centavos: 100,
          referencia: `${Math.random()}`,
          proveedor: 'DE_MENTIRA',
          vence_en: new Date(),
          ...datos,
        },
      });
    };

    it('uno en curso por cada cosa que se paga, ni a la vez; resuelto, sí otro', async () => {
      const { id } = await e.contrato();
      const mes = { periodo: new Date('2030-01-01') };
      const dos = await Promise.allSettled([
        intento(id, mes),
        intento(id, mes),
      ]);
      expect(dos.filter((i) => i.status === 'fulfilled')).toHaveLength(1);
      await intento(id, { periodo: new Date('2030-02-01') });
      await intento(id, { concepto: 'SALDO_ANTERIOR' });
      await expect(
        intento(id, { concepto: 'SALDO_ANTERIOR' }),
      ).rejects.toThrow();
      await prueba.prisma.intentoPagoEnLinea.updateMany({
        data: { estado: 'RECHAZADO' },
      });
      await intento(id, mes);
    });

    it('dice completo qué paga', async () => {
      const { id } = await e.contrato();
      for (const datos of [
        {},
        { concepto: 'ARREGLO' as const },
        { concepto: 'CUOTA_ACUERDO' as const },
        { concepto: 'SALDO_ANTERIOR' as const, periodo: new Date() },
      ]) {
        await expect(intento(id, datos)).rejects.toThrow(
          'intento_dice_que_paga',
        );
      }
    });
  });
});
