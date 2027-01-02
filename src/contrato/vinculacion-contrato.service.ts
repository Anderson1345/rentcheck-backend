import { Injectable } from '@nestjs/common';
import { EstadoContrato, Prisma, TipoAlerta } from '@prisma/client';
import { alertarAlArrendadorDelContrato } from '../alerta/crear-alerta';
import {
  periodosDeContrato,
  recaudoVisible,
  sinPagar,
  SELECT_PARA_CUENTA,
} from '../common/deuda-contrato.util';
import { mismoNumeroOtroTipo } from '../common/documento-identidad.util';
import { hoyEnBogota } from '../common/hoy-bogota.util';
import { elInquilino, registrarHecho } from '../hecho/registrar-hecho';
import { PrismaService } from '../prisma/prisma.service';
import { pasarArreglos } from './reglas-contrato';
import { errorCodigoNoValido } from './codigo-no-valido.exception';
import { IntentosCodigoService } from './intentos-codigo.service';

/** A nombre de quién está un contrato, para `pasarYVincular`. */
export const SELECT_IDENTIDAD = {
  id: true,
  cedula: true,
  correo: true,
  contrasena_hash: true,
} as const satisfies Prisma.InquilinoSelect;

interface Identidad {
  cedula: string | null;
  correo: string | null;
  contrasena_hash: string | null;
}

/**
 * ¿El contrato de un código que se hizo a nombre de `deQuien` puede pasar a la cuenta que lo trae? Solo si esa persona
 * no tiene cuenta. Con cédula de por medio, además, la cuenta no puede tener otra (BK1 F3 y F5).
 */
export function puedePasarA(
  cuenta: Pick<Identidad, 'cedula'>,
  deQuien: Identidad,
): boolean {
  return (
    deQuien.correo === null &&
    deQuien.contrasena_hash === null &&
    (deQuien.cedula === null || cuenta.cedula === null)
  );
}

/**
 * Vinculación del contrato por el inquilino (B0.4-A2): `vinculado_en` es nulo
 * hasta que el inquilino usa el código de acceso; el portal del inquilino solo
 * ve contratos vinculados.
 */
@Injectable()
export class VinculacionContratoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly intentos: IntentosCodigoService,
  ) {}

  /**
   * Lo que sigue a una prueba válida (el código, o la conversación con la cédula): el contrato pasa a esta cuenta si se
   * hizo a nombre de alguien sin cuenta, y queda vinculado. Si no puede ser suyo, el mismo error de un código que no sirve.
   */
  async pasarYVincular(
    tx: Prisma.TransactionClient,
    contrato: { id: string; estado: EstadoContrato },
    deQuien: Identidad & { id: string },
    inquilinoId: string,
    aviso?: string,
  ): Promise<boolean> {
    if (contrato.estado === EstadoContrato.CANCELADO) {
      throw errorCodigoNoValido();
    }
    // Si la cuenta se está cerrando, el contrato no puede quedar en ella: nadie más lo podría volver a unir.
    const [cuentaAbierta] = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM "Inquilino" WHERE id = ${inquilinoId}::uuid AND baja_en IS NULL FOR KEY SHARE`;
    if (!cuentaAbierta) {
      throw errorCodigoNoValido();
    }
    if (deQuien.id !== inquilinoId) {
      const cuenta = await tx.inquilino.findUniqueOrThrow({
        where: { id: inquilinoId },
        select: { cedula: true },
      });
      if (!puedePasarA(cuenta, deQuien)) {
        throw errorCodigoNoValido();
      }
      await this.pasarALaCuenta(tx, contrato.id, deQuien.id, inquilinoId);
    }
    return this.vincularEnTransaccion(tx, contrato.id, inquilinoId, aviso);
  }

  /**
   * Fija `vinculado_en` con una escritura condicionada (`vinculado_en` nulo y
   * el contrato todavía de `inquilinoId`) y, solo la primera vez, avisa al
   * arrendador. Devuelve false si no se vinculó ahora: ya estaba vinculado o
   * el arrendador lo reasignó a otra persona.
   *
   * Compatible con la corrección del contrato (`PATCH /contratos/:id`, B-35),
   * que toma `SELECT ... FOR UPDATE` de la fila: este UPDATE espera ese
   * bloqueo y, en READ COMMITTED, reevalúa el WHERE con lo ya confirmado. Si
   * la corrección fue primero, se vincula con los datos corregidos; si el
   * contrato se reasignó (cambio de cédula) el WHERE ya no coincide y no se
   * vincula. Se usa dentro de la transacción de quien vincula
   * (`completar-registro` la comparte con la creación de la cuenta).
   */
  async vincularEnTransaccion(
    tx: Prisma.TransactionClient,
    contratoId: string,
    inquilinoId: string,
    aviso = 'El inquilino de la unidad {unidad} vinculó el contrato con su código de acceso.',
  ): Promise<boolean> {
    const resultado = await tx.contrato.updateMany({
      where: {
        id: contratoId,
        inquilino_id: inquilinoId,
        vinculado_en: null,
      },
      data: { vinculado_en: new Date() },
    });
    if (resultado.count === 0) {
      return false;
    }
    await this.exigirElMismoDocumento(tx, contratoId);

    await registrarHecho(tx, {
      tipo: 'CONTRATO_VINCULADO',
      contrato_id: contratoId,
      quien: elInquilino(inquilinoId),
      antes: null,
      despues: null,
    });
    await alertarAlArrendadorDelContrato(
      tx,
      contratoId,
      TipoAlerta.CONTRATO_VINCULADO_POR_INQUILINO,
      aviso,
    );
    return true;
  }

  /**
   * Nadie se vincula con el mismo número y otro tipo de documento (BK4 J5), por ningún camino: todos pasan por
   * `vincularEnTransaccion`. Las identidades ya son distintas; esto cubre un contrato cuya copia dice otra cosa que la
   * cuenta. Es la respuesta de un código que no sirve, y la transacción de quien llama se deshace.
   */
  private async exigirElMismoDocumento(
    tx: Prisma.TransactionClient,
    contratoId: string,
  ): Promise<void> {
    const c = await tx.contrato.findUniqueOrThrow({
      where: { id: contratoId },
      select: {
        inquilino_cedula: true,
        inquilino_tipo_documento: true,
        inquilino: { select: { cedula: true, tipo_documento: true } },
      },
    });
    if (
      mismoNumeroOtroTipo(
        { numero: c.inquilino_cedula, tipo: c.inquilino_tipo_documento },
        { numero: c.inquilino.cedula, tipo: c.inquilino.tipo_documento },
      )
    ) {
      throw errorCodigoNoValido();
    }
  }

  /**
   * `POST /inquilino/contratos/vincular`: la cuenta autenticada vincula el
   * contrato de un código. Un código inexistente, de otra cuenta o de un
   * contrato CANCELADO recibe la misma respuesta. Idempotente para la misma
   * cuenta.
   */
  vincular(inquilinoId: string, codigo: string) {
    // Bloqueo por intentos fallidos con origen por cuenta.
    return this.intentos.ejecutar(`cuenta:${inquilinoId}`, () =>
      this.vincularSinBloqueo(inquilinoId, codigo),
    );
  }

  private async vincularSinBloqueo(inquilinoId: string, codigo: string) {
    return this.prisma.$transaction(async (tx) => {
      const codigoAcceso = await tx.codigoAcceso.findUnique({
        where: { codigo },
        select: {
          expira_en: true,
          inquilino: { select: SELECT_IDENTIDAD },
          contrato: { select: { id: true, estado: true, vinculado_en: true } },
        },
      });
      // Un código vencido es como uno inexistente, salvo que el contrato ya
      // esté vinculado por esta cuenta (el repetido sigue siendo idempotente).
      if (
        !codigoAcceso ||
        (codigoAcceso.contrato.vinculado_en === null &&
          codigoAcceso.expira_en.getTime() <= Date.now())
      ) {
        throw errorCodigoNoValido();
      }

      await this.pasarYVincular(
        tx,
        codigoAcceso.contrato,
        codigoAcceso.inquilino,
        inquilinoId,
      );

      const contrato = await tx.contrato.findUniqueOrThrow({
        where: { id: codigoAcceso.contrato.id },
        select: {
          id: true,
          inquilino_id: true,
          estado: true,
          fecha_inicio: true,
          fecha_fin: true,
          vinculado_en: true,
          datos_recaudo: true,
          unidad: {
            select: {
              id: true,
              nombre: true,
              tipo: true,
              inmueble: {
                select: { id: true, direccion: true, ciudad: true },
              },
            },
          },
        },
      });
      // Si el arrendador reasignó el contrato mientras se vinculaba, este código
      // ya no le corresponde: mismo 404 que un código inexistente.
      if (contrato.inquilino_id !== inquilinoId) {
        throw errorCodigoNoValido();
      }
      const { unidad, datos_recaudo, inquilino_id, ...resto } = contrato;
      void inquilino_id;
      const { inmueble, ...datosUnidad } = unidad;
      // Regla 11 (ampliada en P1-B1): los datos de recaudo con el contrato ACTIVO o, cerrado, mientras
      // quede deuda vencida; la misma regla que el detalle del contrato.
      const vencidos = await this.cantidadVencidosDeCerrado(
        tx,
        contrato.id,
        contrato.estado,
      );
      return {
        ...resto,
        datos_recaudo: recaudoVisible(contrato.estado, vencidos)
          ? datos_recaudo
          : null,
        unidad: datosUnidad,
        inmueble,
      };
    });
  }

  /**
   * El contrato de una persona sin cuenta pasa a la cuenta de quien trae el código, que es la única prueba (BK1 F3 y
   * F5). Pasa SOLO ese contrato, y a la cuenta no se le copia la cédula. La identidad anterior se conserva con los
   * demás. Si otra cuenta llegó antes, es un código ya usado.
   */
  async pasarALaCuenta(
    tx: Prisma.TransactionClient,
    contratoId: string,
    deQuien: string,
    inquilinoId: string,
  ): Promise<void> {
    const { count } = await tx.contrato.updateMany({
      where: {
        id: contratoId,
        inquilino_id: deQuien,
        vinculado_en: null,
      },
      data: { inquilino_id: inquilinoId },
    });
    if (count === 0) {
      throw errorCodigoNoValido();
    }
    await tx.codigoAcceso.updateMany({
      where: { contrato_id: contratoId },
      data: { inquilino_id: inquilinoId },
    });
    await pasarArreglos(tx, contratoId, inquilinoId);
  }

  /**
   * Períodos vencidos de un contrato VENCIDO o TERMINADO (0 en cualquier otro estado, donde no
   * hace falta): decide si el recaudo sigue visible.
   */
  private async cantidadVencidosDeCerrado(
    tx: Prisma.TransactionClient,
    contratoId: string,
    estado: EstadoContrato,
  ): Promise<number> {
    if (
      estado !== EstadoContrato.VENCIDO &&
      estado !== EstadoContrato.TERMINADO_ANTICIPADAMENTE
    ) {
      return 0;
    }
    const cuenta = await tx.contrato.findUniqueOrThrow({
      where: { id: contratoId },
      select: SELECT_PARA_CUENTA,
    });
    return sinPagar(periodosDeContrato(cuenta, hoyEnBogota())).length;
  }
}
