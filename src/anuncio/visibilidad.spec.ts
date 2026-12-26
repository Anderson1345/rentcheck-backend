import { sumarDiasUTC } from '../common/fechas-contrato.util';
import { hoyEnBogota } from '../common/hoy-bogota.util';
import {
  type ContratoDelLugar,
  type FotoDelLugar,
  libreDesde,
  razonDeFoto,
  situacionDe,
  venceEn,
} from './visibilidad';

const AHORA = new Date();
const HOY = hoyEnBogota(AHORA);
const dia = (n: number) => sumarDiasUTC(HOY, n);
const texto = (n: number) => dia(n).toISOString().slice(0, 10);
const hace = (dias: number, ms = 0) =>
  new Date(AHORA.getTime() - dias * 86_400_000 - ms);

const contrato = (datos: Partial<ContratoDelLugar> = {}): ContratoDelLugar => ({
  estado: 'ACTIVO',
  fecha_inicio: dia(-100),
  fecha_fin: dia(100),
  terminacionAnticipadaConfirmadaEn: null,
  terminacion_fecha_efectiva: null,
  aviso_no_renovacion: null,
  ...datos,
});

describe('situacionDe', () => {
  const anuncio = {
    estado: 'PUBLICADO',
    confirmado_en: hace(1),
    oculto_en: null,
  } as const;

  it('a los 15 días exactos deja de verse, y un milisegundo antes todavía se ve', () => {
    const el = (confirmado_en: Date) =>
      situacionDe({ ...anuncio, confirmado_en }, AHORA);
    expect(el(hace(0))).toBe('VISIBLE');
    expect(el(hace(15, -1))).toBe('VISIBLE');
    expect(el(hace(15))).toBe('POR_CONFIRMAR');
    expect(venceEn(hace(15))).toEqual(AHORA);
  });

  it('cerrado manda sobre todo; en revisión, sobre pausado; pausado, sobre por confirmar', () => {
    const viejo = { ...anuncio, confirmado_en: hace(40) };
    expect(
      situacionDe({ ...viejo, estado: 'CERRADO', oculto_en: AHORA }, AHORA),
    ).toBe('CERRADO');
    expect(
      situacionDe({ ...viejo, estado: 'PAUSADO', oculto_en: AHORA }, AHORA),
    ).toBe('EN_REVISION');
    expect(situacionDe({ ...viejo, estado: 'PAUSADO' }, AHORA)).toBe('PAUSADO');
  });
});

describe('libreDesde', () => {
  const de = (contratos: ContratoDelLugar[], disponible: number | null = 0) =>
    libreDesde(
      {
        contratos,
        disponible_desde: disponible === null ? null : dia(disponible),
      },
      HOY,
    );

  it('sin contrato: ya, o desde el día que diga la ficha', () => {
    expect(de([])).toEqual({ ocupada: false, libre_desde: null });
    expect(de([], -20)).toEqual({ ocupada: false, libre_desde: null });
    expect(de([], null)).toEqual({ ocupada: false, libre_desde: null });
    expect(de([], 12)).toEqual({ ocupada: false, libre_desde: texto(12) });
    for (const estado of ['VENCIDO', 'TERMINADO_ANTICIPADAMENTE'] as const) {
      expect(de([contrato({ estado })]).ocupada).toBe(false);
    }
  });

  it('activo sin salida, o uno programado: ocupada', () => {
    const ocupada = { ocupada: true, libre_desde: null };
    expect(de([contrato()])).toEqual(ocupada);
    expect(de([contrato({ estado: 'PROGRAMADO' })])).toEqual(ocupada);
    // Pedida y sin confirmar, no es una salida segura; un aviso cancelado, tampoco.
    expect(de([contrato({ terminacion_fecha_efectiva: dia(10) })])).toEqual(
      ocupada,
    );
    expect(
      de([contrato({ aviso_no_renovacion: { cancelado_en: AHORA } })]),
    ).toEqual(ocupada);
    // Se va uno, pero ya hay otro por entrar.
    expect(
      de([
        contrato({ aviso_no_renovacion: { cancelado_en: null } }),
        contrato({ estado: 'PROGRAMADO' }),
      ]),
    ).toEqual(ocupada);
  });

  it('con salida segura: desde el día siguiente al último', () => {
    expect(
      de([contrato({ aviso_no_renovacion: { cancelado_en: null } })]),
    ).toEqual({ ocupada: false, libre_desde: texto(101) });
    expect(
      de([
        contrato({
          terminacionAnticipadaConfirmadaEn: AHORA,
          terminacion_fecha_efectiva: dia(10),
          aviso_no_renovacion: { cancelado_en: null },
        }),
      ]),
    ).toEqual({ ocupada: false, libre_desde: texto(11) });
  });

  it('si la ficha dice un día más lejano, vale ese', () => {
    const saliendo = contrato({ aviso_no_renovacion: { cancelado_en: null } });
    expect(de([saliendo], 130).libre_desde).toBe(texto(130));
    expect(de([saliendo], 30).libre_desde).toBe(texto(101));
  });
});

describe('razonDeFoto', () => {
  const foto = (datos: Partial<FotoDelLugar> = {}): FotoDelLugar => ({
    visible: true,
    tomada_en: hace(30),
    sin_ubicacion_en: AHORA,
    mostrar_habitada_en: null,
    ...datos,
  });

  it('una foto normal sale', () => {
    expect(razonDeFoto(foto(), [])).toBeNull();
  });

  it('escondida o con ubicación, no', () => {
    expect(razonDeFoto(foto({ visible: false }), [])).toBe('ESCONDIDA');
    expect(razonDeFoto(foto({ sin_ubicacion_en: null }), [])).toBe(
      'CON_UBICACION',
    );
  });

  it('tomada mientras alguien vivía ahí, no; salvo que quien arrienda la muestre', () => {
    const viviendo = [contrato()];
    expect(razonDeFoto(foto(), viviendo)).toBe('CON_ALGUIEN_VIVIENDO');
    expect(
      razonDeFoto(foto({ mostrar_habitada_en: AHORA }), viviendo),
    ).toBeNull();
    // Mostrarla no la salva de estar escondida ni de traer la ubicación.
    expect(
      razonDeFoto(
        foto({ mostrar_habitada_en: AHORA, sin_ubicacion_en: null }),
        viviendo,
      ),
    ).toBe('CON_UBICACION');
  });

  it('cuenta del primer al último día de cada contrato, los dos incluidos', () => {
    const vencido = contrato({
      estado: 'VENCIDO',
      fecha_inicio: dia(-60),
      fecha_fin: dia(-20),
    });
    const el = (n: number, c = vencido) =>
      // Mediodía de Bogotá de ese día.
      razonDeFoto(
        foto({ tomada_en: new Date(dia(n).getTime() + 17 * 3_600_000) }),
        [c],
      );
    expect(el(-61)).toBeNull();
    expect(el(-60)).toBe('CON_ALGUIEN_VIVIENDO');
    expect(el(-20)).toBe('CON_ALGUIEN_VIVIENDO');
    expect(el(-19)).toBeNull();
    const terminado = contrato({
      ...vencido,
      estado: 'TERMINADO_ANTICIPADAMENTE',
      terminacionAnticipadaConfirmadaEn: hace(45),
      terminacion_fecha_efectiva: dia(-40),
    });
    expect(el(-40, terminado)).toBe('CON_ALGUIEN_VIVIENDO');
    expect(el(-39, terminado)).toBeNull();
  });

  it('el día es el de Bogotá, no el de Londres', () => {
    const vencido = contrato({ estado: 'VENCIDO', fecha_fin: dia(-20) });
    // Las 10 de la noche del último día en Bogotá ya son del día siguiente en UTC.
    const tarde = new Date(dia(-20).getTime() + 27 * 3_600_000);
    expect(razonDeFoto(foto({ tomada_en: tarde }), [vencido])).toBe(
      'CON_ALGUIEN_VIVIENDO',
    );
  });

  it('uno programado o cancelado no cuenta: nadie vivió ahí', () => {
    for (const estado of ['PROGRAMADO', 'CANCELADO'] as const) {
      expect(razonDeFoto(foto(), [contrato({ estado })])).toBeNull();
    }
  });
});
