import type { Prisma } from '@prisma/client';
import {
  LimpiezaTecnicaService,
  LOTE_DE_CONVERSACIONES,
} from '../src/alerta/limpieza-tecnica.service';
import {
  sumarDiasUTC,
  sumarMesesUTC,
} from '../src/common/fechas-contrato.util';
import { inicioDelDiaBogota } from '../src/common/hoy-bogota.util';
import {
  type AnuncioDePrueba,
  anuncioPublicado,
  type QuienBusca,
  quienBusca,
} from './helpers/anuncio.helper';
import { type AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { archivoDePrueba } from './helpers/archivos.helper';
import { Escenario } from './helpers/escenario';
import { hoyDePrueba } from './helpers/fechas.helper';
import { limpiarBd } from './helpers/limpiar-bd';

const HORA_MS = 3_600_000;

describe('La limpieza diaria del portal (BK3 H8)', () => {
  let prueba: AppDePrueba;
  let e: Escenario;
  let anuncio: AnuncioDePrueba;
  let persona: QuienBusca;
  let limpieza: LimpiezaTecnicaService;

  beforeAll(async () => {
    prueba = await levantarApp();
    limpieza = prueba.app.get(LimpiezaTecnicaService, { strict: false });
  });
  afterAll(() => prueba.cerrar());
  beforeEach(async () => {
    await limpiarBd(prueba.prisma);
    e = await Escenario.crear(prueba.app);
    anuncio = await anuncioPublicado(e);
    persona = await quienBusca(e);
  });

  const hoy = hoyDePrueba();
  /** El primer instante que todavía NO se borra: 12 meses, o los días que sean, contados por día de Bogotá. */
  const haceUnAnio = inicioDelDiaBogota(sumarMesesUTC(hoy, -12));
  const haceDias = (dias: number) =>
    inicioDelDiaBogota(sumarDiasUTC(hoy, -dias));
  const antes = (instante: Date) => new Date(instante.getTime() - 1);

  const cerradaEn = (
    cerrada_en: Date | null,
    datos: Partial<Prisma.ConversacionUncheckedCreateInput> = {},
  ) =>
    prueba.prisma.conversacion.create({
      data: {
        anuncio_id: anuncio.id,
        inquilino_id: persona.id,
        estado: cerrada_en ? 'CERRADA' : 'ABIERTA',
        motivo_cierre: cerrada_en ? 'ANUNCIO_QUITADO' : null,
        cerrada_en,
        creado_en: new Date(0),
        mensajes: { create: { autor: 'INQUILINO', texto: 'Hola' } },
        visitas: { create: { estado: 'NO_VINO', horarios: [new Date(0)] } },
        ...datos,
      },
      select: { id: true },
    });
  const conversaciones = () => prueba.prisma.conversacion.count();

  describe('conversaciones', () => {
    it('una cerrada hace más de 12 meses se borra con sus mensajes y visitas; el aviso y el bloqueo se quedan', async () => {
      const { id } = await cerradaEn(antes(haceUnAnio));
      await prueba.prisma.alerta.create({
        data: {
          arrendador_id: e.arrendadorId,
          conversacion_id: id,
          tipo: 'CONVERSACION_CERRADA',
          mensaje: 'Cerraron la conversación.',
        },
      });
      await prueba.prisma.bloqueo.create({
        data: {
          arrendador_id: e.arrendadorId,
          inquilino_id: persona.id,
          bloqueado_por: 'INQUILINO',
        },
      });
      const r = await limpieza.limpiar();
      expect(r).toMatchObject({ conversaciones: 1, errores: 0 });
      expect(await conversaciones()).toBe(0);
      expect(await prueba.prisma.mensajeConversacion.count()).toBe(0);
      expect(await prueba.prisma.visita.count()).toBe(0);
      expect(
        await prueba.prisma.alerta.findFirst({
          select: { conversacion_id: true },
        }),
      ).toEqual({ conversacion_id: null });
      expect(
        (await e.get('/inquilino/bloqueos', persona.token)).body,
      ).toMatchObject([{ conversacion_id: null }]);
      expect((await limpieza.limpiar()).conversaciones).toBe(0);
    });

    it('no se borra la que cumple 12 meses hoy, la que sigue abierta ni la que terminó en contrato', async () => {
      await cerradaEn(haceUnAnio);
      await cerradaEn(null, { inquilino_id: (await quienBusca(e)).id });
      const contrato = await e.contrato();
      await cerradaEn(new Date(0), {
        inquilino_id: (await quienBusca(e)).id,
        contrato_id: contrato.id,
      });
      await limpieza.limpiar();
      expect(await conversaciones()).toBe(3);
    });

    it.each(['ligado a la conversación', 'hecho antes de preguntar'])(
      'con un reporte por revisar %s, espera a que se revise; el reporte se conserva',
      async (cual) => {
        const { id } = await cerradaEn(antes(haceUnAnio));
        await prueba.prisma.reporteAnuncio.create({
          data: {
            anuncio_id: anuncio.id,
            inquilino_id: persona.id,
            conversacion_id: cual.startsWith('ligado') ? id : null,
            motivo: 'PIDE_PLATA_ANTES',
          },
        });
        await limpieza.limpiar();
        expect(await conversaciones()).toBe(1);
        await prueba.prisma.reporteAnuncio.updateMany({
          data: { estado: 'DESCARTADO', revisado_en: new Date() },
        });
        await limpieza.limpiar();
        expect(await conversaciones()).toBe(0);
        expect(
          await prueba.prisma.reporteAnuncio.findMany({
            select: { conversacion_id: true, motivo: true },
          }),
        ).toEqual([{ conversacion_id: null, motivo: 'PIDE_PLATA_ANTES' }]);
      },
    );

    it('más de un lote sale completo en una corrida', async () => {
      const cuantas = LOTE_DE_CONVERSACIONES + 5;
      await prueba.prisma.inquilino.createMany({
        data: Array.from({ length: cuantas }, (_, i) => ({
          nombre: `Persona ${i}`,
        })),
      });
      const ids = await prueba.prisma.inquilino.findMany({
        where: { nombre: { startsWith: 'Persona ' } },
        select: { id: true },
      });
      await prueba.prisma.conversacion.createMany({
        data: ids.map(({ id }) => ({
          anuncio_id: anuncio.id,
          inquilino_id: id,
          estado: 'CERRADA' as const,
          motivo_cierre: 'ANUNCIO_QUITADO' as const,
          cerrada_en: new Date(0),
        })),
      });
      expect((await limpieza.limpiar()).conversaciones).toBe(cuantas);
    });

    it('la que alguien tiene bloqueada en ese momento se deja para mañana, sin esperar', async () => {
      const { id } = await cerradaEn(antes(haceUnAnio));
      await prueba.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Conversacion" WHERE id = ${id}::uuid FOR UPDATE`;
        expect((await limpieza.limpiar()).conversaciones).toBe(0);
      });
      expect((await limpieza.limpiar()).conversaciones).toBe(1);
    });
  });

  it('las coincidencias de un anuncio cerrado se borran a los 30 días; las de uno abierto o cerrado hace menos, no', async () => {
    const { id: busqueda_id } = await prueba.prisma.busquedaGuardada.create({
      data: {
        inquilino_id: persona.id,
        habitaciones_minimas: 1,
        frecuencia: 'UNA_VEZ_AL_DIA',
        desde: new Date(0),
      },
    });
    const cerrado = (cerrado_en: Date) =>
      anuncioPublicado(e, {
        estado: 'CERRADO',
        cerrado_en,
        motivo_cierre: 'LO_QUITO',
      });
    const viejo = await cerrado(antes(haceDias(30)));
    const enElLimite = await cerrado(haceDias(30));
    await prueba.prisma.coincidenciaBusqueda.createMany({
      data: [viejo, enElLimite, anuncio].map(({ id }) => ({
        busqueda_id,
        anuncio_id: id,
        creado_en: new Date(0),
      })),
    });
    expect(await limpieza.limpiar()).toMatchObject({
      coincidencias: 1,
      errores: 0,
    });
    const quedan = await prueba.prisma.coincidenciaBusqueda.findMany({
      select: { anuncio_id: true },
    });
    expect(quedan.map(({ anuncio_id }) => anuncio_id).sort()).toEqual(
      [enElLimite.id, anuncio.id].sort(),
    );
    expect(await prueba.prisma.busquedaGuardada.count()).toBe(1);
  });

  describe('miniaturas', () => {
    /** Una foto con miniatura guardada; la ruta de la miniatura se puede cambiar. */
    const conMiniatura = async (retirada: boolean, miniatura?: string) => {
      const cual = await anuncioPublicado(e);
      const { ruta } = await prueba.prisma.fotoUnidad.findUniqueOrThrow({
        where: { id: cual.fotoId },
      });
      const miniatura_ruta = miniatura ?? ruta.replace('foto-', 'mini-');
      await prueba.bucket.subirArchivo(
        archivoDePrueba('png', 'mini'),
        miniatura_ruta,
      );
      await prueba.prisma.fotoUnidad.update({
        where: { id: cual.fotoId },
        data: { miniatura_ruta, retirada_en: retirada ? new Date() : null },
      });
      return { id: cual.fotoId, ruta, miniatura_ruta };
    };
    const guardada = async (id: string) =>
      (await prueba.prisma.fotoUnidad.findUniqueOrThrow({ where: { id } }))
        .miniatura_ruta;
    const hay = (ruta: string) => prueba.bucket.archivos.has(ruta);

    it('la de una foto retirada se borra del almacén y de la fila; la foto en uso no se toca', async () => {
      const retirada = await conMiniatura(true);
      const enUso = await conMiniatura(false);
      expect(await limpieza.limpiar()).toMatchObject({
        miniaturas: 1,
        errores: 0,
      });
      expect(hay(retirada.miniatura_ruta)).toBe(false);
      expect(await guardada(retirada.id)).toBeNull();
      // Lo que diga la foto grande no es asunto de esta limpieza.
      expect(hay(retirada.ruta)).toBe(true);
      expect(hay(enUso.miniatura_ruta)).toBe(true);
      expect(await guardada(enUso.id)).toBe(enUso.miniatura_ruta);
    });

    it('un archivo que no es de esa ficha no se borra', async () => {
      const ajeno = 'contratos/abc/v1-CONTRATO_ORIGINAL.pdf';
      const { id } = await conMiniatura(true, ajeno);
      await limpieza.limpiar();
      expect(hay(ajeno)).toBe(true);
      expect(await guardada(id)).toBeNull();
    });

    it('si el almacén falla con una, siguen las demás, la tarea lo dice y al día siguiente se reintenta', async () => {
      const una = await conMiniatura(true);
      const otra = await conMiniatura(true);
      const eliminar = (ruta: string) => {
        prueba.bucket.archivos.delete(ruta);
        return Promise.resolve();
      };
      const espia = jest
        .spyOn(prueba.bucket, 'eliminarArchivo')
        .mockImplementation((ruta) =>
          ruta === una.miniatura_ruta
            ? Promise.reject(new Error('almacén caído'))
            : eliminar(ruta),
        );
      expect(await limpieza.limpiar()).toMatchObject({
        miniaturas: 1,
        errores: 1,
      });
      expect(await guardada(una.id)).toBe(una.miniatura_ruta);
      expect(await guardada(otra.id)).toBeNull();
      espia.mockRestore();
      expect(
        await limpieza.limpiar(new Date(Date.now() + 24 * HORA_MS)),
      ).toMatchObject({ miniaturas: 1, errores: 0 });
      expect(await guardada(una.id)).toBeNull();
    });
  });

  it('si una parte falla, las otras se hacen', async () => {
    await cerradaEn(antes(haceUnAnio));
    await prueba.prisma.claveIdempotencia.create({
      data: {
        inquilino_id: persona.id,
        endpoint: 'x',
        clave: 'x',
        huella: 'x',
        creado_en: new Date(0),
      },
    });
    const espia = jest
      .spyOn(prueba.prisma, '$transaction')
      .mockRejectedValueOnce(new Error('base caída'));
    const r = await limpieza.limpiar();
    espia.mockRestore();
    expect(r).toMatchObject({ claves_idempotencia: 1, errores: 1 });
    expect((await limpieza.limpiar()).errores).toBe(0);
    expect(await conversaciones()).toBe(0);
  });
});
