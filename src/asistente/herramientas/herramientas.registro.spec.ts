import {
  mapearContratosArrendador,
  mapearContratosInquilino,
  mapearDocumentos,
  mapearEstadoCuenta,
  mapearPagos,
  mapearPanel,
  mapearPazYSalvos,
  mapearRecibos,
  mapearSolicitudes,
} from './herramientas.registro';

const SECRETO =
  'cedula correo@ejemplo.com +573001112233 https://storage.test/firmada';
const salida = (...valores: unknown[]): string => JSON.stringify(valores);

describe('mapeadores de herramientas', () => {
  it('minimiza el panel y morosos', () => {
    const x = mapearPanel({
      mes: '2026-11',
      ingresos_mes_centavos: 12300,
      mora: { total_centavos: 100, contratos: 1, periodos: 2 },
      morosos: [
        {
          contrato_id: 'c1',
          unidad: { nombre: 'A', correo: SECRETO },
          inquilino: { nombre: 'Ana', cedula: SECRETO },
          monto_centavos: 500,
          dias_mora: 2,
          periodos: 1,
        },
      ],
      recaudo: {},
      ocupacion: {},
      pendientes: { contratos_por_vencer: { contratos: [] } },
    });
    expect(salida(x)).not.toContain(SECRETO);
    expect(x.morosos).toBeDefined();
  });
  it('minimiza pagos y contratos', () => {
    const pago = mapearPagos([
      {
        id: 'p1',
        contrato_id: 'c1',
        monto_centavos: 100,
        fecha_reportada: '2026-01-01',
        periodo: new Date('2025-12-01T00:00:00Z'),
        estado: 'APROBADO',
        inquilino: {
          id: 'i1',
          nombre: 'Nombre de prueba',
          cedula: SECRETO,
          telefono: SECRETO,
        },
        comprobante_url: SECRETO,
      },
    ]);
    const ca = mapearContratosArrendador([
      {
        id: 'c1',
        inquilino_nombre: 'Ana',
        canon_centavos: 100,
        estado: 'ACTIVO',
        fecha_fin: '2027-01-01',
        unidad: { nombre: 'A', telefono: SECRETO },
        email: SECRETO,
      },
    ]);
    const ci = mapearContratosInquilino([
      {
        id: 'c1',
        unidad: { nombre: 'A', tipo: 'APARTAMENTO', cedula: SECRETO },
        correo: SECRETO,
      },
    ]);
    expect(salida(pago, ca, ci)).not.toContain(SECRETO);
    expect(pago[0]).toMatchObject({
      pagoId: 'p1',
      contratoId: 'c1',
      fecha: '2026-01-01',
      periodo: '2025-12-01',
      inquilino: 'Nombre de prueba',
      estado: 'APROBADO',
    });
    expect(pago[0]).not.toHaveProperty('metodo');
  });
  it('minimiza estados de cuenta', () => {
    const estado = mapearEstadoCuenta({
      estadoPago: 'en_mora',
      periodos: [
        {
          periodo: '2026-01-01',
          canonVigenteCentavos: 100,
          montoAprobadoCentavos: 0,
          estado: 'VENCIDO',
          telefono: SECRETO,
        },
      ],
    });
    expect(salida(estado)).not.toContain(SECRETO);
  });
  it('BK1 F3: el saldo de antes va aparte de la mora y su abono no dice ningún mes', () => {
    expect(
      mapearEstadoCuenta({
        estadoPago: 'AL_DIA',
        periodos: [],
        saldo_anterior: { inicial: 900, pagado: 200, pendiente: 700 },
      }),
    ).toMatchObject({
      saldo_en_mora_centavos: 0,
      saldo_de_antes_por_pagar_centavos: 700,
    });
    expect(
      mapearEstadoCuenta({ estadoPago: 'AL_DIA', periodos: [] }),
    ).not.toHaveProperty('saldo_de_antes_por_pagar_centavos');
    const abono = {
      pago_id: 'p1',
      periodo: '2026-01-01',
      monto_centavos: 100,
      concepto: 'SALDO_ANTERIOR',
      recibo: null,
    };
    for (const [fila] of [mapearPagos([abono]), mapearRecibos([abono])]) {
      expect(fila).toMatchObject({ periodo: null, concepto: 'SALDO_DE_ANTES' });
    }
  });
  it('resume saldos y lista los períodos según mora, revisión y proximidad', () => {
    const pagados = Array.from({ length: 18 }, (_, i) => ({
      periodo: new Date(Date.UTC(2024, i, 1)),
      fechaLimite: new Date(Date.UTC(2024, i, 5)),
      canonVigenteCentavos: 10000,
      montoAprobadoCentavos: 10000,
      estado: 'PAGADO',
    }));
    const entrada = mapearEstadoCuenta({
      estadoPago: 'en_mora',
      periodos: [
        ...pagados,
        {
          periodo: new Date('2026-01-01T00:00:00Z'),
          fechaLimite: new Date('2026-01-05T00:00:00Z'),
          canonVigenteCentavos: 10000,
          montoAprobadoCentavos: 2500,
          estado: 'VENCIDO',
        },
        {
          periodo: new Date('2026-02-01T00:00:00Z'),
          fechaLimite: new Date('2026-02-05T00:00:00Z'),
          canonVigenteCentavos: 10000,
          montoAprobadoCentavos: 5000,
          estado: 'PARCIAL',
        },
        {
          periodo: new Date('2026-03-01T00:00:00Z'),
          fechaLimite: new Date('2026-03-05T00:00:00Z'),
          canonVigenteCentavos: 10000,
          montoAprobadoCentavos: 0,
          estado: 'EN_REVISION',
        },
        ...[4, 5, 6].map((month) => ({
          periodo: new Date(Date.UTC(2026, month - 1, 1)),
          fechaLimite: new Date(Date.UTC(2026, month - 1, 5)),
          canonVigenteCentavos: 10000,
          montoAprobadoCentavos: 0,
          estado: 'PENDIENTE',
        })),
      ],
    });
    expect(entrada).toMatchObject({
      periodos_vencidos: 1,
      periodos_parciales: 1,
      periodos_pagados: 18,
      periodos_en_revision: 1,
      saldo_en_mora_centavos: 12500,
      periodos: [
        { periodo: '2026-01-01', estado: 'VENCIDO' },
        { periodo: '2026-02-01', estado: 'PARCIAL' },
        { periodo: '2026-03-01', estado: 'EN_REVISION' },
      ],
      proximo_periodo: { periodo: '2026-04-01', estado: 'PENDIENTE' },
      ultimo_pagado: { periodo: '2025-06-01', estado: 'PAGADO' },
    });
    expect(entrada).not.toHaveProperty('saldo_centavos');
    expect(entrada).not.toHaveProperty('saldo_cop');
  });
  it('marca truncamiento cuando hay más de 12 períodos relevantes', () => {
    const resultado = mapearEstadoCuenta({
      periodos: Array.from({ length: 13 }, (_, i) => ({
        periodo: new Date(Date.UTC(2025, i, 1)),
        canonVigenteCentavos: 100,
        montoAprobadoCentavos: 0,
        estado: 'VENCIDO',
      })),
    });
    expect(resultado.periodos).toHaveLength(12);
    expect(resultado.periodos_vencidos).toBe(13);
    expect(resultado.truncado).toBe(true);
  });
  it('minimiza documentos, paz y salvos y recibos aunque traigan URLs', () => {
    const docs = mapearDocumentos([
      {
        id: 'd1',
        tipo: 'CONTRATO',
        version: 1,
        ruta: SECRETO,
        url_firmada: SECRETO,
      },
    ]);
    const paz = mapearPazYSalvos([{ id: 'z1', url: SECRETO, cédula: SECRETO }]);
    const recibos = mapearRecibos([
      {
        pago_id: 'p1',
        monto_centavos: 0,
        recibo: { numero: 'R1', url_firmada: SECRETO, telefono: SECRETO },
      },
    ]);
    expect(salida(docs, paz, recibos)).not.toContain(SECRETO);
  });

  it('un mes en un acuerdo al día no es mora; con una cuota vencida, sí (BK2 G8)', () => {
    const cuenta = (en_mora: boolean) =>
      mapearEstadoCuenta({
        periodos: [
          {
            periodo: '2026-10-01',
            fechaLimite: '2026-10-05',
            estado: 'VENCIDO',
            canonVigenteCentavos: 100_000_000,
            montoAprobadoCentavos: 0,
            en_acuerdo: true,
            en_mora,
          },
        ],
      });
    expect(cuenta(false)).toMatchObject({
      periodos_vencidos: 0,
      saldo_en_mora_cop: '$0',
      periodos: [{ estado: 'EN_ACUERDO', saldo_cop: '$1.000.000' }],
    });
    expect(cuenta(true)).toMatchObject({
      periodos_vencidos: 1,
      saldo_en_mora_cop: '$1.000.000',
    });
  });

  it('de un arreglo no salen el costo ni quién lo hizo (BK2 G8)', () => {
    const [arreglo] = mapearSolicitudes([
      {
        descripcion: 'Gotea el lavamanos',
        estado: 'RESUELTO',
        costo_centavos: 12_345_600,
        lo_arreglo_nombre: SECRETO,
        lo_arreglo_telefono: SECRETO,
      },
    ]);
    expect(arreglo.descripcion).toBe('Gotea el lavamanos');
    expect(salida(arreglo)).not.toMatch(/12345600|lo_arreglo|correo@/);
  });
});
