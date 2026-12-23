import type { MorosoPanel } from '../../common/panel-arrendador.util';
import { prepararCobros } from './preparar-cobros';

const moroso = (
  id: string,
  nombre: string | null,
  monto = 1_000_000_00,
  extra: Partial<MorosoPanel> = {},
): MorosoPanel => ({
  contrato_id: id,
  unidad: { id: `u-${id}`, nombre: `Apto ${id}` },
  inmueble: { id: 'i', direccion: 'Calle 45 # 12-30' },
  inquilino: nombre ? { nombre } : null,
  periodos: 2,
  monto_centavos: monto,
  dias_mora: 40,
  periodo_mas_antiguo: '2026-11-01',
  telefono: '3001234567',
  periodos_detalle: [],
  ...extra,
});

async function preparar(morosos: MorosoPanel[], persona?: unknown) {
  const panel = { obtener: jest.fn().mockResolvedValue({ morosos }) };
  const r = await prepararCobros(
    { panel },
    'arr-1',
    persona === undefined ? {} : { persona },
  );
  const borrador = r.borrador?.tipo === 'COBROS' ? r.borrador : null;
  return { r, panel, borrador, texto: r.texto_final ?? '' };
}

describe('prepararCobros (IA2-B2 F3)', () => {
  const laura = moroso('302', 'Laura Gómez');
  const pedro = moroso('402', 'Pedro Pérez', 500_000_00, {
    periodos: 1,
    dias_mora: 1,
  });

  it('todos: los datos del panel, el total y sin teléfono', async () => {
    const { borrador, texto, panel, r } = await preparar([laura, pedro]);
    expect(borrador).toEqual({
      tipo: 'COBROS',
      contratos: [
        {
          contrato_id: '302',
          inquilino: 'Laura Gómez',
          unidad: 'Apto 302',
          saldo_centavos: 1_000_000_00,
          periodos: 2,
          dias_mora: 40,
          periodo_mas_antiguo: '2026-11-01',
        },
        expect.objectContaining({ contrato_id: '402' }),
      ],
      total_centavos: 1_500_000_00,
      omitidos: 0,
    });
    expect(texto).toContain('$1.500.000');
    expect(texto).toContain('Laura Gómez');
    expect(texto).toMatch(/no envié nada/i);
    expect(texto).toMatch(/conf[ií]rma/i);
    expect(JSON.stringify(r)).not.toContain('3001234567');
    // Sin el recorte de 50 del panel: el total es el real.
    expect(panel.obtener).toHaveBeenCalledWith('arr-1', Infinity);
  });

  it.each(['todos', 'a todos', 'a todos los inquilinos', '', null, {}])(
    '«%s» no filtra',
    async (persona) => {
      const { borrador } = await preparar([laura, pedro], persona);
      expect(borrador?.contratos).toHaveLength(2);
    },
  );

  it.each([
    ['laura', ['302']],
    ['LAURA GOMEZ', ['302']],
    ['a Pérez', ['402']],
    ['don Pedro', ['402']],
    ['el del 402', ['402']],
    ['Laura del 302', ['302']],
  ])('«%s»', async (persona, ids) => {
    const { borrador } = await preparar([laura, pedro], persona);
    expect(borrador?.contratos.map((c) => c.contrato_id)).toEqual(ids);
  });

  it('varias personas con ese nombre: las incluye todas y lo dice', async () => {
    const { borrador, texto } = await preparar(
      [laura, moroso('501', 'Laura Ruiz'), pedro],
      'Laura',
    );
    expect(borrador?.contratos).toHaveLength(2);
    expect(borrador?.total_centavos).toBe(2_000_000_00);
    expect(texto).toMatch(/2 contratos.*«Laura».*todos/);
  });

  it('nadie debe, o esa persona no debe: lo dice y no hay borrador', async () => {
    const nadie = await preparar([]);
    expect(nadie.borrador).toBeNull();
    expect(nadie.texto).toMatch(/nadie te debe/i);
    const otra = await preparar([laura], 'Marcela');
    expect(otra.borrador).toBeNull();
    expect(otra.texto).toContain('«Marcela»');
    expect(otra.texto).not.toMatch(/Laura/);
  });

  it('máximo 20 con el total real y los omitidos', async () => {
    const { borrador, texto } = await preparar(
      Array.from({ length: 63 }, (_, i) => moroso(`${i}`, `P${i}`, 1_000_00)),
    );
    expect(borrador?.contratos).toHaveLength(20);
    expect(borrador).toMatchObject({ total_centavos: 63_000_00, omitidos: 43 });
    expect(texto).toMatch(/43/);
    expect(texto.length).toBeLessThanOrEqual(1500);
  });

  it('un nombre con cédula, enlace o vacío sale limpio', async () => {
    const { r, borrador } = await preparar([
      moroso('1', 'Ana 52123456 http://x.com'),
      moroso('2', null),
    ]);
    expect(JSON.stringify(r)).not.toMatch(/52123456|x\.com/);
    expect(borrador?.contratos[1].inquilino).toBeNull();
  });
});
