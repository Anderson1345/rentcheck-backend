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
      { type: 'integer' | 'string' | 'boolean'; description: string }
    >;
    required: string[];
    additionalProperties: false;
  };
  roles: RolAsistente[];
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

export interface ResultadoHerramienta {
  ok: boolean;
  datos?: Record<string, unknown>;
  acciones?: AccionAsistente[];
  error?:
    | 'NO_ENCONTRADO'
    | 'PARAMETROS_INVALIDOS'
    | 'HERRAMIENTA_NO_DISPONIBLE'
    | 'ERROR_INTERNO';
  mensaje?: string;
}
