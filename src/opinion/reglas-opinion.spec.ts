import {
  type ArriendoParaOpinar,
  porQueNoSePuede,
  saleEl,
  seVe,
  yaSalio,
} from './reglas-opinion';

const dia = (texto: string) => new Date(`${texto}T00:00:00Z`);

describe('Cuándo sale una opinión y quién puede opinar (BK4 J4)', () => {
  const sinSalir = {
    // 9 p. m. del 1 de marzo en Bogotá: en UTC ya es el 2.
    enviada_en: new Date('2026-03-02T02:00:00Z'),
    publicada_en: null,
    retirada_en: null,
  };

  it('sale a los 14 días de Bogotá, desde la medianoche de ese día y no antes', () => {
    expect(saleEl(sinSalir)).toEqual(dia('2026-03-15'));
    expect(yaSalio(sinSalir, new Date('2026-03-15T04:59:59Z'))).toBe(false);
    expect(yaSalio(sinSalir, new Date('2026-03-15T05:00:00Z'))).toBe(true);
    expect(
      yaSalio(
        { ...sinSalir, publicada_en: new Date('2026-03-03T00:00:00Z') },
        new Date('2026-03-03T00:00:00Z'),
      ),
    ).toBe(true);
  });

  it('una retirada no se ve nunca, ni con el plazo cumplido ni publicada', () => {
    const tarde = new Date('2026-06-01T00:00:00Z');
    expect(seVe(sinSalir, tarde)).toBe(true);
    for (const publicada_en of [null, new Date('2026-03-10T00:00:00Z')]) {
      expect(
        seVe({ ...sinSalir, publicada_en, retirada_en: new Date() }, tarde),
      ).toBe(false);
    }
    expect(seVe(undefined, tarde)).toBe(false);
  });

  const arriendo = (
    datos: Partial<ArriendoParaOpinar> = {},
  ): ArriendoParaOpinar => ({
    estado: 'VENCIDO',
    fecha_inicio: dia('2026-01-10'),
    fecha_fin: dia('2026-04-09'),
    terminacionAnticipadaConfirmadaEn: null,
    terminacion_fecha_efectiva: null,
    vinculado_en: new Date(),
    inquilino: { baja_en: null },
    ...datos,
  });
  const hoy = dia('2026-04-10');

  it.each([
    ['3 meses justos', {}, null],
    ['un día menos', { fecha_fin: dia('2026-04-08') }, 'MUY_CORTO'],
    [
      'un fin de mes corto: del 30 de noviembre al 27 de febrero',
      { fecha_inicio: dia('2025-11-30'), fecha_fin: dia('2026-02-27') },
      null,
    ],
    [
      'terminado antes: cuenta la fecha en que salió y no la del contrato',
      {
        estado: 'TERMINADO_ANTICIPADAMENTE',
        fecha_fin: dia('2027-01-09'),
        terminacionAnticipadaConfirmadaEn: new Date('2026-04-01T00:00:00Z'),
        terminacion_fecha_efectiva: dia('2026-04-08'),
      },
      'MUY_CORTO',
    ],
    ['en curso', { estado: 'ACTIVO' }, 'SIGUE_EN_CURSO'],
    ['cancelado', { estado: 'CANCELADO' }, 'SIGUE_EN_CURSO'],
    ['sin vincular', { vinculado_en: null }, 'SIN_CUENTA'],
    ['con la cuenta cerrada', { inquilino: { baja_en: hoy } }, 'SIN_CUENTA'],
  ] as const)('%s', (_, datos, motivo) => {
    expect(porQueNoSePuede(arriendo(datos), hoy)).toBe(motivo);
  });

  it('hasta 60 días después de terminar, ese día incluido', () => {
    expect(porQueNoSePuede(arriendo(), dia('2026-06-08'))).toBeNull();
    expect(porQueNoSePuede(arriendo(), dia('2026-06-09'))).toBe(
      'PASO_EL_PLAZO',
    );
  });
});
