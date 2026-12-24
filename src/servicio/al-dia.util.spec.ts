import {
  arriendoAlDia,
  estadoDeFactura,
  FilaServicio,
  filaEnMes,
  menosResuelto,
  mesDeTexto,
  normalizarNumero,
  PagoDelArriendo,
} from './al-dia.util';

const mes = (texto: string) => mesDeTexto(texto)!;
const fila = (
  desde: string,
  modo: FilaServicio['modo'],
  segundo = 0,
): FilaServicio => ({
  servicio: 'AGUA',
  modo,
  numero_cuenta: null,
  vigente_desde: mes(desde),
  creado_en: new Date(Date.UTC(2026, 0, 1, 0, 0, segundo)),
});

describe('quién paga cada servicio (BK1 F9)', () => {
  it('cambiar desde enero no cambia diciembre, y antes de la primera fila nadie ha dicho nada', () => {
    const filas = [
      fila('2027-01', 'VA_EN_EL_ARRIENDO'),
      fila('2026-10', 'QUIEN_VIVE_AHI'),
    ];
    const modo = (m: string) => filaEnMes(filas, 'AGUA', mes(m))?.modo ?? null;
    expect(modo('2026-09')).toBeNull();
    expect(modo('2026-12')).toBe('QUIEN_VIVE_AHI');
    expect(modo('2027-01')).toBe('VA_EN_EL_ARRIENDO');
    expect(modo('2027-08')).toBe('VA_EN_EL_ARRIENDO');
    expect(filaEnMes(filas, 'LUZ', mes('2027-01'))).toBeNull();
  });

  it('dos cambios para el mismo mes: vale el último, en cualquier orden de lectura', () => {
    const filas = [fila('2026-10', 'NO_HAY', 2), fila('2026-10', 'SE_REPARTE')];
    for (const orden of [filas, [...filas].reverse()]) {
      expect(filaEnMes(orden, 'AGUA', mes('2026-10'))?.modo).toBe('NO_HAY');
    }
  });
});

describe('estado de una factura', () => {
  const HOY = new Date();
  const factura = (pagada: boolean, foto: boolean, confirmado: boolean) =>
    estadoDeFactura({
      pagada_en: pagada ? HOY : null,
      comprobante_ruta: foto ? 'x' : null,
      pago_confirmado_en: confirmado ? HOY : null,
    });

  it('sin comprobante y sin confirmar nunca cuenta como pagada', () => {
    expect(factura(false, false, false)).toBe('FALTA');
    expect(factura(true, false, false)).toBe('POR_CONFIRMAR');
    expect(factura(true, true, false)).toBe('PAGADO');
    expect(factura(true, false, true)).toBe('PAGADO');
  });

  it('sin facturas es «sin recibo», nunca una deuda; con varias manda la menos resuelta', () => {
    expect(menosResuelto([])).toBe('SIN_RECIBO');
    expect(menosResuelto(['PAGADO', 'POR_CONFIRMAR'])).toBe('POR_CONFIRMAR');
    expect(menosResuelto(['PAGADO', 'FALTA', 'POR_CONFIRMAR'])).toBe('FALTA');
    expect(menosResuelto(['PAGADO', 'PAGADO'])).toBe('PAGADO');
  });
});

describe('el arriendo en el tablero', () => {
  const periodo = { canon_vigente_centavos: 100, fecha_limite: new Date() };
  const pago = (datos: Partial<PagoDelArriendo> = {}): PagoDelArriendo => ({
    estado: 'APROBADO',
    monto_centavos: 100,
    registrado_por: 'INQUILINO',
    comprobante_ruta: null,
    en_desacuerdo: false,
    ...datos,
  });
  const estado = (...pagos: PagoDelArriendo[]) =>
    arriendoAlDia(periodo, pagos).estado;

  it('lo pendiente y lo que está en desacuerdo quedan por confirmar', () => {
    expect(estado()).toBe('FALTA');
    expect(estado(pago())).toBe('PAGADO');
    expect(estado(pago({ estado: 'PENDIENTE' }))).toBe('POR_CONFIRMAR');
    expect(estado(pago({ en_desacuerdo: true }))).toBe('POR_CONFIRMAR');
    expect(estado(pago({ estado: 'ANULADO' }))).toBe('FALTA');
    expect(estado(pago({ estado: 'RECHAZADO' }))).toBe('FALTA');
  });

  it('una parte pagada sigue faltando y dice cuánto va', () => {
    const r = arriendoAlDia(periodo, [pago({ monto_centavos: 40 })]);
    expect([r.estado, r.pagado_centavos]).toEqual(['FALTA', 40]);
    expect(estado(pago(), pago({ en_desacuerdo: true }))).toBe('PAGADO');
  });

  it('un mes sin cuota de arriendo no le toca', () => {
    expect(arriendoAlDia(null, []).estado).toBe('NO_LE_TOCA');
  });
});

it('meses y números', () => {
  expect(mesDeTexto('2026-13')).toBeNull();
  expect(mesDeTexto('2026-1')).toBeNull();
  expect(mesDeTexto('2026-12')?.toISOString()).toBe('2026-12-01T00:00:00.000Z');
  expect(normalizarNumero(' 12-34 ab.5 ')).toBe('1234AB5');
});
