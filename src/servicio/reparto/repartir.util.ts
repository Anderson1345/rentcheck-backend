/** Una parte del reparto: quién (una clave estable) y su peso, un entero. */
export interface PesoDeParte {
  clave: string;
  peso: number;
}

const CENTAVOS_POR_PESO = 100;

/**
 * ÚNICA función que reparte una factura (BK1 F10), igual para personas, partes iguales (peso 1) y porcentaje. La suma es
 * SIEMPRE exactamente `valorCentavos`: cada quien recibe la parte entera de su cuota en pesos, los pesos que sobran van de a
 * uno a los restos más grandes y, si la factura trae centavos sueltos, van al primero. Los empates se deciden por la clave:
 * el orden en que lleguen las partes no cambia el resultado.
 */
export function repartir(
  valorCentavos: number,
  partes: readonly PesoDeParte[],
): Map<string, number> {
  const total = partes.reduce((suma, { peso }) => suma + peso, 0);
  if (
    !Number.isSafeInteger(valorCentavos) ||
    valorCentavos < 0 ||
    total <= 0 ||
    partes.some(({ peso }) => !Number.isSafeInteger(peso) || peso < 0) ||
    new Set(partes.map(({ clave }) => clave)).size !== partes.length
  ) {
    throw new Error('Reparto inválido.');
  }
  const pesos = BigInt(Math.floor(valorCentavos / CENTAVOS_POR_PESO));
  const enOrden = [...partes]
    .sort((a, b) => (a.clave < b.clave ? -1 : 1))
    .map(({ clave, peso }) => {
      const cuota = pesos * BigInt(peso);
      return {
        clave,
        peso,
        entero: Number(cuota / BigInt(total)),
        resto: Number(cuota % BigInt(total)),
      };
    });
  const sobran =
    Number(pesos) - enOrden.reduce((suma, { entero }) => suma + entero, 0);
  // `sort` es estable: a igual resto queda el orden de la clave. Quien tiene resto cero nunca alcanza a recibir de más.
  for (const parte of [...enOrden]
    .sort((a, b) => b.resto - a.resto)
    .slice(0, sobran)) {
    parte.entero += 1;
  }
  const primero = enOrden.find(({ peso }) => peso > 0)!;
  return new Map(
    enOrden.map((parte) => [
      parte.clave,
      parte.entero * CENTAVOS_POR_PESO +
        (parte === primero ? valorCentavos % CENTAVOS_POR_PESO : 0),
    ]),
  );
}
