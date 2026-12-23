import { Logger } from '@nestjs/common';
import { CanalIaFalso } from '../ia/canal-falso';
import { IaService } from '../ia/ia.service';
import { AsistenteService } from './asistente.service';
import { DEFINICIONES_HERRAMIENTAS } from './herramientas/herramientas.registro';
import type { RolAsistente } from './herramientas/herramientas.tipos';
import { construirInstruccionSistema } from './prompt-asistente';

const boton = (contratoId: string, etiqueta: string) => ({
  tipo: 'ABRIR_PANTALLA' as const,
  etiqueta,
  destino: { objeto: 'ESTADO_CUENTA' as const, contratoId },
});
const PRECARGA = {
  datos: {
    recaudo: { mes: '2026-12', sin_reportar_cop: '$2.500.000' },
    mora: { total_cop: '$7.000.000' },
  },
  acciones: { mora: [boton('c1', 'Cuenta de Ana · Apto 1')] },
};

/** Con el IaService real y el canal falso: se cuentan las llamadas que de verdad llegan al proveedor. */
function crear(precarga: unknown = PRECARGA, conIa = true) {
  const canal = new CanalIaFalso();
  const uso = {
    registrar: () => Promise.resolve(),
    contarIntentos: () => Promise.resolve(0),
  };
  const ia = new IaService(
    {
      proveedor: conIa ? 'falso' : null,
      modeloTexto: 'm',
      modeloVision: 'm',
      tiempoMaximoMs: 1000,
      cuotaUsuarioDia: 100,
      cuotaGlobalDia: 100,
    },
    conIa ? canal : null,
    uso,
  );
  const herramientas = {
    definicionesPara: (rol: RolAsistente) =>
      DEFINICIONES_HERRAMIENTAS.filter((d) => d.roles.includes(rol)),
    ejecutar: jest.fn(),
    precargar: jest.fn().mockResolvedValue(precarga),
  };
  let ahora = new Date('2026-12-22T15:00:00Z');
  const servicio = new AsistenteService(ia, herramientas as never, () => ahora);
  return {
    servicio,
    canal,
    herramientas,
    irA: (d: string) => (ahora = new Date(d)),
  };
}
const responde = (canal: CanalIaFalso, texto: string, fuentes?: unknown) =>
  canal.configurar('asistente-paso', {
    tipo: 'RESPONDER',
    texto,
    ...(fuentes === undefined ? {} : { fuentes }),
  });
const ARR = { arrendadorId: 'a' };

describe('precarga en el orquestador (IA2-BV5 F3)', () => {
  afterEach(() => jest.restoreAllMocks());

  it('CRITERIO 1: «¿Cuánto me falta por cobrar este mes?» con cifra válida y UNA llamada al modelo', async () => {
    const { servicio, canal, herramientas } = crear();
    responde(canal, 'Te faltan $2.500.000 por cobrar este mes.', ['recaudo']);
    const r = await servicio.responder(
      { mensaje: '¿Cuánto me falta por cobrar este mes?' },
      ARR,
    );
    expect(r).toEqual({
      respuesta: 'Te faltan $2.500.000 por cobrar este mes.',
      acciones: [],
      herramientas_usadas: [],
      calculado_en: '2026-12-22T15:00:00.000Z',
      tarjetas: [],
      fuentes_legales: [],
      emergencia: false,
      borrador: null,
    });
    expect(canal.llamadas).toHaveLength(1);
    expect(herramientas.ejecutar).not.toHaveBeenCalled();
    expect(herramientas.precargar).toHaveBeenCalledTimes(1);
    expect(herramientas.precargar).toHaveBeenCalledWith(
      { rol: 'ARRENDADOR', arrendadorId: 'a' },
      expect.any(Date),
    );
  });

  it('una cifra que no está en la precarga se sigue rechazando', async () => {
    const { servicio, canal } = crear();
    responde(canal, 'Te faltan $2.500.001.', ['recaudo']);
    const r = await servicio.responder({ mensaje: 'x' }, ARR);
    expect(r.respuesta).toMatch(/No pude confirmar las cifras/);
    expect(canal.llamadas).toHaveLength(2);
  });

  it('va en un bloque NO CONFIABLE, tras la fecha y antes del historial y el mensaje', async () => {
    const { servicio, canal } = crear();
    responde(canal, 'ok');
    await servicio.responder(
      { mensaje: 'hola', historial: [{ autor: 'USUARIO', texto: 'antes' }] },
      ARR,
    );
    const encabezados = (canal.llamadas[0].texto ?? '')
      .split('\n')
      .filter((l) => l.startsWith('=== '));
    expect(encabezados.map((l) => l.split(' ')[1])).toEqual([
      'FECHA_DE_HOY',
      'RESUMEN_INICIAL',
      'HISTORIAL',
      'MENSAJE_ACTUAL',
    ]);
    expect(encabezados[1]).toContain('DATOS NO CONFIABLES');
    // Lo fijo no cambia entre mensajes: el proveedor puede reutilizarlo.
    expect(canal.llamadas[0].instruccionSistema).toBe(
      construirInstruccionSistema(
        'ARRENDADOR',
        DEFINICIONES_HERRAMIENTAS.filter((d) => d.roles.includes('ARRENDADOR')),
      ),
    );
  });

  describe('fuentes y botones', () => {
    it.each([
      ['la sección usada', ['mora'], ['c1']],
      ['sin fuentes', undefined, []],
      ['null', null, []],
      ['una desconocida junto a una válida', ['inventada', 'mora'], ['c1']],
      ['solo una desconocida', ['https://malo.test'], []],
      ['una sección sin botones', ['recaudo'], []],
      ['algo que no es una lista', 'mora', []],
      ['una del otro rol', ['contratos'], []],
    ])('%s', async (_n, fuentes, esperados) => {
      const { servicio, canal } = crear();
      responde(canal, 'Listo.', fuentes);
      const r = await servicio.responder({ mensaje: 'x' }, ARR);
      expect(r.respuesta).toBe('Listo.');
      expect(r.acciones.map((a) => a.destino.contratoId)).toEqual(esperados);
      expect(canal.llamadas).toHaveLength(1);
    });

    it('con una herramienta: primero sus botones, y el mismo destino no se repite', async () => {
      const { servicio, canal, herramientas } = crear();
      herramientas.ejecutar.mockResolvedValue({
        ok: true,
        datos: {},
        acciones: [
          boton('c2', 'Cuenta de Eva · Apto 2'),
          boton('c1', 'Cuenta de Ana · Apto 1'),
        ],
      });
      canal.configurar('asistente-paso', [
        {
          tipo: 'USAR_HERRAMIENTA',
          herramienta: 'resumen_panel',
          parametros: {},
        },
        { tipo: 'RESPONDER', texto: 'Listo.', fuentes: ['mora'] },
      ]);
      const r = await servicio.responder({ mensaje: 'x' }, ARR);
      expect(r.acciones.map((a) => a.destino.contratoId)).toEqual(['c2', 'c1']);
      expect(r.herramientas_usadas).toEqual(['resumen_panel']);
      // Una sola lectura por mensaje, aunque haya varias llamadas al modelo; y va en todas.
      expect(herramientas.precargar).toHaveBeenCalledTimes(1);
      expect(canal.llamadas[1].texto).toContain('RESUMEN_INICIAL');
    });
  });

  it('si la precarga falla, el mensaje sigue sin ella y queda un warn sin datos personales', async () => {
    const warn = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    const { servicio, canal, herramientas } = crear();
    herramientas.precargar.mockRejectedValue(new Error('Ana Gómez 3001234567'));
    responde(canal, 'ok', ['mora']);
    const r = await servicio.responder({ mensaje: 'MENSAJE-PRIVADO' }, ARR);
    expect(r).toEqual({
      respuesta: 'ok',
      acciones: [],
      herramientas_usadas: [],
      calculado_en: '2026-12-22T15:00:00.000Z',
      tarjetas: [],
      fuentes_legales: [],
      emergencia: false,
      borrador: null,
    });
    expect(canal.llamadas[0].texto).not.toContain('RESUMEN_INICIAL');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(
      /Ana|300123|MENSAJE-PRIVADO|"a"/,
    );
  });

  describe('la caché no devuelve una respuesta vieja', () => {
    const preguntar = (s: AsistenteService, quien: object = ARR) =>
      s.responder({ mensaje: '¿cuánto me deben?' }, quien);

    it('lo mismo, el mismo día: se reutiliza', async () => {
      const { servicio, canal } = crear();
      responde(canal, 'ok');
      await preguntar(servicio);
      await preguntar(servicio);
      expect(canal.llamadas).toHaveLength(1);
    });

    it.each(['fecha', 'precarga', 'rol', 'usuario'])(
      'si cambia: %s, se vuelve a preguntar',
      async (que) => {
        const { servicio, canal, herramientas, irA } = crear();
        responde(canal, 'ok');
        await preguntar(servicio);
        if (que === 'fecha') irA('2026-12-23T15:00:00Z');
        if (que === 'precarga')
          herramientas.precargar.mockResolvedValue({
            datos: { mora: { total_cop: '$0' } },
            acciones: {},
          });
        await preguntar(
          servicio,
          que === 'rol'
            ? { inquilinoId: 'a' }
            : que === 'usuario'
              ? { arrendadorId: 'otro' }
              : ARR,
        );
        expect(canal.llamadas).toHaveLength(2);
      },
    );
  });

  it('el prompt dice que mire primero el resumen y qué fuentes existen en cada rol', () => {
    const de = (rol: RolAsistente) =>
      construirInstruccionSistema(
        rol,
        DEFINICIONES_HERRAMIENTAS.filter((d) => d.roles.includes(rol)),
      );
    for (const rol of ['ARRENDADOR', 'INQUILINO'] as const) {
      expect(de(rol)).toContain('RESUMEN_INICIAL');
      expect(de(rol)).toContain('"fuentes"');
    }
    expect(de('ARRENDADOR')).toContain('contratos_por_vencer');
    expect(de('INQUILINO')).not.toContain('contratos_por_vencer');
    expect(de('INQUILINO')).not.toMatch(/tope|morosos/i);
  });

  it('con la IA apagada responde 503 sin leer la base', async () => {
    const { servicio, herramientas } = crear(PRECARGA, false);
    await expect(
      servicio.responder({ mensaje: 'Hola' }, ARR),
    ).rejects.toMatchObject({ status: 503 });
    expect(herramientas.precargar).not.toHaveBeenCalled();
  });
});
