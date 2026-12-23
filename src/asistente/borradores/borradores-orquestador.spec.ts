import { AsistenteService, type CuerpoMensaje } from '../asistente.service';
import { DEFINICIONES_HERRAMIENTAS } from '../herramientas/herramientas.registro';
import type {
  ResultadoHerramienta,
  RolAsistente,
} from '../herramientas/herramientas.tipos';

const AHORA = new Date('2026-12-23T01:00:00Z');
const responde = (texto: string) => ({ datos: { tipo: 'RESPONDER', texto } });
const usa = (herramienta: string, parametros = {}) => ({
  datos: { tipo: 'USAR_HERRAMIENTA', herramienta, parametros },
});
const BORRADOR = { tipo: 'CONTRATO', datos: {} } as never;

function crear(pasos: object[], resultados: ResultadoHerramienta[] = []) {
  const ia = { generarJson: jest.fn(), disponible: () => true };
  for (const p of pasos) ia.generarJson.mockResolvedValueOnce(p);
  const herramientas = {
    definicionesPara: (rol: RolAsistente) =>
      DEFINICIONES_HERRAMIENTAS.filter((d) => d.roles.includes(rol)),
    ejecutar: jest.fn(),
    precargar: jest.fn().mockResolvedValue(null),
  };
  for (const r of resultados) herramientas.ejecutar.mockResolvedValueOnce(r);
  const servicio = new AsistenteService(
    ia as never,
    herramientas as never,
    () => AHORA,
  );
  return {
    ia,
    herramientas,
    enviar: (cuerpo: CuerpoMensaje, ids: object = { arrendadorId: 'a' }) =>
      servicio.responder(cuerpo, ids),
    textos: () =>
      (ia.generarJson.mock.calls as [{ texto: string }][])
        .map(([s]) => s.texto)
        .join('\n'),
  };
}

describe('borradores en el orquestador (IA2-B2)', () => {
  it('un borrador cierra el mensaje: una sola llamada al modelo y el texto del servidor', async () => {
    const t = crear(
      [usa('preparar_contrato', { unidad: '302' })],
      [{ ok: true, borrador: BORRADOR, texto_final: 'Preparé $1.200.000.' }],
    );
    const r = await t.enviar({ mensaje: 'arriéndale el 302' });
    expect(t.ia.generarJson).toHaveBeenCalledTimes(1);
    expect(r).toMatchObject({
      respuesta: 'Preparé $1.200.000.',
      herramientas_usadas: ['preparar_contrato'],
      tarjetas: [],
      borrador: BORRADOR,
    });
    expect(t.herramientas.ejecutar).toHaveBeenCalledWith(
      'preparar_contrato',
      { unidad: '302' },
      { rol: 'ARRENDADOR', arrendadorId: 'a' },
      {
        mensaje: 'arriéndale el 302',
        historial: [],
        hoy: new Date('2026-12-22T00:00:00Z'),
      },
    );
  });

  it('si la herramienta falla, el modelo responde y no hay borrador', async () => {
    const t = crear(
      [usa('preparar_contrato'), responde('No pude prepararlo.')],
      [{ ok: false, error: 'ERROR_INTERNO' }],
    );
    const r = await t.enviar({ mensaje: 'x' });
    expect(r).toMatchObject({
      respuesta: 'No pude prepararlo.',
      borrador: null,
    });
  });

  it('un INQUILINO que pide preparar_contrato no lo ejecuta', async () => {
    const t = crear([usa('preparar_contrato'), responde('No puedo.')]);
    const r = await t.enviar({ mensaje: 'x' }, { inquilinoId: 'i' });
    expect(t.herramientas.ejecutar).not.toHaveBeenCalled();
    expect(r.borrador).toBeNull();
  });

  it('la cédula, el teléfono y el correo de la persona no llegan al modelo ni a la herramienta', async () => {
    const dato = 'cédula 52123456, cel 3001234567, laura@correo.com';
    const t = crear(
      [usa('preparar_contrato')],
      [{ ok: true, borrador: BORRADOR, texto_final: 'ok' }],
    );
    await t.enviar({
      mensaje: `Arriéndale el 302 a Laura, ${dato}`,
      historial: [{ autor: 'USUARIO', texto: dato }],
    });
    const visto =
      t.textos() + JSON.stringify(t.herramientas.ejecutar.mock.calls);
    expect(visto).toContain('Arriéndale el 302 a Laura');
    expect(visto).not.toMatch(/52123456|3001234567|laura@/);
  });

  it('un teléfono o un correo en el texto del modelo se quita', async () => {
    const t = crear([responde('Llama al 300 123 4567 o a a@b.com.')]);
    const { respuesta } = await t.enviar({ mensaje: 'x' });
    expect(respuesta).not.toMatch(/4567|@/);
  });
});
