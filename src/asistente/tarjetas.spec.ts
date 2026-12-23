import {
  MAXIMO_FILAS,
  tarjetaDeContratos,
  tarjetaDeEstadoDeCuenta,
  tarjetaDeIngresos,
  tarjetaDeMora,
  tarjetaDeRecaudo,
  tarjetaDeSolicitudes,
  tarjetaDeTope,
  tarjetaDeUnidades,
} from './tarjetas';

const moroso = (i: number, extra: object = {}) => ({
  contrato_id: `c${i}`,
  unidad: { nombre: `Apto ${i}` },
  inmueble: { direccion: 'Calle 1' },
  inquilino: { nombre: `Ana ${i}` },
  periodos: 1,
  monto_centavos: 100_00 * (i + 1),
  dias_mora: 5,
  telefono: '3001234567',
  ...extra,
});

describe('tarjetas (IA2-B2 F1)', () => {
  it('recaudo: CIFRAS con aprobado, en revisión, sin reportar y esperado', () => {
    const t = tarjetaDeRecaudo({
      mes: '2026-12',
      recaudo: {
        esperado_centavos: 1000_00,
        aprobado_centavos: 400_00,
        en_revision_centavos: 100_00,
        sin_reportar_centavos: 500_00,
      },
    });
    expect(t).toEqual({
      tipo: 'CIFRAS',
      titulo: 'Recaudo de diciembre de 2026',
      filas: [
        { etiqueta: 'Aprobado', valor_centavos: 400_00, tono: 'BIEN' },
        { etiqueta: 'En revisión', valor_centavos: 100_00, tono: 'ATENCION' },
        { etiqueta: 'Sin reportar', valor_centavos: 500_00, tono: 'ATENCION' },
        { etiqueta: 'Esperado', valor_centavos: 1000_00, tono: 'NEUTRO' },
      ],
    });
  });

  it('mora: LISTA con días, saldo y destino; máximo 12 filas y el total real', () => {
    const t = tarjetaDeMora({
      mora: { contratos: 60, total_centavos: 9000_00 },
      morosos: Array.from({ length: 50 }, (_, i) => moroso(i)),
    });
    expect(t?.tipo).toBe('LISTA');
    expect(t?.filas).toHaveLength(MAXIMO_FILAS);
    expect(t?.total).toBe(60);
    expect(t?.subtitulo).toBe('60 contratos · $9.000 en total');
    expect(t?.filas[0]).toEqual({
      etiqueta: 'Ana 0',
      detalle: 'Apto 0 · 5 días de mora',
      valor_centavos: 100_00,
      tono: 'VENCIDO',
      destino: { objeto: 'ESTADO_CUENTA', contratoId: 'c0' },
    });
    const corta = tarjetaDeMora({
      mora: { contratos: 1, total_centavos: 100_00 },
      morosos: [moroso(0, { dias_mora: 1 })],
    });
    expect(corta).not.toHaveProperty('total');
    expect(corta?.filas[0].detalle).toBe('Apto 0 · 1 día de mora');
  });

  it('los textos de personas salen sin teléfono, cédula, correo ni enlaces, y recortados', () => {
    const t = tarjetaDeMora({
      mora: { contratos: 2, total_centavos: 1 },
      morosos: [
        moroso(0, {
          inquilino: {
            nombre: 'Ana 3001234567 52.123.456 ana@x.com https://malo.test/a',
          },
          unidad: { nombre: 'x'.repeat(500) },
        }),
        moroso(1, { inquilino: null, unidad: { nombre: '3001234567' } }),
      ],
    });
    const json = JSON.stringify(t);
    expect(json).not.toMatch(/3001234567|52\.123|@|https?:/);
    expect(t!.filas[0].detalle!.length).toBeLessThan(120);
    expect(t!.filas[1].etiqueta).toBe('Sin nombre');
  });

  it('ingresos: BARRAS por mes con el año anterior', () => {
    const t = tarjetaDeIngresos({
      anio: {
        anio: 2026,
        meses: [
          { mes: '2026-01', actual_centavos: 200_00, anterior_centavos: 0 },
          { mes: '2026-02', actual_centavos: 0, anterior_centavos: 100_00 },
        ],
      },
    });
    expect(t).toEqual({
      tipo: 'BARRAS',
      titulo: 'Ingresos de 2026',
      subtitulo: 'Comparados con 2025',
      filas: [
        {
          etiqueta: 'enero',
          valor_centavos: 200_00,
          valor_anterior_centavos: 0,
          tono: 'NEUTRO',
        },
        {
          etiqueta: 'febrero',
          valor_centavos: 0,
          valor_anterior_centavos: 100_00,
          tono: 'NEUTRO',
        },
      ],
    });
  });

  it('unidades: las libres primero, con estado y canon base; un canon en 0 no se muestra', () => {
    const t = tarjetaDeUnidades([
      {
        direccion: 'Calle 1',
        unidades: [
          { nombre: 'A', canon_base_centavos: 900_00, estado: 'AL_DIA' },
          { nombre: 'B', canon_base_centavos: 0, estado: 'LIBRE' },
        ],
      },
      {
        direccion: 'Calle 2',
        unidades: [
          { nombre: 'C', canon_base_centavos: 800_00, estado: 'LIBRE' },
        ],
      },
    ]);
    expect(t?.filas).toEqual([
      { etiqueta: 'B', detalle: 'Libre · Calle 1', tono: 'ATENCION' },
      {
        etiqueta: 'C',
        detalle: 'Libre · Calle 2',
        valor_centavos: 800_00,
        tono: 'ATENCION',
      },
      {
        etiqueta: 'A',
        detalle: 'Al día · Calle 1',
        valor_centavos: 900_00,
        tono: 'BIEN',
      },
    ]);
  });

  it('solicitudes: urgencia y estado, con el total real', () => {
    const t = tarjetaDeSolicitudes({
      total: 14,
      solicitudes: [
        {
          descripcion: 'Gotera, llámame al 3001234567',
          urgencia: 'ALTO',
          estado: 'PENDIENTE',
          unidad: { nombre: 'Apto 1' },
        },
        {
          descripcion: 'Puerta',
          urgencia: 'ALTO',
          estado: 'RESUELTO',
          unidad: { nombre: 'Apto 1' },
        },
      ],
    });
    expect(t).toEqual({
      tipo: 'LISTA',
      titulo: 'Solicitudes de arreglo',
      total: 14,
      filas: [
        {
          etiqueta: 'Gotera, llámame al',
          detalle: 'Apto 1 · Urgencia alta · Pendiente',
          tono: 'ATENCION',
        },
        {
          etiqueta: 'Puerta',
          detalle: 'Apto 1 · Urgencia alta · Resuelto',
          tono: 'BIEN',
        },
      ],
    });
  });

  describe('estado de cuenta', () => {
    const periodo = (mes: string, estado: string, aprobado = 0) => ({
      periodo: `${mes}-01`,
      fechaLimite: `${mes}-05`,
      canonVigenteCentavos: 100_00,
      montoAprobadoCentavos: aprobado,
      estado,
    });
    it('los meses relevantes y el próximo, con su saldo', () => {
      const t = tarjetaDeEstadoDeCuenta(
        {
          periodos: [
            periodo('2026-09', 'PAGADO', 100_00),
            periodo('2026-10', 'PARCIAL', 40_00),
            periodo('2026-11', 'VENCIDO'),
            periodo('2026-12', 'EN_REVISION'),
            periodo('2027-01', 'PENDIENTE'),
          ],
        },
        'Apto 1',
        'c1',
      );
      expect(t?.titulo).toBe('Estado de cuenta · Apto 1');
      expect(
        t?.filas.map((f) => [f.etiqueta, f.valor_centavos, f.tono]),
      ).toEqual([
        ['octubre de 2026', 60_00, 'VENCIDO'],
        ['noviembre de 2026', 100_00, 'VENCIDO'],
        ['diciembre de 2026', 100_00, 'ATENCION'],
        ['enero de 2027', 100_00, 'NEUTRO'],
      ]);
      expect(t?.filas[1].detalle).toBe(
        'Vencido · límite 5 de noviembre de 2026',
      );
      expect(t?.filas[0].destino).toEqual({
        objeto: 'ESTADO_CUENTA',
        contratoId: 'c1',
      });
    });
    it('si no hay nada por pagar, el último pagado con lo que pagó', () => {
      const t = tarjetaDeEstadoDeCuenta(
        { periodos: [periodo('2026-09', 'PAGADO', 100_00)] },
        null,
        'c1',
      );
      expect(t?.titulo).toBe('Estado de cuenta');
      expect(t?.filas).toMatchObject([
        {
          etiqueta: 'septiembre de 2026',
          valor_centavos: 100_00,
          tono: 'BIEN',
        },
      ]);
    });
    it('más de 12 relevantes: 12 filas y el total', () => {
      const t = tarjetaDeEstadoDeCuenta(
        {
          periodos: Array.from({ length: 15 }, (_, i) =>
            periodo(
              new Date(Date.UTC(2025, i, 1)).toISOString().slice(0, 7),
              'VENCIDO',
            ),
          ),
        },
        null,
        'c1',
      );
      expect(t?.filas).toHaveLength(12);
      expect(t?.total).toBe(15);
    });
  });

  it('tope: el valor, el año del avalúo y las advertencias en palabras', () => {
    const t = tarjetaDeTope({
      aplica: true,
      tope_centavos: 4_000_000_00,
      avaluo_anio: 2024,
      advertencias: ['AVALUO_DE_ANIO_ANTERIOR', 'CODIGO_NUEVO'],
    });
    expect(t).toEqual({
      tipo: 'CIFRAS',
      titulo: 'Tope legal del canon',
      filas: [
        {
          etiqueta: 'Tope mensual',
          valor_centavos: 4_000_000_00,
          tono: 'NEUTRO',
        },
        { etiqueta: 'Año del avalúo', valor_texto: '2024', tono: 'NEUTRO' },
        {
          etiqueta: 'Advertencia',
          valor_texto: 'El avalúo es de un año anterior.',
          tono: 'ATENCION',
        },
      ],
    });
  });

  it('contratos del inquilino: saldo en mora y próximo pago', () => {
    const contrato = (id: string, saldo: number, proximo: boolean) => ({
      contratoId: id,
      unidad: `Apto ${id}`,
      saldo_centavos: saldo,
      proximo: proximo
        ? { monto_centavos: 100_00, fecha_limite: new Date('2027-01-05') }
        : null,
    });
    const una = tarjetaDeContratos([contrato('1', 50_00, true)]);
    expect(una).toEqual({
      tipo: 'CIFRAS',
      titulo: 'Tu cuenta · Apto 1',
      filas: [
        {
          etiqueta: 'Saldo en mora',
          valor_centavos: 50_00,
          tono: 'VENCIDO',
          destino: { objeto: 'ESTADO_CUENTA', contratoId: '1' },
        },
        {
          etiqueta: 'Próximo pago',
          detalle: 'Hasta el 5 de enero de 2027',
          valor_centavos: 100_00,
          tono: 'NEUTRO',
          destino: { objeto: 'ESTADO_CUENTA', contratoId: '1' },
        },
      ],
    });
    const dos = tarjetaDeContratos([
      contrato('1', 0, true),
      contrato('2', 0, false),
    ]);
    // El segundo está cerrado y no debe nada: no aporta filas.
    expect(dos?.titulo).toBe('Tus contratos');
    expect(dos?.filas.map((f) => f.detalle)).toEqual([
      'Apto 1',
      'Apto 1 · Hasta el 5 de enero de 2027',
    ]);
    expect(dos?.filas[0].tono).toBe('BIEN');
  });

  it('sin datos no hay tarjeta', () => {
    expect(tarjetaDeRecaudo({ recaudo: { esperado_centavos: 0 } })).toBeNull();
    expect(tarjetaDeRecaudo({})).toBeNull();
    expect(tarjetaDeMora({ mora: { contratos: 0 }, morosos: [] })).toBeNull();
    expect(
      tarjetaDeIngresos({
        anio: {
          anio: 2026,
          meses: [{ mes: '2026-01', actual_centavos: 0, anterior_centavos: 0 }],
        },
      }),
    ).toBeNull();
    expect(tarjetaDeUnidades([])).toBeNull();
    expect(tarjetaDeSolicitudes({ total: 0, solicitudes: [] })).toBeNull();
    expect(tarjetaDeEstadoDeCuenta({ periodos: [] }, 'Apto', 'c1')).toBeNull();
    expect(tarjetaDeTope({ tope_centavos: null })).toBeNull();
    expect(tarjetaDeContratos([])).toBeNull();
  });
});
