import {
  type ConceptoPago,
  EstadoContrato,
  type EstadoPago,
  type MedioPago,
} from '@prisma/client';
import { acuerdoEnLaCuenta, cuotaVencida } from '../common/acuerdo-cuenta.util';
import {
  type ContratoParaCuenta,
  periodosDeContrato,
  proximoPeriodoPorPagar,
  resumirDeuda,
} from '../common/deuda-contrato.util';
import { extrasDe } from '../common/estado-cuenta.util';
import { saldoAnteriorDe } from '../common/saldo-anterior.util';
import { faltaDelMes } from '../common/valor-del-mes.util';
import { compararContratosDelInquilino } from '../common/orden-contratos-inquilino';
import {
  crearAccion,
  variantesDeCuenta,
  variantesDeMiCuenta,
} from './herramientas/acciones';
import {
  type CuentaParaTarjeta,
  type TarjetaAsistente,
  tarjetaDeContratos,
  tarjetaDeMora,
  tarjetaDeRecaudo,
} from './tarjetas';
import {
  ocultarDatosPersonales,
  recortarEtiqueta,
  unirPartes,
} from './herramientas/etiquetas';
import {
  comoLista,
  comoRegistro,
  fechaDeDia,
  loDePrueba,
  numero,
  pesos,
  texto,
} from './herramientas/herramientas.registro';
import type {
  AccionConVariantes,
  RolAsistente,
} from './herramientas/herramientas.tipos';

/** Tamaño máximo (caracteres del JSON) de RESUMEN_INICIAL. */
export const MAXIMO_PRECARGA = 2500;
const MAXIMO_MOROSOS_PRECARGA = 5;
const MAXIMO_CONTRATOS_PRECARGA = 3;
/** Botones que puede aportar cada sección. */
const MAXIMO_BOTONES = 3;
/** Un nombre más largo no aporta y podría comerse el resumen. */
const MAXIMO_NOMBRE = 60;

/** Secciones de la precarga que el modelo puede declarar en `fuentes` (enumeración cerrada, por rol). */
export const FUENTES_POR_ROL = {
  ARRENDADOR: [
    'recaudo',
    'mora',
    'comprobantes',
    'solicitudes',
    'ocupacion',
    'contratos_por_vencer',
  ],
  INQUILINO: ['contratos'],
} as const satisfies Record<RolAsistente, readonly string[]>;

export interface Precarga {
  /** Lo que ve el modelo en RESUMEN_INICIAL. */
  datos: Record<string, unknown>;
  /** Botones de cada sección: los arma el servidor y el modelo no los ve. */
  acciones: Partial<Record<string, AccionConVariantes[]>>;
  /** La tarjeta de cada sección, si tiene: también la arma el servidor. */
  tarjetas: Partial<Record<string, TarjetaAsistente | null>>;
}

/** Las secciones válidas que declaró el modelo. Lo desconocido o mal formado se ignora. */
export function leerFuentes(valor: unknown, rol: RolAsistente): string[] {
  const permitidas: readonly string[] = FUENTES_POR_ROL[rol];
  return permitidas.filter((f) => comoLista(valor).includes(f));
}

/** Un nombre escrito por una persona: sin datos personales, sin "===" y corto. */
function nombreCorto(valor: unknown): string | null {
  const nombre = texto(valor);
  return nombre === null
    ? null
    : recortarEtiqueta(
        ocultarDatosPersonales(nombre).replace(/={2,}/g, '='),
        MAXIMO_NOMBRE,
      );
}

/** Quita el último elemento de la lista más larga hasta que quepa. Nunca corta el JSON a la mitad. */
function ajustar(
  datos: Record<string, unknown>,
  listas: unknown[][],
  maximo: number,
): void {
  while (JSON.stringify(datos).length > maximo) {
    const larga = listas.reduce((a, b) => (b.length > a.length ? b : a));
    if (larga.length === 0) return;
    larga.pop();
    datos.truncado = true;
  }
}

/** A partir del panel del arrendador (`PanelArrendadorService.obtener`): aquí no se calcula ninguna cifra. */
export function armarPrecargaArrendador(
  panel: unknown,
  maximo = MAXIMO_PRECARGA,
): Precarga {
  const r = comoRegistro(panel);
  const recaudo = comoRegistro(r.recaudo);
  const mora = comoRegistro(r.mora);
  const ocupacion = comoRegistro(r.ocupacion);
  const pendientes = comoRegistro(r.pendientes);
  const solicitudes = comoRegistro(pendientes.solicitudes_abiertas);
  const porVencer = comoRegistro(pendientes.contratos_por_vencer);

  const origenMorosos = comoLista(r.morosos)
    .slice(0, MAXIMO_MOROSOS_PRECARGA)
    .map(comoRegistro);
  const morosos = origenMorosos.map((m) => ({
    contrato_id: texto(m.contrato_id),
    inquilino: nombreCorto(comoRegistro(m.inquilino).nombre),
    unidad: nombreCorto(comoRegistro(m.unidad).nombre),
    periodos: numero(m.periodos),
    dias_mora: numero(m.dias_mora),
    ...pesos('saldo', m.monto_centavos),
  }));
  const origenVencer = comoLista(porVencer.contratos).map(comoRegistro);
  const vencimientos = origenVencer.map((c) => ({
    contrato_id: texto(c.contrato_id),
    unidad: nombreCorto(c.unidad),
    fecha_fin: fechaDeDia(c.fecha_fin),
  }));

  const datos: Record<string, unknown> = {
    recaudo: {
      mes: texto(r.mes),
      ...pesos('esperado', recaudo.esperado_centavos),
      ...pesos('aprobado', recaudo.aprobado_centavos),
      ...loDePrueba(
        'aprobado_de_prueba',
        comoRegistro(r.de_prueba).recaudo_aprobado_centavos,
      ),
      ...pesos('en_revision', recaudo.en_revision_centavos),
      ...pesos('sin_reportar', recaudo.sin_reportar_centavos),
      ...pesos('ingresos_mes', r.ingresos_mes_centavos),
      ...loDePrueba(
        'ingresos_mes_de_prueba',
        comoRegistro(r.de_prueba).ingresos_mes_centavos,
      ),
    },
    mora: {
      contratos: numero(mora.contratos),
      periodos: numero(mora.periodos),
      ...pesos('total', mora.total_centavos),
      morosos,
    },
    comprobantes: { por_revisar: numero(pendientes.comprobantes_por_validar) },
    solicitudes: {
      abiertas: numero(solicitudes.total),
      urgentes: numero(solicitudes.urgentes),
    },
    ocupacion: {
      unidades: numero(ocupacion.unidades),
      ocupadas: numero(ocupacion.ocupadas),
      programadas: numero(ocupacion.con_contrato_programado),
      // Las que no tienen contrato activo NI programado, como las marca el panel una por una.
      libres: comoLista(ocupacion.unidades_detalle).filter(
        (u) => comoRegistro(u).estado === 'LIBRE',
      ).length,
      porcentaje: numero(ocupacion.porcentaje),
    },
    contratos_por_vencer: {
      cantidad: numero(porVencer.cantidad),
      contratos: vencimientos,
    },
  };
  ajustar(datos, [morosos, vencimientos], maximo);

  // Botones solo de lo que quedó a la vista del modelo.
  return {
    datos,
    tarjetas: { recaudo: tarjetaDeRecaudo(r), mora: tarjetaDeMora(r) },
    acciones: {
      mora: origenMorosos
        .slice(0, Math.min(MAXIMO_BOTONES, morosos.length))
        .flatMap((m) => {
          const contratoId = texto(m.contrato_id);
          return contratoId
            ? [
                crearAccion(
                  'ABRIR_PANTALLA',
                  variantesDeCuenta(
                    texto(comoRegistro(m.inquilino).nombre),
                    texto(comoRegistro(m.unidad).nombre),
                    texto(comoRegistro(m.inmueble).direccion),
                  ),
                  { objeto: 'ESTADO_CUENTA', contratoId },
                ),
              ]
            : [];
        }),
      contratos_por_vencer: origenVencer
        .slice(0, Math.min(MAXIMO_BOTONES, vencimientos.length))
        .flatMap((c) => {
          const contratoId = texto(c.contrato_id);
          const unidad = texto(c.unidad) ?? 'la unidad';
          return contratoId
            ? [
                crearAccion(
                  'ABRIR_PANTALLA',
                  [
                    `Contrato de ${unidad}`,
                    unirPartes(`Contrato de ${unidad}`, texto(c.inmueble)),
                    `Contrato de ${texto(c.inmueble) ?? unidad}`,
                  ],
                  { objeto: 'CONTRATO', contratoId },
                ),
              ]
            : [];
        }),
    },
  };
}

/** Lo que se lee de cada contrato del inquilino para su resumen. */
export interface ContratoParaPrecarga extends ContratoParaCuenta {
  id: string;
  creado_en: Date;
  saldo_anterior_centavos: number | null;
  pagos: {
    periodo: Date;
    estado: EstadoPago;
    monto_centavos: number;
    medio: MedioPago | null;
    concepto: ConceptoPago;
    fecha_reportada: Date;
    creado_en: Date;
  }[];
  unidad: { nombre: string; inmueble: { direccion: string } };
}

/** Sus contratos vinculados, con la misma cuenta de `calcularEstadoCuenta` que ve en la app. */
export function armarPrecargaInquilino(
  contratos: readonly ContratoParaPrecarga[],
  hoy: Date,
  maximo = MAXIMO_PRECARGA,
): Precarga {
  const elegidos = [...contratos]
    .sort(compararContratosDelInquilino)
    .slice(0, MAXIMO_CONTRATOS_PRECARGA);
  const cuentas: CuentaParaTarjeta[] = [];
  const lista = elegidos.map((c) => {
    const saldoDeAntes = saldoAnteriorDe({ ...c, ...extrasDe(c) });
    const deuda =
      c.estado === EstadoContrato.PROGRAMADO
        ? { cantidad: 0, total_pendiente_centavos: 0 }
        : resumirDeuda(periodosDeContrato({ ...c, ...extrasDe(c) }, hoy));
    const proximo = proximoPeriodoPorPagar(c, hoy);
    const acuerdo = acuerdoEnLaCuenta(extrasDe(c).acuerdos_pago, hoy);
    const cuota = acuerdo?.cuotas.find((q) => q.id === acuerdo.cuota_que_toca);
    // Lo que falta: con un abono aprobado o un descuento es menos que el canon.
    const montoProximo = proximo ? faltaDelMes(proximo) : 0;
    cuentas.push({
      contratoId: c.id,
      unidad: c.unidad.nombre,
      saldo_centavos: deuda.total_pendiente_centavos,
      proximo: proximo
        ? { monto_centavos: montoProximo, fecha_limite: proximo.fecha_limite }
        : null,
    });
    // Uno REEMPLAZADO ya no cuenta (lo sustituyó otro del mismo período) y uno ANULADO tampoco.
    const ultimo = c.pagos
      .filter(
        (p) =>
          p.estado !== 'REEMPLAZADO' &&
          p.estado !== 'ANULADO' &&
          // Un abono al saldo de antes no es de ningún mes.
          p.concepto === 'CANON',
      )
      .sort(
        (a, b) =>
          b.fecha_reportada.getTime() - a.fecha_reportada.getTime() ||
          b.creado_en.getTime() - a.creado_en.getTime(),
      )
      .at(0);
    return {
      contrato_id: c.id,
      unidad: nombreCorto(c.unidad.nombre),
      estado: c.estado,
      ...pesos('saldo_en_mora', deuda.total_pendiente_centavos),
      periodos_en_mora: deuda.cantidad,
      // No es mora ni un mes: va aparte, y solo si falta algo.
      ...(saldoDeAntes?.pendiente
        ? pesos('saldo_de_antes_por_pagar', saldoDeAntes.pendiente)
        : {}),
      // Lo que está en un acuerdo vigente no es mora mientras no se venza una cuota (BK2 G5).
      ...(acuerdo && cuota
        ? {
            acuerdo_de_pago: {
              ...pesos('pendiente', acuerdo.pendiente_centavos),
              cuota_que_sigue: {
                ...pesos('valor', cuota.pendiente_centavos),
                fecha_limite: fechaDeDia(cuota.vence),
                vencida: cuotaVencida(cuota),
              },
            },
          }
        : {}),
      proximo_periodo: proximo
        ? {
            periodo: fechaDeDia(proximo.periodo),
            ...pesos('monto', montoProximo),
            fecha_limite: fechaDeDia(proximo.fecha_limite),
            estado: proximo.estado,
          }
        : null,
      ultimo_pago: ultimo
        ? {
            periodo: fechaDeDia(ultimo.periodo),
            ...pesos('monto', ultimo.monto_centavos),
            fecha: fechaDeDia(ultimo.fecha_reportada),
            estado: ultimo.estado,
          }
        : null,
    };
  });
  const datos: Record<string, unknown> = {
    total: contratos.length,
    contratos: lista,
  };
  ajustar(datos, [lista], maximo);
  return {
    datos,
    tarjetas: { contratos: tarjetaDeContratos(cuentas) },
    acciones: {
      contratos: elegidos
        .slice(0, lista.length)
        .map((c) =>
          crearAccion(
            'ABRIR_PANTALLA',
            variantesDeMiCuenta(c.unidad.nombre, c.unidad.inmueble.direccion),
            { objeto: 'ESTADO_CUENTA', contratoId: c.id },
          ),
        ),
    },
  };
}
