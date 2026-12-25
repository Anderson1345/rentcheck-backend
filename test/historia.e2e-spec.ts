import { Client } from 'pg';
import type {
  CierreMesDto,
  EntradaHistoriaDto,
  PaginaHistoriaDto,
} from '../src/historia/dto/historia.dto';
import { AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { crearInmueble } from './helpers/crear-datos.helper';
import { Escenario, idDe, Vinculado } from './helpers/escenario';
import { enDias, primerDiaDelMes } from './helpers/fechas.helper';
import { esperarSinCamposSensibles } from './helpers/sin-campos-sensibles';

const cuerpo = <T>(respuesta: { body: unknown }) => respuesta.body as T;
const codigoDe = (respuesta: { body: unknown }) =>
  (respuesta.body as { codigo: string }).codigo;
const mes = (n: number) => primerDiaDelMes(n).slice(0, 7);
const dia = (n: number, d = 1) =>
  new Date(`${mes(n)}-${String(d).padStart(2, '0')}T00:00:00Z`);

describe('Historia y cierre del mes (BK1 F11)', () => {
  let entorno: AppDePrueba;
  let e: Escenario;
  let k: Vinculado;
  let consecutivo = 0;

  beforeAll(async () => {
    entorno = await levantarApp();
  });
  afterAll(() => entorno.cerrar());
  beforeEach(async () => {
    e = await Escenario.crear(entorno.app);
  });

  type Rol = 'A' | 'I';
  const ruta = (rol: Rol, id = k.id) =>
    rol === 'A' ? `/contratos/${id}` : `/inquilino/contratos/${id}`;
  const token = (rol: Rol) => (rol === 'A' ? e.token : k.inquilino);
  const historia = async (rol: Rol, consulta = '') =>
    cuerpo<PaginaHistoriaDto>(
      await e.get(`${ruta(rol)}/historia${consulta}`, token(rol)).expect(200),
    );
  const tipos = (items: EntradaHistoriaDto[]) => items.map((i) => i.tipo);
  const cierre = async (rol: Rol = 'A', n = -1) =>
    cuerpo<CierreMesDto>(
      await e
        .get(`${ruta(rol)}/meses/${mes(n)}/cierre`, token(rol))
        .expect(200),
    );
  const conforme = (rol: Rol, huella: string, n = -1) =>
    e.post(
      `${ruta(rol)}/meses/${mes(n)}/cierre/conforme`,
      { huella },
      token(rol),
    );

  /** Un arriendo como los de antes del registro: filas en las tablas y ningún hecho. */
  async function viejo(pagos: { n: number; d: number; estado?: string }[]) {
    const base = await e.vinculado();
    const { inquilino_id } = await entorno.prisma.contrato.findUniqueOrThrow({
      where: { id: base.id },
      select: { inquilino_id: true },
    });
    consecutivo += 1;
    const inmueble = await crearInmueble(
      entorno.app,
      e.token,
      `HI-${consecutivo}`,
    );
    const unidad_id = inmueble.unidades[0].id;
    const { id } = await entorno.prisma.contrato.create({
      data: {
        arrendador_id: e.arrendadorId,
        unidad_id,
        inquilino_id,
        inquilino_nombre: 'Saturnino Echavarria',
        inquilino_telefono: '3205551234',
        tipo_plantilla: 'VIVIENDA_URBANA_LEY_820',
        canon_centavos: 110,
        dia_pago: 5,
        forma_pago: 'x',
        datos_recaudo: 'x',
        fecha_inicio: dia(-6),
        fecha_fin: dia(6),
        estado: 'ACTIVO',
        creado_en: dia(-6, 2),
        vinculado_en: dia(-6, 3),
        incrementos_ipc: {
          create: {
            fecha_aplicacion: dia(-1),
            canon_anterior_centavos: 100,
            canon_nuevo_centavos: 110,
            porcentaje_ipc_aplicado: 10,
            creado_en: dia(-1, 2),
          },
        },
        pagos: {
          create: pagos.map(({ n, d, estado }) => ({
            arrendador_id: e.arrendadorId,
            monto_centavos: n >= -1 ? 110 : 100,
            fecha_reportada: dia(n, d),
            periodo: dia(n),
            estado: (estado ?? 'APROBADO') as 'APROBADO',
            creado_en: dia(n, d + 1),
          })),
        },
      },
      select: { id: true },
    });
    await entorno.prisma.solicitudMantenimiento.create({
      data: {
        arrendador_id: e.arrendadorId,
        unidad_id,
        inquilino_id,
        descripcion: 'Gotea el lavaplatos de doña Berta',
        urgencia: 'ALTO',
        estado: 'RESUELTO',
        creado_en: dia(-2, 10),
      },
    });
    k = { ...base, id };
  }

  describe('historia', () => {
    it('un arriendo sin hechos muestra su historia y dice qué es reconstruido', async () => {
      await viejo([
        { n: -5, d: 3 },
        { n: -4, d: 2 },
        { n: -3, d: 5 },
        { n: -2, d: 20 },
      ]);
      const { items, siguiente_cursor } = await historia('I');
      expect(siguiente_cursor).toBeNull();
      expect(tipos(items)).toEqual([
        'INCREMENTO_APLICADO',
        'PAGO_REPORTADO',
        'ARREGLO_PEDIDO',
        'PAGOS_A_TIEMPO',
        'CONTRATO_VINCULADO',
        'CONTRATO_CREADO',
      ]);
      for (const entrada of items) {
        expect(entrada).toMatchObject({
          reconstruido: true,
          actor: null,
          medio: null,
          ocurrido_en: null,
        });
      }
      expect(items[3].agrupados).toEqual({
        cantidad: 3,
        desde: mes(-5),
        hasta: mes(-3),
        total_centavos: 300,
      });
      // El canon con que empezó, no el de hoy.
      expect(items[5].despues).toMatchObject({ canon_centavos: 100 });
      expect(JSON.stringify(items)).not.toMatch(/Berta|Saturnino|3205551234/);
    });

    it('lo que pasa después sale con quién y cuándo, y nada sale dos veces', async () => {
      await viejo([{ n: -1, d: 3, estado: 'PENDIENTE' }]);
      const [pago] = await entorno.prisma.pago.findMany({
        where: { contrato_id: k.id },
      });
      await e.patch(`/pagos/${pago.id}/aprobar`).expect(200);
      const { items } = await historia('A', '?grupo=PAGOS');
      expect(tipos(items)).toEqual([
        'RECIBO_EMITIDO',
        'PAGO_APROBADO',
        'PAGO_REPORTADO',
      ]);
      expect(items[1]).toMatchObject({
        reconstruido: false,
        actor: 'ARRENDADOR',
      });
      // Como estaba antes de aprobarlo.
      expect(items[2]).toMatchObject({
        reconstruido: true,
        despues: { estado: 'PENDIENTE' },
      });
      expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
    });

    it('un arriendo con todos sus hechos no reconstruye nada: cada cosa sale una vez', async () => {
      k = await e.vinculado();
      const pago = idDe(await e.reportar(k).expect(201));
      await e.patch(`/pagos/${pago}/aprobar`).expect(200);
      await e
        .post(`/contratos/${k.id}/pagos`, {
          monto_centavos: 5000,
          fecha: enDias(0),
          medio: 'EFECTIVO',
        })
        .expect(201);
      const { unidad_id } = await entorno.prisma.contrato.findUniqueOrThrow({
        where: { id: k.id },
        select: { unidad_id: true },
      });
      idDe(
        await e
          .subir('/solicitudes-mantenimiento', k.inquilino)
          .field('unidadId', unidad_id)
          .field('descripcion', 'Gotea la ducha')
          .field('urgencia', 'BAJO')
          .expect(201),
      );
      const { items } = await historia('A', '?limite=50');
      expect(items.filter((i) => i.reconstruido)).toEqual([]);
      const cuantos = (tipo: string) =>
        items.filter((i) => i.tipo === tipo).length;
      expect(
        [
          'CONTRATO_CREADO',
          'CONTRATO_VINCULADO',
          'PAGO_REPORTADO',
          'PAGO_APROBADO',
          'PAGO_ANOTADO',
          'ARREGLO_PEDIDO',
        ].map(cuantos),
      ).toEqual([1, 1, 1, 1, 1, 1]);
      // Cada pago aprobado tiene su recibo, y ninguno sale dos veces.
      expect(cuantos('RECIBO_EMITIDO')).toBe(
        await entorno.prisma.documentoEmitido.count({
          where: { contrato_id: k.id, tipo: 'RECIBO' },
        }),
      );
    });

    it('las dos partes ven lo mismo, menos lo que solo es de una', async () => {
      k = await e.vinculado();
      await entorno.prisma.$transaction((tx) =>
        tx.hecho.create({
          data: {
            arrendador_id: e.arrendadorId,
            contrato_id: k.id,
            tipo: 'CODIGO_ACCESO_REGENERADO',
            actor: 'ARRENDADOR',
            actor_id: e.arrendadorId,
            medio: 'APP',
            ocurrido_en: new Date(),
          },
        }),
      );
      await e.reportar(k).expect(201);
      const mio = (await historia('A')).items;
      const suyo = (await historia('I')).items;
      expect(suyo).toEqual(
        mio.filter((i) => i.tipo !== 'CODIGO_ACCESO_REGENERADO'),
      );
      expect(suyo.length).toBeLessThan(mio.length);
      esperarSinCamposSensibles(mio);
    });

    it('el cursor recorre todo sin repetir ni saltar, con filtro o sin él', async () => {
      await viejo([
        { n: -4, d: 2 },
        { n: -3, d: 25 },
        { n: -2, d: 25 },
      ]);
      await e
        .post(`/contratos/${k.id}/pagos`, {
          monto_centavos: 110,
          fecha: enDias(0),
          medio: 'EFECTIVO',
        })
        .expect(201);
      for (const filtro of ['', '&grupo=PAGOS', '&grupo=CONTRATO']) {
        const todas = (await historia('A', `?limite=50${filtro}`)).items;
        const juntas: EntradaHistoriaDto[] = [];
        let cursor = '';
        for (let i = 0; i < 20; i += 1) {
          const pagina = await historia('A', `?limite=2${filtro}${cursor}`);
          juntas.push(...pagina.items);
          if (!pagina.siguiente_cursor) break;
          cursor = `&cursor=${pagina.siguiente_cursor}`;
        }
        expect(todas.length).toBeGreaterThan(2);
        expect(juntas).toEqual(todas);
      }
      await e.get(`${ruta('A')}/historia?cursor=nada`).expect(400);
      await e.get(`${ruta('A')}/historia?grupo=OTRO`).expect(400);
    });
  });

  describe('cierre', () => {
    beforeEach(() => viejo([{ n: -1, d: 3 }]));

    it('trae el mes con su respaldo, igual para los dos, y solo si ya terminó', async () => {
      const visto = await cierre('A');
      expect(visto).toMatchObject({
        mes: mes(-1),
        arriendo: { estado: 'PAGADO', valor_centavos: 110 },
        pagos: [{ estado: 'APROBADO', con_comprobante: false, recibo: null }],
        servicios: [],
        arreglos: [],
        desacuerdos: [],
        aviso: null,
        conformes: {
          arrendador: { estado: 'SIN_RESPONDER' },
          inquilino: { estado: 'SIN_RESPONDER' },
        },
      });
      expect(await cierre('I')).toEqual(visto);
      expect((await cierre('A', -2)).arreglos).toEqual([
        expect.objectContaining({ urgencia: 'ALTO', estado: 'RESUELTO' }),
      ]);
      const pedir = async (m: string) =>
        codigoDe(await e.get(`${ruta('A')}/meses/${m}/cierre`).expect(400));
      expect(await pedir(mes(0))).toBe('MES_SIN_TERMINAR');
      expect(await pedir(mes(-9))).toBe('MES_FUERA_DEL_CONTRATO');
      expect(await pedir('noviembre')).toBe('VALIDACION');
    });

    it('anular un pago después de aceptarlo hace visible el cambio', async () => {
      const { huella } = await cierre('A');
      await conforme('A', huella).expect(200);
      const aceptado = cuerpo<CierreMesDto>(
        await conforme('I', huella).expect(200),
      );
      expect(aceptado.conformes).toMatchObject({
        arrendador: { estado: 'VIGENTE' },
        inquilino: { estado: 'VIGENTE' },
      });
      expect(aceptado.aviso).toBeNull();

      const pago = aceptado.pagos[0].id;
      // Haberlo aceptado no bloquea nada.
      await e
        .post(`/pagos/${pago}/anular`, { motivo: 'NO_SE_RECIBIO' })
        .expect(200);
      const despues = await cierre('I');
      expect(despues.aviso).toBe('Cambió después de que lo aceptaron.');
      expect(despues.arriendo.estado).toBe('FALTA');
      expect(despues.conformes.inquilino.estado).toBe('CAMBIO');
      expect(codigoDe(await conforme('I', huella).expect(409))).toBe(
        'CIERRE_CAMBIO',
      );
      await conforme('I', despues.huella).expect(200);
      expect((await cierre('A')).conformes).toMatchObject({
        arrendador: { estado: 'CAMBIO' },
        inquilino: { estado: 'VIGENTE' },
      });
    });

    it('aceptar dos veces, o al tiempo, deja un solo hecho', async () => {
      const { huella } = await cierre();
      const juntas = await Promise.all([
        conforme('A', huella),
        conforme('A', huella),
      ]);
      expect(juntas.map((r) => r.status)).toEqual([200, 200]);
      await conforme('A', huella).expect(200);
      expect(
        await entorno.prisma.hecho.count({
          where: { contrato_id: k.id, tipo: 'CIERRE_ACEPTADO' },
        }),
      ).toBe(1);
      const { items } = await historia('I', '?grupo=PAGOS');
      expect(items[0]).toMatchObject({ tipo: 'CIERRE_ACEPTADO' });
    });

    it('un arreglo que se resuelve en otro mes no cambia lo que ese mes fue', async () => {
      const { id } =
        await entorno.prisma.solicitudMantenimiento.findFirstOrThrow({
          where: { arrendador_id: e.arrendadorId },
        });
      await entorno.prisma.solicitudMantenimiento.update({
        where: { id },
        data: { estado: 'PENDIENTE' },
      });
      const { huella } = await cierre('A', -2);
      await conforme('A', huella, -2).expect(200);
      await e
        .patch(`/solicitudes-mantenimiento/${id}/estado`, {
          estado: 'RESUELTO',
        })
        .expect(200);
      const despues = await cierre('A', -2);
      expect(despues.arreglos[0].estado).toBe('PENDIENTE');
      expect(despues.aviso).toBeNull();
    });
  });

  describe('aceptar el cierre con la transacción abierta (SV2)', () => {
    /** Una factura propia y un recibo repartido, los dos con foto y comprobante: cuatro enlaces por firmar. */
    beforeEach(async () => {
      await viejo([{ n: -1, d: 3 }]);
      const { prisma } = entorno;
      const { unidad } = await prisma.contrato.findUniqueOrThrow({
        where: { id: k.id },
        select: { unidad: { select: { id: true, inmueble_id: true } } },
      });
      await prisma.servicioUnidad.createMany({
        data: [
          { servicio: 'LUZ' as const, modo: 'QUIEN_VIVE_AHI' as const },
          { servicio: 'AGUA' as const, modo: 'SE_REPARTE' as const },
        ].map((fila) => ({
          ...fila,
          unidad_id: unidad.id,
          vigente_desde: dia(-3),
          creado_en: dia(-3),
        })),
      });
      const factura = {
        inmueble_id: unidad.inmueble_id,
        mes: dia(-1),
        valor_centavos: 9_000_000,
        subida_por: 'ARRENDADOR' as const,
        creado_en: dia(-1, 8),
        pagada_en: dia(-1, 9),
        pago_anotado_por: 'ARRENDADOR' as const,
        pago_anotado_en: dia(-1, 9),
      };
      await prisma.facturaServicio.create({
        data: {
          ...factura,
          servicio: 'LUZ',
          unidad_id: unidad.id,
          contrato_id: k.id,
          foto_ruta: 'facturas/luz.pdf',
          comprobante_ruta: 'facturas/luz-pago.png',
        },
      });
      await prisma.facturaServicio.create({
        data: {
          ...factura,
          servicio: 'AGUA',
          foto_ruta: 'facturas/agua.pdf',
          comprobante_ruta: 'facturas/agua-pago.png',
          repartos: {
            create: {
              version: 1,
              metodo: 'PARTES_IGUALES',
              huella: 'x',
              creado_en: dia(-1, 8),
              partes: {
                create: {
                  contrato_id: k.id,
                  peso: 1,
                  valor_centavos: 4_500_000,
                  orden: 1,
                  estado: 'POR_DAR',
                },
              },
            },
          },
        },
      });
    });

    const aceptados = () =>
      entorno.prisma.hecho.groupBy({
        by: ['actor'],
        where: { contrato_id: k.id, tipo: 'CIERRE_ACEPTADO' },
        orderBy: { actor: 'asc' },
        _count: true,
      });

    it('diez a la vez, de los dos roles: todas responden, un hecho por rol y sin trabarse', async () => {
      const { huella } = await cierre();
      const inicio = performance.now();
      const respuestas = await Promise.all(
        Array.from({ length: 10 }, (_, i) =>
          conforme(i % 2 ? 'I' : 'A', huella),
        ),
      );
      const tardo = performance.now() - inicio;
      expect(respuestas.map((r) => r.status)).toEqual(Array(10).fill(200));
      expect(await aceptados()).toEqual([
        { actor: 'ARRENDADOR', _count: 1 },
        { actor: 'INQUILINO', _count: 1 },
      ]);
      // Si se esperan entre ellas, nada avanza hasta que vence la transacción, a los 5 s.
      expect(tardo).toBeLessThan(4_000);
    });

    it('con la transacción abierta no firma nada ni usa otra conexión; los enlaces llegan al responder', async () => {
      const { huella } = await cierre();
      const abiertas = new Set<unknown>();
      const mal: string[] = [];
      let transacciones = 0;
      const cliente = Client.prototype as unknown as {
        query: (...args: unknown[]) => unknown;
      };
      const consultar = cliente.query;
      const consultas = jest
        .spyOn(cliente, 'query')
        .mockImplementation(function (this: unknown, ...args: unknown[]) {
          const que = args[0] as string | { text: string };
          const sql = typeof que === 'string' ? que : que.text;
          if (/^BEGIN/i.test(sql)) {
            abiertas.add(this);
            transacciones += 1;
          } else if (/^(COMMIT|ROLLBACK)/i.test(sql)) {
            abiertas.delete(this);
          } else if (abiertas.size > 0 && !abiertas.has(this)) {
            mal.push(`otra conexión: ${sql.slice(0, 80)}`);
          }
          return consultar.apply(this, args);
        });
      const firmar = entorno.bucket.generarUrlFirmada.bind(entorno.bucket) as (
        ruta: string,
      ) => Promise<string>;
      const firmas = jest
        .spyOn(entorno.bucket, 'generarUrlFirmada')
        .mockImplementation((ruta) => {
          if (abiertas.size > 0) mal.push(`firma: ${ruta}`);
          return firmar(ruta);
        });
      try {
        const aceptado = cuerpo<CierreMesDto>(
          await conforme('A', huella).expect(200),
        );
        expect(mal).toEqual([]);
        expect(transacciones).toBe(1);
        expect(firmas).toHaveBeenCalledTimes(4);
        const facturas = aceptado.servicios.flatMap((s) => s.facturas);
        expect(facturas).toHaveLength(2);
        for (const { foto_url, comprobante_url } of facturas) {
          expect([foto_url, comprobante_url]).toEqual([
            expect.stringContaining('https://'),
            expect.stringContaining('https://'),
          ]);
        }
        expect(aceptado.huella).toBe(huella);
      } finally {
        consultas.mockRestore();
        firmas.mockRestore();
      }
    });
  });

  it('los PDF salen por flujo, con su frase, y no se guardan', async () => {
    await viejo([{ n: -1, d: 3 }]);
    const { prisma, bucket } = entorno;
    const antes = [bucket.archivos.size, await prisma.documentoEmitido.count()];
    for (const rol of ['A', 'I'] as const) {
      for (const r of ['historia/pdf', `meses/${mes(-1)}/cierre/pdf`]) {
        const pdf = await e
          .get(`${ruta(rol)}/${r}`, token(rol))
          .buffer(true)
          .parse((res, listo) => {
            const partes: Buffer[] = [];
            res.on('data', (p: Buffer) => partes.push(p));
            res.on('end', () => listo(null, Buffer.concat(partes)));
          })
          .expect(200)
          .expect('Content-Type', 'application/pdf');
        expect(pdf.headers['content-length']).toBeUndefined();
        const contenido = pdf.body as Buffer;
        expect(contenido.subarray(0, 5).toString()).toBe('%PDF-');
        expect(contenido.subarray(-6).toString()).toContain('%%EOF');
      }
    }
    expect([
      bucket.archivos.size,
      await prisma.documentoEmitido.count(),
    ]).toEqual(antes);
  });

  it('nadie ve la historia ni el cierre de otro arriendo', async () => {
    await viejo([{ n: -1, d: 3 }]);
    const otro = await Escenario.crear(entorno.app);
    const vecino = await otro.vinculado();
    const { huella } = await cierre();
    const donde = `meses/${mes(-1)}/cierre`;
    for (const r of ['historia', 'historia/pdf', donde, `${donde}/pdf`]) {
      await otro.get(`${ruta('A')}/${r}`).expect(404);
      await otro.get(`${ruta('I')}/${r}`, vecino.inquilino).expect(404);
      await e.get(`${ruta('A')}/${r}`, k.inquilino).expect(401);
    }
    await otro.post(`${ruta('A')}/${donde}/conforme`, { huella }).expect(404);
    await otro
      .post(`${ruta('I')}/${donde}/conforme`, { huella }, vecino.inquilino)
      .expect(404);
  });
});
