// Cuánto gasta el asistente (BK1 F8), sin modelo real. El modelo se simula: pide la herramienta que serviría si el
// servidor se la ofrece y, si no, responde. Con MOSTRAR_GASTO=1 imprime la tabla del reporte.
import { INestApplication } from '@nestjs/common';
import { App } from 'supertest/types';
import type { RespuestaAsistente } from '../src/asistente/asistente.service';
import { CanalIaFalso } from '../src/ia/canal-falso';
import type { SolicitudCanal } from '../src/ia/canal-ia.interface';
import { CANAL_IA } from '../src/ia/ia.constants';
import { PrismaService } from '../src/prisma/prisma.service';
import { levantarApp } from './helpers/app-de-prueba';
import { Escenario } from './helpers/escenario';
import { enDias } from './helpers/fechas.helper';

/** [pregunta, herramienta que pediría un modelo razonable, llamadas máximas, caracteres máximos] */
type Caso = [string, string | null, number, number];

const ARRENDADOR: Caso[] = [
  ['¿Quién me debe?', 'resumen_panel', 1, 8_000],
  ['¿Cuánto me falta por cobrar este mes?', null, 1, 8_000],
  ['¿Cómo me fue este año?', 'ingresos_del_anio', 0, 0],
  ['¿Qué unidades tengo libres?', 'inmuebles_y_unidades', 0, 0],
  ['Prepara los cobros', 'preparar_cobros', 0, 0],
  ['¿Cuánto puedo subir el arriendo?', 'consultar_base_legal', 2, 18_000],
];
const INQUILINO: Caso[] = [
  ['¿Cuánto debo?', null, 1, 7_000],
  ['¿Cuándo es mi próximo pago?', 'mi_estado_de_cuenta', 0, 0],
  ['¿Cuándo se acaba mi contrato?', 'mis_contratos', 2, 14_000],
  ['Muéstrame mis recibos', 'mis_recibos', 2, 14_000],
  ['¿Con cuánto tiempo aviso que me voy?', 'consultar_base_legal', 0, 0],
  ['Se dañó la llave del lavaplatos', 'preparar_arreglo', 1, 7_000],
];

describe('Gasto del asistente (BK1 F8)', () => {
  let app: INestApplication<App>;
  let canal: CanalIaFalso;
  let e: Escenario;
  let inquilino: string;
  let contratoId: string;
  const antes = { ...process.env };
  const tabla: string[] = [];

  beforeAll(async () => {
    process.env.IA_PROVEEDOR = 'falso';
    process.env.IA_CUOTA_USUARIO_DIA = '100000';
    process.env.IA_CUOTA_GLOBAL_DIA = '100000';
    const entorno = await levantarApp();
    app = entorno.app;
    canal = app.get<CanalIaFalso>(CANAL_IA, { strict: false });
    e = await Escenario.crear(app);
    const v = await e.vinculado({ fecha_inicio: enDias(-120) });
    inquilino = v.inquilino;
    contratoId = v.id;
  }, 120_000);

  afterAll(async () => {
    if (process.env.MOSTRAR_GASTO) process.stdout.write(tabla.join('\n'));
    await app.close();
    process.env = antes;
  });

  beforeEach(() => canal.reiniciar());

  /** Lo que haría el modelo: la herramienta, si se la ofrecen; con el resultado (o sin ella), responder. */
  const comoModelo =
    (pregunta: string, herramienta: string | null) => (s: SolicitudCanal) => {
      const yaTiene = s.texto?.includes('=== RESULTADOS_HERRAMIENTAS');
      const ofrecida = s.instruccionSistema.includes(`- ${herramienta}:`);
      if (!herramienta || yaTiene || !ofrecida) {
        return { tipo: 'RESPONDER', texto: 'Listo.' };
      }
      const parametros = ['mi_estado_de_cuenta', 'mis_recibos'].includes(
        herramienta,
      )
        ? { contrato_id: contratoId }
        : herramienta === 'consultar_base_legal'
          ? { consulta: pregunta }
          : herramienta === 'preparar_arreglo'
            ? { descripcion: pregunta }
            : {};
      return { tipo: 'USAR_HERRAMIENTA', herramienta, parametros };
    };

  const gastar = async (
    rol: string,
    token: string,
    [pregunta, herramienta]: Caso,
    historial?: object[],
  ) => {
    canal.configurar('asistente-paso', comoModelo(pregunta, herramienta));
    const respuesta = await e
      .post('/asistente/mensaje', { mensaje: pregunta, historial }, token)
      .expect(200);
    const caracteres = canal.llamadas.reduce(
      (n, l) => n + l.instruccionSistema.length + (l.texto?.length ?? 0),
      0,
    );
    const llamadas = canal.llamadas.length;
    tabla.push(
      `| ${rol} | ${pregunta}${historial ? ' (10 turnos antes)' : ''} | ${llamadas} | ${caracteres} |`,
    );
    return {
      body: respuesta.body as RespuestaAsistente,
      llamadas,
      caracteres,
    };
  };

  describe.each([
    ['ARRENDADOR', ARRENDADOR],
    ['INQUILINO', INQUILINO],
  ] as const)('%s', (rol, casos) => {
    it.each(casos)('«%s»', async (...caso) => {
      const g = await gastar(
        rol,
        rol === 'ARRENDADOR' ? e.token : inquilino,
        caso,
      );
      const [, , maximoLlamadas, maximoCaracteres] = caso;
      expect(g.llamadas).toBeLessThanOrEqual(maximoLlamadas);
      expect(g.caracteres).toBeLessThanOrEqual(maximoCaracteres);
    });
  });

  it('una conversación larga no crece sin límite', async () => {
    const historial = Array.from({ length: 10 }, (_, i) => ({
      autor: i % 2 ? 'ASISTENTE' : 'USUARIO',
      texto: `turno ${i} ${'palabra '.repeat(110)}`,
    }));
    const g = await gastar(
      'ARRENDADOR',
      e.token,
      ['¿Y este mes?', null, 1, 0],
      historial,
    );
    expect(g.caracteres).toBeLessThanOrEqual(11_000);
  });

  it('la forma de la respuesta directa es la de siempre', async () => {
    const directa = await gastar('ARRENDADOR', e.token, ARRENDADOR[2]);
    canal.reiniciar();
    const conModelo = await gastar('ARRENDADOR', e.token, ARRENDADOR[1]);
    expect(Object.keys(directa.body).sort()).toEqual(
      Object.keys(conModelo.body).sort(),
    );
    expect(directa.body.tarjetas).toHaveLength(
      directa.body.tarjetas.length ? 1 : 0,
    );
  });

  it('las respuestas directas hablan solo de lo propio y siguen los datos', async () => {
    const pago = (await gastar('INQUILINO', inquilino, INQUILINO[1])).body;
    expect(pago.respuesta).toMatch(/próximo pago.*\$[\d.]+/);
    expect(pago.acciones[0].destino.contratoId).toBe(contratoId);
    const aviso = (await gastar('INQUILINO', inquilino, INQUILINO[4])).body;
    expect(aviso.respuesta).toContain('3 meses');
    expect(aviso.fuentes_legales.map((f) => f.articulo)).toEqual([
      '24 num. 5',
      '24 num. 4',
    ]);
    const cobros = (await gastar('ARRENDADOR', e.token, ARRENDADOR[4])).body;
    expect(cobros.borrador?.tipo).toBe('COBROS');
    const otra = await Escenario.crear(app, 'Otra Persona');
    const vacias = (await gastar('ARRENDADOR', otra.token, ARRENDADOR[4])).body;
    expect(vacias.borrador).toBeNull();
    expect(JSON.stringify(vacias)).not.toContain(contratoId);
  });

  it('nada de esto se guarda como uso de IA', async () => {
    const prisma = app.get(PrismaService, { strict: false });
    const n = await prisma.usoIa.count();
    await gastar('ARRENDADOR', e.token, ARRENDADOR[2]);
    expect(await prisma.usoIa.count()).toBe(n);
  });
});
