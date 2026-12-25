import { type Prisma } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { calcularHuellaDeCuerpo } from '../common/huella-idempotencia.util';
import { periodosDelContrato } from '../common/recalcular-estado-pago';
import { aPagarDelMes, faltaDelMes } from '../common/valor-del-mes.util';
import type { RegistrarExistenteDto } from '../contrato/dto/arriendo-existente.dto';
import { textoDelMes } from '../servicio/al-dia.util';
import {
  type EstadoMesPropuesto,
  type MesPropuestoDto,
  TomarInvitacionDto,
} from './dto/invitacion.dto';
import type { PagoPropioLeido } from './vista-mi-arriendo';

/** Lo que propuso quien tomó la invitación, sin el código ni los pagos, que van en sus columnas. */
export type Propuesta = Omit<TomarInvitacionDto, 'codigo' | 'pagos_recibidos'>;

export function guardarPropuesta(
  dto: TomarInvitacionDto,
): Prisma.InputJsonObject {
  const { codigo, pagos_recibidos, ...propuesta } = dto;
  void codigo;
  void pagos_recibidos;
  return JSON.parse(JSON.stringify(propuesta)) as Prisma.InputJsonObject;
}

/** De la base, con sus fechas otra vez como fechas. */
export const leerPropuesta = (guardada: Prisma.JsonValue): Propuesta =>
  plainToInstance(TomarInvitacionDto, guardada);

/** Con esta forma la reciben las reglas de `POST /contratos/existente`. */
export const comoExistente = (propuesta: Propuesta): RegistrarExistenteDto =>
  propuesta;

/** Los que quien arrienda dijo que recibió y que quien vive ahí no ha anulado, del más viejo al más nuevo. */
export const losAceptados = (
  pagos: PagoPropioLeido[],
  aceptados: string[],
): PagoPropioLeido[] =>
  pagos
    .filter((p) => p.anulado_en === null && aceptados.includes(p.id))
    .sort(
      (a, b) =>
        a.mes.getTime() - b.mes.getTime() ||
        a.fecha.getTime() - b.fecha.getTime() ||
        a.creado_en.getTime() - b.creado_en.getTime(),
    );

/** Cambia si cambia cualquier cosa de lo que se acepta: quién, las condiciones o los pagos. */
export const huellaDePropuesta = (
  arrendadorId: string,
  guardada: Prisma.JsonValue,
  aceptados: PagoPropioLeido[],
): string =>
  calcularHuellaDeCuerpo({
    arrendadorId,
    guardada,
    pagos: aceptados.map((p) => p.id),
  });

const ESTADO: Record<string, EstadoMesPropuesto> = {
  PAGADO: 'PAGADO',
  PARCIAL: 'PARCIAL',
  VENCIDO: 'SIN_PAGAR',
};

/** La cuenta que tendría el contrato, con la misma función que la calcula cuando ya existe. */
export function mesesPropuestos(
  dto: Propuesta,
  inicio: Date,
  fin: Date,
  cuentasDesde: Date,
  aceptados: PagoPropioLeido[],
  hoy: Date,
): { meses: MesPropuestoDto[]; sin_pagar_centavos: number } {
  const periodos = periodosDelContrato(
    {
      estado: 'ACTIVO',
      estado_pago: 'PENDIENTE',
      terminacionAnticipadaConfirmadaEn: null,
      terminacion_fecha_efectiva: null,
      fecha_inicio: inicio,
      fecha_fin: fin,
      dia_pago: dto.dia_pago,
      canon_centavos: dto.canon_centavos,
      cuentas_desde: cuentasDesde,
      saldo_anterior_centavos: null,
      incrementos_ipc: [],
      descuentos_canon: [],
      acuerdos_pago: [],
      pagos: aceptados.map((p) => ({
        periodo: p.mes,
        estado: 'APROBADO',
        monto_centavos: p.valor_centavos,
        medio: p.medio,
        concepto: 'CANON',
      })),
    },
    hoy,
  );
  return {
    meses: periodos.map((p) => ({
      mes: textoDelMes(p.periodo),
      estado: ESTADO[p.estado] ?? 'POR_VENIR',
      arriendo_centavos: aPagarDelMes(p),
      pagado_centavos: p.monto_aprobado_centavos,
    })),
    sin_pagar_centavos: periodos
      .filter((p) => p.estado === 'VENCIDO' || p.estado === 'PARCIAL')
      .reduce((s, p) => s + faltaDelMes(p), 0),
  };
}
