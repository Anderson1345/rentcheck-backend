import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  type DocumentoEmitido,
  Prisma,
  TipoDocumentoEmitido,
} from '@prisma/client';
import { AlmacenamientoService } from '../almacenamiento/almacenamiento.service';
import { firmarTolerante } from '../common/firma-tolerante';
import { exigirContratoDe, type QuienMira } from '../common/quien-mira';
import { sumar } from '../common/sumar';
import { pagosDePruebaDe } from '../pagos-en-linea/de-prueba';
import { PrismaService } from '../prisma/prisma.service';
import { ColaPorClave } from '../recibo/cola-por-clave';
import { emitirNumerado } from '../recibo/emision-numerada';
import {
  esCodigoVerificacionValido,
  etiquetaDocumento,
  normalizarCodigoVerificacion,
  urlVerificacion,
} from '../recibo/recibo.util';
import type { AcuerdoVerificado } from './acuerdo-html';
import { construirPdfAcuerdo } from './acuerdo-pdf';
import type { DocumentoAcuerdoDto } from './dto/acuerdo.dto';

const SELECT_PARA_PDF = {
  aceptado_en: true,
  anterior: { select: { aceptado_en: true } },
  cubiertos: {
    orderBy: { orden: 'asc' },
    select: { concepto: true, periodo: true, valor_centavos: true },
  },
  cuotas: {
    orderBy: { numero: 'asc' },
    select: { numero: true, vence: true, valor_centavos: true },
  },
  contrato: {
    select: {
      id: true,
      arrendador_id: true,
      inquilino_nombre: true,
      arrendador: { select: { nombre: true } },
      unidad: {
        select: { nombre: true, inmueble: { select: { direccion: true } } },
      },
    },
  },
} satisfies Prisma.AcuerdoPagoSelect;

/** El documento de un acuerdo aceptado (serie AP): uno por acuerdo, con el mismo camino del recibo. */
@Injectable()
export class DocumentoAcuerdoService {
  private readonly logger = new Logger(DocumentoAcuerdoService.name);
  private readonly cola = new ColaPorClave();

  constructor(
    private readonly prisma: PrismaService,
    private readonly almacenamiento: AlmacenamientoService,
  ) {}

  private existente(acuerdo_id: string) {
    return this.prisma.documentoEmitido.findUnique({ where: { acuerdo_id } });
  }

  /** El documento, creándolo si falta. null si el acuerdo no existe o nadie lo aceptó. */
  async emitir(acuerdoId: string): Promise<DocumentoEmitido | null> {
    const emitido = await this.existente(acuerdoId);
    if (emitido) return emitido;
    const acuerdo = await this.prisma.acuerdoPago.findUnique({
      where: { id: acuerdoId },
      select: SELECT_PARA_PDF,
    });
    if (!acuerdo?.aceptado_en) return null;
    const { contrato, anterior, aceptado_en, ...resto } = acuerdo;
    const dePrueba = await pagosDePruebaDe(
      this.prisma,
      contrato.id,
      aceptado_en,
    );
    const { documento } = await this.cola.ejecutar(contrato.arrendador_id, () =>
      emitirNumerado({
        prisma: this.prisma,
        almacenamiento: this.almacenamiento,
        logger: this.logger,
        arrendadorId: contrato.arrendador_id,
        contratoId: contrato.id,
        tipo: TipoDocumentoEmitido.ACUERDO_PAGO,
        vinculo: { acuerdo_id: acuerdoId },
        existente: () => this.existente(acuerdoId),
        insertarFila: (datos) =>
          this.prisma.documentoEmitido.createMany({
            data: [datos],
            skipDuplicates: true,
          }),
        descripcion: `de documento al acuerdo ${acuerdoId}`,
        construirPdf: (contexto) =>
          construirPdfAcuerdo({
            ...resto,
            aceptado_en,
            total_centavos: sumar(resto.cuotas.map((c) => c.valor_centavos)),
            reemplaza: Boolean(anterior?.aceptado_en),
            arrendador_nombre: contrato.arrendador.nombre,
            inquilino_nombre: contrato.inquilino_nombre,
            lugar: `${contrato.unidad.nombre}, ${contrato.unidad.inmueble.direccion}`,
            etiqueta: contexto.etiqueta,
            emitido_en: contexto.emitidoEn,
            codigo_verificacion: contexto.codigo,
            url_verificacion: contexto.urlVerificacion,
            con_pagos_de_prueba: dePrueba.length > 0,
          }),
      }),
    );
    return documento;
  }

  async generarSinPropagarErrores(acuerdoId: string): Promise<void> {
    try {
      await this.emitir(acuerdoId);
    } catch (error) {
      this.logger.error(
        `No fue posible emitir el documento del acuerdo ${acuerdoId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  async pedir(
    contratoId: string,
    acuerdoId: string,
    quien: QuienMira,
  ): Promise<DocumentoAcuerdoDto> {
    await exigirContratoDe(this.prisma, contratoId, quien);
    const suyo = await this.prisma.acuerdoPago.count({
      where: { id: acuerdoId, contrato_id: contratoId },
    });
    const documento = suyo ? await this.emitir(acuerdoId) : null;
    if (!documento) {
      throw new NotFoundException('Ese acuerdo no existe o nadie lo aceptó.');
    }
    const etiqueta = etiquetaDocumento(documento.tipo, documento.numero);
    return {
      id: documento.id,
      etiqueta,
      emitido_en: documento.emitido_en,
      url_firmada: await firmarTolerante(
        this.almacenamiento,
        documento.ruta,
        this.logger,
        `acuerdo de pago ${etiqueta}`,
      ),
      hash_sha256: documento.hash_sha256,
      codigo_verificacion: documento.codigo_verificacion,
      url_verificacion: urlVerificacion(
        documento.codigo_verificacion,
        documento.tipo,
      ),
    };
  }

  async verificar(codigoCrudo: string): Promise<AcuerdoVerificado | null> {
    const codigo = normalizarCodigoVerificacion(codigoCrudo);
    if (!esCodigoVerificacionValido(codigo)) return null;
    const documento = await this.prisma.documentoEmitido.findFirst({
      where: {
        codigo_verificacion: codigo,
        tipo: TipoDocumentoEmitido.ACUERDO_PAGO,
      },
      select: {
        tipo: true,
        numero: true,
        hash_sha256: true,
        emitido_en: true,
        contrato_id: true,
        acuerdo: {
          select: {
            id: true,
            estado: true,
            aceptado_en: true,
            cuotas: { select: { valor_centavos: true } },
          },
        },
      },
    });
    if (!documento?.acuerdo) return null;
    const { acuerdo } = documento;
    const aceptado_en = acuerdo.aceptado_en ?? documento.emitido_en;
    const deSusCuotas = await this.prisma.pago.count({
      where: {
        es_de_prueba: true,
        estado: 'APROBADO',
        cuota: { acuerdo_id: acuerdo.id },
      },
    });
    const deAntes = await pagosDePruebaDe(
      this.prisma,
      documento.contrato_id,
      aceptado_en,
    );
    return {
      etiqueta: etiquetaDocumento(documento.tipo, documento.numero),
      aceptado_en,
      estado: acuerdo.estado,
      total_centavos: sumar(acuerdo.cuotas.map((c) => c.valor_centavos)),
      cuotas: acuerdo.cuotas.length,
      hash_sha256: documento.hash_sha256,
      con_pagos_de_prueba: deSusCuotas + deAntes.length > 0,
    };
  }
}
