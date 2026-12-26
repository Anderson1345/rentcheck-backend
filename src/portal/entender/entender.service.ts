import { Injectable } from '@nestjs/common';
import { datosEnTexto } from '../../anuncio/texto-con-datos';
import {
  MARCA_DATO,
  ocultarDatosDelMensaje,
} from '../../asistente/borradores/conversacion';
import {
  MAXIMO_ESPERAS_POR_MENSAJE,
  PRESUPUESTO_ESPERA_MS,
} from '../../ia/ia.constants';
import { IaService } from '../../ia/ia.service';
import { PortalService } from '../portal.service';
import {
  completarConIa,
  type EncontradoIa,
  INSTRUCCION_ENTENDER,
  RespuestaDeLaIa,
} from './con-ia';
import type { EntendidoDto } from './dto';
import { entenderTexto, type SinEntender, sinEntender } from './entender-texto';
import { lugaresConocidos } from './lugares-dichos';

export const TAREA_ENTENDER = 'portal-entender';
/** La persona está esperando y ya hay una respuesta: la IA solo agrega. */
const TIEMPO_MAXIMO_MS = 4_000;

/**
 * «Dilo con tus palabras» (BK3 H6): de un texto a los filtros de la búsqueda. No busca, no guarda y no registra lo que
 * alguien escribió.
 */
@Injectable()
export class EntenderService {
  constructor(
    private readonly portal: PortalService,
    private readonly ia: IaService,
  ) {}

  async entender(texto: string, inquilinoId: string): Promise<EntendidoDto> {
    // El celular, el correo o la cédula no son parte de lo que se busca: ni se leen ni se devuelven.
    const limpio = ocultarDatosDelMensaje(texto).replaceAll(MARCA_DATO, ' ');
    const lugares = lugaresConocidos(await this.portal.zonas());
    const entendido = entenderTexto(limpio, lugares);
    let faltan = sinEntender(limpio, entendido.palabras);
    let { filtros } = entendido;
    const encontrados = await this.preguntar(faltan, inquilinoId);
    if (encontrados) {
      filtros = completarConIa(
        entendido,
        faltan.filter(sirvePreguntar),
        encontrados,
        lugares,
      );
      faltan = sinEntender(limpio, entendido.palabras);
    }
    return {
      filtros,
      no_entendido: faltan.map((pedazo) => pedazo.texto),
      ia: { usada: encontrados !== null },
    };
  }

  /** Null sin IA, sin nada que valga la pena preguntar, o si falló, se demoró o ya no hay cupo. */
  private async preguntar(
    faltan: readonly SinEntender[],
    usuarioId: string,
  ): Promise<EncontradoIa[] | null> {
    const pedazos = faltan.filter(sirvePreguntar);
    if (pedazos.length === 0 || !this.ia.disponible()) return null;
    try {
      const { datos } = await this.ia.generarJson({
        tarea: TAREA_ENTENDER,
        usuarioId,
        instruccionSistema: INSTRUCCION_ENTENDER,
        texto: pedazos.map((pedazo) => `- ${pedazo.texto}`).join('\n'),
        esquema: RespuestaDeLaIa,
        cachePorUsuario: true,
        tiempoMaximoMs: TIEMPO_MAXIMO_MS,
        // Ya gastado: con el proveedor ocupado no se hace esperar a nadie.
        presupuestoEspera: {
          esperas: MAXIMO_ESPERAS_POR_MENSAJE,
          msGastados: PRESUPUESTO_ESPERA_MS,
        },
      });
      return datos.encontrados;
    } catch {
      return null;
    }
  }
}

/** Nada de las personas (R18), nada que se pueda usar para ubicar a alguien, ni lo que ya se sabe que no tiene filtro. */
const sirvePreguntar = ({ dePersonas, sinFiltro, texto }: SinEntender) =>
  !dePersonas && !sinFiltro && datosEnTexto(texto).length === 0;
