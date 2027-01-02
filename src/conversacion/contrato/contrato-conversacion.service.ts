import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, TipoAlerta, TipoDocumentoContrato } from '@prisma/client';
import { AlmacenamientoService } from '../../almacenamiento/almacenamiento.service';
import { firmarTolerante } from '../../common/firma-tolerante';
import { deArrendador, deInquilino } from '../../common/quien-mira';
import { elMismoDocumento } from '../../common/documento-identidad.util';
import { errorCodigoNoValido } from '../../contrato/codigo-no-valido.exception';
import { IntentosCodigoService } from '../../contrato/intentos-codigo.service';
import { plantillaEsperadaParaUnidad } from '../../contrato/plantilla-unidad';
import { bloquearContrato } from '../../contrato/reglas-contrato';
import {
  SELECT_IDENTIDAD,
  VinculacionContratoService,
} from '../../contrato/vinculacion-contrato.service';
import { diaDeHecho } from '../../hecho/hecho.tipos';
import { PrismaService } from '../../prisma/prisma.service';
import {
  conversacionNoEsta,
  conversacionPropia,
  tomarConversacion,
  tomarParaEscribir,
} from '../conversacion-propia';
import { nombreQueSeVe, siLoCompartio } from '../leer-conversaciones.service';
import type {
  AceptarContratoDto,
  ContratoLlenoDto,
  ContratoPorAceptarDto,
  FaltaDelContrato,
} from './contrato-conversacion.dto';
import {
  esParaQuienPregunto,
  loVeQuienPregunto,
  resumenDelUnido,
  SELECT_CONTRATO_QUE_VE,
  SELECT_CONTRATO_UNIDO,
  sigueEnPie,
  yaTieneContrato,
} from './contrato-unido';

const { ReadCommitted, RepeatableRead } = Prisma.TransactionIsolationLevel;

const SELECT_DOCUMENTO_VIGENTE = {
  pdf_contrato_ruta: true,
  documentos: {
    where: { tipo: TipoDocumentoContrato.CONTRATO_ORIGINAL },
    select: { version: true, ruta: true, generado_en: true },
  },
} as const satisfies Prisma.ContratoSelect;
type ConDocumentos = Prisma.ContratoGetPayload<{
  select: typeof SELECT_DOCUMENTO_VIGENTE;
}>;

/**
 * El PDF que dice lo mismo que el contrato. Mientras una corrección no tenga el suyo, `pdf_contrato_ruta` está en null: no
 * hay cuál aceptar.
 */
const documentoVigente = ({ pdf_contrato_ruta, documentos }: ConDocumentos) =>
  documentos.find(({ ruta }) => ruta === pdf_contrato_ruta) ?? null;

const sinContrato = () =>
  new NotFoundException({
    codigo: 'SIN_CONTRATO',
    mensaje: 'Todavía no hay un contrato en esta conversación.',
  });

/** De la conversación al contrato (BK3 H7). La conversación y el contrato los une `alCrearContrato`. */
@Injectable()
export class ContratoConversacionService {
  private readonly logger = new Logger(ContratoConversacionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly almacenamiento: AlmacenamientoService,
    private readonly vinculacion: VinculacionContratoService,
    private readonly intentos: IntentosCodigoService,
  ) {}

  /** No crea nada: la transacción es para mirar la conversación con las mismas reglas de quien la va a usar. */
  lleno(id: string, arrendadorId: string): Promise<ContratoLlenoDto> {
    return this.prisma.$transaction(async (tx) => {
      const tomada = await tomarParaEscribir(
        tx,
        id,
        deArrendador(arrendadorId),
      );
      const { contrato, inquilino, anuncio } =
        await tx.conversacion.findUniqueOrThrow({
          where: { id },
          select: {
            contrato: { select: SELECT_CONTRATO_UNIDO },
            inquilino: {
              select: { nombre: true, telefono: true, baja_en: true },
            },
            anuncio: {
              select: {
                unidad: {
                  select: {
                    id: true,
                    tipo: true,
                    uso_permitido: true,
                    canon_base_centavos: true,
                  },
                },
              },
            },
          },
        });
      if (sigueEnPie(contrato)) throw yaTieneContrato(contrato.id);
      const { unidad } = anuncio;
      const telefono = siLoCompartio(tomada.whatsapp_inquilino_en, inquilino);
      const canon_centavos = unidad.canon_base_centavos || null;
      const faltan: FaltaDelContrato[] = [
        'nombre_completo',
        'cedula',
        ...(telefono === null ? (['telefono'] as const) : []),
        ...(canon_centavos === null ? (['canon_centavos'] as const) : []),
        'dia_pago',
        'forma_pago',
        'datos_recaudo',
        'fecha_inicio',
        'fecha_fin',
      ];
      return {
        contrato: {
          conversacion_id: id,
          unidad_id: unidad.id,
          tipo_plantilla: plantillaEsperadaParaUnidad(
            unidad.tipo,
            unidad.uso_permitido,
          ),
          canon_centavos,
          inquilino_nuevo: { nombre: nombreQueSeVe(inquilino), telefono },
        },
        faltan,
      };
    });
  }

  /** ÚNICO lugar donde se ve un contrato que todavía no está en la cuenta de nadie: solo quien preguntó, y solo este. */
  async ver(id: string, inquilinoId: string): Promise<ContratoPorAceptarDto> {
    const conversacion = await this.prisma.$transaction(
      (tx) =>
        tx.conversacion.findFirst({
          where: { id, inquilino_id: inquilinoId },
          select: {
            inquilino: { select: { id: true, cedula: true } },
            contrato: {
              select: {
                ...SELECT_CONTRATO_QUE_VE,
                ...SELECT_DOCUMENTO_VIGENTE,
                tipo_plantilla: true,
                canon_centavos: true,
                deposito_centavos: true,
                dia_pago: true,
                fecha_inicio: true,
                fecha_fin: true,
              },
            },
          },
        }),
      // Las condiciones y el PDF, del mismo momento aunque lo estén corrigiendo.
      { isolationLevel: RepeatableRead },
    );
    if (!conversacion) throw conversacionNoEsta();
    const { contrato, inquilino } = conversacion;
    if (!loVeQuienPregunto(contrato, inquilino)) throw sinContrato();
    const vigente = documentoVigente(contrato);
    return {
      ...resumenDelUnido(contrato),
      tipo_plantilla: contrato.tipo_plantilla,
      canon_centavos: contrato.canon_centavos,
      deposito_centavos: contrato.deposito_centavos,
      dia_pago: contrato.dia_pago,
      fecha_inicio: diaDeHecho(contrato.fecha_inicio),
      fecha_fin: diaDeHecho(contrato.fecha_fin),
      documento: vigente && {
        version: vigente.version,
        generado_en: vigente.generado_en,
        url_firmada: await firmarTolerante(
          this.almacenamiento,
          vigente.ruta,
          this.logger,
          `el contrato por aceptar ${contrato.id}`,
        ),
      },
    };
  }

  /**
   * La prueba es la cuenta que conversó más el documento del contrato, tipo y número; el código no hace falta y queda
   * gastado. Uno que no es cuenta como un código equivocado, en el mismo tope. También con la conversación cerrada: el
   * contrato sigue ahí.
   */
  async aceptar(
    id: string,
    inquilinoId: string,
    dto: AceptarContratoDto,
  ): Promise<ContratoPorAceptarDto> {
    await this.intentos.ejecutar(`cuenta:${inquilinoId}`, () =>
      this.prisma.$transaction(
        (tx) => this.aceptarEn(tx, id, inquilinoId, dto),
        { isolationLevel: ReadCommitted },
      ),
    );
    return this.ver(id, inquilinoId);
  }

  private async aceptarEn(
    tx: Prisma.TransactionClient,
    id: string,
    inquilinoId: string,
    { cedula, tipo_documento, documento_version }: AceptarContratoDto,
  ): Promise<void> {
    const yo = deInquilino(inquilinoId);
    await conversacionPropia(tx, id, yo);
    const { contrato_id } = await tx.conversacion.findUniqueOrThrow({
      where: { id },
      select: { contrato_id: true },
    });
    if (contrato_id === null) throw sinContrato();
    // El contrato antes que la conversación. Con él bloqueado, ninguna corrección cambia lo que se está aceptando.
    await bloquearContrato(tx, contrato_id);
    const conversacion = await tomarConversacion(tx, id, yo);
    const contrato = await tx.contrato.findUnique({
      where: { id: contrato_id },
      select: {
        ...SELECT_CONTRATO_UNIDO,
        ...SELECT_DOCUMENTO_VIGENTE,
        inquilino_cedula: true,
        inquilino_tipo_documento: true,
        inquilino: { select: SELECT_IDENTIDAD },
      },
    });
    if (conversacion.contrato_id !== contrato_id) throw cambio();
    if (!esParaQuienPregunto(contrato, inquilinoId)) throw sinContrato();
    if (
      !elMismoDocumento(
        { numero: cedula, tipo: tipo_documento },
        {
          numero: contrato.inquilino_cedula,
          tipo: contrato.inquilino_tipo_documento,
        },
      )
    ) {
      throw errorCodigoNoValido();
    }
    if (contrato.vinculado_en !== null) return;

    const vigente = documentoVigente(contrato);
    if (!vigente) {
      throw new ConflictException({
        codigo: 'CONTRATO_SIN_DOCUMENTO',
        mensaje:
          'El contrato todavía se está preparando. Vuelve en un rato para leerlo completo y aceptarlo.',
      });
    }
    if (
      documento_version !== undefined &&
      documento_version !== vigente.version
    ) {
      throw cambio();
    }
    await this.vinculacion.pasarYVincular(
      tx,
      contrato,
      contrato.inquilino,
      inquilinoId,
      'Quien preguntó por {unidad} aceptó el contrato. Ya lo ve en su cuenta.',
    );
    await tx.alerta.updateMany({
      where: {
        inquilino_id: inquilinoId,
        conversacion_id: id,
        tipo: TipoAlerta.CONTRATO_PARA_ACEPTAR,
        leida: false,
      },
      data: { leida: true, leida_en: new Date() },
    });
  }
}

const cambio = () =>
  new ConflictException({
    codigo: 'CONTRATO_CAMBIO',
    mensaje: 'El contrato cambió después de que lo viste. Míralo otra vez.',
  });
