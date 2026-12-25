/** Un cupo del proveedor que se rellena de forma continua. */
export interface CupoProveedor {
  maximo: number;
  quedan: number;
  /** Cuánto falta para que vuelva a estar lleno. */
  reinicioMs: number;
}

/** Lo que el proveedor dice en sus cabeceras; vale para todas las personas, porque la clave es una. */
export interface LimiteProveedor {
  /** Fichas (tokens) por minuto. */
  tokens?: CupoProveedor;
  /** Peticiones por día. */
  peticiones?: CupoProveedor;
}

const UNIDAD_MS: Record<string, number> = {
  h: 3_600_000,
  m: 60_000,
  s: 1_000,
  ms: 1,
};

/** "2m59.56s", "7.66s" o "120ms" → milisegundos. */
function duracion(texto: string | null): number | undefined {
  if (!texto || !/^(?:\d+(?:\.\d+)?(?:ms|h|m|s))+$/.test(texto)) return;
  return Math.round(
    [...texto.matchAll(/(\d+(?:\.\d+)?)(ms|h|m|s)/g)].reduce(
      (suma, [, n, unidad]) => suma + Number(n) * UNIDAD_MS[unidad],
      0,
    ),
  );
}

function leerCupo(cabeceras: Headers, que: string): CupoProveedor | undefined {
  const entero = (cual: string) => {
    const valor = cabeceras.get(`x-ratelimit-${cual}-${que}`);
    return valor && /^\d+$/.test(valor) ? Number(valor) : undefined;
  };
  const maximo = entero('limit');
  const quedan = entero('remaining');
  const reinicioMs = duracion(cabeceras.get(`x-ratelimit-reset-${que}`));
  return maximo === undefined || quedan === undefined || !reinicioMs
    ? undefined
    : { maximo, quedan, reinicioMs };
}

/** Las cabeceras `x-ratelimit-*`; undefined si no vienen o no se entienden. */
export function leerLimite(cabeceras: Headers): LimiteProveedor | undefined {
  const tokens = leerCupo(cabeceras, 'tokens');
  const peticiones = leerCupo(cabeceras, 'requests');
  return tokens || peticiones
    ? {
        ...(tokens ? { tokens } : {}),
        ...(peticiones ? { peticiones } : {}),
      }
    : undefined;
}

function esperaDelCupo(
  cupo: CupoProveedor | undefined,
  necesita: number,
  transcurrido: number,
): number {
  if (!cupo || necesita > cupo.maximo) return 0;
  const porMs = (cupo.maximo - cupo.quedan) / cupo.reinicioMs;
  const falta = necesita - cupo.quedan;
  return falta <= 0 ? 0 : Math.max(0, Math.ceil(falta / porMs) - transcurrido);
}

/**
 * Lo último que se supo del límite de cada modelo (BK1 F8): sirve para no mandar una petición que el proveedor va a
 * rechazar. Vive en memoria (una sola instancia del backend) y ante la duda deja pasar.
 */
export class RitmoProveedor {
  private readonly limites = new Map<
    string,
    LimiteProveedor & { visto: number }
  >();
  private readonly pausas = new Map<string, number>();

  anotar(modelo: string, limite: LimiteProveedor | undefined, ahora: number) {
    if (limite) this.limites.set(modelo, { ...limite, visto: ahora });
  }

  /** El proveedor pidió no insistir durante `ms`. */
  pausar(modelo: string, ms: number, ahora: number) {
    this.pausas.set(modelo, ahora + ms);
  }

  /** Milisegundos hasta que quepa una petición de `tokens`; 0 si ya cabe o no se sabe. */
  esperaPara(modelo: string, tokens: number, ahora: number): number {
    const limite = this.limites.get(modelo);
    const transcurrido = limite ? ahora - limite.visto : 0;
    return Math.max(
      0,
      (this.pausas.get(modelo) ?? 0) - ahora,
      esperaDelCupo(limite?.tokens, tokens, transcurrido),
      esperaDelCupo(limite?.peticiones, 1, transcurrido),
    );
  }
}
