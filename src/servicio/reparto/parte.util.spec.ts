import type { MetodoReparto } from '@prisma/client';
import {
  asumeQuienArrienda,
  CLAVE_ARRENDADOR,
  conLoAsumido,
  contratoDelMes,
  estadoDeParte,
  Participante,
  pesoParaGuardar,
} from './parte.util';
import { repartir } from './repartir.util';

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

  describe('una unidad vacía (BK1-C)', () => {
    const unidad = (clave: string, peso: number): Participante => ({
      clave,
      contrato_id: `contrato-${clave}`,
      unidad: clave,
      peso,
    });
    const arrendador = (peso: number): Participante => ({
      clave: CLAVE_ARRENDADOR,
      contrato_id: null,
      unidad: null,
      peso,
    });

    it('la asume quien arrienda por porcentaje y por partes; por personas no cuenta', () => {
      expect(asumeQuienArrienda('PORCENTAJE', 5_000)).toBe(true);
      expect(asumeQuienArrienda('PARTES_IGUALES', 1)).toBe(true);
      expect(asumeQuienArrienda('PERSONAS', 4)).toBe(false);
      expect(asumeQuienArrienda('PORCENTAJE', 0)).toBe(false);
    });

    it('se suma a lo que ya tenga; si no participaba, aparece con ese peso; sin vacías, nada cambia', () => {
      const ana = unidad('a', 5_000);
      expect(conLoAsumido([ana], 5_000)).toEqual([ana, arrendador(5_000)]);
      expect(conLoAsumido([ana, arrendador(2_000)], 3_000)).toEqual([
        ana,
        arrendador(5_000),
      ]);
      expect(conLoAsumido([ana], 0)).toEqual([ana]);
    });

    it('6.000 repartos generados con unidades vacías: suma exacta y nadie paga lo de una vacía', () => {
      let s = 20_261_225;
      const n = (maximo: number) => {
        s = (s * 1_103_515_245 + 12_345) % 2_147_483_648;
        return Math.floor((s / 2_147_483_648) * maximo);
      };
      const metodos: MetodoReparto[] = [
        'PERSONAS',
        'PARTES_IGUALES',
        'PORCENTAJE',
      ];
      let conVacias = 0;
      for (let caso = 0; caso < 6_000; caso += 1) {
        const metodo = metodos[caso % 3];
        const valor = n(2_147_483_647);
        const regla = Array.from({ length: 2 + n(8) }, (_, i) => ({
          ...unidad(`u${i}`, metodo === 'PARTES_IGUALES' ? 1 : 1 + n(3_000)),
          vacia: i > 0 && n(3) === 0,
        }));
        const vacias = regla.filter((u) => u.vacia);
        if (vacias.length > 0) conVacias += 1;
        const propio = n(2) ? [arrendador(1 + n(3_000))] : [];
        const pesoDeLaRegla = [...regla, ...propio]
          .filter((p) => metodo !== 'PERSONAS' || !('vacia' in p && p.vacia))
          .reduce((suma, p) => suma + p.peso, 0);

        const partes = conLoAsumido(
          [...regla.filter((u) => !u.vacia), ...propio],
          vacias
            .filter((u) => asumeQuienArrienda(metodo, u.peso))
            .reduce((suma, u) => suma + u.peso, 0),
        );
        const valores = repartir(valor, partes);
        const suma = [...valores.values()].reduce((a, b) => a + b, 0);
        if (suma !== valor) throw new Error(`caso ${caso}: ${suma} ≠ ${valor}`);
        for (const u of regla.filter((x) => !x.vacia)) {
          const justo = (valor * u.peso) / pesoDeLaRegla;
          if (Math.abs(valores.get(u.clave)! - justo) >= 200) {
            throw new Error(`caso ${caso}: ${u.clave} paga de más`);
          }
        }
      }
      expect(conVacias).toBeGreaterThan(3_000);
    });
  });
});
