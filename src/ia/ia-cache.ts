import { createHash } from 'node:crypto';
import { MAXIMO_ENTRADAS_CACHE, VIGENCIA_CACHE_MS } from './ia.constants';

export interface EntradaHuella {
  tarea: string;
  proveedor: string;
  modelo: string;
  instruccionSistema: string;
  texto?: string;
  imagen?: { datos: Buffer; tipoMime: string };
  /** Solo si la respuesta es de esa persona y no se comparte con nadie más. */
  usuarioId?: string;
}

function agregar(
  huella: ReturnType<typeof createHash>,
  valor?: string | Buffer,
) {
  if (valor === undefined) {
    huella.update('-;');
    return;
  }
  const bytes = typeof valor === 'string' ? Buffer.from(valor, 'utf8') : valor;
  // Longitud antes del contenido: "ab"+"c" no se confunde con "a"+"bc".
  huella.update(`${bytes.length}:`);
  huella.update(bytes);
  huella.update(';');
}

/** SHA-256 (hex) de (tarea, proveedor, modelo, entrada). Nunca se guarda el contenido, solo la huella. */
export function huellaDeSolicitud(entrada: EntradaHuella): string {
  const huella = createHash('sha256');
  agregar(huella, entrada.tarea);
  agregar(huella, entrada.proveedor);
  agregar(huella, entrada.modelo);
  agregar(huella, entrada.instruccionSistema);
  agregar(huella, entrada.texto);
  agregar(huella, entrada.imagen?.tipoMime);
  agregar(huella, entrada.imagen?.datos);
  agregar(huella, entrada.usuarioId);
  return huella.digest('hex');
}

interface Guardada {
  json: string;
  venceEn: number;
}

/**
 * Caché en memoria de respuestas YA validadas: vencen a las 24 horas y caben 200 (sale la más antigua).
 * No persiste nada. Guarda y devuelve copias (JSON), así que nadie comparte objetos con la caché.
 */
export class CacheIa {
  private readonly entradas = new Map<string, Guardada>();

  obtener(clave: string, ahora: number): unknown {
    const guardada = this.entradas.get(clave);
    if (!guardada) return undefined;
    if (ahora >= guardada.venceEn) {
      this.entradas.delete(clave);
      return undefined;
    }
    return JSON.parse(guardada.json) as unknown;
  }

  guardar(clave: string, valor: unknown, ahora: number): void {
    // Se vuelve a insertar al final: la más antigua es siempre la primera del mapa.
    this.entradas.delete(clave);
    this.entradas.set(clave, {
      json: JSON.stringify(valor),
      venceEn: ahora + VIGENCIA_CACHE_MS,
    });
    while (this.entradas.size > MAXIMO_ENTRADAS_CACHE) {
      const primera = this.entradas.keys().next();
      if (primera.done) break;
      this.entradas.delete(primera.value);
    }
  }

  tamano(): number {
    return this.entradas.size;
  }
}
