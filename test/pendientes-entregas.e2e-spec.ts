import type { ContratoDeListaInquilinoDto } from '../src/inquilino-panel/dto/contrato-lista-inquilino.dto';
import { type AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { Escenario, idDe, type Vinculado } from './helpers/escenario';

describe('Entregas por responder: solo la última de cada momento (BK4 J1)', () => {
  let prueba: AppDePrueba;
  let e: Escenario;
  let v: Vinculado;
  let juegos = 0;

  beforeAll(async () => {
    prueba = await levantarApp();
    e = await Escenario.crear(prueba.app);
  });
  afterAll(() => prueba.cerrar());
  beforeEach(async () => {
    v = await e.vinculado();
  });

  /** Algo cambia y queda en armado, sin enviar. */
  const armar = (momento: string) =>
    e
      .patch(`/contratos/${v.id}/entrega/${momento}`, {
        juegos_de_llaves: (juegos += 1),
      })
      .expect(200);
  const enviar = async (momento: string) => {
    await armar(momento);
    return idDe(
      await e.post(`/contratos/${v.id}/entrega/${momento}/enviar`).expect(200),
    );
  };
  const aceptar = (id: string) =>
    e
      .post(
        `/inquilino/contratos/${v.id}/entrega/actas/${id}/aceptar`,
        {},
        v.inquilino,
      )
      .expect(200);
  const porResponder = async () => {
    const r = await e.get('/inquilino/contratos', v.inquilino).expect(200);
    const { cantidad, elementos } = (
      r.body as ContratoDeListaInquilinoDto[]
    ).find((c) => c.id === v.id)!.pendientes.entregas_por_responder;
    expect(elementos).toHaveLength(cantidad);
    return elementos.map(({ acta_id, momento, version }) => [
      acta_id,
      momento,
      version,
    ]);
  };

  it('la que se reemplazó no cuenta, ni antes ni después de responder la nueva', async () => {
    const primera = await enviar('ENTREGA');
    expect(await porResponder()).toEqual([[primera, 'ENTREGA', 1]]);
    // Lo que se está armando todavía no reemplaza nada.
    await armar('ENTREGA');
    expect(await porResponder()).toEqual([[primera, 'ENTREGA', 1]]);

    const segunda = await enviar('ENTREGA');
    expect(await porResponder()).toEqual([[segunda, 'ENTREGA', 2]]);
    await aceptar(segunda);
    expect(await porResponder()).toEqual([]);

    const tercera = await enviar('ENTREGA');
    expect(await porResponder()).toEqual([[tercera, 'ENTREGA', 3]]);
  });

  it('la entrega y la devolución van cada una por su lado', async () => {
    await enviar('ENTREGA');
    const entrega = await enviar('ENTREGA');
    const devolucion = await enviar('DEVOLUCION');
    expect(await porResponder()).toEqual([
      [entrega, 'ENTREGA', 2],
      [devolucion, 'DEVOLUCION', 1],
    ]);
    await aceptar(entrega);
    expect(await porResponder()).toEqual([[devolucion, 'DEVOLUCION', 1]]);
  });
});
