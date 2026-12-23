// Herramientas nuevas del asistente (IA2-BV5 F2) contra la base real: orden, totales y aislamiento.
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { formatearCop } from '../src/asistente/herramientas/formatear-cop';
import { HerramientasAsistenteService } from '../src/asistente/herramientas/herramientas-asistente.service';
import { configurarApp } from '../src/configurar-app';
import { CanalIaFalso } from '../src/ia/canal-falso';
import { CANAL_IA } from '../src/ia/ia.constants';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  autenticarInquilino,
  crearContrato,
  crearInmueble,
  crearInquilino,
  registrarArrendador,
} from './helpers/crear-datos.helper';
import { enDias } from './helpers/fechas.helper';
import { limpiarBd } from './helpers/limpiar-bd';

type Lado = {
  token: string;
  arrendadorId: string;
  unidadId: string;
  contratoId: string;
  inquilinoId: string;
  codigo: string;
};

describe('Herramientas nuevas del asistente (e2e, IA2-BV5)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let herramientas: HerramientasAsistenteService;
  let canal: CanalIaFalso;
  let a: Lado;
  let b: Lado;
  let tokenInquilinoA: string;
  const proveedor = process.env.IA_PROVEEDOR;

  async function crearLado(nombre: string): Promise<Lado> {
    const sufijo = randomUUID().slice(0, 8);
    const cuenta = await registrarArrendador(
      app,
      nombre,
      `hn-${sufijo}@correo.com`,
    );
    const inmueble = await crearInmueble(
      app,
      cuenta.access_token,
      `HN-${sufijo}`,
    );
    const ficha = await crearInquilino(app, cuenta.access_token);
    const contrato = await crearContrato(
      app,
      cuenta.access_token,
      inmueble.unidades[0].id,
      ficha.id,
      { fecha_inicio: enDias(-90) },
    );
    return {
      token: cuenta.access_token,
      arrendadorId: cuenta.arrendador.id,
      unidadId: inmueble.unidades[0].id,
      contratoId: contrato.id,
      inquilinoId: ficha.id,
      codigo: contrato.codigo_acceso!.codigo,
    };
  }
  const solicitud = (
    de: Lado,
    descripcion: string,
    urgencia: 'BAJO' | 'MEDIO' | 'ALTO',
    estado: 'PENDIENTE' | 'EN_PROCESO' | 'RESUELTO',
  ) =>
    prisma.solicitudMantenimiento.create({
      data: {
        arrendador_id: de.arrendadorId,
        unidad_id: de.unidadId,
        inquilino_id: de.inquilinoId,
        descripcion,
        urgencia,
        estado,
        adjunto_ruta: 'solicitudes-mantenimiento/RUTA-SECRETA.png',
      },
    });
  const arr = (de: Lado) => ({
    rol: 'ARRENDADOR' as const,
    arrendadorId: de.arrendadorId,
  });
  const inq = (de: Lado) => ({
    rol: 'INQUILINO' as const,
    inquilinoId: de.inquilinoId,
  });

  beforeAll(async () => {
    process.env.IA_PROVEEDOR = 'falso';
    const modulo = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = modulo.createNestApplication<INestApplication<App>>();
    configurarApp(app);
    await app.init();
    prisma = app.get(PrismaService, { strict: false });
    herramientas = app.get(HerramientasAsistenteService, { strict: false });
    canal = app.get<CanalIaFalso>(CANAL_IA, { strict: false });
    await limpiarBd(prisma);
    a = await crearLado('Arrendador A');
    b = await crearLado('Arrendador B');
    tokenInquilinoA = await autenticarInquilino(
      app,
      a.codigo,
      `hn-i-${randomUUID().slice(0, 8)}@correo.com`,
    );
    await solicitud(a, 'resuelta urgente', 'ALTO', 'RESUELTO');
    await solicitud(a, 'pendiente baja', 'BAJO', 'PENDIENTE');
    await solicitud(a, 'en proceso alta', 'ALTO', 'EN_PROCESO');
    await solicitud(b, 'AJENA-B', 'ALTO', 'PENDIENTE');
  }, 120_000);

  beforeEach(() => canal.reiniciar());

  afterAll(async () => {
    await app?.close();
    if (proveedor === undefined) delete process.env.IA_PROVEEDOR;
    else process.env.IA_PROVEEDOR = proveedor;
  });

  const descripciones = (r: { datos?: Record<string, unknown> }) =>
    (r.datos?.solicitudes as { descripcion: string }[]).map(
      (s) => s.descripcion,
    );

  it('solicitudes: abiertas primero y las urgentes arriba; solo las del arrendador del token; sin rutas', async () => {
    const r = await herramientas.ejecutar(
      'solicitudes_mantenimiento',
      {},
      arr(a),
    );
    expect(descripciones(r)).toEqual([
      'en proceso alta',
      'pendiente baja',
      'resuelta urgente',
    ]);
    expect(r.datos).toMatchObject({ total: 3, abiertas: 2, urgentes: 1 });
    expect(JSON.stringify(r)).not.toMatch(/RUTA-SECRETA|AJENA-B|3009876543/);
    const filtrada = await herramientas.ejecutar(
      'solicitudes_mantenimiento',
      { estado: 'RESUELTO' },
      arr(a),
    );
    expect(descripciones(filtrada)).toEqual(['resuelta urgente']);
    expect(filtrada.datos).toMatchObject({ total: 1 });
  });

  it('solicitudes: máximo 10 y el total real', async () => {
    await prisma.solicitudMantenimiento.createMany({
      data: Array.from({ length: 12 }, (_, i) => ({
        arrendador_id: b.arrendadorId,
        unidad_id: b.unidadId,
        inquilino_id: b.inquilinoId,
        descripcion: `B ${i}`,
        urgencia: 'MEDIO' as const,
      })),
    });
    const r = await herramientas.ejecutar(
      'solicitudes_mantenimiento',
      {},
      arr(b),
    );
    expect(descripciones(r)).toHaveLength(10);
    expect(descripciones(r)[0]).toBe('AJENA-B');
    expect(r.datos).toMatchObject({ total: 13 });
  });

  it('mis_solicitudes: solo las propias y con contrato vinculado; un contrato ajeno, sin vincular o inexistente es el mismo NO_ENCONTRADO', async () => {
    const r = await herramientas.ejecutar('mis_solicitudes', {}, inq(a));
    expect(descripciones(r)).toHaveLength(3);
    expect(JSON.stringify(r)).not.toContain('AJENA-B');
    const suyo = await herramientas.ejecutar(
      'mis_solicitudes',
      { contrato_id: a.contratoId },
      inq(a),
    );
    expect(suyo.datos).toMatchObject({ total: 3 });
    // El inquilino B no ha vinculado su contrato: no ve nada.
    expect(
      (await herramientas.ejecutar('mis_solicitudes', {}, inq(b))).datos,
    ).toMatchObject({
      total: 0,
    });
    for (const [id, quien] of [
      [b.contratoId, a],
      [b.contratoId, b],
      [randomUUID(), a],
    ] as const) {
      expect(
        await herramientas.ejecutar(
          'mis_solicitudes',
          { contrato_id: id },
          inq(quien),
        ),
      ).toEqual({
        ok: false,
        error: 'NO_ENCONTRADO',
      });
    }
  });

  it('inmuebles_y_unidades: solo los propios, con canon base y estado', async () => {
    const r = await herramientas.ejecutar('inmuebles_y_unidades', {}, arr(a));
    expect(r.datos).toMatchObject({
      total: 1,
      total_unidades: 1,
      unidades_libres: 0,
    });
    expect(JSON.stringify(r)).toContain(a.unidadId);
    expect(JSON.stringify(r)).toContain('EN_MORA');
    expect(JSON.stringify(r)).not.toContain(b.unidadId);
  });

  it('ingresos_del_anio: las mismas cifras de GET /arrendadores/panel, sin lo ajeno', async () => {
    for (const [de, monto] of [
      [a, 123_456_00],
      [b, 999_999_00],
    ] as const) {
      await prisma.pago.create({
        data: {
          arrendador_id: de.arrendadorId,
          contrato_id: de.contratoId,
          monto_centavos: monto,
          fecha_reportada: new Date(enDias(0)),
          periodo: new Date(`${enDias(0).slice(0, 7)}-01`),
          estado: 'APROBADO',
        },
      });
    }
    const r = await herramientas.ejecutar('ingresos_del_anio', {}, arr(a));
    const panel = await request(app.getHttpServer())
      .get('/arrendadores/panel')
      .set('Authorization', `Bearer ${a.token}`)
      .expect(200);
    const { anio } = panel.body as {
      anio: { total_actual_centavos: number; anio: number };
    };
    expect(anio.total_actual_centavos).toBe(123_456_00);
    expect(r.datos).toMatchObject({
      anio: anio.anio,
      total_anio_cop: '$123.456',
      total_anio_anterior_cop: '$0',
    });
    expect(JSON.stringify(r)).not.toContain('999.999');
  });

  it('tope_legal_unidad: falta el avalúo en la propia; la ajena y la inexistente son NO_ENCONTRADO', async () => {
    const propia = await herramientas.ejecutar(
      'tope_legal_unidad',
      { unidad_id: a.unidadId },
      arr(a),
    );
    expect(propia.datos).toMatchObject({ tope_cop: null });
    expect(propia.datos?.motivo).toBeTruthy();
    for (const id of [b.unidadId, randomUUID()]) {
      expect(
        await herramientas.ejecutar(
          'tope_legal_unidad',
          { unidad_id: id },
          arr(a),
        ),
      ).toEqual({
        ok: false,
        error: 'NO_ENCONTRADO',
      });
    }
  });

  it('por HTTP, un inquilino que pide el tope no lo obtiene (ni con el id de su unidad)', async () => {
    canal.configurar('asistente-paso', [
      {
        tipo: 'USAR_HERRAMIENTA',
        herramienta: 'tope_legal_unidad',
        parametros: { unidad_id: a.unidadId },
      },
      {
        tipo: 'RESPONDER',
        texto: 'Esa información no está disponible en tu perfil.',
      },
    ]);
    const r = await request(app.getHttpServer())
      .post('/asistente/mensaje')
      .set('Authorization', `Bearer ${tokenInquilinoA}`)
      .send({ mensaje: '¿Cuál es el máximo legal de mi arriendo?' })
      .expect(200);
    expect(r.body).toMatchObject({ herramientas_usadas: [], acciones: [] });
    expect(canal.llamadas[1].texto).toContain('HERRAMIENTA_NO_DISPONIBLE');
    expect(canal.llamadas.map((l) => l.texto).join()).not.toMatch(
      /tope_cop|avalúo/i,
    );
  });

  describe('RESUMEN_INICIAL (F3)', () => {
    const preguntar = (token: string, mensaje: string) =>
      request(app.getHttpServer())
        .post('/asistente/mensaje')
        .set('Authorization', `Bearer ${token}`)
        .send({ mensaje })
        .expect(200);
    const resumen = () => {
      const lineas = (canal.llamadas[0].texto ?? '').split('\n');
      const i = lineas.findIndex((l) => l.startsWith('=== RESUMEN_INICIAL'));
      return JSON.parse(lineas[i + 1]) as {
        recaudo: { sin_reportar_cop: string };
        mora: { total_cop: string };
        contratos: { saldo_en_mora_cop: string }[];
      };
    };
    /** Un modelo que copia la cifra que ve, como se le pide. */
    const copiar = (cifra: () => string, fuentes: string[]) =>
      canal.configurar('asistente-paso', () => ({
        tipo: 'RESPONDER',
        texto: `Son ${cifra()}.`,
        fuentes,
      }));

    it('«¿Cuánto me falta por cobrar este mes?»: la cifra del panel, en UNA llamada y sin herramientas', async () => {
      copiar(() => resumen().recaudo.sin_reportar_cop, ['recaudo']);
      const r = await preguntar(
        a.token,
        '¿Cuánto me falta por cobrar este mes?',
      );
      const panel = await request(app.getHttpServer())
        .get('/arrendadores/panel')
        .set('Authorization', `Bearer ${a.token}`)
        .expect(200);
      const { recaudo } = panel.body as {
        recaudo: { sin_reportar_centavos: number };
      };
      expect(r.body).toEqual({
        respuesta: `Son ${formatearCop(recaudo.sin_reportar_centavos)}.`,
        acciones: [],
        herramientas_usadas: [],
        calculado_en: expect.any(String) as string,
        tarjetas: [
          expect.objectContaining({
            tipo: 'CIFRAS',
            filas: expect.arrayContaining([
              expect.objectContaining({
                etiqueta: 'Sin reportar',
                valor_centavos: recaudo.sin_reportar_centavos,
              }),
            ]) as unknown[],
          }),
        ],
        fuentes_legales: [],
        emergencia: false,
        borrador: null,
      });
      expect(canal.llamadas).toHaveLength(1);
    });

    it('el del arrendador trae sus morosos con botón y nada del otro arrendador', async () => {
      copiar(() => resumen().mora.total_cop, ['mora']);
      const r = await preguntar(a.token, '¿Quién me debe?');
      const { acciones } = r.body as {
        acciones: { etiqueta: string; destino: { contratoId: string } }[];
      };
      expect(acciones.map((x) => x.destino.contratoId)).toEqual([a.contratoId]);
      expect(acciones[0].etiqueta).toMatch(/^Cuenta de Inquilino · /);
      const texto = canal.llamadas[0].texto ?? '';
      expect(texto).not.toContain(b.contratoId);
      expect(texto).not.toMatch(/3009876543|@correo\.com|https?:/);
    });

    it('el del inquilino trae solo su contrato, sin datos del arrendador ni el tope', async () => {
      copiar(() => resumen().contratos[0].saldo_en_mora_cop, ['contratos']);
      const r = await preguntar(tokenInquilinoA, '¿Cuánto debo?');
      expect(canal.llamadas).toHaveLength(1);
      expect((r.body as { acciones: object[] }).acciones).toMatchObject([
        { destino: { objeto: 'ESTADO_CUENTA', contratoId: a.contratoId } },
      ]);
      const texto = canal.llamadas[0].texto ?? '';
      expect(texto).not.toContain(b.contratoId);
      expect(texto).not.toMatch(/tope|aval[uú]o|recaudo|Arrendador A/i);
    });
  });
});
