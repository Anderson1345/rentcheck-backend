import type { RolSolicitante } from '@prisma/client';
import request from 'supertest';
import {
  type EnLaBaja,
  TABLAS_DE_LA_PERSONA,
  type TablaDeLaPersona,
} from '../src/cuenta/tablas-de-la-persona';
import type { MisDatosDto } from '../src/cuenta/dto/mis-datos.dto';
import { filasDe, MODELOS } from './cuenta-portal.datos';
import {
  Conversando,
  elDia,
  HORA_MS,
  RECIBE,
  yaPaso,
} from './conversacion.datos';
import {
  anuncioPublicado,
  LUGAR_PRIVADO,
  type QuienBusca,
  quienBusca,
} from './helpers/anuncio.helper';
import { type AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { prefijoDeGastos } from '../src/gasto/ruta-gasto';
import { archivoDePrueba } from './helpers/archivos.helper';
import { Escenario } from './helpers/escenario';
import { enDias } from './helpers/fechas.helper';
import { limpiarBd } from './helpers/limpiar-bd';

const CLAVE = { ARRENDADOR: 'clave123', INQUILINO: 'clave1234' } as const;
/** Palabras que nadie más escribe: si queda una en la base, se nota. */
const DE_QUIEN_BUSCA = 'zarigüeyabusca';
const DE_QUIEN_ARRIENDA = 'ocarinaarrienda';
const DEL_CONTRATO = 'guacamayacontrato';

const TABLAS = Object.entries(TABLAS_DE_LA_PERSONA).filter(
  (fila): fila is [string, TablaDeLaPersona] => fila[1] !== null,
);
type Tabla = {
  count(args: object): Promise<number>;
  findMany(args: object): Promise<Record<string, unknown>[]>;
};

describe('Mis datos y la baja, con todo lo del portal (BK3 H8)', () => {
  let prueba: AppDePrueba;
  let e: Escenario;
  let persona: QuienBusca;

  beforeAll(async () => {
    prueba = await levantarApp();
  });
  afterAll(() => prueba.cerrar());
  beforeEach(async () => {
    await limpiarBd(prueba.prisma);
    e = await Escenario.crear(prueba.app);
    persona = await quienBusca(e);
  });

  const tabla = (nombre: string) =>
    (prueba.prisma as unknown as Record<string, Tabla>)[
      nombre[0].toLowerCase() + nombre.slice(1)
    ];
  const baja = (rol: RolSolicitante, token: string) =>
    e.post('/cuenta/baja', { contrasena: CLAVE[rol], entiendo: true }, token);
  const misDatos = async (token: string) =>
    (await e.get('/cuenta/mis-datos', token).expect(200)).body as MisDatosDto;
  /** En qué tablas de toda la base queda esa palabra. */
  const dondeQueda = async (palabra: string): Promise<string[]> => {
    const quedan: string[] = [];
    for (const { name } of MODELOS) {
      const [{ n }] = await prueba.prisma.$queryRawUnsafe<{ n: number }[]>(
        `SELECT count(*)::int AS n FROM "${name}" t WHERE to_jsonb(t)::text ILIKE $1`,
        `%${palabra}%`,
      );
      if (n > 0) quedan.push(name);
    }
    return quedan;
  };
  const valoresEn = (cuerpo: unknown, parte: string): unknown[] =>
    parte
      .split('.')
      .reduce<unknown[]>(
        (valores, campo) =>
          valores.flatMap(
            (valor) => (valor as Record<string, unknown> | null)?.[campo] ?? [],
          ),
        [cuerpo],
      )
      .flat();
  const deLaBaja = (rol: RolSolicitante, hace: EnLaBaja['hace']) =>
    TABLAS.flatMap(([nombre, { baja }]) => {
      const que = baja[rol];
      return que.hace === hace ? [{ nombre, que }] : [];
    });
  const dondeEstan = (
    nombre: string,
    que: EnLaBaja,
    rol: RolSolicitante,
    quien: { id: string; correo: string },
  ) => ({
    AND: [
      filasDe(nombre, rol, quien.id) ?? { correo: quien.correo },
      ('solo' in que && que.solo) || {},
    ],
  });

  /** Dos conversaciones de la misma persona (una llega a contrato) y algo suyo en cada tabla que la baja toca. */
  async function llenarTodo() {
    const { prisma, bucket } = prueba;
    const anuncio = await anuncioPublicado(e, {
      titulo: `Con balcón ${DE_QUIEN_ARRIENDA}`,
      descripcion: `Muy tranquilo ${DE_QUIEN_ARRIENDA}`,
      explicacion: `Es mío ${DE_QUIEN_ARRIENDA}`,
      explicado_en: new Date(),
    });
    const c = await Conversando.crear(prueba, e, {
      anuncio,
      persona,
      mensaje: `Hola ${DE_QUIEN_BUSCA}`,
    });
    await c.escribir('arrienda', `Claro ${DE_QUIEN_ARRIENDA}`).expect(201);
    await c.post('busca', '/whatsapp').expect(200);
    await c.post('arrienda', '/whatsapp').expect(200);
    await c.confirmada([elDia(1).toISOString()]);
    const conContrato = await Conversando.crear(prueba, e, {
      persona,
      mensaje: `Me interesa ${DE_QUIEN_BUSCA}`,
    });
    await conContrato
      .escribir('arrienda', `Firmamos ${DEL_CONTRATO}`)
      .expect(201);
    const contrato = await e.contrato({
      inquilino_nuevo: {
        nombre: 'Hermenegildo Tibaduiza',
        cedula: '79111222',
        telefono: '3167778899',
      },
    });
    await prisma.contrato.update({
      where: { id: contrato.id },
      data: { inquilino_id: persona.id, vinculado_en: new Date() },
    });
    await prisma.conversacion.update({
      where: { id: conContrato.id },
      data: { contrato_id: contrato.id },
    });

    const suyo = { inquilino_id: persona.id };
    const { codigo } = c.anuncio;
    await e
      .post(
        `/portal/anuncios/${codigo}/reportar`,
        { motivo: 'OTRO', texto: `Raro ${DE_QUIEN_BUSCA}` },
        persona.token,
      )
      .expect(201);
    await prisma.reporteAnuncio.updateMany({
      data: { nota: 'Nota de quien revisa' },
    });
    await prisma.anuncioGuardado.create({
      data: { ...suyo, anuncio_id: anuncio.id },
    });
    await prisma.busquedaGuardada.create({
      data: {
        ...suyo,
        ciudad: `Tunja ${DE_QUIEN_BUSCA}`,
        maximo_centavos: 200_000_000n,
        frecuencia: 'UNA_VEZ_AL_DIA',
        desde: new Date(),
        coincidencias: { create: { anuncio_id: anuncio.id } },
      },
    });
    for (const bloqueado_por of ['ARRENDADOR', 'INQUILINO'] as const) {
      await prisma.bloqueo.create({
        data: { ...suyo, arrendador_id: e.arrendadorId, bloqueado_por },
      });
    }

    // Lo de antes que la baja también borra: así el mapa se comprueba completo.
    const quienArrienda = await prisma.arrendador.update({
      where: { id: e.arrendadorId },
      data: {
        cedula: '52111222',
        llave_breb: '@ocarina',
        foto_cedula_nit_url: `arrendadores/${e.arrendadorId}/cedula.png`,
        correo_verificado_en: new Date(),
        matricula_arrendador: `MA-${DE_QUIEN_ARRIENDA}`,
        tipo_documento: 'CE',
      },
    });
    await prisma.inquilino.update({
      where: { id: persona.id },
      data: {
        cedula: '79111333',
        tipo_documento: 'PPT',
        foto_cedula_url: `inquilinos/${persona.id}/cedula.png`,
      },
    });
    for (const [dueno, correo] of [
      [{ arrendador_id: e.arrendadorId }, quienArrienda.correo],
      [suyo, persona.correo],
    ] as const) {
      const alerta = await prisma.alerta.create({
        data: { ...dueno, tipo: 'MENSAJE_NUEVO', mensaje: 'Te escribieron.' },
      });
      await prisma.dispositivoPush.create({
        data: {
          ...dueno,
          codigo: `ExponentPushToken[${correo}]`,
          registrado_en: new Date(),
          envios: {
            create: {
              alerta_id: alerta.id,
              estado: 'ENVIADO',
              creado_en: new Date(),
              actualizado_en: new Date(),
            },
          },
        },
      });
      await prisma.preferenciaAviso.create({
        data: { ...dueno, grupo: 'MENSAJES', activo: false },
      });
      await prisma.codigoCorreo.create({
        data: {
          correo,
          proposito: 'RECUPERACION',
          codigo_hash: 'x',
          expira_en: new Date(),
        },
      });
    }
    await prisma.solicitudMantenimiento.create({
      data: {
        ...suyo,
        arrendador_id: e.arrendadorId,
        unidad_id: anuncio.unidadId,
        descripcion: 'La llave del baño',
        urgencia: 'BAJO',
        lo_arreglo_nombre: `Maestro ${DE_QUIEN_ARRIENDA}`,
        lo_arreglo_telefono: '3009998877',
      },
    });
    await prisma.arriendoPropio.create({
      data: {
        ...suyo,
        lugar: `La casita ${DE_QUIEN_BUSCA}`,
        valor_centavos: 1_000_000,
        dia_pago: 5,
        desde: new Date(`${enDias(0).slice(0, 7)}-01`),
        pagos: {
          create: {
            mes: new Date(`${enDias(0).slice(0, 7)}-01`),
            valor_centavos: 1_000_000,
            fecha: new Date(enDias(0)),
            medio: 'EFECTIVO',
          },
        },
        danos: { create: { que_paso: 'Una gotera' } },
        fotos: { create: { ruta: 'x', espacio: 'Sala' } },
        invitaciones: {
          create: {
            codigo_hash: 'x',
            con_fotos: false,
            con_danos: false,
            vence_en: new Date(),
            estado: 'TOMADA',
            tomada_por: e.arrendadorId,
            tomada_en: new Date(),
            propuesta: { canon_centavos: 1 },
          },
        },
      },
    });

    // Etapa 6 (BK4).
    const factura = `${prefijoDeGastos(e.arrendadorId)}factura.png`;
    await bucket.subirArchivo(archivoDePrueba('png', 'factura'), factura);
    const { inmueble_id } = await prisma.unidad.findUniqueOrThrow({
      where: { id: anuncio.unidadId },
    });
    await prisma.gasto.create({
      data: {
        arrendador_id: e.arrendadorId,
        inmueble_id,
        categoria: 'PREDIAL',
        en_que: `El predial ${DE_QUIEN_ARRIENDA}`,
        valor_centavos: 90_000_000,
        dia: new Date(enDias(-3)),
        archivo_ruta: factura,
        archivo_huella: 'x',
      },
    });
    const quienAyuda = await Escenario.crear(prueba.app, 'Otra Cuenta');
    await prisma.accesoAyudante.create({
      data: {
        arrendador_id: e.arrendadorId,
        ayudante_id: quienAyuda.arrendadorId,
        nombre: `Comadre ${DE_QUIEN_ARRIENDA}`,
        permisos: ['PAGOS'],
        codigo_hash: 'x',
        vence_en: new Date(),
        aceptado_en: new Date(),
      },
    });
    await prisma.opinion.create({
      data: {
        contrato_id: contrato.id,
        autor: 'INQUILINO',
        humedad: 'MAL',
        publicada_en: new Date(),
        respuesta: `Ya lo arreglé ${DE_QUIEN_ARRIENDA}`,
      },
    });
    await prisma.opinion.create({
      data: {
        contrato_id: contrato.id,
        autor: 'ARRENDADOR',
        convivencia: 'BIEN',
        publicada_en: new Date(),
      },
    });
    await prisma.historialCompartido.create({
      data: {
        ...suyo,
        conversacion_id: c.id,
        hasta: new Date(Date.now() + 7 * 24 * HORA_MS),
        contratos: [contrato.id],
        version_texto: `1-${DE_QUIEN_BUSCA}`,
      },
    });
    await prisma.intentoPagoEnLinea.create({
      data: {
        ...suyo,
        contrato_id: contrato.id,
        concepto: 'SALDO_ANTERIOR',
        valor_centavos: 1_000_000,
        referencia: 'RC-x-1',
        proveedor: 'DE_MENTIRA',
        vence_en: new Date(),
        eventos: {
          create: { evento_id: 'x', huella: 'x', resultado: 'SIN_EFECTO' },
        },
      },
    });

    const { ruta } = await prisma.fotoUnidad.findUniqueOrThrow({
      where: { id: anuncio.fotoId },
    });
    const miniatura = ruta.replace('foto-', 'mini-');
    await bucket.subirArchivo(archivoDePrueba('png', 'mini'), miniatura);
    await prisma.fotoUnidad.update({
      where: { id: anuncio.fotoId },
      data: { miniatura_ruta: miniatura },
    });
    return {
      c,
      conContrato,
      contratoId: contrato.id,
      archivos: [ruta, miniatura, factura],
      quien: {
        ARRENDADOR: {
          id: e.arrendadorId,
          correo: quienArrienda.correo,
          token: e.token,
        },
        INQUILINO: persona,
      },
    };
  }

  describe.each(['INQUILINO', 'ARRENDADOR'] as const)('%s', (rol) => {
    it('lo que promete el mapa es cierto en cada tabla: sale en «mis datos», y la baja borra o vacía', async () => {
      const { quien, contratoId } = await llenarTodo();
      const yo = quien[rol];

      const datos = await misDatos(yo.token);
      const faltan: string[] = [];
      for (const [nombre, { mis_datos }] of TABLAS) {
        if (!('sale_en' in mis_datos)) continue;
        if (mis_datos.solo_para && mis_datos.solo_para !== rol) continue;
        const donde = filasDe(nombre, rol, yo.id);
        if (!donde || (await tabla(nombre).count({ where: donde })) === 0) {
          continue;
        }
        if (valoresEn(datos, mis_datos.sale_en).length === 0) {
          faltan.push(`${nombre} no sale en ${mis_datos.sale_en}`);
        }
      }
      expect(faltan).toEqual([]);

      // Sin una fila antes, la prueba no diría nada: una tabla nueva también se llena aquí.
      const vacias = deLaBaja(rol, 'VACIA');
      const borradas = deLaBaja(rol, 'BORRA');
      const sinLlenar: string[] = [];
      for (const { nombre, que } of [...vacias, ...borradas]) {
        const filas = await tabla(nombre).findMany({
          where: dondeEstan(nombre, que, rol, yo),
        });
        const columnas = que.hace === 'VACIA' ? que.columnas : [];
        if (
          filas.length === 0 ||
          columnas.some((c) => filas.every((fila) => fila[c] === null))
        ) {
          sinLlenar.push(nombre);
        }
      }
      expect(sinLlenar).toEqual([]);

      await prueba.prisma.contrato.update({
        where: { id: contratoId },
        data: { estado: 'VENCIDO' },
      });
      await baja(rol, yo.token).expect(200);

      const quedan: string[] = [];
      for (const { nombre, que } of borradas) {
        const n = await tabla(nombre).count({
          where: dondeEstan(nombre, que, rol, yo),
        });
        if (n > 0) quedan.push(nombre);
      }
      for (const { nombre, que } of vacias) {
        if (que.hace !== 'VACIA') continue;
        const filas = await tabla(nombre).findMany({
          where: dondeEstan(nombre, que, rol, yo),
        });
        expect(filas.length).toBeGreaterThan(0);
        for (const columna of que.columnas) {
          if (filas.some((fila) => fila[columna] !== null)) {
            quedan.push(`${nombre}.${columna}`);
          }
        }
      }
      expect(quedan).toEqual([]);
    });
  });

  it('nada de lo que escribió quien busca queda en la base; lo de la otra parte sigue', async () => {
    const { conContrato } = await llenarTodo();
    expect(await dondeQueda(DE_QUIEN_BUSCA)).toEqual([
      'ArriendoPropio',
      'BusquedaGuardada',
      'MensajeConversacion',
      'ReporteAnuncio',
      'HistorialCompartido',
    ]);
    await baja('INQUILINO', persona.token).expect(200);
    expect(await dondeQueda(DE_QUIEN_BUSCA)).toEqual([]);
    expect(await dondeQueda(persona.id)).not.toContain('AnuncioGuardado');
    expect(await dondeQueda(DE_QUIEN_ARRIENDA)).toContain(
      'MensajeConversacion',
    );
    // También en la que terminó en contrato: el hilo sigue, con «Mensaje borrado».
    const hilo = await conContrato.ver('arrienda');
    expect(hilo.quien_busca).toMatchObject({
      nombre: 'Cuenta cerrada',
      personas: null,
      mascota: null,
    });
    expect(hilo.mensajes.map(({ texto, borrado }) => [texto, borrado])).toEqual(
      [
        ['Mensaje borrado', true],
        [`Firmamos ${DEL_CONTRATO}`, false],
      ],
    );
    // El reporte se conserva para revisarlo, sin lo que escribió.
    expect(
      await prueba.prisma.reporteAnuncio.findMany({
        select: { motivo: true, texto: true, estado: true },
      }),
    ).toEqual([{ motivo: 'OTRO', texto: null, estado: 'POR_REVISAR' }]);
  });

  it('de lo que escribió quien arrienda solo queda lo de la conversación que terminó en contrato, y sus fotos se borran del almacén', async () => {
    const { archivos, contratoId, conContrato } = await llenarTodo();
    await prueba.prisma.contrato.update({
      where: { id: contratoId },
      data: { estado: 'VENCIDO' },
    });
    expect(archivos.every((a) => prueba.bucket.archivos.has(a))).toBe(true);
    await baja('ARRENDADOR', e.token).expect(200);
    expect(await dondeQueda(DE_QUIEN_ARRIENDA)).toEqual([]);
    expect(await dondeQueda(RECIBE)).toEqual([]);
    expect(await dondeQueda(DEL_CONTRATO)).toEqual(['MensajeConversacion']);
    expect(archivos.some((a) => prueba.bucket.archivos.has(a))).toBe(false);
    const hilo = await conContrato.ver('busca');
    expect(hilo.anuncio.arrienda).toBe('Cuenta cerrada');
    expect(hilo.mensajes[1].texto).toBe(`Firmamos ${DEL_CONTRATO}`);
  });

  it('BK4: de las opiniones queda la del lugar, sin dueño, y lo que opinaron de ella se borra; el acceso de quien ayudaba se cierra', async () => {
    const { contratoId } = await llenarTodo();
    const opiniones = () =>
      prueba.prisma.opinion.findMany({
        select: { autor: true, humedad: true, respuesta: true },
      });
    await baja('INQUILINO', persona.token).expect(200);
    expect(await opiniones()).toEqual([
      {
        autor: 'INQUILINO',
        humedad: 'MAL',
        respuesta: `Ya lo arreglé ${DE_QUIEN_ARRIENDA}`,
      },
    ]);
    await prueba.prisma.contrato.update({
      where: { id: contratoId },
      data: { estado: 'VENCIDO' },
    });
    await baja('ARRENDADOR', e.token).expect(200);
    expect(await opiniones()).toEqual([
      { autor: 'INQUILINO', humedad: 'MAL', respuesta: null },
    ]);
    const acceso = await prueba.prisma.accesoAyudante.findFirstOrThrow();
    expect(acceso).toMatchObject({ nombre: null, quitado_por: 'DUENO' });
    expect(acceso.quitado_en).not.toBeNull();
    expect(
      await prueba.prisma.alerta.findMany({
        where: { arrendador_id: acceso.ayudante_id },
        select: { tipo: true },
      }),
    ).toEqual([{ tipo: 'AYUDANTE_SE_CERRO' }]);
  });

  it('si el contrato que salió de la conversación se canceló, lo que escribió quien arrienda también se borra', async () => {
    const { contratoId } = await llenarTodo();
    await prueba.prisma.contrato.update({
      where: { id: contratoId },
      data: { estado: 'CANCELADO', cancelado_en: new Date() },
    });
    await baja('ARRENDADOR', e.token).expect(200);
    expect(await dondeQueda(DEL_CONTRATO)).toEqual([]);
  });

  describe('Mis datos', () => {
    it('quien busca ve lo suyo: de la otra persona, solo cuántos mensajes', async () => {
      const { c } = await llenarTodo();
      const datos = await misDatos(persona.token);
      expect(datos).toMatchObject({
        anuncios: [],
        guardados: [{ codigo: c.anuncio.codigo }],
        busquedas: [
          {
            filtros: { maximo_centavos: 200_000_000 },
            frecuencia: 'UNA_VEZ_AL_DIA',
            anuncios_avisados: [{ codigo: c.anuncio.codigo }],
          },
        ],
        reportes_que_hiciste: [{ codigo: c.anuncio.codigo, motivo: 'OTRO' }],
        bloqueos: [{ nombre: 'Rosalba' }],
      });
      const conversacion = datos.conversaciones.find(
        ({ codigo }) => codigo === c.anuncio.codigo,
      );
      expect(conversacion).toMatchObject({
        estado: 'ABIERTA',
        termino_en_contrato: false,
        presentacion: { personas: 2, mascota: 'GATO', codeudor: 'LO_BUSCO' },
        mensajes: [{ texto: `Hola ${DE_QUIEN_BUSCA}` }],
        mensajes_de_la_otra_persona: 1,
        visitas: [
          {
            estado: 'CONFIRMADA',
            direccion: LUGAR_PRIVADO.direccion,
            recibe: null,
          },
        ],
      });
      const texto = JSON.stringify({ ...datos, contratos: [] });
      expect(texto).not.toContain('Claro');
      expect(texto).not.toContain('Quintanilla');
      expect(texto).not.toContain('Nota de quien revisa');
      expect(texto).not.toContain(LUGAR_PRIVADO.matricula_inmobiliaria);
    });

    it('la dirección sale solo de una visita confirmada', async () => {
      const c = await Conversando.crear(prueba, e, { persona });
      const visita = await c.propuesta();
      const visitas = async () =>
        (await misDatos(persona.token)).conversaciones[0].visitas;
      expect(await visitas()).toMatchObject([
        { estado: 'PROPUESTA', direccion: null },
      ]);
      await c.escoger(visita).expect(200);
      expect(await visitas()).toMatchObject([
        { estado: 'CONFIRMADA', direccion: LUGAR_PRIVADO.direccion },
      ]);
      await c.cancelar('busca', visita).expect(200);
      expect(await visitas()).toMatchObject([
        { estado: 'CANCELADA', direccion: null },
      ]);
    });

    it('quien arrienda no se entera de quién lo reportó ni de quién lo bloqueó', async () => {
      const { c } = await llenarTodo();
      const ver = () => misDatos(e.token);
      const datos = await ver();
      expect(datos).toMatchObject({
        cuenta: { matricula_arrendador: `MA-${DE_QUIEN_ARRIENDA}` },
        guardados: [],
        busquedas: [],
        reportes_que_hiciste: [],
        bloqueos: [{ nombre: 'Hermenegildo' }],
      });
      expect(datos.anuncios).toHaveLength(2);
      expect(
        datos.anuncios.find(({ codigo }) => codigo === c.anuncio.codigo),
      ).toMatchObject({
        titulo: `Con balcón ${DE_QUIEN_ARRIENDA}`,
        explicacion: `Es mío ${DE_QUIEN_ARRIENDA}`,
        estado: 'PUBLICADO',
      });
      const conversacion = datos.conversaciones.find(
        ({ codigo }) => codigo === c.anuncio.codigo,
      );
      expect(conversacion).toMatchObject({
        presentacion: null,
        mensajes: [{ texto: `Claro ${DE_QUIEN_ARRIENDA}` }],
        mensajes_de_la_otra_persona: 1,
        visitas: [{ recibe: RECIBE }],
      });
      expect(
        JSON.stringify({ ...datos, invitaciones_tomadas: [] }),
      ).not.toContain(DE_QUIEN_BUSCA);
      await prueba.prisma.bloqueo.deleteMany({
        where: { bloqueado_por: 'ARRENDADOR' },
      });
      expect((await ver()).bloqueos).toEqual([]);
    });
  });

  describe('Baja de quien busca', () => {
    it('cierra sus conversaciones, cancela la visita y le avisa a quien arrienda, sin nombres', async () => {
      const c = await Conversando.crear(prueba, e, { persona });
      await c.confirmada([elDia(1).toISOString()]);
      await baja('INQUILINO', persona.token).expect(200);
      expect(await c.ver('arrienda')).toMatchObject({
        estado: 'CERRADA',
        motivo_cierre: 'CUENTA_CERRADA',
        whatsapp: null,
        visita: { estado: 'CANCELADA', cancelada_por_ti: false },
      });
      expect((await c.hechos()).slice(-2)).toEqual([
        'CONVERSACION_CERRADA',
        'VISITA_CAMBIO_ESTADO:CANCELADA',
      ]);
      const [aviso] = (await c.avisos('arrienda', true)).slice(-1);
      expect(aviso.tipo).toBe('CONVERSACION_CERRADA');
      expect(aviso.mensaje).toContain('cerró su cuenta');
      expect(aviso.mensaje).toContain('La visita quedó cancelada');
      expect(aviso.mensaje).not.toContain('Hermenegildo');
    });

    it('una conversación que ya estaba cerrada no avisa otra vez, y lo de otras personas no cambia', async () => {
      const otra = await Conversando.crear(prueba, e, {
        mensaje: 'De otra persona',
      });
      const c = await Conversando.crear(prueba, e, { persona });
      await c.post('busca', '/cerrar').expect(200);
      const antes = (await c.avisos('arrienda')).length;
      await baja('INQUILINO', persona.token).expect(200);
      expect(await c.avisos('arrienda')).toHaveLength(antes);
      expect((await c.ver('arrienda')).motivo_cierre).toBe(
        'LA_CERRO_QUIEN_BUSCA',
      );
      expect(await otra.ver('arrienda')).toMatchObject({
        estado: 'ABIERTA',
        ultimo_mensaje: { texto: 'De otra persona' },
      });
    });

    it('con la contraseña equivocada no se cierra ni se borra nada', async () => {
      const c = await Conversando.crear(prueba, e, { persona });
      await e
        .post(
          '/cuenta/baja',
          { contrasena: 'OtraClave999', entiendo: true },
          persona.token,
        )
        .expect(403);
      expect(await c.ver('busca')).toMatchObject({
        estado: 'ABIERTA',
        ultimo_mensaje: { borrado: false },
      });
    });
  });

  describe('Baja de quien arrienda', () => {
    it('quita sus anuncios, también el pausado; avisa una vez a cada persona y nadie los vuelve a ver', async () => {
      const c = await Conversando.crear(prueba, e, { persona });
      await c.confirmada([elDia(1).toISOString()]);
      const pausado = await anuncioPublicado(e, { estado: 'PAUSADO' });
      await baja('ARRENDADOR', e.token).expect(200);
      expect(
        await prueba.prisma.anuncio.findMany({
          select: { estado: true, motivo_cierre: true },
        }),
      ).toEqual([
        { estado: 'CERRADO', motivo_cierre: 'LO_QUITO' },
        { estado: 'CERRADO', motivo_cierre: 'LO_QUITO' },
      ]);
      for (const { codigo } of [c.anuncio, pausado]) {
        await request(prueba.app.getHttpServer())
          .get(`/portal/anuncios/${codigo}`)
          .expect(404);
      }
      expect(await c.ver('busca')).toMatchObject({
        estado: 'CERRADA',
        whatsapp: null,
        visita: { estado: 'CANCELADA', lugar: null },
        anuncio: { arrienda: 'Cuenta cerrada' },
      });
      const cierres = (await c.avisos('busca')).filter(
        ({ tipo }) => tipo === 'CONVERSACION_CERRADA',
      );
      expect(cierres).toHaveLength(1);
      expect(cierres[0].mensaje).toContain('no vayas');
    });

    it('la conversación que seguía abierta por su contrato también se cierra, con su aviso', async () => {
      const { conContrato, contratoId } = await llenarTodo();
      await prueba.prisma.contrato.update({
        where: { id: contratoId },
        data: { estado: 'VENCIDO' },
      });
      await prueba.prisma.anuncio.update({
        where: { id: conContrato.anuncio.id },
        data: {
          estado: 'CERRADO',
          cerrado_en: new Date(),
          motivo_cierre: 'SE_ARRENDO',
          contrato_id: contratoId,
        },
      });
      await baja('ARRENDADOR', e.token).expect(200);
      expect(await conContrato.ver('busca')).toMatchObject({
        estado: 'CERRADA',
        motivo_cierre: 'CUENTA_CERRADA',
      });
      const [aviso] = (await conContrato.avisos('busca')).slice(-1);
      expect(aviso.mensaje).toContain('cerró su cuenta');
    });

    it('con un contrato en curso responde 409 y el anuncio sigue', async () => {
      await e.contrato();
      const { id } = await anuncioPublicado(e);
      const r = await baja('ARRENDADOR', e.token).expect(409);
      expect((r.body as { codigo: string }).codigo).toBe(
        'TIENE_CONTRATOS_VIGENTES',
      );
      expect(
        await prueba.prisma.anuncio.findUniqueOrThrow({
          where: { id },
          select: { estado: true },
        }),
      ).toEqual({ estado: 'PUBLICADO' });
    });

    it('una visita que ya pasó no le dice a nadie que no vaya', async () => {
      const c = await Conversando.crear(prueba, e, { persona });
      const visita = await c.confirmada([
        new Date(Date.now() + 2 * HORA_MS).toISOString(),
      ]);
      await yaPaso(prueba, visita.id);
      await baja('ARRENDADOR', e.token).expect(200);
      const [aviso] = (await c.avisos('busca')).slice(-1);
      expect(aviso.mensaje).not.toContain('no vayas');
    });
  });
});
