import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma, TipoAlerta } from '@prisma/client';
import { crearAlerta } from '../alerta/crear-alerta';
import { PanelArrendadorService } from '../arrendador/panel-arrendador.service';
import { fechaExpiracionCodigo } from '../common/utils/codigo-acceso';
import { IntentosCodigoService } from '../contrato/intentos-codigo.service';
import { elArrendador, registrarHecho } from '../hecho/registrar-hecho';
import { PrismaService } from '../prisma/prisma.service';
import { accesoNoEncontrado } from './acceso-vivo';
import type {
  AyudanteDto,
  AyudanteInvitadoDto,
  AyudoADto,
  InicioAyudanteDto,
  InvitacionDeAyudaDto,
  InvitarAyudanteDto,
} from './ayudante.dto';
import { cerrarAcceso } from './cerrar-accesos';
import { generarCodigoDeAyuda, huellaDeAyuda } from './codigo-ayuda';
import type { AyudaEnCurso } from './contexto';

export const MAXIMO_AYUDANTES = 5;

/** Inventado, vencido, quitado o ya usado por otra cuenta: siempre lo mismo. Cuenta como intento fallido. */
class CodigoDeAyudaNoSirve extends NotFoundException {
  constructor() {
    super({
      codigo: 'CODIGO_NO_SIRVE',
      mensaje:
        'Ese código no sirve. Revísalo o pide uno nuevo a quien te invitó.',
    });
  }
}

const yaLeAyudas = () =>
  new ConflictException({
    codigo: 'YA_LE_AYUDAS',
    mensaje:
      'Ya le ayudas a esta persona. Para cambiar lo que puedes hacer, tiene que quitarte y volver a invitarte.',
  });

const SELECT = {
  id: true,
  arrendador_id: true,
  ayudante_id: true,
  nombre: true,
  permisos: true,
  creado_en: true,
  vence_en: true,
  aceptado_en: true,
  quitado_en: true,
  arrendador: { select: { nombre: true } },
  ayudante: { select: { nombre: true } },
} as const satisfies Prisma.AccesoAyudanteSelect;

type Acceso = Prisma.AccesoAyudanteGetPayload<{ select: typeof SELECT }>;

/** Quién le ayuda a quién (BK4 J3). Lo que esa persona puede hacer lo decide `AyudanteGuard`. */
@Injectable()
export class AyudanteService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly intentos: IntentosCodigoService,
    private readonly panel: PanelArrendadorService,
  ) {}

  // ---- El dueño ----

  async invitar(
    arrendadorId: string,
    { nombre, permisos }: InvitarAyudanteDto,
  ): Promise<AyudanteInvitadoDto> {
    const codigo = generarCodigoDeAyuda();
    const ahora = new Date();
    const acceso = await this.prisma.$transaction(async (tx) => {
      // De a una por cuenta: dos invitaciones a la vez no pasan del máximo.
      await this.cuentaAbierta(tx, arrendadorId, 'FOR NO KEY UPDATE');
      const vivos = await tx.accesoAyudante.count({
        where: {
          arrendador_id: arrendadorId,
          quitado_en: null,
          OR: [{ aceptado_en: { not: null } }, { vence_en: { gt: ahora } }],
        },
      });
      if (vivos >= MAXIMO_AYUDANTES) {
        throw new ConflictException({
          codigo: 'DEMASIADOS_AYUDANTES',
          mensaje: `Te pueden ayudar hasta ${MAXIMO_AYUDANTES} personas, contando las invitaciones sin responder. Quita una para invitar a otra.`,
        });
      }
      const creado = await tx.accesoAyudante.create({
        data: {
          arrendador_id: arrendadorId,
          nombre,
          permisos,
          codigo_hash: huellaDeAyuda(codigo)!,
          creado_en: ahora,
          vence_en: fechaExpiracionCodigo(ahora),
        },
        select: SELECT,
      });
      await registrarHecho(tx, {
        tipo: 'AYUDANTE_INVITADO',
        contrato_id: null,
        arrendador_id: arrendadorId,
        unidad_id: null,
        quien: elArrendador(arrendadorId),
        antes: null,
        despues: { acceso: creado.id, permisos },
      });
      return creado;
    });
    return { ayudante: paraElDueno(acceso, ahora), codigo };
  }

  async losMios(arrendadorId: string): Promise<AyudanteDto[]> {
    const accesos = await this.prisma.accesoAyudante.findMany({
      where: { arrendador_id: arrendadorId, quitado_en: null },
      orderBy: [{ creado_en: 'asc' }, { id: 'asc' }],
      select: SELECT,
    });
    const ahora = new Date();
    return accesos.map((a) => paraElDueno(a, ahora));
  }

  // ---- Quien ayuda, desde su propia cuenta ----

  abrir(cuentaId: string, codigo: string): Promise<InvitacionDeAyudaDto> {
    return this.conIntentos(cuentaId, async () => {
      const acceso = await this.porCodigo(this.prisma, cuentaId, codigo);
      return {
        a_quien: acceso.arrendador.nombre,
        como_te_dice: acceso.nombre,
        permisos: acceso.permisos,
        vence_en: acceso.vence_en,
      };
    });
  }

  /** Aceptar dos veces la misma, aunque sea a la vez, deja un acceso, un hecho y un aviso. */
  aceptar(cuentaId: string, codigo: string): Promise<AyudoADto> {
    return this.conIntentos(cuentaId, async () => {
      try {
        return await this.prisma.$transaction(async (tx) => {
          await this.cuentaAbierta(tx, cuentaId, 'FOR KEY SHARE');
          const acceso = await this.porCodigo(tx, cuentaId, codigo);
          const ahora = new Date();
          const { count } = await tx.accesoAyudante.updateMany({
            where: { id: acceso.id, aceptado_en: null, quitado_en: null },
            data: { ayudante_id: cuentaId, aceptado_en: ahora },
          });
          if (count === 0) {
            // Ya la había aceptado, o mientras tanto la aceptó otra cuenta o la quitaron: aquí se ve cuál.
            return paraQuienAyuda(await this.porCodigo(tx, cuentaId, codigo));
          }
          await registrarHecho(tx, {
            tipo: 'AYUDANTE_ACEPTADO',
            contrato_id: null,
            arrendador_id: acceso.arrendador_id,
            unidad_id: null,
            quien: elArrendador(cuentaId),
            antes: null,
            despues: { acceso: acceso.id, permisos: acceso.permisos },
          });
          await crearAlerta(tx, {
            arrendador_id: acceso.arrendador_id,
            tipo: TipoAlerta.AYUDANTE_ACEPTO,
            mensaje: `${acceso.nombre} ya te puede ayudar con tus arriendos.`,
          });
          return paraQuienAyuda({ ...acceso, aceptado_en: ahora });
        });
      } catch (error) {
        // Un solo acceso vivo por pareja: aceptó dos invitaciones distintas de la misma persona.
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          throw yaLeAyudas();
        }
        throw error;
      }
    });
  }

  async aQuienAyudo(cuentaId: string): Promise<AyudoADto[]> {
    const accesos = await this.prisma.accesoAyudante.findMany({
      where: {
        ayudante_id: cuentaId,
        aceptado_en: { not: null },
        quitado_en: null,
      },
      orderBy: [{ aceptado_en: 'asc' }, { id: 'asc' }],
      select: SELECT,
    });
    return accesos.map(paraQuienAyuda);
  }

  // ---- Cualquiera de los dos ----

  async quitar(id: string, cuentaId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      // Ya bloqueado: si alguien la está aceptando, se sabe a quién avisarle.
      const [acceso] = await tx.$queryRaw<
        { id: string; arrendador_id: string; ayudante_id: string | null }[]
      >`SELECT id, arrendador_id, ayudante_id FROM "AccesoAyudante"
        WHERE id = ${id}::uuid AND (arrendador_id = ${cuentaId}::uuid OR ayudante_id = ${cuentaId}::uuid)
        FOR NO KEY UPDATE`;
      const cerrado =
        acceso &&
        (await cerrarAcceso(
          tx,
          acceso,
          cuentaId,
          {
            DUENO: 'Ya no le ayudas a una persona con sus arriendos.',
            AYUDANTE: 'Una persona dejó de ayudarte con tus arriendos.',
          },
          new Date(),
        ));
      if (!cerrado) throw accesoNoEncontrado();
    });
  }

  // ---- Ayudando ----

  /** Del mismo Panel del dueño, solo lo que dice la tabla de permisos: lo que no se nombra aquí no sale. */
  async inicio({
    dueno_id,
    permisos,
  }: AyudaEnCurso): Promise<InicioAyudanteDto> {
    const { ocupacion, mora, morosos, pendientes } =
      await this.panel.obtener(dueno_id);
    return {
      permisos: [...permisos],
      ocupacion: {
        unidades: ocupacion.unidades,
        ocupadas: ocupacion.ocupadas,
        libres: ocupacion.libres,
      },
      contratos_por_vencer: pendientes.contratos_por_vencer,
      contratos_por_decidir: pendientes.contratos_por_decidir,
      pagos: permisos.includes('PAGOS')
        ? { por_revisar: pendientes.comprobantes_por_validar, mora, morosos }
        : null,
      arreglos: permisos.includes('ARREGLOS')
        ? pendientes.solicitudes_abiertas
        : null,
      contratos: permisos.includes('CONTRATOS')
        ? { incrementos_disponibles: pendientes.incrementos_disponibles }
        : null,
    };
  }

  // ---- Piezas ----

  private conIntentos<T>(cuentaId: string, hacer: () => Promise<T>) {
    return this.intentos.ejecutar(
      `ayuda:${cuentaId}`,
      hacer,
      (error) => error instanceof CodigoDeAyudaNoSirve,
    );
  }

  /** La invitación si esa cuenta la puede aceptar, o si ya la aceptó. */
  private async porCodigo(
    db: Pick<Prisma.TransactionClient, 'accesoAyudante'>,
    cuentaId: string,
    codigo: string,
  ): Promise<Acceso> {
    const codigo_hash = huellaDeAyuda(codigo);
    const acceso =
      codigo_hash &&
      (await db.accesoAyudante.findUnique({
        where: { codigo_hash },
        select: SELECT,
      }));
    if (!acceso || acceso.quitado_en) throw new CodigoDeAyudaNoSirve();
    if (acceso.arrendador_id === cuentaId) {
      throw new ConflictException({
        codigo: 'ES_TU_INVITACION',
        mensaje:
          'Esta invitación la hiciste tú. Compártela con quien te va a ayudar.',
      });
    }
    const sirve = acceso.aceptado_en
      ? acceso.ayudante_id === cuentaId
      : acceso.vence_en > new Date();
    if (!sirve) throw new CodigoDeAyudaNoSirve();
    return acceso;
  }

  /** La cuenta sigue abierta y no se cierra hasta que termine la transacción. */
  private async cuentaAbierta(
    tx: Prisma.TransactionClient,
    id: string,
    bloqueo: 'FOR KEY SHARE' | 'FOR NO KEY UPDATE',
  ): Promise<void> {
    const filas = await tx.$queryRaw<unknown[]>(
      Prisma.sql`SELECT 1 FROM "Arrendador" WHERE id = ${id}::uuid AND baja_en IS NULL ${Prisma.raw(bloqueo)}`,
    );
    if (filas.length === 0) throw new UnauthorizedException();
  }
}

function paraElDueno(acceso: Acceso, ahora: Date): AyudanteDto {
  return {
    id: acceso.id,
    nombre: acceso.nombre,
    permisos: acceso.permisos,
    estado: acceso.aceptado_en
      ? 'ACTIVO'
      : acceso.vence_en > ahora
        ? 'POR_ACEPTAR'
        : 'VENCIDA',
    cuenta: acceso.ayudante?.nombre ?? null,
    creado_en: acceso.creado_en,
    vence_en: acceso.vence_en,
    aceptado_en: acceso.aceptado_en,
  };
}

const paraQuienAyuda = (acceso: Acceso): AyudoADto => ({
  acceso_id: acceso.id,
  a_quien: acceso.arrendador.nombre,
  como_te_dice: acceso.nombre,
  permisos: acceso.permisos,
  desde: acceso.aceptado_en!,
});
