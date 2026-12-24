import {
  calcularEstadoCuenta,
  DatosContratoParaEstadoCuenta,
  DatosIncrementoParaEstadoCuenta,
  DatosPagoParaEstadoCuenta,
  derivarEstadoPagoContrato,
  PeriodoEstadoCuenta,
} from './estado-cuenta.util';

describe('calcularEstadoCuenta', () => {
  it('contrato nuevo sin pagos: el primer período queda PENDIENTE, nunca VENCIDO (B-05b)', () => {
    const contrato: DatosContratoParaEstadoCuenta = {
      fecha_inicio: new Date(Date.UTC(2026, 8, 20)), // 2026-09-20
      fecha_fin: new Date(Date.UTC(2027, 8, 19)),
      dia_pago: 5,
      canon_centavos: 1_000_000,
      cuentas_desde: null,
    };
    const hoy = new Date(Date.UTC(2026, 8, 21)); // 2026-09-21

    const periodos = calcularEstadoCuenta(contrato, [], [], hoy);

    expect(periodos).toHaveLength(1);
    expect(periodos[0].periodo.getTime()).toBe(Date.UTC(2026, 9, 1));
    expect(periodos[0].fecha_limite.getTime()).toBe(Date.UTC(2026, 9, 5));
    expect(periodos[0].estado).toBe('PENDIENTE');
  });

  it('pago anticipado (antes de la fecha límite) por el canon completo: PAGADO (B-05a)', () => {
    const contrato: DatosContratoParaEstadoCuenta = {
      fecha_inicio: new Date(Date.UTC(2026, 8, 20)),
      fecha_fin: new Date(Date.UTC(2027, 8, 19)),
      dia_pago: 5,
      canon_centavos: 1_000_000,
      cuentas_desde: null,
    };
    const pagos: DatosPagoParaEstadoCuenta[] = [
      {
        periodo: new Date(Date.UTC(2026, 9, 1)),
        estado: 'APROBADO',
        monto_centavos: 1_000_000,
        medio: null,
        concepto: 'CANON',
      },
    ];
    const hoy = new Date(Date.UTC(2026, 9, 4)); // 2026-10-04, antes de la fecha límite (10-05)

    const periodos = calcularEstadoCuenta(contrato, [], pagos, hoy);

    expect(periodos).toHaveLength(1);
    expect(periodos[0].estado).toBe('PAGADO');
    expect(periodos[0].monto_aprobado_centavos).toBe(1_000_000);
  });

  it('meses cortos: el ajuste de día se recalcula mes a mes, sin contagiar febrero a marzo', () => {
    const contrato: DatosContratoParaEstadoCuenta = {
      fecha_inicio: new Date(Date.UTC(2026, 0, 15)), // 2026-01-15
      fecha_fin: new Date(Date.UTC(2027, 0, 14)),
      dia_pago: 31,
      canon_centavos: 1_000_000,
      cuentas_desde: null,
    };
    const hoy = new Date(Date.UTC(2026, 3, 1)); // 2026-04-01

    const periodos = calcularEstadoCuenta(contrato, [], [], hoy);

    expect(periodos[0].fecha_limite.getTime()).toBe(Date.UTC(2026, 0, 31));
    expect(periodos[1].fecha_limite.getTime()).toBe(Date.UTC(2026, 1, 28)); // 2026 no es bisiesto
    expect(periodos[2].fecha_limite.getTime()).toBe(Date.UTC(2026, 2, 31)); // marzo no hereda el recorte de febrero
  });

  it('pago parcial en un período ya vencido: PARCIAL con el monto parcial', () => {
    const contrato: DatosContratoParaEstadoCuenta = {
      fecha_inicio: new Date(Date.UTC(2026, 0, 10)), // 2026-01-10
      fecha_fin: new Date(Date.UTC(2027, 0, 9)),
      dia_pago: 10,
      canon_centavos: 1_000_000,
      cuentas_desde: null,
    };
    const pagos: DatosPagoParaEstadoCuenta[] = [
      {
        periodo: new Date(Date.UTC(2026, 0, 1)),
        estado: 'APROBADO',
        monto_centavos: 400_000,
        medio: null,
        concepto: 'CANON',
      },
    ];
    const hoy = new Date(Date.UTC(2026, 0, 15)); // posterior a fecha_limite (01-10) + 1 día

    const periodos = calcularEstadoCuenta(contrato, [], pagos, hoy);

    const periodoEnero = periodos[0];
    expect(periodoEnero.fecha_limite.getTime()).toBe(Date.UTC(2026, 0, 10));
    expect(periodoEnero.estado).toBe('PARCIAL');
    expect(periodoEnero.monto_aprobado_centavos).toBe(400_000);
  });

  it('incremento a mitad de año: los períodos antes del incremento usan el canon anterior y los posteriores el nuevo', () => {
    const contrato: DatosContratoParaEstadoCuenta = {
      fecha_inicio: new Date(Date.UTC(2026, 0, 5)), // 2026-01-05
      fecha_fin: new Date(Date.UTC(2027, 0, 4)),
      dia_pago: 5,
      canon_centavos: 1_100_000, // canon vigente hoy (ya con el incremento)
      cuentas_desde: null,
    };
    const incrementos: DatosIncrementoParaEstadoCuenta[] = [
      {
        fecha_aplicacion: new Date(Date.UTC(2026, 5, 5)), // 2026-06-05, justo la fecha límite de junio
        canon_anterior_centavos: 1_000_000,
        canon_nuevo_centavos: 1_100_000,
      },
    ];
    const hoy = new Date(Date.UTC(2026, 7, 1)); // 2026-08-01

    const periodos = calcularEstadoCuenta(contrato, incrementos, [], hoy);

    // Enero..Mayo (fecha_limite anterior al incremento): canon base.
    for (let indice = 0; indice < 5; indice += 1) {
      expect(periodos[indice].canon_vigente_centavos).toBe(1_000_000);
    }
    // Junio en adelante (fecha_limite >= fecha_aplicacion): canon nuevo.
    for (let indice = 5; indice < periodos.length; indice += 1) {
      expect(periodos[indice].canon_vigente_centavos).toBe(1_100_000);
    }
  });

  // B-92: antes esta prueba fijaba un período extra al final, con la fecha límite recortada a la fecha de
  // fin (clave de diciembre, vencimiento el 15/11). Contexto 5.15 genera los períodos hasta la fecha de
  // fin con el día de pago de cada mes: el 05/12 ya no es de este contrato y no genera período.
  it('fecha_fin a mitad de mes: el último período es el del último día de pago (05/11), sin período posterior', () => {
    const contrato: DatosContratoParaEstadoCuenta = {
      fecha_inicio: new Date(Date.UTC(2026, 0, 5)), // 2026-01-05
      fecha_fin: new Date(Date.UTC(2026, 10, 15)), // 2026-11-15
      dia_pago: 5,
      canon_centavos: 1_000_000,
      cuentas_desde: null,
    };
    const hoy = new Date(Date.UTC(2027, 0, 1)); // muy posterior, para no cortar por "hoy"

    const periodos = calcularEstadoCuenta(contrato, [], [], hoy);

    const ultimo = periodos[periodos.length - 1];
    expect(periodos).toHaveLength(11);
    expect(ultimo.fecha_limite.getTime()).toBe(Date.UTC(2026, 10, 5));
    // La clave de mes del último período es noviembre: no hay período de diciembre.
    expect(ultimo.periodo.getTime()).toBe(Date.UTC(2026, 10, 1));

    for (const periodo of periodos) {
      expect(periodo.fecha_limite.getTime()).toBeLessThanOrEqual(
        Date.UTC(2026, 10, 15),
      );
    }
  });

  it('con dos o más incrementos, usa el más reciente aplicable (no el primero ni el último de la lista sin filtrar)', () => {
    const contrato: DatosContratoParaEstadoCuenta = {
      fecha_inicio: new Date(Date.UTC(2026, 0, 1)), // 2026-01-01
      fecha_fin: new Date(Date.UTC(2027, 0, 1)),
      dia_pago: 1,
      canon_centavos: 1_300_000, // canon vigente hoy (tras el incremento de julio)
      cuentas_desde: null,
    };
    // Orden deliberadamente desordenado: ni el primero ni el último del
    // arreglo son el "más reciente aplicable" en todos los casos.
    const incrementos: DatosIncrementoParaEstadoCuenta[] = [
      {
        fecha_aplicacion: new Date(Date.UTC(2026, 6, 1)), // julio
        canon_anterior_centavos: 1_200_000,
        canon_nuevo_centavos: 1_300_000,
      },
      {
        fecha_aplicacion: new Date(Date.UTC(2026, 4, 1)), // mayo
        canon_anterior_centavos: 1_100_000,
        canon_nuevo_centavos: 1_200_000,
      },
      {
        fecha_aplicacion: new Date(Date.UTC(2026, 2, 1)), // marzo
        canon_anterior_centavos: 1_000_000,
        canon_nuevo_centavos: 1_100_000,
      },
    ];
    const hoy = new Date(Date.UTC(2026, 8, 1)); // 2026-09-01

    const periodos = calcularEstadoCuenta(contrato, incrementos, [], hoy);

    // Período de fecha_limite = 2026-02-01: ningún incremento aplica todavía.
    expect(periodos[1].fecha_limite.getTime()).toBe(Date.UTC(2026, 1, 1));
    expect(periodos[1].canon_vigente_centavos).toBe(1_000_000);

    // Período de fecha_limite = 2026-05-01: aplican marzo y mayo; el más
    // reciente es mayo (1.200.000), no marzo (el primero cronológicamente)
    // ni julio (el primer elemento del arreglo).
    expect(periodos[4].fecha_limite.getTime()).toBe(Date.UTC(2026, 4, 1));
    expect(periodos[4].canon_vigente_centavos).toBe(1_200_000);

    // Período de fecha_limite = 2026-08-01: los tres incrementos aplican;
    // el más reciente es julio (1.300.000).
    expect(periodos[7].fecha_limite.getTime()).toBe(Date.UTC(2026, 7, 1));
    expect(periodos[7].canon_vigente_centavos).toBe(1_300_000);
  });

  it('un EFECTIVO por confirmar no pone el período en revisión: sigue vencido, o pendiente si aún no vence', () => {
    const contrato: DatosContratoParaEstadoCuenta = {
      fecha_inicio: new Date(Date.UTC(2026, 0, 10)),
      fecha_fin: new Date(Date.UTC(2027, 0, 9)),
      dia_pago: 10,
      canon_centavos: 1_000_000,
      cuentas_desde: null,
    };
    const enero = {
      periodo: new Date(Date.UTC(2026, 0, 1)),
      monto_centavos: 1_000_000,
      medio: 'EFECTIVO',
      concepto: 'CANON',
    } as const;
    const estadoCon = (
      estado: 'PENDIENTE' | 'APROBADO' | 'ANULADO',
      dia: number,
    ) =>
      calcularEstadoCuenta(
        contrato,
        [],
        [{ ...enero, estado }],
        new Date(Date.UTC(2026, 0, dia)),
      )[0].estado;
    expect(estadoCon('PENDIENTE', 20)).toBe('VENCIDO');
    expect(estadoCon('PENDIENTE', 10)).toBe('PENDIENTE');
    expect(estadoCon('APROBADO', 20)).toBe('PAGADO');
    expect(estadoCon('ANULADO', 20)).toBe('VENCIDO');
  });

  it('un pago PENDIENTE (sin aprobar) en un período ya vencido: EN_REVISION, no VENCIDO', () => {
    const contrato: DatosContratoParaEstadoCuenta = {
      fecha_inicio: new Date(Date.UTC(2026, 0, 10)), // 2026-01-10
      fecha_fin: new Date(Date.UTC(2027, 0, 9)),
      dia_pago: 10,
      canon_centavos: 1_000_000,
      cuentas_desde: null,
    };
    const pagos: DatosPagoParaEstadoCuenta[] = [
      {
        periodo: new Date(Date.UTC(2026, 0, 1)),
        estado: 'PENDIENTE',
        monto_centavos: 1_000_000,
        medio: null,
        concepto: 'CANON',
      },
    ];
    const hoy = new Date(Date.UTC(2026, 1, 20)); // muy posterior a la fecha límite

    const periodos = calcularEstadoCuenta(contrato, [], pagos, hoy);

    expect(periodos[0].fecha_limite.getTime()).toBe(Date.UTC(2026, 0, 10));
    expect(periodos[0].estado).toBe('EN_REVISION');
    expect(periodos[0].monto_aprobado_centavos).toBe(0);
  });

  it('no genera períodos después de "hoy" ni después de fecha_fin', () => {
    const contrato: DatosContratoParaEstadoCuenta = {
      fecha_inicio: new Date(Date.UTC(2026, 0, 1)),
      fecha_fin: new Date(Date.UTC(2026, 11, 31)),
      dia_pago: 1,
      canon_centavos: 1_000_000,
      cuentas_desde: null,
    };
    const hoy = new Date(Date.UTC(2026, 0, 1)); // mismo día del inicio

    const periodos = calcularEstadoCuenta(contrato, [], [], hoy);

    expect(periodos).toHaveLength(1);
  });
});

describe('calcularEstadoCuenta: canon vigente por período (B-49)', () => {
  // dia_pago = 1: las fechas límite son 1-ene, 1-feb, 1-mar, ...
  function contrato(canonVigenteHoy: number): DatosContratoParaEstadoCuenta {
    return {
      fecha_inicio: new Date(Date.UTC(2026, 0, 1)),
      fecha_fin: new Date(Date.UTC(2027, 0, 1)),
      dia_pago: 1,
      canon_centavos: canonVigenteHoy,
      cuentas_desde: null,
    };
  }
  const hoy = new Date(Date.UTC(2026, 5, 15)); // 2026-06-15 → 7 períodos (límites 1-ene .. 1-jul)

  function canones(
    canonVigenteHoy: number,
    incrementos: DatosIncrementoParaEstadoCuenta[],
  ): number[] {
    return calcularEstadoCuenta(
      contrato(canonVigenteHoy),
      incrementos,
      [],
      hoy,
    ).map((periodo) => periodo.canon_vigente_centavos);
  }

  it('sin incrementos: todos los períodos usan el canon del contrato', () => {
    expect(canones(1_000_000, [])).toEqual([
      1_000_000, 1_000_000, 1_000_000, 1_000_000, 1_000_000, 1_000_000,
      1_000_000,
    ]);
  });

  it('un incremento: antes usa el canon anterior; desde su fecha, el nuevo', () => {
    const incrementos: DatosIncrementoParaEstadoCuenta[] = [
      {
        fecha_aplicacion: new Date(Date.UTC(2026, 3, 1)), // = fecha límite de abril
        canon_anterior_centavos: 1_000_000,
        canon_nuevo_centavos: 1_100_000,
      },
    ];
    expect(canones(1_100_000, incrementos)).toEqual([
      1_000_000, 1_000_000, 1_000_000, 1_100_000, 1_100_000, 1_100_000,
      1_100_000,
    ]);
  });

  it('dos incrementos: cada período toma el canon que regía en su fecha límite', () => {
    const incrementos: DatosIncrementoParaEstadoCuenta[] = [
      {
        fecha_aplicacion: new Date(Date.UTC(2026, 1, 15)),
        canon_anterior_centavos: 1_000_000,
        canon_nuevo_centavos: 1_100_000,
      },
      {
        fecha_aplicacion: new Date(Date.UTC(2026, 4, 1)),
        canon_anterior_centavos: 1_100_000,
        canon_nuevo_centavos: 1_210_000,
      },
    ];
    // límites: 1-ene, 1-feb, 1-mar, 1-abr, 1-may, 1-jun, 1-jul
    expect(canones(1_210_000, incrementos)).toEqual([
      1_000_000, 1_000_000, 1_100_000, 1_100_000, 1_210_000, 1_210_000,
      1_210_000,
    ]);
  });

  it('período anterior al primer incremento: usa canon_anterior del primero, no el canon vigente del contrato', () => {
    const incrementos: DatosIncrementoParaEstadoCuenta[] = [
      {
        fecha_aplicacion: new Date(Date.UTC(2026, 5, 10)), // 10-jun
        canon_anterior_centavos: 900_000,
        canon_nuevo_centavos: 990_000,
      },
    ];
    // límites 1-ene..1-jun son anteriores al incremento (10-jun); 1-jul ya no.
    expect(canones(990_000, incrementos)).toEqual([
      900_000, 900_000, 900_000, 900_000, 900_000, 900_000, 990_000,
    ]);
  });

  it('un período pagado por el canon original sigue PAGADO tras un incremento posterior', () => {
    const incrementos: DatosIncrementoParaEstadoCuenta[] = [
      {
        fecha_aplicacion: new Date(Date.UTC(2026, 5, 10)),
        canon_anterior_centavos: 1_000_000,
        canon_nuevo_centavos: 1_100_000,
      },
    ];
    const pagos: DatosPagoParaEstadoCuenta[] = [
      {
        periodo: new Date(Date.UTC(2026, 0, 1)),
        estado: 'APROBADO',
        monto_centavos: 1_000_000,
        medio: null,
        concepto: 'CANON',
      },
    ];

    const periodos = calcularEstadoCuenta(
      contrato(1_100_000),
      incrementos,
      pagos,
      hoy,
    );

    expect(periodos[0].estado).toBe('PAGADO');
  });
});

describe('derivarEstadoPagoContrato', () => {
  function periodo(
    overrides: Partial<PeriodoEstadoCuenta>,
  ): PeriodoEstadoCuenta {
    return {
      periodo: new Date(Date.UTC(2026, 0, 1)),
      fecha_limite: new Date(Date.UTC(2026, 0, 5)),
      canon_vigente_centavos: 1_000_000,
      monto_aprobado_centavos: 1_000_000,
      estado: 'PAGADO',
      ...overrides,
    };
  }

  it('devuelve PENDIENTE cuando no hay ningún período generado', () => {
    expect(derivarEstadoPagoContrato([])).toBe('PENDIENTE');
  });

  it('devuelve PENDIENTE cuando el único período generado está PENDIENTE (contrato recién iniciado)', () => {
    const periodos = [periodo({ estado: 'PENDIENTE' })];
    expect(derivarEstadoPagoContrato(periodos)).toBe('PENDIENTE');
  });

  it('devuelve AL_DIA cuando ningún período está VENCIDO ni PARCIAL', () => {
    const periodos = [
      periodo({ estado: 'PAGADO' }),
      periodo({ estado: 'PENDIENTE' }),
      periodo({ estado: 'EN_REVISION' }),
    ];
    expect(derivarEstadoPagoContrato(periodos)).toBe('AL_DIA');
  });

  it('devuelve EN_MORA cuando algún período está VENCIDO', () => {
    const periodos = [
      periodo({ estado: 'PAGADO' }),
      periodo({ estado: 'VENCIDO' }),
    ];
    expect(derivarEstadoPagoContrato(periodos)).toBe('EN_MORA');
  });

  it('devuelve EN_MORA cuando algún período está PARCIAL', () => {
    const periodos = [
      periodo({ estado: 'PENDIENTE' }),
      periodo({ estado: 'PARCIAL' }),
    ];
    expect(derivarEstadoPagoContrato(periodos)).toBe('EN_MORA');
  });

  describe('un arriendo que ya existía (BK1 F3)', () => {
    const contrato = {
      fecha_inicio: new Date('2024-03-10T00:00:00Z'),
      fecha_fin: new Date('2027-03-09T00:00:00Z'),
      dia_pago: 5,
      canon_centavos: 1_000_000,
    };
    const hoy = new Date('2026-06-20T00:00:00Z');
    const junio = new Date('2026-06-01T00:00:00Z');
    const pago = {
      periodo: junio,
      estado: 'APROBADO' as const,
      monto_centavos: 1_000_000,
      medio: null,
    };

    it('los meses anteriores a cuentas_desde no se generan y los demás son los mismos', () => {
      const todos = calcularEstadoCuenta(
        { ...contrato, cuentas_desde: null },
        [],
        [],
        hoy,
      );
      const desdeJunio = calcularEstadoCuenta(
        { ...contrato, cuentas_desde: junio },
        [],
        [],
        hoy,
      );
      expect(todos.length).toBeGreaterThan(24);
      expect(desdeJunio.length).toBeGreaterThan(0);
      expect(desdeJunio).toEqual(todos.filter((p) => p.periodo >= junio));
    });

    it('con cuentas desde el mes entrante todavía no debe nada', () => {
      const periodos = calcularEstadoCuenta(
        { ...contrato, cuentas_desde: new Date('2026-07-01T00:00:00Z') },
        [],
        [],
        hoy,
      );
      expect(derivarEstadoPagoContrato(periodos)).not.toBe('EN_MORA');
      expect(periodos.every((p) => p.periodo > junio)).toBe(true);
    });

    it('un abono al saldo de antes no paga ningún mes, aunque diga el mismo mes', () => {
      const conConcepto = (concepto: 'CANON' | 'SALDO_ANTERIOR') =>
        calcularEstadoCuenta(
          { ...contrato, cuentas_desde: junio },
          [],
          [{ ...pago, concepto }],
          hoy,
        )[0].estado;
      expect(conConcepto('CANON')).toBe('PAGADO');
      expect(conConcepto('SALDO_ANTERIOR')).toBe('VENCIDO');
    });
  });
});
