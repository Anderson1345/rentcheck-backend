import { Injectable, Logger } from '@nestjs/common';
import { AlmacenamientoService } from '../almacenamiento/almacenamiento.service';

/** Lo que dura la dirección que entrega el almacenamiento. */
export const DURACION_FIRMA_SEGUNDOS = 60 * 60;
/** Lo que se reutiliza. Menos que la firma: la que se entrega de memoria todavía sirve por lo menos 10 minutos. */
export const MEMORIA_MS = 50 * 60 * 1000;
export const MAXIMO_EN_MEMORIA = 500;

interface Firmada {
  url: string;
  hasta: number;
}

/**
 * Firma en lote las fotos de los anuncios y las recuerda un rato (BK3 H4): la misma dirección deja que el celular use la
 * foto que ya bajó, y el plan da 5 GB de descarga al mes. Una sola en todo el servidor: se importa su módulo, nunca se
 * declara otra vez. No guarda los fallos ni falla: lo que no se pudo firmar sale en null.
 */
@Injectable()
export class DireccionesFirmadas {
  private readonly logger = new Logger(DireccionesFirmadas.name);
  /** En orden de llegada: la primera es la más vieja. */
  private readonly memoria = new Map<string, Firmada>();

  constructor(private readonly almacenamiento: AlmacenamientoService) {}

  /** La dirección de cada ruta, o null. Trae todas las que se pidieron, aunque sean más de las que se recuerdan. */
  async firmar(rutas: readonly string[]): Promise<Map<string, string | null>> {
    const ahora = Date.now();
    const urls = new Map<string, string | null>();
    const faltan: string[] = [];
    for (const ruta of new Set(rutas)) {
      const guardada = this.memoria.get(ruta);
      if (guardada && guardada.hasta > ahora) urls.set(ruta, guardada.url);
      else {
        urls.set(ruta, null);
        faltan.push(ruta);
      }
    }
    if (faltan.length > 0) {
      for (const [ruta, url] of await this.pedir(faltan)) {
        urls.set(ruta, url);
        this.recordar(ruta, { url, hasta: ahora + MEMORIA_MS });
      }
    }
    return urls;
  }

  private async pedir(rutas: string[]): Promise<[string, string][]> {
    let firmadas: [string, string][] = [];
    try {
      const urls = await this.almacenamiento.generarUrlsFirmadas(
        rutas,
        DURACION_FIRMA_SEGUNDOS,
      );
      firmadas = [...urls].flatMap(([ruta, url]) => (url ? [[ruta, url]] : []));
    } catch {
      // Abajo queda dicho, sin el mensaje del proveedor: puede traer las rutas.
    }
    if (firmadas.length < rutas.length) {
      this.logger.warn(
        `No se pudieron firmar ${rutas.length - firmadas.length} de ${rutas.length} fotos de anuncios.`,
      );
    }
    return firmadas;
  }

  private recordar(ruta: string, firmada: Firmada): void {
    this.memoria.delete(ruta);
    this.memoria.set(ruta, firmada);
    if (this.memoria.size > MAXIMO_EN_MEMORIA) {
      this.memoria.delete(this.memoria.keys().next().value as string);
    }
  }
}
