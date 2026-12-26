import type { ZonasDto } from '../dto/portal.dto';
import { claveDeCiudad, claveDeLugar } from '../lugares';
import { esNumero, leerPalabras, type Palabra } from './lectura';
import {
  comoSuena,
  CORRIENTES,
  esDePersonas,
  lemaDe,
  parecidas,
  RELLENO,
  SIN_FILTRO,
} from './vocabulario';

interface Lugar {
  nombre: string;
  esCiudad: boolean;
  esZona: boolean;
  palabras: string[];
  /** Son palabras de todos los días («El Bosque»), un verbo («suba») o una fecha («7 de Agosto»). */
  corriente: boolean;
}

/** Los nombres de `GET /portal/zonas`, listos para buscarlos en un texto. */
export interface LugaresConocidos {
  porPrimera: Map<string, Lugar[]>;
  porSonido: Map<string, Lugar[]>;
  /** Por clave de `claveDeLugar`. */
  porClave: Map<string, Lugar>;
}

const MES =
  /^(?:enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)$/;
const esCorriente = (palabra: string) =>
  CORRIENTES.has(palabra) ||
  RELLENO.has(palabra) ||
  SIN_FILTRO.has(palabra) ||
  MES.test(palabra) ||
  /^\d/.test(palabra) ||
  esDePersonas(palabra) ||
  lemaDe(palabra) !== null;

export function lugaresConocidos(
  zonas: Pick<ZonasDto, 'ciudades' | 'localidades' | 'barrios'>,
): LugaresConocidos {
  const porClave = new Map<string, Lugar>();
  const agregar = (nombre: string, es: 'esCiudad' | 'esZona') => {
    const clave = claveDeLugar(nombre);
    const palabras = leerPalabras(clave)
      .map(({ texto }) => texto)
      .filter((texto) => /[\p{L}\d]/u.test(texto));
    if (palabras.join('').length < 3) return;
    const lugar = porClave.get(clave) ?? {
      nombre,
      esCiudad: false,
      esZona: false,
      palabras,
      corriente: palabras.every(esCorriente),
    };
    lugar[es] = true;
    porClave.set(clave, lugar);
  };
  for (const { nombre } of zonas.ciudades) agregar(nombre, 'esCiudad');
  // Bogotá trae siempre sus localidades, aunque todavía no tenga anuncios.
  for (const { nombre, ciudad } of zonas.localidades) {
    agregar(ciudad, 'esCiudad');
    agregar(nombre, 'esZona');
  }
  for (const { nombre } of zonas.barrios) agregar(nombre, 'esZona');

  const porPrimera = new Map<string, Lugar[]>();
  const porSonido = new Map<string, Lugar[]>();
  const sumar = (mapa: Map<string, Lugar[]>, clave: string, lugar: Lugar) => {
    mapa.set(clave, [...(mapa.get(clave) ?? []), lugar]);
  };
  for (const lugar of porClave.values()) {
    sumar(porPrimera, lugar.palabras[0], lugar);
    sumar(porSonido, comoSuena(lugar.palabras.join('')), lugar);
  }
  // El nombre más largo primero: «Chapinero Alto» antes que «Chapinero».
  for (const lista of porPrimera.values()) {
    lista.sort((a, b) => b.palabras.length - a.palabras.length);
  }
  return { porPrimera, porSonido, porClave };
}

export interface LugarDicho {
  lugar: Lugar;
  desde: number;
  sigue: number;
  /** «En el barrio Florencia»: no es la ciudad. */
  comoBarrio: boolean;
}

const ARTICULO = /^(?:el|la|los|las)$/;
const ANTES_DE_UN_LUGAR =
  /^(?:en|por|barrio|barrios|localidad|sector|zona|zonas|ciudad|municipio)$/;
const DICE_BARRIO = /^(?:barrio|barrios|localidad|sector|zona|zonas)$/;
/** «Centro comercial» no es el centro. */
const DESPUES_NO_ES_LUGAR =
  /^(?:comercial|comerciales|medico|medica|historico|infantil|educativo)$/;
/** «Que no suba de…», «que el valor no se suba». */
const ANTES_DE_UN_VERBO = /^(?:que|no|se|me|le|nos|cuando|si)$/;

/** La palabra que manda antes de `i`, saltando el artículo. */
const anteriorA = (p: readonly Palabra[], i: number) => {
  const antes = p[i - 1]?.texto ?? '';
  return ARTICULO.test(antes) ? (p[i - 2]?.texto ?? '') : antes;
};

/** Los lugares que se nombran, en orden. No dice si se quieren o no: eso lo mira quien llama. */
export function lugaresDichos(
  p: readonly Palabra[],
  { porPrimera, porSonido }: LugaresConocidos,
): LugarDicho[] {
  const dichos: LugarDicho[] = [];
  const casaExacto = (i: number): Lugar | undefined =>
    porPrimera
      .get(p[i].texto)
      ?.find((lugar) =>
        lugar.palabras.every((palabra, k) => p[i + k]?.texto === palabra),
      );
  for (let i = 0; i < p.length; i += 1) {
    if (p[i].usada) continue;
    const antes = anteriorA(p, i);
    const ultimo = dichos.at(-1);
    // «En Suba o Bosque»: después de un lugar, lo que sigue también lo es.
    const enLista =
      ultimo !== undefined &&
      ultimo.sigue === i - 1 &&
      /^(?:[,/]|o|y|u)$/.test(p[i - 1].texto);
    const trasLugar = ANTES_DE_UN_LUGAR.test(antes) || enLista;
    let lugar = casaExacto(i);
    if (lugar) {
      const sigue = p[i + lugar.palabras.length]?.texto ?? '';
      const sinDudas =
        p[i].texto === 'suba' &&
        lugar.palabras.length === 1 &&
        !ANTES_DE_UN_VERBO.test(p[i - 1]?.texto ?? '') &&
        !/^(?:de|del|mucho|a|mas)$/.test(sigue);
      if (
        DESPUES_NO_ES_LUGAR.test(sigue) ||
        (lugar.corriente && !trasLugar && !sinDudas)
      ) {
        lugar = undefined;
      }
    }
    let cuantas = lugar?.palabras.length ?? 0;
    if (!lugar && trasLugar) {
      [lugar, cuantas] = malEscrito(p, i, porSonido) ?? [undefined, 0];
    }
    if (!lugar) continue;
    dichos.push({
      lugar,
      desde: i,
      sigue: i + cuantas,
      comoBarrio: DICE_BARRIO.test(antes),
    });
    i += cuantas - 1;
  }
  return dichos;
}

const LARGO_PARA_PARECERSE = 6;

/** «Usaken», «chapineo»: solo donde se espera un lugar, y si no hay dos que se parezcan. */
function malEscrito(
  p: readonly Palabra[],
  i: number,
  porSonido: Map<string, Lugar[]>,
): [Lugar, number] | null {
  for (const cuantas of [2, 1]) {
    const trozo = p.slice(i, i + cuantas);
    if (
      trozo.length < cuantas ||
      trozo.some((x) => x.usada || esNumero(x) || !/^\p{L}+$/u.test(x.texto)) ||
      trozo.every(({ texto }) => esCorriente(texto))
    ) {
      continue;
    }
    const suena = comoSuena(trozo.map(({ texto }) => texto).join(''));
    if (suena.length < 4) continue;
    const iguales = porSonido.get(suena);
    if (iguales?.length === 1) return [iguales[0], cuantas];
    if (suena.length < LARGO_PARA_PARECERSE) continue;
    const casi = [...porSonido]
      .filter(([sonido]) => parecidas(suena, sonido, 1))
      .flatMap(([, lugares]) => lugares);
    if (casi.length === 1) return [casi[0], cuantas];
  }
  return null;
}

export const mismaCiudad = (a: string, b: string): boolean =>
  claveDeCiudad(a) === claveDeCiudad(b);
