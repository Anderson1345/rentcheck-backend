import { BadRequestException, Injectable } from '@nestjs/common';
import {
  MARCA_DATO,
  ocultarDatosDelMensaje,
} from '../asistente/borradores/conversacion';
import { ocultarDatosPersonales } from '../asistente/herramientas/etiquetas';
import { IaService } from '../ia/ia.service';
import {
  CaracteristicasIa,
  INSTRUCCION_EXTRAER_CARACTERISTICAS,
} from './esquema-caracteristicas';
import type { Caracteristicas } from './tipos';

export const TAREA_EXTRAER_CARACTERISTICAS = 'precio-sugerido-caracteristicas';
export const MAXIMO_DESCRIPCION = 600;

const ENLACE_CON_PROTOCOLO = /\b[a-z][a-z\d+.-]*:\/\/[^\s<>"]+/giu;
const DOMINIO = /\b(?:[\p{L}\d-]+\.)+[a-z]{2,}(?::\d+)?(?:[/?#][^\s<>"]*)?/giu;

function quitarDatos(texto: string): string {
  // Quitar un dominio antes que el correo dejaría expuesta la parte anterior a @.
  const sinEnlaces = texto.replace(ENLACE_CON_PROTOCOLO, ' ');
  const sinContacto = ocultarDatosDelMensaje(sinEnlaces).replaceAll(
    MARCA_DATO,
    ' ',
  );
  // El extractor no necesita números largos de documento aunque pudieran parecer un canon.
  return ocultarDatosPersonales(sinContacto.replace(DOMINIO, ' '));
}

export function caracteristicasVacias(): Caracteristicas {
  return {
    parqueadero: 'NO_DICE',
    amoblado: 'NO_DICE',
    estado: 'NO_DICE',
    ascensor: 'NO_DICE',
    piso: null,
    zonas_comunes: [],
    transporte_cercano: 'NO_DICE',
    incluye_administracion: 'NO_DICE',
    incluye_servicios: 'NO_DICE',
    no_entendido: [],
  };
}

export interface ResultadoCaracteristicas {
  caracteristicas: Caracteristicas;
  usada: boolean;
}

/** La IA interpreta texto opcional; el cálculo puro funciona también con esta respuesta vacía. */
@Injectable()
export class PrecioSugeridoService {
  constructor(private readonly ia: IaService) {}

  async extraerCaracteristicas(
    texto: string | null | undefined,
    usuarioId: string,
  ): Promise<ResultadoCaracteristicas> {
    const descripcion = (texto ?? '').trim();
    if (Array.from(descripcion).length > MAXIMO_DESCRIPCION) {
      throw new BadRequestException(
        'La descripción admite máximo 600 caracteres.',
      );
    }

    const sinDatos = quitarDatos(descripcion);
    const vacio = { caracteristicas: caracteristicasVacias(), usada: false };
    if (!/[\p{L}\d]/u.test(sinDatos) || !this.ia.disponible()) return vacio;
    try {
      const { datos } = await this.ia.generarJson({
        tarea: TAREA_EXTRAER_CARACTERISTICAS,
        usuarioId,
        instruccionSistema: INSTRUCCION_EXTRAER_CARACTERISTICAS,
        texto: sinDatos,
        esquema: CaracteristicasIa,
        cachePorUsuario: true,
      });
      return {
        usada: true,
        caracteristicas: {
          ...datos,
          zonas_comunes: [...new Set(datos.zonas_comunes)],
          no_entendido: datos.no_entendido.map(quitarDatos).filter(Boolean),
        },
      };
    } catch {
      // Preserva la estimación cuando la IA no está disponible; no registra el contenido.
      return vacio;
    }
  }
}
