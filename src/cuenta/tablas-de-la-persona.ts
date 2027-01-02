import type { Prisma, RolSolicitante } from '@prisma/client';
import type { MisDatosDto } from './dto/mis-datos.dto';

type Uno<T> = T extends readonly (infer U)[] ? U : NonNullable<T>;
type Campos<T> = Extract<keyof T, string>;
/** Una parte de `GET /cuenta/mis-datos`: `contratos` o `contratos.pagos`. */
export type ParteDeMisDatos = {
  [K in keyof MisDatosDto]:
    | K
    | (Uno<MisDatosDto[K]> extends Date | string | number | boolean
        ? never
        : `${K}.${Campos<Uno<MisDatosDto[K]>>}`);
}[keyof MisDatosDto];

/** Dónde lo ve la persona, o por qué no sale. */
export type EnMisDatos =
  | { sale_en: ParteDeMisDatos; solo_para?: RolSolicitante }
  | { no_sale: string };

/** Qué hace la baja con las filas de esa persona. `solo` son las que escribió o puso ella, si la tabla es de las dos partes. */
export type EnLaBaja =
  | { hace: 'BORRA'; solo?: object }
  | { hace: 'VACIA'; columnas: readonly string[]; solo?: object }
  | { hace: 'CONSERVA'; porque: string }
  | { hace: 'NO_APLICA'; porque: string };

export interface TablaDeLaPersona {
  mis_datos: EnMisDatos;
  baja: Record<RolSolicitante, EnLaBaja>;
}

const conserva = (porque: string): EnLaBaja => ({ hace: 'CONSERVA', porque });
const noAplica = (porque: string): EnLaBaja => ({ hace: 'NO_APLICA', porque });
const BORRA: EnLaBaja = { hace: 'BORRA' };

const DE_LAS_DOS_PARTES = conserva(
  'Prueba lo que acordaron las dos partes: también es de la otra.',
);
/** Algo de un arriendo. */
const delArriendo = (mis_datos: EnMisDatos): TablaDeLaPersona => ({
  mis_datos,
  baja: { ARRENDADOR: DE_LAS_DOS_PARTES, INQUILINO: DE_LAS_DOS_PARTES },
});
const DEL_LUGAR = conserva('Es el lugar que nombran los contratos.');
const SOLO_DE_QUIEN_ARRIENDA = noAplica('Solo es de quien arrienda.');
const SOLO_DE_QUIEN_BUSCA = noAplica('Solo es de quien busca o vive ahí.');
const delInmueble = (
  sale_en: ParteDeMisDatos,
  ARRENDADOR: EnLaBaja = DEL_LUGAR,
): TablaDeLaPersona => ({
  mis_datos: { sale_en, solo_para: 'ARRENDADOR' },
  baja: { ARRENDADOR, INQUILINO: SOLO_DE_QUIEN_ARRIENDA },
});
const deQuienBusca = (sale_en: ParteDeMisDatos): TablaDeLaPersona => ({
  mis_datos: { sale_en, solo_para: 'INQUILINO' },
  baja: { ARRENDADOR: SOLO_DE_QUIEN_BUSCA, INQUILINO: BORRA },
});
const deCadaQuien = (
  mis_datos: EnMisDatos,
  baja: EnLaBaja,
): TablaDeLaPersona => ({
  mis_datos,
  baja: { ARRENDADOR: baja, INQUILINO: baja },
});

/**
 * Qué pasa con cada tabla cuando alguien pide sus datos y cuando cierra su cuenta (BK3 H8). `null`: no tiene nada de nadie.
 * Una tabla nueva no compila hasta que se decide aquí, y las pruebas comprueban contra la base que lo que dice sea cierto:
 * lo que dice BORRA o VACIA tiene que estar lleno antes de la baja y sin nada después.
 */
export const TABLAS_DE_LA_PERSONA: Record<
  Prisma.ModelName,
  TablaDeLaPersona | null
> = {
  // ---- La cuenta ----
  Arrendador: {
    mis_datos: { sale_en: 'cuenta', solo_para: 'ARRENDADOR' },
    baja: {
      ARRENDADOR: {
        hace: 'VACIA',
        columnas: [
          'cedula',
          'llave_breb',
          'foto_cedula_nit_url',
          'correo_verificado_en',
          'matricula_arrendador',
          'tipo_documento',
        ],
      },
      INQUILINO: SOLO_DE_QUIEN_ARRIENDA,
    },
  },
  Inquilino: {
    mis_datos: { sale_en: 'cuenta', solo_para: 'INQUILINO' },
    baja: {
      ARRENDADOR: noAplica('Es la cuenta de otra persona.'),
      INQUILINO: {
        hace: 'VACIA',
        columnas: [
          'correo',
          'telefono',
          'cedula',
          'tipo_documento',
          'contrasena_hash',
          'foto_cedula_url',
          'correo_verificado_en',
        ],
      },
    },
  },
  AceptacionPolitica: deCadaQuien(
    { sale_en: 'politica_aceptada' },
    conserva('La ley pide poder probar la autorización. No lleva nombres.'),
  ),
  DispositivoPush: deCadaQuien({ sale_en: 'celulares_con_avisos' }, BORRA),
  PreferenciaAviso: deCadaQuien({ sale_en: 'avisos_apagados' }, BORRA),
  EnvioPush: deCadaQuien(
    { no_sale: 'Solo dice si un aviso llegó al celular.' },
    BORRA,
  ),
  Alerta: deCadaQuien(
    { sale_en: 'avisos' },
    conserva(
      'Nadie puede volver a abrirlos, no llevan datos de contacto y los leídos se borran a los 60 días.',
    ),
  ),
  CodigoCorreo: deCadaQuien(
    { no_sale: 'Es el correo de la cuenta. El código no se guarda en claro.' },
    BORRA,
  ),
  IntentoCodigo: deCadaQuien(
    { no_sale: 'Dura un día y solo sirve para frenar a quien adivina.' },
    conserva('La limpieza lo borra cerca de un día después.'),
  ),
  ClaveIdempotencia: deCadaQuien(
    { no_sale: 'Es una huella para no repetir una petición.' },
    conserva('No trae nada escrito y la limpieza la borra a los 7 días.'),
  ),
  UsoIa: deCadaQuien(
    { sale_en: 'usos_de_ia' },
    conserva('Solo cuenta cuántas veces, sin lo que se escribió.'),
  ),
  Hecho: deCadaQuien(
    { sale_en: 'cambios_que_hiciste' },
    conserva('El registro de cambios no lleva nombres ni textos.'),
  ),

  // ---- El lugar ----
  Inmueble: delInmueble('inmuebles'),
  Unidad: delInmueble('inmuebles.unidades'),
  DocumentoInmueble: delInmueble('inmuebles.documentos'),
  FotoUnidad: delInmueble(
    'inmuebles.unidades',
    conserva('Quedan retiradas y sus archivos se borran.'),
  ),
  ServicioUnidad: delInmueble('inmuebles.unidades'),
  ReglaReparto: {
    mis_datos: { no_sale: 'Solo dice cómo se divide un recibo.' },
    baja: { ARRENDADOR: DEL_LUGAR, INQUILINO: SOLO_DE_QUIEN_ARRIENDA },
  },
  ParticipanteReparto: {
    mis_datos: {
      no_sale: 'Cada parte ya dada sale en `contratos.partes_de_recibos`.',
    },
    baja: { ARRENDADOR: DEL_LUGAR, INQUILINO: SOLO_DE_QUIEN_ARRIENDA },
  },

  // ---- El arriendo ----
  Contrato: delArriendo({ sale_en: 'contratos' }),
  DocumentoContrato: delArriendo({ sale_en: 'contratos.documentos' }),
  IncrementoIPC: delArriendo({
    no_sale: 'El valor de hoy sale en `contratos`; el cambio, en su otrosí.',
  }),
  Prorroga: delArriendo({
    no_sale: 'La fecha de hoy sale en `contratos`; el cambio, en su otrosí.',
  }),
  AvisoNoRenovacion: delArriendo({ sale_en: 'contratos.motivo_de_no_renovar' }),
  CodigoAcceso: delArriendo({
    no_sale: 'Es una llave de un solo uso para unirse al arriendo.',
  }),
  FotoInventario: delArriendo({ sale_en: 'contratos.fotos_del_lugar' }),
  ActaEntrega: delArriendo({ sale_en: 'contratos.entregas' }),
  FotoDeActa: delArriendo({
    no_sale: 'Qué fotos llevaba cada entrega: salen en `fotos_del_lugar`.',
  }),
  NotaEntrega: delArriendo({ sale_en: 'contratos.entregas' }),
  SoporteContrato: delArriendo({ sale_en: 'contratos.soportes' }),
  Pago: delArriendo({ sale_en: 'contratos.pagos' }),
  DocumentoEmitido: delArriendo({ sale_en: 'contratos.paz_y_salvos' }),
  AnulacionPazYSalvo: delArriendo({ sale_en: 'contratos.paz_y_salvos' }),
  Desacuerdo: delArriendo({ sale_en: 'contratos.versiones_de_desacuerdos' }),
  VersionDesacuerdo: delArriendo({
    sale_en: 'contratos.versiones_de_desacuerdos',
  }),
  EnlacePrivado: delArriendo({
    no_sale: 'Lo que se respondió desde un enlace sale en `contratos.pagos`.',
  }),
  FacturaServicio: delArriendo({ sale_en: 'contratos.facturas_de_servicios' }),
  RepartoFactura: delArriendo({ sale_en: 'contratos.partes_de_recibos' }),
  ParteFactura: delArriendo({ sale_en: 'contratos.partes_de_recibos' }),
  ReclamoParte: delArriendo({ sale_en: 'contratos.reclamos_de_recibos' }),
  AcuerdoPago: delArriendo({ sale_en: 'contratos.acuerdos_de_pago' }),
  CuotaAcuerdo: delArriendo({ sale_en: 'contratos.acuerdos_de_pago' }),
  CubiertoPorAcuerdo: delArriendo({
    no_sale: 'Qué meses entraron en un acuerdo que sale en `contratos`.',
  }),
  SolicitudMantenimiento: {
    mis_datos: { sale_en: 'arreglos' },
    baja: {
      ARRENDADOR: {
        hace: 'VACIA',
        columnas: ['lo_arreglo_nombre', 'lo_arreglo_telefono'],
      },
      INQUILINO: DE_LAS_DOS_PARTES,
    },
  },
  SeguimientoArreglo: delArriendo({ sale_en: 'arreglos.seguimientos' }),
  CobroArreglo: delArriendo({ sale_en: 'arreglos.cobros' }),
  DescuentoCanon: delArriendo({
    no_sale: 'Sale de un cobro que está en `arreglos.cobros`.',
  }),

  // ---- «Mi arriendo» ----
  ArriendoPropio: deQuienBusca('mi_arriendo'),
  PagoPropio: deQuienBusca('mi_arriendo.pagos'),
  DanoPropio: deQuienBusca('mi_arriendo.danos'),
  FotoPropia: deQuienBusca('mi_arriendo.fotos'),
  InvitacionArriendo: {
    mis_datos: { sale_en: 'mi_arriendo.invitaciones', solo_para: 'INQUILINO' },
    baja: {
      ARRENDADOR: { hace: 'VACIA', columnas: ['propuesta'] },
      INQUILINO: BORRA,
    },
  },

  // ---- El portal ----
  Anuncio: {
    mis_datos: { sale_en: 'anuncios', solo_para: 'ARRENDADOR' },
    baja: {
      ARRENDADOR: {
        hace: 'VACIA',
        columnas: ['titulo', 'descripcion', 'explicacion'],
      },
      INQUILINO: SOLO_DE_QUIEN_ARRIENDA,
    },
  },
  AnuncioGuardado: deQuienBusca('guardados'),
  BusquedaGuardada: deQuienBusca('busquedas'),
  CoincidenciaBusqueda: deQuienBusca('busquedas.anuncios_avisados'),
  Conversacion: {
    mis_datos: { sale_en: 'conversaciones' },
    baja: {
      ARRENDADOR: conserva(
        'Queda cerrada, para que la otra persona no pierda el hilo.',
      ),
      INQUILINO: {
        hace: 'VACIA',
        columnas: [
          'personas',
          'mascota',
          'codeudor',
          'mudanza_desde',
          'whatsapp_inquilino_en',
        ],
      },
    },
  },
  MensajeConversacion: {
    mis_datos: { sale_en: 'conversaciones.mensajes' },
    baja: {
      // Lo que escribió en una que terminó en contrato hace parte de ese contrato.
      ARRENDADOR: {
        hace: 'VACIA',
        columnas: ['texto'],
        solo: {
          autor: 'ARRENDADOR',
          conversacion: {
            OR: [{ contrato_id: null }, { contrato: { estado: 'CANCELADO' } }],
          },
        },
      },
      INQUILINO: {
        hace: 'VACIA',
        columnas: ['texto'],
        solo: { autor: 'INQUILINO' },
      },
    },
  },
  Visita: {
    mis_datos: { sale_en: 'conversaciones.visitas' },
    baja: {
      ARRENDADOR: { hace: 'VACIA', columnas: ['recibe'] },
      INQUILINO: conserva('Queda cancelada. No lleva nada que escribiera.'),
    },
  },
  ReporteAnuncio: {
    mis_datos: { sale_en: 'reportes_que_hiciste', solo_para: 'INQUILINO' },
    baja: {
      ARRENDADOR: noAplica('Quien publicó no se entera de quién reportó.'),
      INQUILINO: { hace: 'VACIA', columnas: ['texto'] },
    },
  },
  Bloqueo: {
    mis_datos: { sale_en: 'bloqueos' },
    baja: {
      ARRENDADOR: { hace: 'BORRA', solo: { bloqueado_por: 'ARRENDADOR' } },
      INQUILINO: { hace: 'BORRA', solo: { bloqueado_por: 'INQUILINO' } },
    },
  },

  // ---- Etapa 6 (BK4) ----
  Gasto: {
    mis_datos: { sale_en: 'gastos', solo_para: 'ARRENDADOR' },
    baja: { ARRENDADOR: BORRA, INQUILINO: SOLO_DE_QUIEN_ARRIENDA },
  },
  AccesoAyudante: {
    // Del otro lado sale en `a_quien_ayudas`.
    mis_datos: { sale_en: 'quienes_te_ayudan', solo_para: 'ARRENDADOR' },
    baja: {
      // Por cualquiera de los dos lados, y el acceso se cierra.
      ARRENDADOR: { hace: 'VACIA', columnas: ['nombre'] },
      INQUILINO: SOLO_DE_QUIEN_ARRIENDA,
    },
  },
  Opinion: {
    mis_datos: { sale_en: 'contratos.opiniones' },
    baja: {
      ARRENDADOR: { hace: 'VACIA', columnas: ['respuesta'] },
      // Lo que opinaron de ella. Lo que ella opinó del lugar se queda, sin dueño.
      INQUILINO: { hace: 'BORRA', solo: { autor: 'ARRENDADOR' } },
    },
  },
  HistorialCompartido: deQuienBusca('historiales_compartidos'),
  IntentoPagoEnLinea: delArriendo({ sale_en: 'contratos.pagos_en_linea' }),
  EventoPagoEnLinea: delArriendo({
    no_sale: 'Es una huella de lo que avisó la pasarela de prueba.',
  }),

  ConfiguracionIpc: null,
};
