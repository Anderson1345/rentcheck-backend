import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import {
  EstadoContrato,
  OrigenContrato,
  Prisma,
  type TipoDocumentoIdentidad,
  TipoPlantillaContrato,
} from '@prisma/client';
import {
  mesesDeTermino,
  sumarDiasUTC,
  sumarMesesUTC,
} from '../common/fechas-contrato.util';
import { hoyEnBogota } from '../common/hoy-bogota.util';
import { calcularHuellaDeCuerpo } from '../common/huella-idempotencia.util';
import { recalcularEstadoPagoContrato } from '../common/recalcular-estado-pago';
import {
  fechaExpiracionCodigo,
  generarCodigoAcceso,
} from '../common/utils/codigo-acceso';
import { documentoSinNumero } from '../common/documento-identidad.util';
import { normalizarCamposInquilino } from '../common/utils/normalizar-cedula';
import { alCrearContrato } from '../conversacion/contrato/al-crear-contrato';
import { diaDeHecho } from '../hecho/hecho.tipos';
import {
  elArrendador,
  elInquilino,
  registrarHecho,
} from '../hecho/registrar-hecho';
import {
  IdempotenciaService,
  ParametrosClave,
} from '../idempotencia/idempotencia.service';
import { fichaAlCrear } from '../inmueble/ficha/ficha.util';
import { PrismaService } from '../prisma/prisma.service';
import { exigirSaldoSinPazYSalvo } from '../recibo/paz-y-salvo-vigente';
import { supera } from '../tope-canon/exigir-confirmacion-tope';
import { TopeCanonService } from '../tope-canon/tope-canon.service';
import { ContratoService } from './contrato.service';
import {
  CorregirSaldoAnteriorDto,
  RegistrarExistenteDto,
} from './dto/arriendo-existente.dto';
import {
  plantillaEsperadaParaUnidad,
  usoDeLugarNuevo,
} from './plantilla-unidad';
import {
  bloquearContrato,
  bloquearUnidad,
  conReintentoDeCodigo,
  identidadPorCedula,
  normalizarDeposito,
  soloDia,
  validarCuentasDesde,
  validarDepositoSegunPlantilla,
  validarFinFuturo,
  validarFinPosteriorAInicio,
  validarInicioDeExistente,
  verificarTraslapeEnUnidad,
} from './reglas-contrato';

/** Ley 820 de 2003, art. 5: a falta de pacto, el término es de un año. */
const TERMINO_SIN_PACTO_MESES = 12;

/** El último día del término de 12 meses que está corriendo: la víspera del próximo aniversario que no ha pasado. */
export function finDelTerminoEnCurso(inicio: Date, hoy: Date): Date {
  let terminos = 1;
  let fin: Date;
  do {
    fin = sumarDiasUTC(
      sumarMesesUTC(inicio, TERMINO_SIN_PACTO_MESES * terminos),
      -1,
    );
    terminos += 1;
  } while (fin.getTime() <= hoy.getTime());
  return fin;
}

interface Persona {
  id: string | null;
  nombre: string;
  telefono: string;
  cedula: string | null;
  tipo_documento: TipoDocumentoIdentidad | null;
}

/** Sin `inquilino_id`: habría que buscarlo por fuera de la transacción de quien llama. */
export type ExistenteVinculado = Omit<
  RegistrarExistenteDto,
  'inquilino_id' | 'inquilino_nuevo'
> &
  Required<Pick<RegistrarExistenteDto, 'inquilino_nuevo'>>;

function personaNueva(
  datos: RegistrarExistenteDto['inquilino_nuevo'],
): Persona {
  const {
    nombre = '',
    telefono = '',
    cedula = null,
    tipo_documento = null,
  } = normalizarCamposInquilino(datos ?? {});
  if (tipo_documento !== null && cedula === null) throw documentoSinNumero();
  return { id: null, nombre, telefono, cedula, tipo_documento };
}

/**
 * Un arriendo que ya existe (BK1 F3, B-98): se registra como es, sin contrato, otrosí ni PDF, y sin deberle a nadie
 * los meses que RentCheck no llevó. Queda ACTIVO y con código para invitar.
 */
@Injectable()
export class ArriendoExistenteService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly contratos: ContratoService,
    private readonly topeCanon: TopeCanonService,
    private readonly idempotencia: IdempotenciaService,
  ) {}

  async registrar(
    dto: RegistrarExistenteDto,
    arrendadorId: string,
    clave?: string,
  ) {
    const parametros: ParametrosClave | undefined = clave
      ? {
          arrendadorId,
          endpoint: 'POST /contratos/existente',
          clave,
          huella: calcularHuellaDeCuerpo(dto),
        }
      : undefined;
    if (parametros) {
      const existente =
        await this.idempotencia.buscarRecursoExistente(parametros);
      if (existente) {
        return this.responder(existente, arrendadorId, true);
      }
    }

    const datos = this.validar(dto);
    const persona = await this.personaDe(dto, arrendadorId);

    let reclamoId: string | undefined;
    if (parametros) {
      const reclamo = await this.idempotencia.reclamar(parametros);
      if ('recursoId' in reclamo) {
        return this.responder(reclamo.recursoId, arrendadorId, true);
      }
      reclamoId = reclamo.reclamoId;
    }
    let id: string;
    try {
      id = await conReintentoDeCodigo(() =>
        this.crear(dto, datos, persona, arrendadorId, reclamoId),
      );
    } catch (error) {
      if (reclamoId) {
        await this.idempotencia.liberarReclamo(reclamoId);
      }
      throw error;
    }
    return this.responder(id, arrendadorId, false);
  }

  /**
   * El saldo de antes y desde cuándo van las cuentas, mientras nadie se haya vinculado ni haya pagos: después, un saldo
   * equivocado se arregla con un desacuerdo. Vale en cualquier estado del contrato (BK1-C).
   */
  async corregirSaldo(
    id: string,
    arrendadorId: string,
    dto: CorregirSaldoAnteriorDto,
  ) {
    const saldo = dto.saldo_anterior_centavos;
    const desde = dto.cuentas_desde && soloDia(dto.cuentas_desde);
    if (saldo == null && desde == null) {
      throw new BadRequestException({
        codigo: 'SIN_CAMPOS',
        mensaje: 'Envía saldo_anterior_centavos, cuentas_desde o los dos.',
      });
    }
    const hoy = hoyEnBogota();
    await this.prisma.$transaction(
      async (tx) => {
        await bloquearContrato(tx, id);
        const contrato = await tx.contrato.findFirst({
          where: { id, arrendador_id: arrendadorId },
          select: {
            origen: true,
            vinculado_en: true,
            fecha_inicio: true,
            cuentas_desde: true,
            saldo_anterior_centavos: true,
            _count: { select: { pagos: true } },
          },
        });
        if (!contrato) {
          throw new NotFoundException('Contrato no encontrado.');
        }
        const { cuentas_desde: desdeAntes, saldo_anterior_centavos: antes } =
          contrato;
        if (
          contrato.origen !== OrigenContrato.YA_EXISTIA ||
          desdeAntes === null ||
          contrato.vinculado_en !== null ||
          contrato._count.pagos > 0
        ) {
          throw new ConflictException({
            codigo: 'SALDO_NO_EDITABLE',
            mensaje:
              'Solo se corrige en un arriendo que ya existía, mientras no tenga pagos ni el inquilino haya entrado a su cuenta.',
          });
        }
        if (desde) validarCuentasDesde(desde, contrato.fecha_inicio, hoy);
        const nuevo = saldo == null ? antes : saldo || null;
        const cambiaDesde =
          desde != null && desde.getTime() !== desdeAntes.getTime();
        if (nuevo === antes && !cambiaDesde) return;
        await exigirSaldoSinPazYSalvo(tx, id);

        await tx.contrato.update({
          where: { id },
          data: {
            saldo_anterior_centavos: nuevo,
            ...(cambiaDesde && { cuentas_desde: desde }),
          },
          select: { id: true },
        });
        await registrarHecho(tx, {
          tipo: 'SALDO_ANTERIOR_CORREGIDO',
          contrato_id: id,
          quien: elArrendador(arrendadorId),
          antes: {
            saldo_anterior_centavos: antes,
            ...(cambiaDesde && { cuentas_desde: diaDeHecho(desdeAntes) }),
          },
          despues: {
            saldo_anterior_centavos: nuevo,
            ...(cambiaDesde && { cuentas_desde: diaDeHecho(desde) }),
          },
        });
        await recalcularEstadoPagoContrato(tx, id, hoy);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
    return (await this.responder(id, arrendadorId, false)).contrato;
  }

  /** Lo que se puede revisar sin la base. */
  private validar(dto: RegistrarExistenteDto) {
    if (dto.unidad_id && dto.lugar_nuevo) {
      throw new BadRequestException({
        codigo: 'LUGAR_AMBIGUO',
        mensaje: 'Envía unidad_id o lugar_nuevo, no los dos.',
      });
    }
    if (!dto.unidad_id && !dto.lugar_nuevo) {
      throw new BadRequestException({
        codigo: 'LUGAR_REQUERIDO',
        mensaje: 'Debes indicar unidad_id o lugar_nuevo.',
      });
    }
    if (dto.inquilino_id && dto.inquilino_nuevo) {
      throw new BadRequestException({
        codigo: 'INQUILINO_AMBIGUO',
        mensaje: 'Envía inquilino_id o inquilino_nuevo, no los dos.',
      });
    }
    if (!dto.inquilino_id && !dto.inquilino_nuevo) {
      throw new BadRequestException({
        codigo: 'INQUILINO_REQUERIDO',
        mensaje: 'Debes indicar inquilino_id o inquilino_nuevo.',
      });
    }
    const hoy = hoyEnBogota();
    const inicio = soloDia(dto.fecha_inicio);
    const cuentasDesde = soloDia(dto.cuentas_desde);
    validarInicioDeExistente(inicio, hoy);
    validarCuentasDesde(cuentasDesde, inicio, hoy);
    const fin = dto.fecha_fin ? soloDia(dto.fecha_fin) : null;
    if (fin) {
      validarFinPosteriorAInicio(inicio, fin);
      validarFinFuturo(fin, hoy);
    }
    const ultimoAumento = dto.ultimo_aumento
      ? soloDia(dto.ultimo_aumento)
      : null;
    if (ultimoAumento && (ultimoAumento < inicio || ultimoAumento > hoy)) {
      throw new BadRequestException({
        codigo: 'ULTIMO_AUMENTO_INVALIDO',
        mensaje:
          'El último aumento va entre la fecha en que empezó el arriendo y hoy.',
      });
    }
    return { hoy, inicio, fin, cuentasDesde, ultimoAumento };
  }

  /** Lee con el cliente de afuera: nunca con una transacción abierta. */
  private async personaDe(
    dto: RegistrarExistenteDto,
    arrendadorId: string,
  ): Promise<Persona> {
    if (dto.inquilino_id) {
      return {
        id: dto.inquilino_id,
        ...(await this.contratos.resolverInquilinoPorId(
          dto.inquilino_id,
          arrendadorId,
        )),
      };
    }
    return personaNueva(dto.inquilino_nuevo);
  }

  private crear(
    dto: RegistrarExistenteDto,
    datos: ReturnType<ArriendoExistenteService['validar']>,
    persona: Persona,
    arrendadorId: string,
    reclamoId?: string,
  ): Promise<string> {
    return this.prisma.$transaction(async (tx) => {
      const contrato = await this.crearEn(
        tx,
        dto,
        datos,
        persona,
        arrendadorId,
        null,
      );
      await tx.codigoAcceso.create({
        data: {
          codigo: generarCodigoAcceso(),
          expira_en: fechaExpiracionCodigo(),
          contrato_id: contrato.id,
          unidad_id: contrato.unidad_id,
          inquilino_id: contrato.inquilino_id,
        },
      });
      if (reclamoId) {
        await this.idempotencia.asociarRecurso(tx, reclamoId, contrato.id);
      }
      return contrato.id;
    });
  }

  /**
   * Con las mismas reglas, en la transacción de quien llama y ya en la cuenta de quien vive ahí, sin código: solo cuando
   * las dos partes dijeron que sí, cada una con su cuenta (BK2 G7).
   */
  async crearVinculado(
    tx: Prisma.TransactionClient,
    dto: ExistenteVinculado,
    arrendadorId: string,
    inquilinoId: string,
  ): Promise<string> {
    const datos = this.validar(dto);
    const { id } = await this.crearEn(
      tx,
      dto,
      datos,
      { ...personaNueva(dto.inquilino_nuevo), id: inquilinoId },
      arrendadorId,
      new Date(),
    );
    await registrarHecho(tx, {
      tipo: 'CONTRATO_VINCULADO',
      contrato_id: id,
      quien: elInquilino(inquilinoId),
      antes: null,
      despues: null,
    });
    return id;
  }

  private async crearEn(
    tx: Prisma.TransactionClient,
    dto: RegistrarExistenteDto,
    datos: ReturnType<ArriendoExistenteService['validar']>,
    persona: Persona,
    arrendadorId: string,
    vinculadoEn: Date | null,
  ) {
    const unidad = await this.unidadBloqueada(tx, dto, arrendadorId);
    const plantilla = plantillaEsperadaParaUnidad(
      unidad.tipo,
      unidad.uso_permitido,
    );
    const deposito = normalizarDeposito(dto.deposito_centavos);
    validarDepositoSegunPlantilla(plantilla, deposito);
    const { fin, meses } = this.termino(dto, datos, plantilla);
    await verificarTraslapeEnUnidad(tx, {
      unidadId: unidad.id,
      inicio: datos.inicio,
      fin,
      estado: EstadoContrato.ACTIVO,
    });

    const inquilinoId = persona.id ?? (await this.identidadDe(tx, persona));
    const contrato = await tx.contrato.create({
      data: {
        arrendador_id: arrendadorId,
        unidad_id: unidad.id,
        inquilino_id: inquilinoId,
        inquilino_nombre: persona.nombre,
        inquilino_cedula: persona.cedula,
        inquilino_tipo_documento: persona.tipo_documento,
        inquilino_telefono: persona.telefono,
        tipo_plantilla: plantilla,
        canon_centavos: dto.canon_centavos,
        dia_pago: dto.dia_pago,
        forma_pago: dto.forma_pago ?? '',
        datos_recaudo: dto.datos_recaudo ?? '',
        deposito_centavos: deposito,
        fecha_inicio: datos.inicio,
        fecha_fin: fin,
        estado: EstadoContrato.ACTIVO,
        origen: OrigenContrato.YA_EXISTIA,
        acuerdo: dto.acuerdo,
        cuentas_desde: datos.cuentasDesde,
        saldo_anterior_centavos: dto.saldo_anterior_centavos || null,
        termino_meses: meses,
        ultimo_aumento_previo: datos.ultimoAumento,
        ficha_al_crear: await fichaAlCrear(tx, unidad.id),
        vinculado_en: vinculadoEn,
      },
    });
    await registrarHecho(tx, {
      tipo: 'CONTRATO_CREADO',
      contrato_id: contrato.id,
      quien: elArrendador(arrendadorId),
      antes: null,
      despues: {
        estado: contrato.estado,
        canon_centavos: contrato.canon_centavos,
        dia_pago: contrato.dia_pago,
        deposito_centavos: contrato.deposito_centavos,
        fecha_inicio: diaDeHecho(contrato.fecha_inicio),
        fecha_fin: diaDeHecho(contrato.fecha_fin),
        origen: contrato.origen,
        cuentas_desde: diaDeHecho(datos.cuentasDesde),
        saldo_anterior_centavos: contrato.saldo_anterior_centavos,
      },
    });
    await alCrearContrato(tx, contrato);
    return contrato;
  }

  /** La unidad bloqueada, o el lugar nuevo con el arriendo como canon base. */
  private async unidadBloqueada(
    tx: Prisma.TransactionClient,
    dto: RegistrarExistenteDto,
    arrendadorId: string,
  ) {
    const select = { id: true, tipo: true, uso_permitido: true } as const;
    if (dto.lugar_nuevo) {
      const { nombre, direccion, ciudad, tipo } = dto.lugar_nuevo;
      const inmueble = await tx.inmueble.create({
        data: { arrendador_id: arrendadorId, direccion, ciudad },
        select: { id: true },
      });
      return tx.unidad.create({
        data: {
          inmueble_id: inmueble.id,
          nombre,
          tipo,
          canon_base_centavos: dto.canon_centavos,
          uso_permitido: usoDeLugarNuevo(tipo),
        },
        select,
      });
    }
    const id = dto.unidad_id ?? '';
    const donde = { id, inmueble: { arrendador_id: arrendadorId } };
    if (!(await tx.unidad.findFirst({ where: donde, select }))) {
      throw new NotFoundException('Unidad no encontrada');
    }
    await bloquearUnidad(tx, id);
    const unidad = await tx.unidad.findFirst({ where: donde, select });
    if (!unidad) {
      throw new NotFoundException('Unidad no encontrada');
    }
    return unidad;
  }

  /** Hasta cuándo va y de cuántos meses es cada prórroga. */
  termino(
    dto: RegistrarExistenteDto,
    datos: { hoy: Date; inicio: Date; fin: Date | null },
    plantilla: TipoPlantillaContrato,
  ): { fin: Date; meses: number | null } {
    if (datos.fin) {
      const largo = mesesDeTermino(datos.inicio, datos.fin);
      return {
        fin: datos.fin,
        // Un arriendo de años ya se ha prorrogado: restar inicio y fin no da lo pactado.
        meses:
          dto.termino_meses ??
          (largo > TERMINO_SIN_PACTO_MESES ? TERMINO_SIN_PACTO_MESES : null),
      };
    }
    if (plantilla !== TipoPlantillaContrato.VIVIENDA_URBANA_LEY_820) {
      throw new BadRequestException({
        codigo: 'FECHA_FIN_REQUERIDA',
        mensaje: 'Di hasta cuándo va el arriendo de este local o parqueadero.',
      });
    }
    return {
      fin: finDelTerminoEnCurso(datos.inicio, datos.hoy),
      meses: TERMINO_SIN_PACTO_MESES,
    };
  }

  /** Con cédula, la identidad de ese documento (tipo y número). Sin ella, siempre una nueva: dos personas sin cédula no son la misma. */
  private async identidadDe(
    tx: Prisma.TransactionClient,
    { nombre, telefono, cedula, tipo_documento }: Persona,
  ): Promise<string> {
    if (cedula !== null) {
      return identidadPorCedula(tx, {
        nombre,
        telefono,
        cedula,
        tipo_documento,
      });
    }
    const { id } = await tx.inquilino.create({
      data: { nombre, telefono },
      select: { id: true },
    });
    return id;
  }

  private async responder(
    id: string,
    arrendadorId: string,
    reproducido: boolean,
  ) {
    const contrato = await this.contratos.encontrarUno(id, arrendadorId);
    if (!contrato) {
      throw new InternalServerErrorException(
        'No fue posible registrar el arriendo',
      );
    }
    const superaTope =
      contrato.tipo_plantilla ===
        TipoPlantillaContrato.VIVIENDA_URBANA_LEY_820 &&
      supera(
        contrato.canon_centavos,
        await this.topeCanon.obtenerTopeUnidad(
          arrendadorId,
          contrato.unidad_id,
        ),
      );
    return { contrato: { ...contrato, supera_tope: superaTope }, reproducido };
  }
}
