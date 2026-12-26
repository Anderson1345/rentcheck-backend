import type { TipoUnidad } from '@prisma/client';
import type { FiltrosPortal } from '../../anuncio/tipos';
import {
  alrededor,
  esNumero,
  esSeparador,
  leerMonto,
  leerNumero,
  leerPalabras,
  leerRango,
  type Monto,
  type Palabra,
  papelDelMonto,
} from './lectura';
import {
  type LugaresConocidos,
  lugaresDichos,
  mismaCiudad,
} from './lugares-dichos';
import { esDePersonas, RELLENO, SIN_FILTRO } from './vocabulario';

export type Filtro = keyof FiltrosPortal;

/** Un pedazo de lo que escribió la persona que no se entendió, tal como lo escribió. */
export interface SinEntender {
  texto: string;
  desde: number;
  sigue: number;
  /** Habla de personas (R18): se dice que no se entendió y no se le manda a nadie. */
  dePersonas: boolean;
  /** Se sabe qué es, y no hay filtro para eso: preguntar no sirve. */
  sinFiltro: boolean;
}

export interface Entendido {
  filtros: FiltrosPortal;
  /** Los filtros de los que ya se sabe qué se dijo, aunque sea que da igual o que no cabe: nadie más los cambia. */
  cerrados: Set<Filtro>;
  palabras: Palabra[];
}

/** Un «sí», un «no», «da igual» o algo que se puede leer de dos formas. */
type Sentido = 'SI' | 'NO' | 'IGUAL' | 'DUDA';
interface Dicho {
  sentido: Sentido;
  /** Habla de lo que la persona tiene: «no tengo codeudor». */
  esSuyo: boolean;
}

const NIEGA = /^(?:no|sin|ni|tampoco|ningun|ninguna|menos|excepto|salvo)$/;
const NECESITA =
  /^(?:necesit[a-z]+|requier[a-z]+|requerir|ocupo|falta|necesari[oa]|interesa)$/;
const IMPORTA = /^(?:importan?|igual|opcional)$/;
const ES_MIO = /^(?:tengo|tenemos|traigo|llevo|soy|somos|mio)$/;
const VERBO =
  /^(?:teng[a-z]+|tien[a-z]+|quier[a-z]+|queremos|busc[a-z]+|sean?|acept[a-z]+|permit[a-z]+|dejen?|recib[a-z]+|pid[a-z]+|exij[a-z]+|exig[a-z]+|incluy[a-z]+|cobr[a-z]+|haya|hay|puedo|pueda|gustaria)$/;
const PROHIBE = /^prohib[a-z]*$/;
const UNE = /^(?:y|e|o|u)$/;
const MAXIMO_HACIA_ATRAS = 9;

/** Donde vive, trabaja o estudia hoy, o algo que solo quede cerca, no es donde busca. */
export const noEsDondeBusca = (
  p: readonly Palabra[],
  { desde, sigue }: { desde: number; sigue: number },
): boolean =>
  /(?:^| )(?:vivo|vivimos|trabajo|trabajamos|(?<!aparta )estudio|estudiamos|estoy|estamos|lejos|cerca)(?: ahora| hoy)?(?: en| de| del| a| al| por)?(?: el| la| los| las)?$/.test(
    alrededor(p, desde, sigue).antes,
  );

/** ¿Hay un «no», un «sin» o un «menos» justo antes? */
export const vaNegado = (p: readonly Palabra[], desde: number): boolean =>
  alrededor(p, desde, desde, 4)
    .antes.split(' ')
    .some((palabra) => NIEGA.test(palabra));

class Lector {
  readonly filtros: FiltrosPortal = {};
  readonly cerrados = new Set<Filtro>();
  /** De lo que se puede pedir: hasta ahí llega un «no» o un «con». */
  private readonly temas = new Set<number>();

  constructor(
    readonly p: Palabra[],
    private readonly lugares: LugaresConocidos,
  ) {
    p.forEach(({ lema }, i) => {
      if (lema && lema !== 'MIL' && lema !== 'MILLON') this.temas.add(i);
    });
  }

  leer(): void {
    this.leerLugares();
    this.leerValores();
    const conTipo = this.leerHabitaciones();
    this.leerTipo(conTipo);
    this.leerMascotas();
    this.leerSiONo('amoblado', 'AMOBLADO');
    this.leerMuebles();
    this.leerSiONo('parqueadero', 'PARQUEADERO');
    this.leerSiONo('ascensor', 'ASCENSOR');
    this.leerCodeudor();
    this.leerHistoria();
  }

  private usar(desde: number, sigue: number = desde + 1): void {
    for (let i = desde; i < sigue; i += 1) this.p[i].usada = true;
  }

  private poner<F extends Filtro>(filtro: F, valor: FiltrosPortal[F]): void {
    this.filtros[filtro] = valor;
    this.cerrados.add(filtro);
  }

  /**
   * Qué se dice de la palabra `i`, por lo que hay antes en la misma frase. Lo que se puede leer de dos formas («sin codeudor
   * y parqueadero») es DUDA: no se adivina.
   */
  private sentido(i: number): Dicho {
    const { p } = this;
    const despues = this.despues(i);
    let necesita = false;
    let importa = despues === 'IGUAL';
    let esSuyo = false;
    let prohibe = false;
    let conVerbo = false;
    let unida = false;
    let ni = false;
    const resolver = (sentido: Sentido): Sentido => {
      if (importa || (sentido === 'NO' && necesita)) return 'IGUAL';
      // «Sin ascensor no»: dos veces no.
      if (sentido === 'NO' && despues === 'NO') return 'DUDA';
      if (!prohibe || sentido === 'DUDA') return sentido;
      return sentido === 'NO' ? 'SI' : 'NO';
    };
    const dicho = (sentido: Sentido): Dicho => ({
      esSuyo,
      sentido: resolver(sentido),
    });
    for (let j = i - 1; j >= 0 && i - j <= MAXIMO_HACIA_ATRAS; j -= 1) {
      const { texto } = p[j];
      if (esSeparador(p[j])) break;
      if (this.temas.has(j) || p[j].usada) {
        // Otra cosa que se pidió antes: su «no» solo llega hasta aquí si algo las une.
        if (!unida && !ni) break;
        continue;
      }
      if (texto === 'ni') {
        ni = true;
        continue;
      }
      if (texto === 'sin') {
        if (p[j - 1]?.texto === 'o' && p[j - 2]?.texto === 'con') {
          importa = true;
        }
        return dicho(unida ? 'DUDA' : 'NO');
      }
      if (texto === 'con') {
        if (p[j - 1]?.texto === 'o' && p[j - 2]?.texto === 'sin') {
          importa = true;
        }
        if (p[j - 1]?.texto === 'no') return dicho('NO');
        break;
      }
      if (texto === 'mas' || (texto === 'menos' && p[j - 1]?.texto === 'o')) {
        continue;
      }
      if (UNE.test(texto)) {
        if (conVerbo && !ni) break;
        if (!ni) unida = true;
        continue;
      }
      necesita ||= NECESITA.test(texto);
      importa ||= IMPORTA.test(texto);
      esSuyo ||= ES_MIO.test(texto);
      prohibe ||= PROHIBE.test(texto);
      conVerbo ||=
        VERBO.test(texto) ||
        NECESITA.test(texto) ||
        IMPORTA.test(texto) ||
        ES_MIO.test(texto);
      if (NIEGA.test(texto)) return dicho(unida ? 'DUDA' : 'NO');
    }
    if (ni) return dicho('NO');
    return despues === 'NO' ? { esSuyo, sentido: 'NO' } : dicho('SI');
  }

  /** «Amoblado o no», «mascotas no», «ascensor no importa». */
  private despues(i: number): 'NO' | 'IGUAL' | null {
    const { p } = this;
    const [uno, dos] = [p[i + 1]?.texto, p[i + 2]?.texto];
    if (uno === 'o' && (dos === 'no' || dos === 'sin')) return 'IGUAL';
    if (uno === 'no' && esSeparador(p[i + 2])) return 'NO';
    for (let j = i + 1; j < p.length && j <= i + 4; j += 1) {
      if (esSeparador(p[j]) || UNE.test(p[j].texto) || this.temas.has(j)) break;
      if (IMPORTA.test(p[j].texto)) return 'IGUAL';
    }
    return null;
  }

  private leerLugares(): void {
    const { p } = this;
    const queridos = lugaresDichos(p, this.lugares).filter((dicho) => {
      for (let i = dicho.desde; i < dicho.sigue; i += 1) this.temas.add(i);
      if (noEsDondeBusca(p, dicho)) return false;
      const { sentido } = this.sentido(dicho.desde);
      return sentido === 'SI' || sentido === 'IGUAL';
    });
    const ciudades = queridos.filter(
      ({ lugar, comoBarrio }) => lugar.esCiudad && !comoBarrio,
    );
    // «Florencia, en Bogotá»: si el nombre es de las dos cosas y ya hay otra ciudad, es el barrio.
    const soloCiudad = ciudades.filter(({ lugar }) => !lugar.esZona);
    const deCiudad = soloCiudad.length > 0 ? soloCiudad : ciudades.slice(0, 1);
    const [primera] = deCiudad;
    if (
      primera &&
      deCiudad.every(({ lugar }) =>
        mismaCiudad(lugar.nombre, primera.lugar.nombre),
      )
    ) {
      this.poner('ciudad', primera.lugar.nombre);
      for (const { desde, sigue } of deCiudad) {
        this.usar(desde, this.trasDistritoCapital(sigue));
      }
    } else if (primera) {
      // Dos ciudades no caben en un filtro, y escoger una esconde la otra.
      this.cerrados.add('ciudad');
    }
    const zonas = queridos.filter(
      (dicho) => dicho.lugar.esZona && !deCiudad.includes(dicho),
    );
    if (zonas.length > 0) {
      this.poner('zonas', [...new Set(zonas.map(({ lugar }) => lugar.nombre))]);
      for (const { desde, sigue } of zonas) this.usar(desde, sigue);
    }
  }

  /** El «D.C.» de «Bogotá D.C.». */
  private trasDistritoCapital(i: number): number {
    const { p } = this;
    let j = i;
    while (p[j] && /^[.,]$/.test(p[j].texto)) j += 1;
    if (p[j]?.texto === 'dc') return j + 1;
    if (p[j]?.texto !== 'd') return i;
    j += 1;
    while (p[j]?.texto === '.') j += 1;
    return p[j]?.texto === 'c' ? j + 1 : i;
  }

  private leerValores(): void {
    const { p } = this;
    const valores: (Monto & { deSeguro: boolean })[] = [];
    for (let i = 0; i < p.length; i += 1) {
      if (p[i].usada) continue;
      const rango = leerRango(p, i);
      const monto = rango ?? leerMonto(p, i);
      if (!monto) continue;
      for (let j = i; j < monto.sigue; j += 1) this.temas.add(j);
      const papel = papelDelMonto(p, monto);
      if (/^(?:dolares|usd|euros)$/.test(p[monto.sigue]?.texto ?? '')) continue;
      // Un rango trae su «desde» adelante: el máximo es el mayor.
      if (rango ? !this.esDeLoQueGana(monto) : papel !== 'NO_ES_MAXIMO') {
        valores.push({ ...monto, deSeguro: papel === 'MAXIMO' });
      }
      i = monto.sigue - 1;
    }
    if (valores.length === 0) return;
    const seguros = valores.filter(({ deSeguro }) => deSeguro);
    const cuentan = seguros.length > 0 ? seguros : valores;
    const maximo = Math.max(...cuentan.map(({ pesos }) => pesos));
    this.poner('maximo_centavos', maximo * 100);
    for (const { desde, sigue } of cuentan) {
      this.usar(desde, sigue);
      // «Que no suba de…»: ahí «suba» no es Suba.
      for (let i = Math.max(0, desde - 3); i < desde; i += 1) {
        if (p[i].texto === 'suba') this.usar(i);
      }
    }
  }

  private esDeLoQueGana(monto: Monto): boolean {
    return (
      papelDelMonto(this.p, monto) === 'NO_ES_MAXIMO' &&
      !/(?:entre|desde|de|partir)$/.test(
        alrededor(this.p, monto.desde, monto.sigue).antes,
      )
    );
  }

  /** Cuántas habitaciones, como mínimo. Devuelve el índice si más bien se busca una habitación. */
  private leerHabitaciones(): number | null {
    const { p } = this;
    let unaHabitacion: number | null = null;
    for (let i = 0; i < p.length; i += 1) {
      if (p[i].lema !== 'HABITACION' || p[i].usada) continue;
      const sigue = p[i + 1]?.texto ?? '';
      // «Cuarto piso», «cuarto útil»: no es una habitación.
      if (/^cuartos?$/.test(p[i].texto)) {
        if (/^(?:pisos?|util|frio)$/.test(sigue)) continue;
        if (
          sigue === 'de' &&
          !/^(?:hotel|huespedes|dormir)$/.test(p[i + 2]?.texto ?? '')
        ) {
          continue;
        }
      }
      const cuantas = this.cuantasHabitaciones(i);
      if (cuantas === 'NO_CABE') {
        this.cerrados.add('habitaciones_minimas');
        continue;
      }
      if (cuantas === null) {
        const antes = p[i - 1]?.texto ?? '';
        if (!/^(?:con|sin|y|tenga|cada|las|los|otra|sus?)$/.test(antes)) {
          unaHabitacion ??= i;
        }
        continue;
      }
      const { valor, desde, sigue: hasta, soloUna } = cuantas;
      if (soloUna) unaHabitacion ??= i;
      if (this.cerrados.has('habitaciones_minimas')) continue;
      if (this.sentido(desde).sentido === 'NO') continue;
      this.poner('habitaciones_minimas', valor);
      this.usar(desde, hasta);
    }
    return unaHabitacion;
  }

  private cuantasHabitaciones(
    i: number,
  ):
    | { valor: number; desde: number; sigue: number; soloUna: boolean }
    | 'NO_CABE'
    | null {
    const { p } = this;
    const libre = (j: number) => j >= 0 && !p[j].usada && esNumero(p[j]);
    let desde = i;
    let valor: number | null = null;
    let sigue = i + 1;
    if (libre(i - 1)) {
      desde = i - 1;
      valor = leerNumero(p, i - 1)?.valor ?? null;
      // «2 o 3», «entre 2 y 3», «2-3»: el mínimo es el primero.
      if (/^(?:o|a|-|y)$/.test(p[i - 2]?.texto ?? '') && libre(i - 3)) {
        const primero = leerNumero(p, i - 3)?.valor ?? null;
        if (primero !== null && valor !== null && primero < valor) {
          desde = i - 3;
          valor = primero;
        }
      }
    } else {
      // «Habitaciones: 2».
      const n = p[i + 1]?.texto === ':' ? i + 2 : i + 1;
      const despues = p[n + 1];
      const esDeOtraCosa =
        despues !== undefined &&
        !esSeparador(despues) &&
        (despues.lema !== null || SIN_FILTRO.has(despues.texto));
      if (p[n] && libre(n) && !esDeOtraCosa) {
        valor = leerNumero(p, n)?.valor ?? null;
        sigue = n + 1;
      }
    }
    if (valor === null || !Number.isInteger(valor)) return null;
    const { antes, despues } = alrededor(p, desde, sigue, 4);
    if (
      /(?:hasta|maximo|menos de)(?: de)?$/.test(antes) &&
      !/no menos de$/.test(antes)
    ) {
      return 'NO_CABE';
    }
    if (/^maximo/.test(despues)) return 'NO_CABE';
    if (/(?:^| )mas de$/.test(antes) && !/no mas de$/.test(antes)) valor += 1;
    if (valor < 1 || valor > 20) return 'NO_CABE';
    return {
      valor,
      desde,
      sigue,
      soloUna: valor === 1 && /^un[ao]?$/.test(p[desde].texto),
    };
  }

  private leerTipo(unaHabitacion: number | null): void {
    const { p } = this;
    const dichos: { tipo: TipoUnidad; i: number }[] = [];
    let negado = false;
    for (let i = 0; i < p.length; i += 1) {
      const { lema, usada } = p[i];
      if (
        usada ||
        (lema !== 'APARTAMENTO' && lema !== 'CASA' && lema !== 'LOCAL')
      ) {
        continue;
      }
      const { antes } = alrededor(p, i, i + 1, 3);
      // «Trabajo desde casa», «cerca de mi casa», «ama de casa».
      if (
        lema === 'CASA' &&
        /(?:^| )(?:mi|mis|su|tu|desde|en|a|ama de|cerca de|comida de)$/.test(
          antes,
        )
      ) {
        continue;
      }
      if (/(?:^| )con(?: un)?$/.test(antes) && dichos.length > 0) continue;
      const { sentido } = this.sentido(i);
      if (sentido === 'NO' || sentido === 'DUDA') {
        negado = true;
        continue;
      }
      // «Una habitación en un apartamento»: lo que se busca es la habitación.
      if (
        unaHabitacion !== null &&
        unaHabitacion < i &&
        /(?:^| )(?:en|de)(?: un| una)?$/.test(antes)
      ) {
        this.usar(i);
        continue;
      }
      dichos.push({ tipo: lema, i });
    }
    if (dichos.length === 0 && unaHabitacion !== null) {
      dichos.push({ tipo: 'HABITACION', i: unaHabitacion });
      // «Una habitación» era lo que se busca, no cuántas tiene.
      if (p[unaHabitacion].usada) delete this.filtros.habitaciones_minimas;
      this.cerrados.add('habitaciones_minimas');
    }
    if (dichos.length === 0) this.buscaParqueadero(dichos);
    const [primero] = dichos;
    if (!primero) {
      if (negado) this.cerrados.add('tipo');
      return;
    }
    // «Casa o apartamento»: un filtro no las recibe a las dos, y escoger una esconde la otra.
    if (dichos.some(({ tipo }) => tipo !== primero.tipo)) {
      this.cerrados.add('tipo');
      return;
    }
    this.poner('tipo', primero.tipo);
    for (const { i } of dichos) {
      this.usar(i);
      if (
        primero.tipo === 'LOCAL' &&
        /^comercial/.test(p[i + 1]?.texto ?? '')
      ) {
        this.usar(i + 1);
      }
      if (p[i].texto === 'aparta' && p[i + 1]?.texto === 'estudio') {
        this.usar(i + 1);
      }
    }
  }

  /** «Busco un parqueadero»: es el lugar, no algo que tenga. Solo si no se pide nada de vivir. */
  private buscaParqueadero(dichos: { tipo: TipoUnidad; i: number }[]): void {
    const { p } = this;
    const deVivir = p.some(
      ({ lema }) =>
        lema === 'HABITACION' ||
        lema === 'MASCOTA' ||
        lema === 'AMOBLADO' ||
        lema === 'MUEBLES' ||
        lema === 'ASCENSOR',
    );
    if (deVivir) return;
    const i = p.findIndex((x) => x.lema === 'PARQUEADERO' && !x.usada);
    if (i < 0) return;
    const { antes } = alrededor(p, i, i + 1, 3);
    if (
      /^$|(?:^| )(?:busco|buscamos|arriendo|arrendar|alquiler|alquilar|alquilo)(?: de)?(?: un| una| unos)?$/.test(
        antes,
      ) &&
      this.sentido(i).sentido === 'SI'
    ) {
      dichos.push({ tipo: 'PARQUEADERO', i });
      this.cerrados.add('parqueadero');
    }
  }

  /** Todo lo que se dijo de una cosa, si coincide. */
  private decidir(
    lema: Palabra['lema'],
    filtro: Filtro,
    seguro: (dicho: Dicho, i: number) => boolean | null | undefined,
  ): void {
    const { p } = this;
    const respuestas = new Map<number, boolean | null>();
    p.forEach((palabra, i) => {
      if (palabra.lema !== lema || palabra.usada) return;
      const respuesta = seguro(this.sentido(i), i);
      if (respuesta === undefined) this.cerrados.add(filtro);
      else respuestas.set(i, respuesta);
    });
    if (respuestas.size === 0) return;
    const [primera] = respuestas.values();
    this.cerrados.add(filtro);
    if ([...respuestas.values()].some((otra) => otra !== primera)) return;
    if (primera !== null) Object.assign(this.filtros, { [filtro]: primera });
    for (const i of respuestas.keys()) {
      this.usar(i);
      // «Dos gatos».
      if (i > 0 && esNumero(p[i - 1])) this.usar(i - 1);
    }
  }

  private leerMascotas(): void {
    // «Una pareja sin mascotas», «no tengo perro»: habla de quien busca; al lugar no le pide nada.
    this.decidir('MASCOTA', 'mascotas', ({ sentido, esSuyo }, i) => {
      if (sentido === 'DUDA') return undefined;
      if (sentido === 'IGUAL') return null;
      if (sentido === 'SI') return true;
      return esSuyo || this.hablaDeSi(i) ? null : false;
    });
  }

  private hablaDeSi(i: number): boolean {
    const { antes } = alrededor(this.p, i, i + 1, 8);
    return antes
      .split(' ')
      .some((palabra) => ES_MIO.test(palabra) || esDePersonas(palabra));
  }

  private leerSiONo(
    filtro: 'amoblado' | 'parqueadero' | 'ascensor',
    lema: 'AMOBLADO' | 'PARQUEADERO' | 'ASCENSOR',
  ): void {
    this.decidir(lema, filtro, ({ sentido, esSuyo }, i) => {
      const antes = this.p[i - 1]?.texto ?? '';
      if (sentido === 'DUDA' || antes === 'semi' || antes === 'para') {
        return undefined;
      }
      return sentido === 'IGUAL' || (sentido === 'NO' && esSuyo)
        ? null
        : sentido === 'SI';
    });
  }

  /** «Con muebles» es del lugar; «tengo mis muebles», de quien busca. */
  private leerMuebles(): void {
    if (this.cerrados.has('amoblado')) return;
    this.decidir('MUEBLES', 'amoblado', ({ sentido, esSuyo }, i) => {
      const antes = this.p[i - 1]?.texto ?? '';
      if (sentido === 'IGUAL') return null;
      if (sentido === 'DUDA' || esSuyo || /^(?:mis?|para)$/.test(antes)) {
        return undefined;
      }
      return sentido === 'SI';
    });
  }

  /** Tener codeudor no es pedir que lo pidan: ahí da igual. */
  private leerCodeudor(): void {
    this.decidir('CODEUDOR', 'sin_codeudor', ({ sentido }, i) => {
      if (sentido === 'DUDA') return undefined;
      const { antes } = alrededor(this.p, i, i + 1, 4);
      const noLoPiden =
        sentido === 'NO' ||
        // «Que no necesite codeudor»: el que no lo necesita es el lugar.
        (sentido === 'IGUAL' &&
          /(?:^| )no (?:se )?(?:necesit|requier)/.test(antes));
      return noLoPiden ? true : null;
    });
  }

  private leerHistoria(): void {
    this.p.forEach(({ lema }, i) => {
      if (
        lema === 'HISTORIA' &&
        /^(?:con|tenga)$/.test(this.p[i - 1]?.texto ?? '') &&
        this.sentido(i).sentido === 'SI'
      ) {
        this.poner('con_historia', true);
        this.usar(i);
      }
    });
  }
}

/**
 * Lo que se entiende de un texto, sin IA (BK3 H6). Pura: con el mismo texto y los mismos lugares, siempre lo mismo. Lo que
 * se puede leer de dos formas no se adivina: queda como no entendido.
 */
export function entenderTexto(
  texto: string,
  lugares: LugaresConocidos,
): Entendido {
  const palabras = leerPalabras(texto);
  const lector = new Lector(palabras, lugares);
  lector.leer();
  return { filtros: lector.filtros, cerrados: lector.cerrados, palabras };
}

/** Sin esto, lo que se devuelve dice otra cosa: «no sea casa», «desde 1 millón», «dos baños». */
const CAMBIA_LO_QUE_DICE =
  /^(?:no|sin|ni|menos|excepto|salvo|desde|mas|hasta|maximo|minimo)$/;
function desdeDonde(p: readonly Palabra[], i: number): number {
  let desde = i;
  for (let j = i - 1; j >= 0 && i - j <= 4; j -= 1) {
    if (p[j].usada || esSeparador(p[j])) break;
    const { texto } = p[j];
    if (CAMBIA_LO_QUE_DICE.test(texto)) desde = j;
    else if (
      j === desde - 1 &&
      (texto === '$' || (esNumero(p[j]) && !/^un[ao]?$/.test(texto)))
    ) {
      desde = j;
    }
  }
  return desde;
}

const MAXIMO_SIN_ENTENDER = 10;
const MAXIMO_LARGO = 80;

/** Lo que quedó sin entender, por pedazos y con las palabras de la persona. */
export function sinEntender(
  texto: string,
  p: readonly Palabra[],
): SinEntender[] {
  const dice = (i: number) =>
    !p[i].usada && /[\p{L}\d]/u.test(p[i].texto) && !RELLENO.has(p[i].texto);
  const corta = (i: number) =>
    p[i].usada || (esSeparador(p[i]) && p[i].texto !== ':');
  const pedazos: SinEntender[] = [];
  for (let i = 0; i < p.length; i += 1) {
    if (!dice(i)) continue;
    let sigue = i + 1;
    for (let j = i + 1; j < p.length && !corta(j); j += 1) {
      if (dice(j)) sigue = j + 1;
    }
    const desde = desdeDonde(p, i);
    const contenido = p.slice(desde, sigue).filter((_, k) => dice(desde + k));
    pedazos.push({
      desde,
      sigue,
      texto: texto
        .slice(p[desde].inicio, p[sigue - 1].fin)
        .replace(/\s+/g, ' ')
        .slice(0, MAXIMO_LARGO),
      dePersonas: contenido.some((x) => esDePersonas(x.texto)),
      sinFiltro:
        contenido.some((x) => SIN_FILTRO.has(x.texto)) &&
        contenido.every((x) => SIN_FILTRO.has(x.texto) || esNumero(x)),
    });
    i = sigue - 1;
  }
  return pedazos.slice(0, MAXIMO_SIN_ENTENDER);
}
