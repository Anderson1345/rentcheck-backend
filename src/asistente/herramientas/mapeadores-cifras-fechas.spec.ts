import * as registro from './herramientas.registro';

// Las 8 p. m. de Bogotá ya son el día siguiente en UTC.
const NOCHE = new Date('2026-12-23T01:00:00Z');
const FIN_DE_MES = new Date('2026-12-01T01:00:00Z'); // 30 de noviembre, 8 p. m.
const FIN_DE_ANIO = new Date('2027-01-01T01:00:00Z'); // 31 de diciembre, 8 p. m.
const DIA = new Date('2026-12-01T00:00:00Z');

const moroso = {
  contrato_id: 'c1',
  unidad: { nombre: 'A' },
  inmueble: { direccion: 'Calle 1' },
  inquilino: { nombre: 'Ana' },
  monto_centavos: 500_00,
  periodos: 1,
  dias_mora: 3,
};
const pago = {
  id: 'p1',
  contrato_id: 'c1',
  monto_centavos: 100_00,
  fecha_reportada: DIA,
  periodo: DIA,
};

/**
 * Una entrada con TODOS sus montos y otra SIN ninguno por cada mapper. La prueba de abajo falla si se exporta un
 * `mapear*` nuevo sin agregarlo aquí.
 */
const CASOS: Record<string, { completa: unknown; vacia: unknown }> = {
  mapearMorosos: { completa: [moroso], vacia: [{}] },
  mapearContratosPorVencer: {
    completa: [{ contrato_id: 'c1', fecha_fin: '2027-01-01', unidad: 'A' }],
    vacia: [{}],
  },
  mapearPanel: {
    completa: {
      mes: '2026-12',
      ingresos_mes_centavos: 100_00,
      mora: { total_centavos: 500_00 },
      morosos: [moroso],
      recaudo: {
        esperado_centavos: 1_000_00,
        aprobado_centavos: 400_00,
        en_revision_centavos: 100_00,
        sin_reportar_centavos: 500_00,
      },
      ocupacion: {},
      pendientes: {},
    },
    vacia: {},
  },
  mapearPagos: { completa: [pago], vacia: [{}] },
  mapearContratosArrendador: {
    completa: [{ id: 'c1', canon_centavos: 100_00, fecha_fin: DIA }],
    vacia: [{}],
  },
  mapearContratosInquilino: { completa: [{ id: 'c1' }], vacia: [{}] },
  mapearEstadoCuenta: {
    completa: {
      periodos: [
        {
          periodo: DIA,
          fechaLimite: DIA,
          canonVigenteCentavos: 100_00,
          montoAprobadoCentavos: 20_00,
          estado: 'VENCIDO',
        },
      ],
    },
    vacia: { periodos: [{ estado: 'VENCIDO' }] },
  },
  mapearDocumentos: {
    completa: [{ id: 'd1', generado_en: NOCHE }],
    vacia: [{}],
  },
  mapearRecibos: {
    completa: [
      {
        pago_id: 'p1',
        periodo: DIA,
        monto_centavos: 100_00,
        recibo: { numero: 1, etiqueta: 'R-000001', emitido_en: NOCHE },
      },
    ],
    vacia: [{}],
  },
  mapearPazYSalvos: {
    completa: [{ id: 'z1', fecha_corte: DIA, emitido_en: NOCHE }],
    vacia: [{}],
  },
};

Object.assign(CASOS, {
  mapearSolicitudes: {
    completa: [{ id: 's1', descripcion: 'x', creado_en: NOCHE }],
    vacia: [{}],
  },
  mapearInmuebles: {
    completa: [
      {
        direccion: 'Calle 1',
        unidades: [{ id: 'u1', nombre: 'A', canon_base_centavos: 100_00 }],
      },
    ],
    vacia: [{ unidades: [{}] }],
  },
  mapearIngresosDelAnio: {
    completa: {
      anio: {
        anio: 2026,
        meses: [
          { mes: '2026-01', actual_centavos: 1_00, anterior_centavos: 0 },
        ],
        total_actual_centavos: 1_00,
        total_anterior_centavos: 2_00,
      },
      por_inmueble: [{ direccion: 'Calle 1', ingresos_anio_centavos: 1_00 }],
    },
    vacia: { anio: { meses: [{}] }, por_inmueble: [{}] },
  },
  mapearTope: { completa: { aplica: true, tope_centavos: 100_00 }, vacia: {} },
});

/** Rutas de los `*_centavos` numéricos sin su `*_cop`, y de los null con un `*_cop` que no es null. */
function centavosSinCop(valor: unknown, ruta = ''): string[] {
  if (Array.isArray(valor))
    return valor.flatMap((v, i) => centavosSinCop(v, `${ruta}[${i}]`));
  if (typeof valor !== 'object' || valor === null) return [];
  const objeto = valor as Record<string, unknown>;
  return Object.entries(objeto).flatMap(([clave, v]) => {
    const aqui = `${ruta}.${clave}`;
    if (!clave.endsWith('_centavos')) return centavosSinCop(v, aqui);
    const cop = objeto[clave.replace(/_centavos$/, '_cop')];
    if (typeof v === 'number') {
      return cop === registro.dinero('x', v).x_cop ? [] : [aqui];
    }
    return v === null && cop === null ? [] : [aqui];
  });
}

const mappers = Object.entries(registro).filter(([n]) =>
  n.startsWith('mapear'),
) as [string, (v: unknown) => unknown][];

describe('cifras y fechas de TODOS los mapeadores', () => {
  it('cada mapeador exportado tiene su caso en esta prueba', () => {
    expect(mappers.map(([n]) => n).sort()).toEqual(Object.keys(CASOS).sort());
  });

  it.each(mappers)('%s: todo *_centavos lleva su *_cop', (nombre, mapear) => {
    expect(centavosSinCop(mapear(CASOS[nombre].completa))).toEqual([]);
  });

  it.each(mappers)(
    '%s: un monto que falta es null en los dos campos, nunca $0',
    (nombre, mapear) => {
      const salida = mapear(CASOS[nombre].vacia);
      expect(centavosSinCop(salida)).toEqual([]);
      expect(JSON.stringify(salida)).not.toContain('"$0"');
    },
  );

  it('el recaudo del panel trae las cuatro cifras en pesos', () => {
    expect(
      registro.mapearPanel(CASOS.mapearPanel.completa).recaudo,
    ).toMatchObject({
      esperado_cop: '$1.000',
      aprobado_cop: '$400',
      en_revision_cop: '$100',
      sin_reportar_cop: '$500',
    });
  });

  describe('fechaDeInstante: el día de Bogotá', () => {
    it.each([
      ['8 p. m. de un día cualquiera', NOCHE, '2026-12-22'],
      ['8 p. m. del último día del mes', FIN_DE_MES, '2026-11-30'],
      ['8 p. m. del 31 de diciembre', FIN_DE_ANIO, '2026-12-31'],
      ['mediodía', new Date('2026-12-22T17:00:00Z'), '2026-12-22'],
    ])('%s', (_n, instante, dia) => {
      expect(registro.fechaDeInstante(instante)).toBe(dia);
      expect(registro.fechaDeInstante(instante.toISOString())).toBe(dia);
      const docs = registro.mapearDocumentos([{ generado_en: instante }]);
      expect(docs[0].generado_en).toBe(dia);
      const paz = registro.mapearPazYSalvos([{ emitido_en: instante }]);
      expect(paz[0].emitido_en).toBe(dia);
      const recibos = registro.mapearRecibos([
        { recibo: { emitido_en: instante } },
      ]);
      expect(recibos[0].recibo).toMatchObject({ emitido_en: dia });
    });
  });

  it('fechaDeDia: una columna de día (medianoche UTC) no se corre', () => {
    expect(registro.fechaDeDia(DIA)).toBe('2026-12-01');
    expect(registro.fechaDeDia('2026-12-01')).toBe('2026-12-01');
    expect(registro.fechaDeDia('2026-12-01T00:00:00.000Z')).toBe('2026-12-01');
    expect(registro.mapearPagos([pago])[0]).toMatchObject({
      fecha: '2026-12-01',
      periodo: '2026-12-01',
    });
    expect(
      registro.mapearPazYSalvos([{ fecha_corte: DIA }])[0].fecha_corte,
    ).toBe('2026-12-01');
  });

  it('lo que no es una fecha es null', () => {
    for (const v of [null, undefined, 5, new Date('x'), 'ayer']) {
      expect(registro.fechaDeDia(v)).toBeNull();
      expect(registro.fechaDeInstante(v)).toBeNull();
    }
  });
});
