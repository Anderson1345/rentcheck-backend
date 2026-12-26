import type { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import request from 'supertest';
import {
  sumarDiasUTC,
  sumarMesesUTC,
} from '../src/common/fechas-contrato.util';
import { buscarIds } from '../src/portal/buscar';
import { tieneHistoria } from '../src/portal/busqueda-sql';
import type { HistoriaDelLugarDto } from '../src/portal/historia/dto';
import {
  type AnuncioDePrueba,
  anuncioPublicado,
  unidadConFicha,
} from './helpers/anuncio.helper';
import { type AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { Escenario } from './helpers/escenario';
import { hoyDePrueba } from './helpers/fechas.helper';
import { limpiarBd } from './helpers/limpiar-bd';
import { sembrarAnuncios } from './portal-busqueda.datos';

/** Lo que nunca puede salir de un arreglo, un contrato o un documento. */
const PRIVADO = {
  persona: 'Hermenegildo Tibaduiza',
  celular: '3167778899',
  cedula: '52987654',
  tecnico: 'Baudilio Cerrajero',
};

describe('La historia del lugar (BK3 H6)', () => {
  let prueba: AppDePrueba;
  let e: Escenario;
  let anuncio: AnuncioDePrueba;
  let inquilinoId: string;
  const hoy = hoyDePrueba();
  const mes = (dia: Date) => dia.toISOString().slice(0, 7);

  beforeAll(async () => {
    prueba = await levantarApp();
  });
  afterAll(() => prueba.cerrar());
  beforeEach(async () => {
    await limpiarBd(prueba.prisma);
    e = await Escenario.crear(prueba.app);
    anuncio = await anuncioPublicado(e);
    ({ id: inquilinoId } = await prueba.prisma.inquilino.create({
      data: { nombre: PRIVADO.persona, telefono: PRIVADO.celular },
    }));
  });

  const pedir = (codigo = anuncio.codigo) =>
    request(prueba.app.getHttpServer()).get(
      `/portal/anuncios/${codigo}/historia`,
    );
  const historia = async (codigo?: string) =>
    (await pedir(codigo).expect(200)).body as HistoriaDelLugarDto;

  async function arriendo(
    datos: Partial<Prisma.ContratoUncheckedCreateInput> = {},
    paz?: { fecha_corte: Date; anulado_en?: Date },
  ): Promise<string> {
    const { id } = await prueba.prisma.contrato.create({
      data: {
        arrendador_id: e.arrendadorId,
        unidad_id: anuncio.unidadId,
        inquilino_id: inquilinoId,
        inquilino_nombre: PRIVADO.persona,
        inquilino_cedula: PRIVADO.cedula,
        inquilino_telefono: PRIVADO.celular,
        tipo_plantilla: 'VIVIENDA_URBANA_LEY_820',
        canon_centavos: 123_456_700,
        dia_pago: 5,
        forma_pago: 'Transferencia',
        datos_recaudo: 'Cuenta',
        fecha_inicio: sumarDiasUTC(hoy, -800),
        fecha_fin: sumarDiasUTC(hoy, -436),
        estado: 'VENCIDO',
        ...datos,
      },
      select: { id: true },
    });
    if (paz) {
      await prueba.prisma.documentoEmitido.create({
        data: {
          arrendador_id: e.arrendadorId,
          contrato_id: id,
          tipo: 'PAZ_Y_SALVO',
          numero: Math.floor(Math.random() * 1e9),
          codigo_verificacion: randomUUID(),
          ruta: `x/${id}`,
          hash_sha256: 'x',
          ...paz,
        },
      });
    }
    return id;
  }
  const arreglo = (
    datos: Partial<Prisma.SolicitudMantenimientoUncheckedCreateInput> = {},
  ) =>
    prueba.prisma.solicitudMantenimiento.create({
      data: {
        arrendador_id: e.arrendadorId,
        unidad_id: anuncio.unidadId,
        inquilino_id: inquilinoId,
        descripcion: 'Gotea la llave del lavamanos',
        urgencia: 'MEDIO',
        estado: 'RESUELTO',
        creado_en: sumarDiasUTC(hoy, -30),
        resuelta_en: sumarDiasUTC(hoy, -26),
        ...datos,
      },
    });

  it('sin nada que contar lo dice, y nunca con ceros', async () => {
    expect(await historia()).toEqual({
      sin_datos: true,
      arriendos: [],
      arreglos: [],
      quien_arrienda: {
        correo_comprobado: false,
        dias_promedio_en_resolver: null,
        arriendos_con_paz_y_salvo: null,
        origen: 'REGISTRO',
      },
    });
  });

  it('un texto con nombre, cédula o celular no aparece de ninguna forma, ni nada de quién vivió ahí ni de plata', async () => {
    await arriendo(
      { terminacionAnticipadaMotivo: 'Me voy por los atrasos' },
      { fecha_corte: hoy },
    );
    await arreglo({
      titulo: `Avisar a ${PRIVADO.persona}`,
      descripcion: `Soy ${PRIVADO.persona}, C.C. ${PRIVADO.cedula}, llámeme al ${PRIVADO.celular}: se dañó algo`,
      lo_arreglo_nombre: PRIVADO.tecnico,
      lo_arreglo_telefono: PRIVADO.celular,
      costo_centavos: 7_654_300,
    });
    const respuesta = await pedir().expect(200);
    const { text } = respuesta;
    for (const trozo of [
      ...Object.values(PRIVADO).flatMap((valor) => valor.split(' ')),
      'llámeme',
      'dañó',
      'Avisar',
      'atrasos',
      'centavos',
      '1234567',
      '76543',
      'Rosalba',
      'Quintanilla',
      'Transversal',
      anuncio.unidadId,
    ]) {
      expect(text).not.toContain(trozo);
    }
    // Los únicos textos que hay son del servidor: un mes, un tema o el origen.
    const textos: string[] = [];
    JSON.stringify(respuesta.body, (_clave, valor: unknown) => {
      if (typeof valor === 'string') textos.push(valor);
      return valor;
    });
    expect(
      textos.filter((t) => !/^(?:\d{4}-\d{2}|REGISTRO|OTRO)$/.test(t)),
    ).toEqual([]);
  });

  it('los arriendos terminados: mes, cuántos meses y si terminó con paz y salvo vigente', async () => {
    const fin = sumarDiasUTC(hoy, -100);
    const inicio = sumarDiasUTC(sumarMesesUTC(fin, -14), 1);
    const uno = { fecha_inicio: inicio, fecha_fin: fin };
    const antes = sumarDiasUTC(hoy, -900);
    await arriendo(uno, { fecha_corte: fin });
    // Terminó antes de tiempo: cuenta hasta cuando se fue, y eso no se dice.
    const seFue = sumarDiasUTC(sumarMesesUTC(antes, 5), 3);
    await arriendo({
      fecha_inicio: antes,
      fecha_fin: sumarMesesUTC(antes, 12),
      estado: 'TERMINADO_ANTICIPADAMENTE',
      terminacionAnticipadaConfirmadaEn: seFue,
      terminacion_fecha_efectiva: seFue,
    });
    await arriendo({ estado: 'CANCELADO' });
    const { arriendos, sin_datos, quien_arrienda } = await historia();
    expect(sin_datos).toBe(false);
    expect(arriendos).toEqual([
      { mes: mes(fin), meses: 14, con_paz_y_salvo: true, origen: 'REGISTRO' },
      { mes: mes(seFue), meses: 5, con_paz_y_salvo: null, origen: 'REGISTRO' },
    ]);
    expect(quien_arrienda.arriendos_con_paz_y_salvo).toBe(1);
  });

  it('un paz y salvo anulado, o dado meses antes de terminar, no cuenta como «terminó con paz y salvo»', async () => {
    const fin = sumarDiasUTC(hoy, -100);
    const uno = { fecha_inicio: sumarDiasUTC(fin, -364), fecha_fin: fin };
    await arriendo(uno, { fecha_corte: fin, anulado_en: new Date() });
    await arriendo(uno, { fecha_corte: sumarDiasUTC(fin, -90) });
    const { arriendos, quien_arrienda } = await historia();
    expect(arriendos.map((a) => a.con_paz_y_salvo)).toEqual([null, null]);
    expect(quien_arrienda.arriendos_con_paz_y_salvo).toBeNull();
  });

  it('los arreglos resueltos: mes, días y tema. Los abiertos y los reabiertos no salen', async () => {
    await arreglo();
    await arreglo({
      descripcion: 'La lavadora no prende',
      resuelta_en: null,
    });
    // Lo anotó quien arrienda: las fechas son su palabra.
    await arreglo({
      descripcion: 'Se pintó la sala',
      anotada_por: 'ARRENDADOR',
      pedida_el: sumarDiasUTC(hoy, -60),
      resuelta_en: sumarDiasUTC(hoy, -59),
    });
    await arreglo({ estado: 'PENDIENTE', resuelta_en: null });
    await arreglo({
      estado: 'EN_PROCESO',
      resuelta_en: null,
      veces_reabierta: 1,
    });
    const { arreglos } = await historia();
    expect(arreglos).toEqual([
      {
        mes: mes(sumarDiasUTC(hoy, -27)),
        dias: expect.any(Number) as number,
        tema: 'AGUA',
        origen: 'REGISTRO',
      },
      {
        mes: mes(sumarDiasUTC(hoy, -60)),
        dias: null,
        tema: 'PINTURA',
        origen: 'REGISTRO',
      },
      {
        mes: null,
        dias: null,
        tema: 'ELECTRODOMESTICOS',
        origen: 'REGISTRO',
      },
    ]);
    expect(arreglos[0].dias).toBe(4);
  });

  it('el promedio es de todos sus lugares, con 3 arreglos o más, y lo que anotó quien arrienda no lo mejora', async () => {
    const otra = await unidadConFicha(e);
    const enDiasResuelve = (dias: number, mas = {}) =>
      arreglo({
        creado_en: sumarDiasUTC(hoy, -40),
        resuelta_en: sumarDiasUTC(hoy, -40 + dias),
        ...mas,
      });
    await enDiasResuelve(2);
    await enDiasResuelve(4, { unidad_id: otra.unidadId });
    await enDiasResuelve(0, {
      anotada_por: 'ARRENDADOR',
      pedida_el: sumarDiasUTC(hoy, -40),
    });
    const conDos = await historia();
    expect(conDos.quien_arrienda.dias_promedio_en_resolver).toBeNull();
    // El de la otra unidad no es de este lugar.
    expect(conDos.arreglos).toHaveLength(2);
    await enDiasResuelve(9);
    expect((await historia()).quien_arrienda.dias_promedio_en_resolver).toBe(5);
    await prueba.prisma.arrendador.update({
      where: { id: e.arrendadorId },
      data: { correo_verificado_en: new Date() },
    });
    expect((await historia()).quien_arrienda.correo_comprobado).toBe(true);
  });

  it('solo si el anuncio se ve; si no, la misma respuesta del anuncio', async () => {
    const detalle = (codigo: string) =>
      request(prueba.app.getHttpServer()).get(`/portal/anuncios/${codigo}`);
    const igualQueElDetalle = async (codigo: string) => {
      const [una, otra] = [await pedir(codigo), await detalle(codigo)];
      expect([una.status, una.body]).toEqual([404, otra.body]);
      return (una.body as { codigo: string }).codigo;
    };
    expect(await igualQueElDetalle('ZZZZ9999')).toBe('NO_ENCONTRADO');
    const cambiar = (data: Prisma.AnuncioUpdateInput) =>
      prueba.prisma.anuncio.update({ where: { id: anuncio.id }, data });
    await cambiar({ oculto_en: new Date() });
    expect(await igualQueElDetalle(anuncio.codigo)).toBe('NO_ENCONTRADO');
    await cambiar({ oculto_en: null, estado: 'PAUSADO' });
    expect(await igualQueElDetalle(anuncio.codigo)).toBe('NO_ENCONTRADO');
    await cambiar({
      estado: 'CERRADO',
      cerrado_en: new Date(),
      motivo_cierre: 'SE_ARRENDO',
    });
    expect(await igualQueElDetalle(anuncio.codigo)).toBe('ANUNCIO_ARRENDADO');
  });

  it('«con historia» del filtro es siempre lo contrario de «sin datos»', async () => {
    await sembrarAnuncios(prueba.prisma, {
      cantidad: 60,
      arrendadorId: e.arrendadorId,
      ahora: new Date(),
      rareza: 0,
      semilla: 31,
    });
    const conHistoria = await buscarIds(
      prueba.prisma,
      { filtros: { con_historia: true }, orden: 'NUEVOS', limite: 100 },
      new Date(),
    );
    const sinHistoria = await buscarIds(
      prueba.prisma,
      { filtros: { con_historia: false }, orden: 'NUEVOS', limite: 100 },
      new Date(),
    );
    expect(conHistoria.cantidad).toBeGreaterThan(10);
    expect(sinHistoria.cantidad).toBeGreaterThan(10);
    for (const [ids, sinDatos] of [
      [conHistoria.ids, false],
      [sinHistoria.ids, true],
    ] as const) {
      for (const { codigo, unidad_id } of await prueba.prisma.anuncio.findMany({
        where: { id: { in: ids } },
        select: { codigo: true, unidad_id: true },
      })) {
        const { sin_datos, arriendos, arreglos } = await historia(codigo);
        expect(sin_datos).toBe(sinDatos);
        expect(arriendos.length + arreglos.length > 0).toBe(!sinDatos);
        expect(await tieneHistoria(prueba.prisma, unidad_id)).toBe(!sinDatos);
      }
    }
  });
});
