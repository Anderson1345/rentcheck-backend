import { contratoDelMes, estadoDeParte, pesoParaGuardar } from './parte.util';

describe('la parte de cada quien (BK1 F10)', () => {
  const estado = (
    valor: number,
    entregado: number,
    dicho: number,
    reclamo = false,
  ) =>
    estadoDeParte(
      {
        valor_centavos: valor,
        entregado_centavos: entregado,
        dicho_centavos: dicho,
      },
      reclamo,
    );

  it('lo que se dice queda por confirmar; si el valor sube, vuelve a faltar; si baja, sigue recibida', () => {
    expect(estado(100, 0, 0)).toBe('POR_DAR');
    expect(estado(100, 0, 100)).toBe('DICE_QUE_DIO');
    expect(estado(100, 100, 0)).toBe('RECIBIDA');
    expect(estado(120, 100, 0)).toBe('POR_DAR');
    expect(estado(80, 100, 0)).toBe('RECIBIDA');
    expect(estado(100, 100, 0, true)).toBe('EN_RECLAMO');
  });

  it('el peso se guarda entero: centésimas en porcentaje y 1 en partes iguales', () => {
    expect(pesoParaGuardar('PORCENTAJE', 33.33)).toBe(3333);
    expect(pesoParaGuardar('PORCENTAJE', 0.29)).toBe(29);
    expect(pesoParaGuardar('PERSONAS', 4)).toBe(4);
    expect(pesoParaGuardar('PARTES_IGUALES', 9)).toBe(1);
  });

  it('dos arriendos en el mismo mes: el que tuvo más días; ninguno si la unidad estuvo sola', () => {
    const dia = (d: string) => new Date(`${d}T00:00:00Z`);
    const c = (id: string, desde: string, hasta: string) => ({
      id,
      fecha_inicio: dia(desde),
      fin: dia(hasta),
    });
    const mes = dia('2026-11-01');
    const viejo = c('viejo', '2025-11-11', '2026-11-10');
    const nuevo = c('nuevo', '2026-11-12', '2027-11-11');
    expect(contratoDelMes([viejo, nuevo], mes)?.id).toBe('nuevo');
    expect(contratoDelMes([viejo], mes)?.id).toBe('viejo');
    expect(contratoDelMes([viejo], dia('2026-12-01'))).toBeNull();
    expect(contratoDelMes([nuevo], dia('2026-10-01'))).toBeNull();
  });
});
