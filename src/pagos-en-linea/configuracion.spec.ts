import {
  leerConfiguracionPagoEnLinea,
  pagoEnLineaActivo,
} from './configuracion';

// Evidentemente inventadas.
const LLAVES = {
  WOMPI_LLAVE_PUBLICA: 'pub_test_inventada',
  WOMPI_LLAVE_PRIVADA: 'prv_test_inventada',
  WOMPI_SECRETO_EVENTOS: 'test_events_inventado',
  WOMPI_SECRETO_INTEGRIDAD: 'test_integrity_inventado',
};
const DE_PRODUCCION = {
  WOMPI_LLAVE_PUBLICA: 'pub_prod_inventada',
  WOMPI_LLAVE_PRIVADA: 'prv_prod_inventada',
  WOMPI_SECRETO_EVENTOS: 'prod_events_inventado',
  WOMPI_SECRETO_INTEGRIDAD: 'prod_integrity_inventado',
};
const errorCon = (env: Record<string, string>): string => {
  try {
    leerConfiguracionPagoEnLinea(env);
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error('Arrancó.');
};

describe('configuración del pago en línea (BK4 J6)', () => {
  it('apagado si no se dice nada', () => {
    for (const env of [{}, { PAGOS_EN_LINEA: '' }]) {
      expect(leerConfiguracionPagoEnLinea(env).modo).toBe('desactivado');
      expect(pagoEnLineaActivo(env)).toBe(false);
    }
  });

  it('de mentira no pide llaves, y las de prueba no le estorban', () => {
    expect(
      leerConfiguracionPagoEnLinea({ PAGOS_EN_LINEA: 'de_mentira' }),
    ).toEqual({ modo: 'de_mentira', proveedor: 'DE_MENTIRA' });
    expect(pagoEnLineaActivo({ PAGOS_EN_LINEA: 'de_mentira', ...LLAVES })).toBe(
      true,
    );
  });

  it('con Wompi trae sus cuatro llaves, y sin una no arranca', () => {
    expect(
      leerConfiguracionPagoEnLinea({
        PAGOS_EN_LINEA: 'wompi_pruebas',
        ...LLAVES,
      }),
    ).toMatchObject({
      proveedor: 'WOMPI_PRUEBAS',
      llaves: { publica: LLAVES.WOMPI_LLAVE_PUBLICA },
    });
    for (const variable of Object.keys(LLAVES)) {
      expect(
        errorCon({
          PAGOS_EN_LINEA: 'wompi_pruebas',
          ...LLAVES,
          [variable]: '',
        }),
      ).toContain(variable);
    }
  });

  it('un valor raro no arranca y el error no lo repite', () => {
    for (const raro of [
      'wompi',
      'produccion',
      'DE_MENTIRA',
      ' de_mentira',
      'true',
      'si',
    ]) {
      const mensaje = errorCon({ PAGOS_EN_LINEA: raro });
      expect(mensaje).toContain('PAGOS_EN_LINEA');
      expect(mensaje).not.toContain(`«${raro}»`);
      expect(mensaje.split(' ')).not.toContain(raro);
    }
  });

  it.each(['desactivado', 'de_mentira', 'wompi_pruebas'])(
    'en %s, una llave de producción en cualquier variable no arranca y nunca se muestra',
    (modo) => {
      for (const [variable, llave] of Object.entries(DE_PRODUCCION)) {
        for (const valor of [
          llave,
          ` ${LLAVES[variable as keyof typeof LLAVES]}`,
          `${LLAVES[variable as keyof typeof LLAVES]} ${llave}`,
          'cualquier-cosa',
        ]) {
          const mensaje = errorCon({
            PAGOS_EN_LINEA: modo,
            ...LLAVES,
            [variable]: valor,
          });
          expect(mensaje).toContain(variable);
          expect(mensaje).not.toContain(valor);
          expect(mensaje).not.toContain('inventad');
        }
      }
    },
  );
});
