import { lugarPublico } from '../anuncio/texto-con-datos';
import type { ZonasDto } from './dto/portal.dto';
import {
  BOGOTA,
  claveDeCiudad,
  claveDeLugar,
  LOCALIDADES_DE_BOGOTA,
} from './lugares';

/** Un lugar tal como lo escribieron, y cuántos anuncios visibles tiene. */
export interface LugarConAnuncios {
  ciudad: string;
  localidad: string | null;
  barrio: string | null;
  anuncios: number;
}

const CLAVE_DE_BOGOTA = claveDeCiudad(BOGOTA);

/** Junta las formas de escribir un mismo nombre y se queda con la que más se usa. */
class Nombres {
  private readonly porClave = new Map<
    string,
    { anuncios: number; escrito: Map<string, number> }
  >();

  sumar(clave: string, nombre: string, anuncios: number): void {
    const uno = this.porClave.get(clave) ?? { anuncios: 0, escrito: new Map() };
    uno.anuncios += anuncios;
    const limpio = nombre.replace(/\s+/g, ' ').trim();
    uno.escrito.set(limpio, (uno.escrito.get(limpio) ?? 0) + anuncios);
    this.porClave.set(clave, uno);
  }

  cuantos(clave: string): number {
    return this.porClave.get(clave)?.anuncios ?? 0;
  }

  /** Primero los que más tienen y, si empatan, por nombre. */
  lista(): { clave: string; nombre: string; anuncios: number }[] {
    return enOrden(
      [...this.porClave].map(([clave, { anuncios, escrito }]) => ({
        clave,
        anuncios,
        nombre: [...escrito].sort(
          (a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es'),
        )[0][0],
      })),
    );
  }
}

const enOrden = <T extends { nombre: string; anuncios: number }>(
  lista: T[],
): T[] =>
  lista.sort(
    (a, b) => b.anuncios - a.anuncios || a.nombre.localeCompare(b.nombre, 'es'),
  );

/**
 * Las ciudades, localidades y barrios donde hay algo que ver. Solo nombres que el anuncio también muestra
 * (`lugarPublico`). Con `ciudad`, las localidades y los barrios de esa; las ciudades van siempre todas. Pura.
 */
export function armarZonas(
  lugares: readonly LugarConAnuncios[],
  ciudad?: string,
): ZonasDto {
  const pedida = ciudad === undefined ? null : claveDeCiudad(ciudad);
  const ciudades = new Nombres();
  const localidades = new Map<string, Nombres>();
  const barrios = new Map<string, Nombres>();
  for (const { anuncios, ...lugar } of lugares) {
    const nombre = lugarPublico(lugar.ciudad);
    if (nombre === null) continue;
    const clave = claveDeCiudad(nombre);
    ciudades.sumar(
      clave,
      clave === CLAVE_DE_BOGOTA ? BOGOTA : nombre,
      anuncios,
    );
    for (const [grupo, texto] of [
      [localidades, lugarPublico(lugar.localidad)],
      [barrios, lugarPublico(lugar.barrio)],
    ] as const) {
      if (texto === null) continue;
      const nombres = grupo.get(clave) ?? new Nombres();
      nombres.sumar(claveDeLugar(texto), texto, anuncios);
      grupo.set(clave, nombres);
    }
  }

  const todas = ciudades.lista();
  const enAlcance = (clave: string) => pedida === null || pedida === clave;
  const deCadaCiudad = (grupo: Map<string, Nombres>) =>
    todas
      .filter(({ clave }) => enAlcance(clave))
      .flatMap(({ clave, nombre: deCiudad }) =>
        (grupo.get(clave)?.lista() ?? []).map(({ nombre, anuncios }) => ({
          clave,
          nombre,
          ciudad: deCiudad,
          anuncios,
        })),
      );
  const deBogota = localidades.get(CLAVE_DE_BOGOTA);
  const lasVeinte = enAlcance(CLAVE_DE_BOGOTA)
    ? LOCALIDADES_DE_BOGOTA.map((nombre) => ({
        nombre,
        ciudad: BOGOTA,
        anuncios: deBogota?.cuantos(claveDeLugar(nombre)) ?? 0,
      }))
    : [];
  return {
    ciudades: todas.map(({ nombre, anuncios }) => ({ nombre, anuncios })),
    localidades: enOrden([
      ...lasVeinte,
      ...deCadaCiudad(localidades)
        .filter(({ clave }) => clave !== CLAVE_DE_BOGOTA)
        .map(sinClave),
    ]),
    barrios: enOrden(deCadaCiudad(barrios).map(sinClave)),
  };
}

const sinClave = ({
  nombre,
  ciudad,
  anuncios,
}: {
  nombre: string;
  ciudad: string;
  anuncios: number;
}) => ({ nombre, ciudad, anuncios });
