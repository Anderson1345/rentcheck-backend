import type { Borrador } from '../borradores/borradores.tipos';
import type { TarjetaAsistente } from '../tarjetas';

export type RolAsistente = 'ARRENDADOR' | 'INQUILINO';

export interface ContextoHerramienta {
  rol: RolAsistente;
  arrendadorId?: string;
  inquilinoId?: string;
}

export interface DefinicionHerramienta {
  nombre: string;
  descripcion: string;
  parametros: {
    type: 'object';
    properties: Record<
      string,
      {
        type: 'integer' | 'string' | 'boolean';
        description: string;
        /** Un UUID: se valida antes de consultar. */
        format?: 'uuid';
        enum?: readonly string[];
        minLength?: number;
        maxLength?: number;
      }
    >;
    required: string[];
    additionalProperties: false;
  };
  roles: RolAsistente[];
  /** Prepara un borrador: lee la conversación y sus parámetros se leen con tolerancia (lo dudoso queda por llenar). */
  borrador?: true;
}

export interface AccionAsistente {
  tipo: 'ABRIR_PANTALLA' | 'ABRIR_DOCUMENTO';
  etiqueta: string;
  destino: {
    objeto:
      | 'CONTRATO'
      | 'PAGO'
      | 'ESTADO_CUENTA'
      | 'RECIBO'
      | 'PAZ_Y_SALVO'
      | 'DOCUMENTO_CONTRATO';
    contratoId?: string;
    pagoId?: string;
    documentoId?: string;
  };
}

/**
 * Un botón con las etiquetas que podría llevar, de la más corta a la más precisa: el orquestador elige la que lo
 * distingue de los demás y no las devuelve a la app.
 */
export interface AccionConVariantes extends AccionAsistente {
  variantes?: string[];
}

export interface ResultadoHerramienta {
  ok: boolean;
  datos?: Record<string, unknown>;
  acciones?: AccionConVariantes[];
  /** La arma el servidor; el modelo no la ve. */
  tarjeta?: TarjetaAsistente | null;
  borrador?: Borrador;
  /** Texto del servidor que cierra el mensaje: no se vuelve a llamar al modelo. */
  texto_final?: string;
  error?:
    | 'NO_ENCONTRADO'
    | 'PARAMETROS_INVALIDOS'
    | 'HERRAMIENTA_NO_DISPONIBLE'
    | 'ERROR_INTERNO';
  mensaje?: string;
}
