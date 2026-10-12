import { HttpStatus, INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configurarApp } from '../src/configurar-app';
import { PrismaService } from '../src/prisma/prisma.service';
import {
  autenticarInquilino,
  CEDULA_ARRENDADOR_PRUEBA,
  crearContrato,
  crearInmueble,
  crearInquilino,
  registrarArrendador,
} from './helpers/crear-datos.helper';
import { enDias } from './helpers/fechas.helper';
import { limpiarBd } from './helpers/limpiar-bd';
import { esperarSinCamposSensibles } from './helpers/sin-campos-sensibles';

// Recaudo visible u oculto según el estado del contrato y su deuda (regla 11 ampliada en P1-B1), el
// arrendador en el detalle del inquilino (B-89) y el panel de un contrato cerrado (B-88). Con reloj
// falso: todas las fechas son relativas a este "hoy", nunca al día en que se corra.
const AHORA = new Date('2027-03-15T17:00:00.000Z');
function instalarReloj(): void {
  jest.useFakeTimers({
    now: AHORA,
    advanceTimers: true,
    doNotFake: [
      'hrtime',
      'nextTick',
      'performance',
      'queueMicrotask',
      'requestAnimationFrame',
      'cancelAnimationFrame',
      'requestIdleCallback',
      'cancelIdleCallback',
      'setImmediate',
      'clearImmediate',
      'setInterval',
      'clearInterval',
      'setTimeout',
      'clearTimeout',
    ],
  });
}

const OK: number = HttpStatus.OK;
const NO_ENCONTRADO: number = HttpStatus.NOT_FOUND;

const LLAVE = '3001234567';
const DATOS_RECAUDO = 'Bancolombia ahorros 123456789';

type Caso = 'ACTIVO' | 'VENCIDO' | 'TERMINADO' | 'PROGRAMADO';

interface PeriodoCuenta {
  periodo: string;
  fechaLimite: string;
  canonVigenteCentavos: number;
  estado: string;
  montoAprobadoCentavos: number;
}

interface PeriodoVencido {
  periodo: string;
  fecha_limite: string;
  monto_centavos: number;
  estado: string;
  referencia: string;
}

interface ResumenVencidos {
  cantidad: number;
  total_pendiente_centavos: number;
  periodos: PeriodoVencido[];
}

interface Detalle {
  datos_recaudo: string | null;
  arrendador: { nombre: string; telefono: string; llave_breb: string | null };
  [clave: string]: unknown;
}

/** Todas las claves de un JSON, a cualquier profundidad. */
function clavesDe(valor: unknown, acumulado: string[] = []): string[] {
  if (Array.isArray(valor)) {
    valor.forEach((v) => clavesDe(v, acumulado));
  } else if (valor !== null && typeof valor === 'object') {
    for (const [clave, hijo] of Object.entries(valor)) {
      acumulado.push(clave);
      clavesDe(hijo, acumulado);
    }
  }
  return acumulado;
}

describe('Recaudo visible y panel de contrato cerrado (e2e, P1-B1)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let contador = 0;

  beforeEach(async () => {
    instalarReloj();
    prisma = new PrismaService();
    await prisma.$connect();
    await limpiarBd(prisma);
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    configurarApp(app);
    await app.init();
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await app.close();
    await prisma.$disconnect();
  });

  afterAll(async () => {
    jest.useRealTimers();
    await prisma.$connect();
    await limpiarBd(prisma);
    await prisma.$disconnect();
  });

  const get = (token: string, ruta: string) =>
    request(app.getHttpServer())
      .get(ruta)
      .set('Authorization', `Bearer ${token}`);

  const estadoCuentaArrendador = async (arr: string, contratoId: string) =>
    (
      (await get(arr, `/contratos/${contratoId}/estado-cuenta`).expect(OK))
        .body as { periodos: PeriodoCuenta[] }
    ).periodos;

  const enMora = (periodos: PeriodoCuenta[]) =>
    periodos.filter((p) => p.estado === 'VENCIDO' || p.estado === 'PARCIAL');

  const pendiente = (p: PeriodoCuenta) =>
    Math.max(0, p.canonVigenteCentavos - p.montoAprobadoCentavos);

  /** Arrendador con llave, su contrato y el inquilino con cuenta; luego deja el contrato en `caso`. */
  async function montar(caso: Caso, conDeuda: boolean) {
    contador += 1;
    const registro = await registrarArrendador(
      app,
      `Arrendador recaudo ${contador}`,
      `recaudo-${contador}@correo.com`,
    );
    const arr = registro.access_token;
    await request(app.getHttpServer())
      .patch('/arrendadores/perfil')
      .set('Authorization', `Bearer ${arr}`)
      .send({ llave_breb: LLAVE })
      .expect(OK);

    const ficha = await crearInquilino(app, arr);
    const inmueble = await crearInmueble(app, arr, `RECAUDO-${contador}`);
    const programado = caso === 'PROGRAMADO';
    const contrato = await crearContrato(
      app,
      arr,
      inmueble.unidades[0].id,
      ficha.id,
      programado
        ? { fecha_inicio: enDias(10), fecha_fin: enDias(375) }
        : { fecha_inicio: enDias(-75), fecha_fin: enDias(290) },
    );
    const inq = await autenticarInquilino(
      app,
      contrato.codigo_acceso?.codigo ?? '',
      `recaudo-inq-${contador}@correo.com`,
    );

    // Lo que el contrato debía antes de cerrarse (ACTIVO, sin pagos): sirve para ver que el cierre
    // recorta la deuda.
    const deudaAntesDeCerrar =
      caso === 'VENCIDO' || caso === 'TERMINADO'
        ? enMora(await estadoCuentaArrendador(arr, contrato.id)).length
        : 0;

    if (caso === 'VENCIDO') {
      await prisma.contrato.update({
        where: { id: contrato.id },
        data: { estado: 'VENCIDO', fecha_fin: new Date(enDias(-2)) },
      });
    }
    if (caso === 'TERMINADO') {
      await prisma.contrato.update({
        where: { id: contrato.id },
        data: {
          estado: 'TERMINADO_ANTICIPADAMENTE',
          terminacionAnticipadaSolicitada: true,
          terminacionAnticipadaSolicitadaPor: 'ARRENDADOR',
          terminacionAnticipadaSolicitadaEn: new Date(),
          terminacionAnticipadaMotivo: 'Mutuo acuerdo',
          terminacionAnticipadaConfirmadaEn: new Date(),
          terminacion_fecha_efectiva: new Date(enDias(-40)),
          terminacion_confirmada_por: 'INQUILINO',
        },
      });
    }

    if ((caso === 'VENCIDO' || caso === 'TERMINADO') && !conDeuda) {
      for (const p of await estadoCuentaArrendador(arr, contrato.id)) {
        await prisma.pago.create({
          data: {
            arrendador_id: registro.arrendador.id,
            contrato_id: contrato.id,
            monto_centavos: p.canonVigenteCentavos,
            fecha_reportada: new Date(p.fechaLimite),
            periodo: new Date(p.periodo),
            estado: 'APROBADO',
          },
        });
      }
    }

    return {
      arr,
      inq,
      contratoId: contrato.id,
      codigo: contrato.codigo_acceso?.codigo ?? '',
      arrendadorId: registro.arrendador.id,
      deudaAntesDeCerrar,
    };
  }

  const MATRIZ: Array<[string, Caso, boolean, boolean]> = [
    ['ACTIVO', 'ACTIVO', false, true],
    ['VENCIDO con deuda', 'VENCIDO', true, true],
    ['VENCIDO sin deuda', 'VENCIDO', false, false],
    ['TERMINADO con deuda', 'TERMINADO', true, true],
    ['TERMINADO sin deuda', 'TERMINADO', false, false],
    ['PROGRAMADO', 'PROGRAMADO', false, false],
  ];

  describe('recaudo visible u oculto (detalle, alias y vinculación)', () => {
    it.each(MATRIZ)(
      '%s → recaudo visible: %s',
      async (_nombre, caso, conDeuda, visible) => {
        const { inq, contratoId, codigo } = await montar(caso, conDeuda);

        const detalle = (
          await get(inq, `/inquilino/contratos/${contratoId}`).expect(OK)
        ).body as Detalle;
        expect(detalle.datos_recaudo).toBe(visible ? DATOS_RECAUDO : null);
        expect(detalle.arrendador.llave_breb).toBe(visible ? LLAVE : null);

        const alias = (await get(inq, '/inquilino/mi-contrato').expect(OK))
          .body as Detalle;
        expect(alias.datos_recaudo).toBe(visible ? DATOS_RECAUDO : null);
        expect(alias.arrendador.llave_breb).toBe(visible ? LLAVE : null);

        const vinculacion = await request(app.getHttpServer())
          .post('/inquilino/contratos/vincular')
          .set('Authorization', `Bearer ${inq}`)
          .send({ codigo })
          .expect(OK);
        expect(
          (vinculacion.body as { datos_recaudo: string | null }).datos_recaudo,
        ).toBe(visible ? DATOS_RECAUDO : null);
      },
    );

    it('CANCELADO → 404 como hoy, en el detalle, el alias y la vinculación', async () => {
      const { inq, contratoId, codigo } = await montar('PROGRAMADO', false);
      await prisma.contrato.update({
        where: { id: contratoId },
        data: { estado: 'CANCELADO', cancelado_en: new Date() },
      });
      await get(inq, `/inquilino/contratos/${contratoId}`).expect(
        NO_ENCONTRADO,
      );
      await get(inq, '/inquilino/mi-contrato').expect(NO_ENCONTRADO);
      await request(app.getHttpServer())
        .post('/inquilino/contratos/vincular')
        .set('Authorization', `Bearer ${inq}`)
        .send({ codigo })
        .expect(NO_ENCONTRADO);
    });

    it('un VENCIDO con deuda que se paga por completo deja de mostrar el recaudo', async () => {
      const { arr, inq, contratoId, arrendadorId } = await montar(
        'VENCIDO',
        true,
      );
      const visible = (
        await get(inq, `/inquilino/contratos/${contratoId}`).expect(OK)
      ).body as Detalle;
      expect(visible.datos_recaudo).toBe(DATOS_RECAUDO);

      for (const p of enMora(await estadoCuentaArrendador(arr, contratoId))) {
        await prisma.pago.create({
          data: {
            arrendador_id: arrendadorId,
            contrato_id: contratoId,
            monto_centavos: pendiente(p),
            fecha_reportada: new Date(p.fechaLimite),
            periodo: new Date(p.periodo),
            estado: 'APROBADO',
          },
        });
      }
      const oculto = (
        await get(inq, `/inquilino/contratos/${contratoId}`).expect(OK)
      ).body as Detalle;
      expect(oculto.datos_recaudo).toBeNull();
      expect(oculto.arrendador.llave_breb).toBeNull();
    });
  });

  describe('arrendador en el detalle del inquilino (B-89)', () => {
    it('trae { nombre, telefono, llave_breb } y nada más del arrendador', async () => {
      const { inq, contratoId } = await montar('ACTIVO', false);
      const cuerpo = (
        await get(inq, `/inquilino/contratos/${contratoId}`).expect(OK)
      ).body as Detalle;
      expect(cuerpo.arrendador).toEqual({
        nombre: expect.stringContaining('Arrendador recaudo') as string,
        telefono: '3001234567',
        llave_breb: LLAVE,
      });
      expect(Object.keys(cuerpo.arrendador).sort()).toEqual([
        'llave_breb',
        'nombre',
        'telefono',
      ]);
    });

    it('en todo el cuerpo no aparecen correo, cédula, contrasena_hash ni claves *_ruta del arrendador', async () => {
      const { inq, contratoId } = await montar('ACTIVO', false);
      for (const ruta of [
        `/inquilino/contratos/${contratoId}`,
        '/inquilino/mi-contrato',
      ]) {
        const cuerpo = (await get(inq, ruta).expect(OK)).body as unknown;
        esperarSinCamposSensibles(cuerpo);
        const claves = clavesDe(cuerpo);
        for (const prohibida of [
          'correo',
          'cedula',
          'contrasena_hash',
          'foto_cedula_nit_url',
        ]) {
          expect(claves).not.toContain(prohibida);
        }
        const texto = JSON.stringify(cuerpo);
        expect(texto).not.toContain('@correo.com');
        expect(texto).not.toContain(CEDULA_ARRENDADOR_PRUEBA);
      }
    });

    it('sin llave guardada, arrendador.llave_breb es null aunque el recaudo sea visible', async () => {
      const { arr, inq, contratoId } = await montar('ACTIVO', false);
      await request(app.getHttpServer())
        .patch('/arrendadores/perfil')
        .set('Authorization', `Bearer ${arr}`)
        .send({ llave_breb: null })
        .expect(OK);
      const cuerpo = (
        await get(inq, `/inquilino/contratos/${contratoId}`).expect(OK)
      ).body as Detalle;
      expect(cuerpo.datos_recaudo).toBe(DATOS_RECAUDO);
      expect(cuerpo.arrendador.llave_breb).toBeNull();
    });

    it('un contrato ajeno o sin vincular responde 404', async () => {
      const uno = await montar('ACTIVO', false);
      const otro = await montar('ACTIVO', false);
      // Ajeno: el inquilino de otro arrendador.
      await get(otro.inq, `/inquilino/contratos/${uno.contratoId}`).expect(
        NO_ENCONTRADO,
      );

      // Sin vincular: segundo contrato de la misma persona, cuyo código aún no se usa.
      const ficha = await prisma.contrato.findUniqueOrThrow({
        where: { id: uno.contratoId },
        select: { inquilino_id: true },
      });
      const inmueble = await crearInmueble(app, uno.arr, 'SIN-VINCULAR');
      const sinVincular = await crearContrato(
        app,
        uno.arr,
        inmueble.unidades[0].id,
        ficha.inquilino_id,
      );
      await get(uno.inq, `/inquilino/contratos/${sinVincular.id}`).expect(
        NO_ENCONTRADO,
      );
    });
  });

  describe('panel de un contrato cerrado (B-88)', () => {
    const panel = async (inq: string, contratoId: string) =>
      (await get(inq, `/inquilino/contratos/${contratoId}/panel`).expect(OK))
        .body as {
        contratoFinalizado: boolean;
        estado: string;
        periodos_vencidos: ResumenVencidos;
        [clave: string]: unknown;
      };

    it('VENCIDO con deuda: conserva contratoFinalizado y estado y suma periodos_vencidos con referencia', async () => {
      const { arr, inq, contratoId } = await montar('VENCIDO', true);
      const esperados = enMora(await estadoCuentaArrendador(arr, contratoId));
      expect(esperados.length).toBeGreaterThan(0);

      const cuerpo = await panel(inq, contratoId);
      expect(cuerpo.contratoFinalizado).toBe(true);
      expect(cuerpo.estado).toBe('VENCIDO');
      expect(Object.keys(cuerpo).sort()).toEqual([
        'contratoFinalizado',
        'estado',
        'periodos_vencidos',
        'puntualidad',
      ]);
      expect(cuerpo.periodos_vencidos.cantidad).toBe(esperados.length);
      expect(cuerpo.periodos_vencidos.total_pendiente_centavos).toBe(
        esperados.reduce((suma, p) => suma + pendiente(p), 0),
      );
      expect(
        cuerpo.periodos_vencidos.periodos.map((p) => p.periodo.slice(0, 10)),
      ).toEqual(esperados.map((p) => p.periodo.slice(0, 10)));
      for (const p of cuerpo.periodos_vencidos.periodos) {
        expect(p.referencia).toMatch(/^REF-[0-9A-Z]{5}-[0-9A-Z]{5}$/);
        expect(['VENCIDO', 'PARCIAL']).toContain(p.estado);
      }
    });

    it('VENCIDO sin deuda: periodos_vencidos vacío y en cero', async () => {
      const { inq, contratoId } = await montar('VENCIDO', false);
      const cuerpo = await panel(inq, contratoId);
      expect(cuerpo.contratoFinalizado).toBe(true);
      expect(cuerpo.periodos_vencidos).toEqual({
        cantidad: 0,
        total_pendiente_centavos: 0,
        periodos: [],
      });
    });

    it('TERMINADO con deuda: respeta la fecha de terminación efectiva (no cuenta lo posterior)', async () => {
      const { arr, inq, contratoId, deudaAntesDeCerrar } = await montar(
        'TERMINADO',
        true,
      );
      const esperados = enMora(await estadoCuentaArrendador(arr, contratoId));
      const cuerpo = await panel(inq, contratoId);

      expect(cuerpo.estado).toBe('TERMINADO_ANTICIPADAMENTE');
      expect(cuerpo.periodos_vencidos.cantidad).toBe(esperados.length);
      expect(cuerpo.periodos_vencidos.cantidad).toBeGreaterThan(0);
      // Sin la terminación el contrato debería más períodos: el cierre los recorta.
      expect(cuerpo.periodos_vencidos.cantidad).toBeLessThan(
        deudaAntesDeCerrar,
      );
      // Ningún período empieza después del mes de la fecha efectiva (hoy − 40 días).
      const mesEfectivo = enDias(-40).slice(0, 7);
      for (const p of cuerpo.periodos_vencidos.periodos) {
        expect(p.periodo.slice(0, 7) <= mesEfectivo).toBe(true);
      }
    });

    it('TERMINADO sin deuda: periodos_vencidos vacío', async () => {
      const { inq, contratoId } = await montar('TERMINADO', false);
      expect((await panel(inq, contratoId)).periodos_vencidos).toEqual({
        cantidad: 0,
        total_pendiente_centavos: 0,
        periodos: [],
      });
    });

    it('el alias mi-panel conserva su respuesta de contrato cerrado con la deuda', async () => {
      const { inq } = await montar('VENCIDO', true);
      const cuerpo = (await get(inq, '/inquilino/mi-panel').expect(OK))
        .body as {
        contratoFinalizado: boolean;
        periodos_vencidos: ResumenVencidos;
      };
      expect(cuerpo.contratoFinalizado).toBe(true);
      expect(cuerpo.periodos_vencidos.cantidad).toBeGreaterThan(0);
    });

    it('el panel ACTIVO no cambia su forma: mismas claves y mismos valores; solo suma referencia y la lista', async () => {
      const { arr, inq, contratoId } = await montar('ACTIVO', false);
      const esperados = enMora(await estadoCuentaArrendador(arr, contratoId));
      const cuerpo = (
        await get(inq, `/inquilino/contratos/${contratoId}/panel`).expect(OK)
      ).body as {
        proximo_periodo: PeriodoVencido | null;
        periodos_vencidos: ResumenVencidos;
        [clave: string]: unknown;
      };
      expect(Object.keys(cuerpo).sort()).toEqual([
        'canon_vigente_centavos',
        'contrato_id',
        'dias_restantes',
        'estado',
        'estado_pago',
        'fecha_fin',
        'periodos_vencidos',
        'proximo_periodo',
        'puntualidad',
      ]);
      expect(cuerpo.estado).toBe('ACTIVO');
      expect(cuerpo.estado_pago).toBe('en_mora');
      expect(Object.keys(cuerpo.periodos_vencidos).sort()).toEqual([
        'cantidad',
        'periodos',
        'total_pendiente_centavos',
      ]);
      expect(cuerpo.periodos_vencidos.cantidad).toBe(esperados.length);
      expect(cuerpo.periodos_vencidos.total_pendiente_centavos).toBe(
        esperados.reduce((suma, p) => suma + pendiente(p), 0),
      );
      expect(cuerpo.proximo_periodo).not.toBeNull();
      expect(Object.keys(cuerpo.proximo_periodo ?? {}).sort()).toEqual([
        'estado',
        'fecha_limite',
        'monto_centavos',
        'periodo',
        'referencia',
      ]);
    });

    it('PROGRAMADO y su forma no cambian', async () => {
      const { inq, contratoId } = await montar('PROGRAMADO', false);
      const cuerpo = (
        await get(inq, `/inquilino/contratos/${contratoId}/panel`).expect(OK)
      ).body as Record<string, unknown>;
      expect(cuerpo).toEqual({
        contratoFinalizado: false,
        programado: true,
        estado: 'PROGRAMADO',
        fecha_inicio: `${enDias(10)}T00:00:00.000Z`,
        fecha_fin: `${enDias(375)}T00:00:00.000Z`,
      });
    });

    it('un contrato ajeno responde 404 también en el panel', async () => {
      const uno = await montar('VENCIDO', true);
      const otro = await montar('VENCIDO', true);
      await get(
        otro.inq,
        `/inquilino/contratos/${uno.contratoId}/panel`,
      ).expect(NO_ENCONTRADO);
    });
  });
});
