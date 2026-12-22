import { HerramientasAsistenteService } from './herramientas-asistente.service';
import type { AccionAsistente } from './herramientas.tipos';

const ID = [
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222',
  '33333333-3333-4333-8333-333333333333',
];
const ARR = { rol: 'ARRENDADOR' as const, arrendadorId: 'a' };
const INQ = { rol: 'INQUILINO' as const, inquilinoId: 'i' };

function crear() {
  const panel = { obtener: jest.fn() };
  const pagos = { listar: jest.fn(), listarMios: jest.fn() };
  const contratos = { listar: jest.fn(), obtenerEstadoCuenta: jest.fn() };
  const documentos = { listar: jest.fn() };
  const inquilino = {
    listarContratos: jest.fn(),
    obtenerEstadoCuenta: jest.fn(),
  };
  const recibos = { recibosDelInquilino: jest.fn() };
  const paz = { listarDeArrendador: jest.fn() };
  const lecturas = {
    contratoDelArrendador: jest.fn(),
    contratoDelInquilino: jest.fn(),
  };
  const servicio = new HerramientasAsistenteService(
    panel as never,
    pagos as never,
    contratos as never,
    documentos as never,
    inquilino as never,
    recibos as never,
    paz as never,
    lecturas as never,
    {} as never,
  );
  return {
    servicio,
    panel,
    pagos,
    contratos,
    documentos,
    inquilino,
    recibos,
    paz,
    lecturas,
  };
}
const etiquetas = (acciones?: AccionAsistente[]) =>
  (acciones ?? []).map((a) => a.etiqueta);

describe('etiquetas de los botones de cada herramienta (IA2-BV5 F1)', () => {
  const moroso = (
    i: number,
    nombre: string,
    unidad: string,
    direccion: string,
  ) => ({
    contrato_id: ID[i],
    unidad: { nombre: unidad },
    inmueble: { direccion },
    inquilino: { nombre },
    periodos: 1,
    monto_centavos: 100_00,
    dias_mora: 5,
  });

  it('cada moroso tiene su botón con nombre y unidad', async () => {
    const { servicio, panel } = crear();
    panel.obtener.mockResolvedValue({
      morosos: [
        moroso(0, 'Andrés Gómez', 'Apto 302', 'Calle 1'),
        moroso(1, 'Marta Ruiz', 'Local 1', 'Calle 1'),
      ],
    });
    const r = await servicio.ejecutar('resumen_panel', {}, ARR);
    expect(etiquetas(r.acciones)).toEqual([
      'Cuenta de Andrés · Apto 302',
      'Cuenta de Marta · Local 1',
    ]);
  });

  it('dos morosos con el mismo nombre y unidad se distinguen por el inmueble', async () => {
    const { servicio, panel } = crear();
    panel.obtener.mockResolvedValue({
      morosos: [
        moroso(0, 'Ana', 'Unidad principal', 'Calle 1'),
        moroso(1, 'Ana', 'Unidad principal', 'Carrera 9'),
      ],
    });
    const r = await servicio.ejecutar('resumen_panel', {}, ARR);
    expect(etiquetas(r.acciones)).toEqual([
      'Cuenta de Ana · Calle 1',
      'Cuenta de Ana · Carrera 9',
    ]);
  });

  it('un nombre con cédula, teléfono o correo no los lleva al botón', async () => {
    const { servicio, panel } = crear();
    panel.obtener.mockResolvedValue({
      morosos: [
        moroso(0, 'ana@correo.com 3001234567 Ana', 'Apto 1 1032456789', 'x'),
      ],
    });
    const r = await servicio.ejecutar('resumen_panel', {}, ARR);
    expect(etiquetas(r.acciones)).toEqual(['Cuenta de Ana · Apto 1']);
  });

  it('pagos por validar: de quién (copia del contrato) y de qué mes', async () => {
    const { servicio, pagos } = crear();
    const pago = (i: number, periodo: string) => ({
      id: ID[i],
      contrato_id: ID[0],
      monto_centavos: 100_00,
      fecha_reportada: new Date('2026-11-03T00:00:00Z'),
      periodo: new Date(periodo),
      estado: 'PENDIENTE',
      contrato: {
        id: ID[0],
        inquilino: {
          nombre: 'Andrés Gómez',
          cedula: '1032456789',
          telefono: '3001234567',
        },
        unidad: { nombre: 'Apto 302' },
      },
    });
    pagos.listar.mockResolvedValue([
      pago(0, '2026-10-01T00:00:00Z'),
      pago(1, '2026-11-01T00:00:00Z'),
    ]);
    const r = await servicio.ejecutar('pagos_por_validar', {}, ARR);
    expect(etiquetas(r.acciones)).toEqual([
      'Pago de Andrés · octubre',
      'Pago de Andrés · noviembre',
    ]);
    expect((r.datos?.pagos as object[])[0]).toMatchObject({
      inquilino: 'Andrés Gómez',
      unidad: 'Apto 302',
    });
    expect(JSON.stringify(r)).not.toMatch(/1032456789|3001234567/);
  });

  it('el estado de cuenta de un contrato dice de quién es, con el dueño del token', async () => {
    const { servicio, contratos, inquilino, lecturas } = crear();
    contratos.obtenerEstadoCuenta.mockResolvedValue({ periodos: [] });
    inquilino.obtenerEstadoCuenta.mockResolvedValue({ periodos: [] });
    lecturas.contratoDelArrendador.mockResolvedValue({
      inquilino: 'Andrés Gómez',
      unidad: 'Apto 302',
      direccion: 'Calle 1',
    });
    lecturas.contratoDelInquilino.mockResolvedValue({
      unidad: 'Apto 302',
      direccion: 'Calle 1',
    });
    const p = { contrato_id: ID[0] };
    expect(
      etiquetas(
        (await servicio.ejecutar('estado_cuenta_contrato', p, ARR)).acciones,
      ),
    ).toEqual(['Cuenta de Andrés · Apto 302']);
    expect(lecturas.contratoDelArrendador).toHaveBeenCalledWith('a', ID[0]);
    expect(
      etiquetas(
        (await servicio.ejecutar('mi_estado_de_cuenta', p, INQ)).acciones,
      ),
    ).toEqual(['Mi cuenta · Apto 302']);
    expect(lecturas.contratoDelInquilino).toHaveBeenCalledWith('i', ID[0]);
  });

  it('si no se pudo leer de quién es, el botón sale con la etiqueta de siempre', async () => {
    const { servicio, contratos, lecturas } = crear();
    contratos.obtenerEstadoCuenta.mockResolvedValue({ periodos: [] });
    lecturas.contratoDelArrendador.mockRejectedValue(new Error('x'));
    const r = await servicio.ejecutar(
      'estado_cuenta_contrato',
      { contrato_id: ID[0] },
      ARR,
    );
    expect(r.ok).toBe(true);
    expect(etiquetas(r.acciones)).toEqual(['Ver estado de cuenta']);
  });

  it('documentos: el tipo de cada uno, y la versión si se repite', async () => {
    const { servicio, documentos, paz } = crear();
    documentos.listar.mockResolvedValue([
      { id: ID[0], tipo: 'CONTRATO_ORIGINAL', version: 1 },
      { id: ID[1], tipo: 'OTROSI_INCREMENTO', version: 2 },
      { id: ID[2], tipo: 'OTROSI_INCREMENTO', version: 3 },
    ]);
    paz.listarDeArrendador.mockResolvedValue([
      { id: 'z', etiqueta: 'PS-000045' },
    ]);
    const r = await servicio.ejecutar(
      'documentos_contrato',
      { contrato_id: ID[0] },
      ARR,
    );
    expect(etiquetas(r.acciones)).toEqual([
      'Contrato original',
      'Otrosí de incremento v2',
      'Otrosí de incremento v3',
      'Paz y salvo PS-000045',
    ]);
  });

  describe('mis_recibos', () => {
    const recibo = (i: number, periodo: string, r: object | null) => ({
      pago_id: ID[i],
      periodo: new Date(periodo),
      monto_centavos: 100_00,
      recibo: r,
    });
    const abierto = (numero: number) => ({
      numero,
      etiqueta: `R-00000${numero}`,
      emitido_en: new Date('2026-11-03T15:00:00Z'),
      url_firmada: 'https://storage.test/firmada',
    });

    it('botón solo si el recibo existe y se puede abrir; lo demás se informa sin URL', async () => {
      const { servicio, recibos } = crear();
      recibos.recibosDelInquilino.mockResolvedValue([
        recibo(0, '2026-11-01T00:00:00Z', abierto(3)),
        recibo(1, '2026-10-01T00:00:00Z', { ...abierto(2), url_firmada: null }),
        recibo(2, '2026-09-01T00:00:00Z', null),
      ]);
      const r = await servicio.ejecutar(
        'mis_recibos',
        { contrato_id: ID[0] },
        INQ,
      );
      expect(etiquetas(r.acciones)).toEqual(['Recibo de noviembre']);
      expect(r.acciones?.[0].destino).toEqual({
        objeto: 'RECIBO',
        contratoId: ID[0],
        pagoId: ID[0],
      });
      expect(
        (r.datos?.recibos as { se_puede_abrir: boolean }[]).map(
          (x) => x.se_puede_abrir,
        ),
      ).toEqual([true, false, false]);
      expect(JSON.stringify(r)).not.toContain('https://');
    });

    it('noviembre de dos años se distingue por el año', async () => {
      const { servicio, recibos } = crear();
      recibos.recibosDelInquilino.mockResolvedValue([
        recibo(0, '2026-11-01T00:00:00Z', abierto(3)),
        recibo(1, '2025-11-01T00:00:00Z', abierto(1)),
      ]);
      const r = await servicio.ejecutar(
        'mis_recibos',
        { contrato_id: ID[0] },
        INQ,
      );
      expect(etiquetas(r.acciones)).toEqual([
        'Recibo de noviembre de 2026',
        'Recibo de noviembre de 2025',
      ]);
    });
  });
});
