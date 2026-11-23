import {
  mapearContratosArrendador,
  mapearContratosInquilino,
  mapearDocumentos,
  mapearEstadoCuenta,
  mapearPagos,
  mapearPanel,
  mapearPazYSalvos,
  mapearRecibos,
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
        metodo: 'transferencia',
        correo: SECRETO,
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
});
