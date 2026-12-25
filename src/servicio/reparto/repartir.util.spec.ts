import { PesoDeParte, repartir } from './repartir.util';

/** Números siempre iguales para la misma semilla: un fallo se puede repetir. */
function azar(semilla: number) {
  let s = semilla;
  return (maximo: number) => {
    s = (s * 1_103_515_245 + 12_345) % 2_147_483_648;
    return Math.floor((s / 2_147_483_648) * maximo);
  };
}

const partes = (...pesos: number[]): PesoDeParte[] =>
  pesos.map((peso, i) => ({ clave: `u${i}`, peso }));
const valores = (valor: number, ...pesos: number[]) => [
  ...repartir(valor, partes(...pesos)).values(),
];

describe('repartir una factura (BK1 F10)', () => {
  it('10.000 repartos generados: suma exacta, sin negativos, a menos de un peso de lo justo y sin importar el orden', () => {
    const n = azar(20_261_224);
    for (let caso = 0; caso < 10_000; caso += 1) {
      const valor = caso % 3 === 0 ? n(2_147_483_647) : n(50_000_000);
      const maximo = caso % 2 === 0 ? 12 : 10_000;
      const grupo = Array.from({ length: 1 + n(15) }, (_, i) => ({
        clave: `u${(i * 7) % 16}`,
        peso: n(maximo),
      }));
      grupo[n(grupo.length)].peso += 1;
      const total = grupo.reduce((s, p) => s + p.peso, 0);

      const reparto = repartir(valor, grupo);
      const suma = [...reparto.values()].reduce((a, b) => a + b, 0);
      if (suma !== valor) throw new Error(`caso ${caso}: ${suma} ≠ ${valor}`);
      for (const { clave, peso } of grupo) {
        const parte = reparto.get(clave)!;
        const justo = (valor * peso) / total;
        if (parte < 0 || Math.abs(parte - justo) >= 200) {
          throw new Error(`caso ${caso}: ${parte} para ${justo}`);
        }
        if (peso === 0 && parte !== 0) throw new Error(`caso ${caso}: peso 0`);
      }

      const revuelto = grupo
        .map((p) => ({ p, orden: n(1_000_000) }))
        .sort((a, b) => a.orden - b.orden)
        .map(({ p }) => p);
      expect([...repartir(valor, revuelto)]).toEqual([...reparto]);
    }
  });

  it('ejemplos a mano: personas, partes iguales, porcentaje y centavos sueltos', () => {
    // 8 personas: 3, 4 y 1.
    expect(valores(12_000_000, 3, 4, 1)).toEqual([
      4_500_000, 6_000_000, 1_500_000,
    ]);
    // $100 entre 3: el peso que sobra va al primero por orden fijo.
    expect(valores(10_000, 1, 1, 1)).toEqual([3_400, 3_300, 3_300]);
    expect(valores(10_000, 3_333, 3_333, 3_334)).toEqual([3_300, 3_300, 3_400]);
    // Los centavos sueltos, al primero que participa.
    expect(valores(10_050, 0, 1, 1)).toEqual([0, 5_050, 5_000]);
    expect(valores(7, 1, 1)).toEqual([7, 0]);
  });

  it('sin pesos, con negativos, decimales o claves repetidas no reparte', () => {
    for (const malas of [
      [],
      partes(0, 0),
      partes(1, -1, 3),
      partes(1.5),
      [...partes(1), ...partes(1)],
    ]) {
      expect(() => repartir(1000, malas)).toThrow('Reparto inválido.');
    }
  });
});
