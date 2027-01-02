import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  EstadoContrato,
  OrigenContrato,
  Prisma,
  TipoPlantillaContrato,
} from '@prisma/client';
import { soloElDueno } from '../ayudante/acceso-vivo';
import { ayudaEnCurso } from '../ayudante/contexto';
import { hoyEnBogota } from '../common/hoy-bogota.util';
import { recalcularEstadoPagoContrato } from '../common/recalcular-estado-pago';
import {
  fechaExpiracionCodigo,
  generarCodigoAcceso,
} from '../common/utils/codigo-acceso';
import {
  documentoCorregido,
  documentoSinNumero,
  elMismoDocumento,
  numeroDeOtroTipo,
} from '../common/documento-identidad.util';
import {
  normalizarCamposInquilino,
  normalizarYValidarCedula,
} from '../common/utils/normalizar-cedula';
import { diaDeHecho, TerminosEnHecho } from '../hecho/hecho.tipos';
import {
  ClienteDeTransaccion,
  elArrendador,
  registrarHecho,
} from '../hecho/registrar-hecho';
import { PrismaService } from '../prisma/prisma.service';
import { exigirConfirmacionSiSuperaTope } from '../tope-canon/exigir-confirmacion-tope';
import { TopeCanonService } from '../tope-canon/tope-canon.service';
import { ContratoService } from './contrato.service';
import { CorregirContratoDto } from './dto/corregir-contrato.dto';
import { CorregirInquilinoContratoDto } from './dto/corregir-inquilino-contrato.dto';
import { DocumentoContratoService } from './documento-contrato.service';
import {
  bloquearContrato,
  bloquearUnidad,
  pasarArreglos,
  conReintentoDeCodigo,
  estadoInicialSegunFecha,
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

const SELECT_PARA_CORREGIR = {
  id: true,
  unidad_id: true,
  tipo_plantilla: true,
  estado: true,
  vinculado_en: true,
  terminacionAnticipadaSolicitada: true,
  canon_centavos: true,
  dia_pago: true,
  forma_pago: true,
  datos_recaudo: true,
  deposito_centavos: true,
  datos_fiador_o_poliza: true,
  condicionesParticularesTexto: true,
  fecha_inicio: true,
  fecha_fin: true,
  origen: true,
  cuentas_desde: true,
  inquilino_id: true,
  inquilino_nombre: true,
  inquilino_cedula: true,
  inquilino_tipo_documento: true,
  inquilino_telefono: true,
  _count: {
    select: { incrementos_ipc: true, prorrogas: true, pagos: true },
  },
} as const satisfies Prisma.ContratoSelect;

type ContratoParaCorregir = Prisma.ContratoGetPayload<{
  select: typeof SELECT_PARA_CORREGIR;
}>;

const ESTADOS_EDITABLES: EstadoContrato[] = [
  EstadoContrato.PROGRAMADO,
  EstadoContrato.ACTIVO,
];

/** ¿Lo único que cambia es agregar la cédula que faltaba? */
function soloAgregaCedula(
  actual: ContratoParaCorregir,
  datos: { nombre?: string; cedula?: string; telefono?: string },
): boolean {
  return (
    actual.inquilino_cedula === null &&
    datos.cedula !== undefined &&
    (datos.nombre ?? actual.inquilino_nombre) === actual.inquilino_nombre &&
    (datos.telefono ?? actual.inquilino_telefono) === actual.inquilino_telefono
  );
}

/**
 * A quien ayuda el error no le dice qué documento había (BK4 J7): el tipo no se manda solo, y un número sin tipo tiene que
 * servir para cualquier documento de solo números.
 */
function exigirSinAdivinar({
  cedula,
  tipo_documento,
}: CorregirInquilinoContratoDto): void {
  if (!ayudaEnCurso()) return;
  if (tipo_documento && !cedula) throw documentoSinNumero();
  if (
    cedula &&
    !tipo_documento &&
    !/^\d{5,10}$/.test(cedula.replace(/[.,\s]/g, ''))
  ) {
    throw numeroDeOtroTipo();
  }
}

/** De una corrección, los términos cuyo VALOR se registra; los textos libres solo se nombran en `campos`. */
function terminosParaHecho(
  valores: Partial<
    Pick<
      ContratoParaCorregir,
      | 'estado'
      | 'canon_centavos'
      | 'dia_pago'
      | 'deposito_centavos'
      | 'fecha_inicio'
      | 'fecha_fin'
    >
  >,
  cambiados: string[],
): TerminosEnHecho {
  const cambio = (campo: keyof TerminosEnHecho) => cambiados.includes(campo);
  return {
    ...(cambio('estado') ? { estado: valores.estado } : {}),
    ...(cambio('canon_centavos')
      ? { canon_centavos: valores.canon_centavos }
      : {}),
    ...(cambio('dia_pago') ? { dia_pago: valores.dia_pago } : {}),
    ...(cambio('deposito_centavos')
      ? { deposito_centavos: valores.deposito_centavos }
      : {}),
    ...(cambio('fecha_inicio') && valores.fecha_inicio
      ? { fecha_inicio: diaDeHecho(valores.fecha_inicio) }
      : {}),
    ...(cambio('fecha_fin') && valores.fecha_fin
      ? { fecha_fin: diaDeHecho(valores.fecha_fin) }
      : {}),
  };
}

/**
 * Corrección de un contrato mientras el inquilino no lo haya vinculado (B-35):
 * términos y datos del inquilino escritos en el contrato. Una vez vinculado, o
 * con otrosíes, pagos o una terminación solicitada, un cambio ya no es una
 * corrección.
 *
 * ORDEN DE BLOQUEOS (fijo, para no provocar interbloqueos): primero la fila de
 * la unidad (solo si cambian fechas, porque ahí se valida el traslape) y
 * después la fila del contrato. Las condiciones de edición se verifican DENTRO
 * de la transacción y DESPUÉS de tomar el bloqueo del contrato, así que una
 * vinculación simultánea (que hace UPDATE de la misma fila) o gana antes (y el
 * PATCH responde 409 CONTRATO_YA_VINCULADO) o espera al commit y ve los datos
 * ya corregidos.
 */
@Injectable()
export class CorreccionContratoService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly contratos: ContratoService,
    private readonly documentos: DocumentoContratoService,
    private readonly topeCanon: TopeCanonService,
  ) {}

  // ------------------------------------------------------------------
  // PATCH /contratos/:id
  // ------------------------------------------------------------------
  async corregirTerminos(
    id: string,
    arrendadorId: string,
    dto: CorregirContratoDto,
  ) {
    // A dónde se paga y la plata que se guarda en depósito no las cambia quien ayuda.
    soloElDueno(
      dto.datos_recaudo !== undefined || dto.deposito_centavos !== undefined,
    );
    const hoy = hoyEnBogota();
    const cambiaFechas =
      dto.fecha_inicio !== undefined || dto.fecha_fin !== undefined;

    const { cambiaPdf } = await conReintentoDeCodigo(async () =>
      this.prisma.$transaction(async (tx) => {
        const actual = await this.bloquearYVerificar(
          tx,
          id,
          arrendadorId,
          cambiaFechas,
        );

        const data: Prisma.ContratoUncheckedUpdateManyInput = {};
        let cambiaPdf = false;
        let cambiaCuenta = false;

        if (dto.canon_centavos !== undefined) {
          if (dto.canon_centavos !== actual.canon_centavos) {
            data.canon_centavos = dto.canon_centavos;
            cambiaPdf = cambiaCuenta = true;
          }
        }
        if (dto.dia_pago !== undefined && dto.dia_pago !== actual.dia_pago) {
          data.dia_pago = dto.dia_pago;
          cambiaPdf = cambiaCuenta = true;
        }
        if (
          dto.forma_pago !== undefined &&
          dto.forma_pago !== actual.forma_pago
        ) {
          data.forma_pago = dto.forma_pago;
          cambiaPdf = true;
        }
        if (
          dto.datos_recaudo !== undefined &&
          dto.datos_recaudo !== actual.datos_recaudo
        ) {
          data.datos_recaudo = dto.datos_recaudo;
          cambiaPdf = true;
        }
        if (dto.deposito_centavos !== undefined) {
          const deposito = normalizarDeposito(dto.deposito_centavos);
          validarDepositoSegunPlantilla(actual.tipo_plantilla, deposito);
          if (deposito !== actual.deposito_centavos) {
            data.deposito_centavos = deposito;
            cambiaPdf = true;
          }
        }
        if (
          dto.datos_fiador_o_poliza !== undefined &&
          dto.datos_fiador_o_poliza !== actual.datos_fiador_o_poliza
        ) {
          data.datos_fiador_o_poliza = dto.datos_fiador_o_poliza;
          cambiaPdf = true;
        }
        if (
          dto.condicionesParticularesTexto !== undefined &&
          dto.condicionesParticularesTexto !==
            actual.condicionesParticularesTexto
        ) {
          data.condicionesParticularesTexto = dto.condicionesParticularesTexto;
          cambiaPdf = true;
        }

        if (cambiaFechas) {
          const inicio = soloDia(dto.fecha_inicio ?? actual.fecha_inicio);
          const fin = soloDia(dto.fecha_fin ?? actual.fecha_fin);
          validarFinPosteriorAInicio(inicio, fin);
          if (actual.origen === OrigenContrato.YA_EXISTIA) {
            validarInicioDeExistente(inicio, hoy);
          }
          if (actual.cuentas_desde) {
            validarCuentasDesde(actual.cuentas_desde, inicio, hoy);
          }
          // B-55: la fecha de fin resultante debe ser futura (solo si el PATCH
          // envía alguna fecha; los demás campos no la revalidan).
          validarFinFuturo(fin, hoy);
          const cambianLasFechas =
            inicio.getTime() !== actual.fecha_inicio.getTime() ||
            fin.getTime() !== actual.fecha_fin.getTime();
          if (cambianLasFechas) {
            // Mismas reglas que crear(): estado según la fecha de inicio y
            // sin traslape con el resto de contratos de la unidad (sin contar
            // este mismo contrato).
            const estado = estadoInicialSegunFecha(inicio, hoy);
            await verificarTraslapeEnUnidad(tx, {
              unidadId: actual.unidad_id,
              inicio,
              fin,
              estado,
              excluirContratoId: id,
            });
            data.fecha_inicio = inicio;
            data.fecha_fin = fin;
            if (estado !== actual.estado) {
              data.estado = estado;
            }
            cambiaPdf = cambiaCuenta = true;
          }
        }

        // RP08-A (D-23): si el canon NUEVO supera el tope legal de la vivienda se pide confirmación
        // explícita, igual que al crear. Va DESPUÉS de todas las demás validaciones (estado editable,
        // depósito, fechas, traslape) y ANTES de escribir; solo cuando el canon cambia (reenviar el
        // mismo canon, o corregir otro campo, no vuelve a avisar). Sin avalúo no hay tope.
        if (
          data.canon_centavos !== undefined &&
          actual.tipo_plantilla ===
            TipoPlantillaContrato.VIVIENDA_URBANA_LEY_820
        ) {
          exigirConfirmacionSiSuperaTope(
            dto.canon_centavos ?? actual.canon_centavos,
            await this.topeCanon.obtenerTopeUnidad(
              arrendadorId,
              actual.unidad_id,
              new Date(),
              tx,
            ),
            dto.confirmar_supera_tope,
          );
        }

        if (Object.keys(data).length === 0) {
          return { cambiaPdf: false };
        }

        await this.aplicarCambios(tx, id, {
          ...data,
          // El PDF vigente ya no refleja los términos: hasta que se genere el
          // nuevo, `pdf_contrato_ruta` queda en NULL (ver DocumentoContratoService).
          ...(cambiaPdf ? { pdf_contrato_ruta: null } : {}),
        });
        const campos = Object.keys(data);
        const corregido = await tx.contrato.findUniqueOrThrow({
          where: { id },
          select: SELECT_PARA_CORREGIR,
        });
        await registrarHecho(tx, {
          tipo: 'CONTRATO_CORREGIDO',
          contrato_id: id,
          quien: elArrendador(arrendadorId),
          antes: terminosParaHecho(actual, campos),
          despues: { ...terminosParaHecho(corregido, campos), campos },
        });
        if (cambiaCuenta) {
          // El estado de pago se deriva; nunca se asigna a mano (B-50).
          await recalcularEstadoPagoContrato(tx, id, hoy);
        }
        return { cambiaPdf };
      }),
    );

    return this.responder(id, arrendadorId, cambiaPdf, false);
  }

  // ------------------------------------------------------------------
  // PATCH /contratos/:id/inquilino
  // ------------------------------------------------------------------
  async corregirInquilino(
    id: string,
    arrendadorId: string,
    dto: CorregirInquilinoContratoDto,
  ) {
    // Misma normalización y validación que `inquilino_nuevo` al crear.
    const datos = normalizarCamposInquilino(dto);
    exigirSinAdivinar(dto);

    const { cambiaPdf, codigoRegenerado } = await conReintentoDeCodigo(() =>
      this.prisma.$transaction(async (tx) => {
        const actual = await this.bloquearYVerificar(
          tx,
          id,
          arrendadorId,
          false,
          (contrato) => soloAgregaCedula(contrato, datos),
        );
        if (actual.vinculado_en !== null) {
          await this.agregarCedulaVinculado(tx, id, arrendadorId, datos);
          return { cambiaPdf: false, codigoRegenerado: false };
        }

        const nombre = datos.nombre ?? actual.inquilino_nombre;
        const telefono = datos.telefono ?? actual.inquilino_telefono;
        const antes = {
          numero: actual.inquilino_cedula,
          tipo: actual.inquilino_tipo_documento,
        };
        const corregido = documentoCorregido(
          antes,
          dto,
          normalizarYValidarCedula,
        );
        // La identidad es tipo y número (BK4 J5): cambiar cualquiera de los dos es cambiar de persona.
        const cambiaCedula =
          corregido.numero !== null && !elMismoDocumento(corregido, antes);
        const { numero: cedula, tipo } = cambiaCedula ? corregido : antes;
        const cambiaNombre = nombre !== actual.inquilino_nombre;
        const cambiaTelefono = telefono !== actual.inquilino_telefono;
        if (!cambiaNombre && !cambiaTelefono && !cambiaCedula) {
          return { cambiaPdf: false, codigoRegenerado: false };
        }

        const data: Prisma.ContratoUncheckedUpdateManyInput = {
          inquilino_nombre: nombre,
          inquilino_telefono: telefono,
          inquilino_cedula: cedula,
          inquilino_tipo_documento: tipo,
        };

        if (cambiaCedula && cedula !== null) {
          const identidad = await identidadPorCedula(tx, {
            nombre,
            cedula,
            telefono,
            tipo_documento: tipo,
          });
          data.inquilino_id = identidad;
          await pasarArreglos(tx, id, identidad);

          // Código nuevo: el anterior deja de servir de inmediato.
          const datosCodigo = {
            codigo: generarCodigoAcceso(),
            expira_en: fechaExpiracionCodigo(),
            inquilino_id: identidad,
          };
          const existente = await tx.codigoAcceso.findUnique({
            where: { contrato_id: id },
            select: { id: true },
          });
          if (existente) {
            await tx.codigoAcceso.update({
              where: { id: existente.id },
              data: datosCodigo,
            });
          } else {
            await tx.codigoAcceso.create({
              data: {
                ...datosCodigo,
                contrato_id: id,
                unidad_id: actual.unidad_id,
              },
            });
          }
        }

        // El teléfono no aparece en el PDF: solo nombre y cédula lo cambian.
        const cambiaPdf = cambiaNombre || cambiaCedula;
        await this.aplicarCambios(tx, id, {
          ...data,
          ...(cambiaPdf ? { pdf_contrato_ruta: null } : {}),
        });
        const quien = elArrendador(arrendadorId);
        await registrarHecho(tx, {
          tipo: 'CONTRATO_CORREGIDO',
          contrato_id: id,
          quien,
          antes: {},
          despues: {
            // Solo qué dato cambió, nunca el dato.
            campos: [
              ...(cambiaNombre ? ['inquilino_nombre'] : []),
              ...(cambiaTelefono ? ['inquilino_telefono'] : []),
              ...(cedula !== antes.numero ? ['inquilino_cedula'] : []),
              ...(tipo !== antes.tipo ? ['inquilino_tipo_documento'] : []),
            ],
          },
        });
        if (cambiaCedula) {
          await registrarHecho(tx, {
            tipo: 'CODIGO_ACCESO_REGENERADO',
            contrato_id: id,
            quien,
            antes: null,
            despues: null,
          });
        }
        return { cambiaPdf, codigoRegenerado: cambiaCedula };
      }),
    );

    return this.responder(id, arrendadorId, cambiaPdf, codigoRegenerado);
  }

  // ------------------------------------------------------------------
  // Piezas compartidas
  // ------------------------------------------------------------------

  /**
   * La cédula de quien se registró sin ella, con el contrato ya en su cuenta: solo se escribe en la copia del
   * contrato. La cuenta de la persona no se toca ni cambia de dueño.
   */
  private async agregarCedulaVinculado(
    tx: ClienteDeTransaccion,
    id: string,
    arrendadorId: string,
    { cedula, tipo_documento }: ReturnType<typeof normalizarCamposInquilino>,
  ): Promise<void> {
    const { count } = await tx.contrato.updateMany({
      where: { id, inquilino_cedula: null },
      data: {
        inquilino_cedula: cedula,
        inquilino_tipo_documento: tipo_documento,
      },
    });
    if (count === 1) {
      await registrarHecho(tx, {
        tipo: 'CONTRATO_CORREGIDO',
        contrato_id: id,
        quien: elArrendador(arrendadorId),
        antes: {},
        despues: {
          campos: [
            'inquilino_cedula',
            ...(tipo_documento ? ['inquilino_tipo_documento'] : []),
          ],
        },
      });
    }
  }

  /**
   * Bloquea (unidad → contrato) y verifica, con el bloqueo tomado, que el
   * contrato del arrendador sigue siendo editable.
   */
  private async bloquearYVerificar(
    tx: Prisma.TransactionClient,
    id: string,
    arrendadorId: string,
    bloquearLaUnidad: boolean,
    /** Un cambio que se admite aunque el contrato ya no se pueda corregir. */
    siempreSePuede: (contrato: ContratoParaCorregir) => boolean = () => false,
  ): Promise<ContratoParaCorregir> {
    const base = await tx.contrato.findFirst({
      where: { id, unidad: { inmueble: { arrendador_id: arrendadorId } } },
      select: { unidad_id: true },
    });
    if (!base) {
      throw new NotFoundException('Contrato no encontrado.');
    }
    // La unidad de un contrato no cambia, así que se puede leer sin bloquear.
    if (bloquearLaUnidad) {
      await bloquearUnidad(tx, base.unidad_id);
    }
    await bloquearContrato(tx, id);

    // Con el bloqueo tomado: lo que se lee ya no cambia hasta el commit.
    const actual = await tx.contrato.findUniqueOrThrow({
      where: { id },
      select: SELECT_PARA_CORREGIR,
    });
    if (!siempreSePuede(actual)) {
      this.verificarEditable(actual);
    }
    return actual;
  }

  private verificarEditable(contrato: ContratoParaCorregir): void {
    if (contrato.vinculado_en !== null) {
      throw new ConflictException({
        codigo: 'CONTRATO_YA_VINCULADO',
        mensaje:
          'El inquilino ya vinculó este contrato: no se puede corregir. Un cambio de canon, día de pago u otro término se hace con un otrosí.',
      });
    }
    const motivo = !ESTADOS_EDITABLES.includes(contrato.estado)
      ? `un contrato en estado ${contrato.estado} no se puede corregir`
      : contrato._count.incrementos_ipc > 0 || contrato._count.prorrogas > 0
        ? 'el contrato ya tiene incrementos o prórrogas (otrosíes)'
        : contrato._count.pagos > 0
          ? 'el contrato ya tiene pagos registrados'
          : contrato.terminacionAnticipadaSolicitada
            ? 'el contrato tiene una terminación anticipada solicitada'
            : null;
    if (motivo) {
      throw new ConflictException({
        codigo: 'CONTRATO_NO_EDITABLE',
        mensaje: `El contrato no se puede corregir: ${motivo}.`,
      });
    }
  }

  /** Escritura condicionada (defensa adicional al bloqueo de la fila). */
  private async aplicarCambios(
    tx: Prisma.TransactionClient,
    id: string,
    data: Prisma.ContratoUncheckedUpdateManyInput,
  ): Promise<void> {
    const resultado = await tx.contrato.updateMany({
      where: { id, vinculado_en: null, estado: { in: ESTADOS_EDITABLES } },
      data,
    });
    if (resultado.count === 0) {
      throw new ConflictException({
        codigo: 'CONTRATO_NO_EDITABLE',
        mensaje:
          'El contrato cambió mientras se corregía; vuelve a intentarlo.',
      });
    }
  }

  /**
   * Respuesta: el contrato con la forma de `GET /contratos/:id` más
   * `documento` (la versión del original generada, o null). El PDF se genera
   * DESPUÉS de confirmar la transacción y fuera de ella; si falla, la
   * corrección queda aplicada y se recupera con `documentos/regenerar`.
   * `codigo_acceso` solo viaja si se regeneró, y nunca a quien ayuda: con él entraría como quien vive ahí a los papeles que
   * hizo el dueño, y que salga o no le diría si acertó el documento que había (BK4 J7). El dueño lo ve en el contrato.
   */
  private async responder(
    id: string,
    arrendadorId: string,
    cambiaPdf: boolean,
    codigoRegenerado: boolean,
  ) {
    const documento = cambiaPdf
      ? await this.documentos.generarOriginalTrasCorreccion(id)
      : null;
    const contrato = await this.contratos.encontrarUno(id, arrendadorId);
    if (!contrato) {
      throw new NotFoundException('Contrato no encontrado.');
    }
    const { codigo_acceso, ...resto } = contrato;
    return {
      ...resto,
      ...(codigoRegenerado && !ayudaEnCurso() ? { codigo_acceso } : {}),
      documento: ayudaEnCurso() ? null : documento,
    };
  }
}
