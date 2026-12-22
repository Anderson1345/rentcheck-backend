import { Injectable, NotFoundException } from '@nestjs/common';
import { PanelArrendadorService } from '../../arrendador/panel-arrendador.service';
import { buscarBaseLegal } from '../../base-legal/buscar-base-legal';
import { ContratoService } from '../../contrato/contrato.service';
import { DocumentoContratoService } from '../../contrato/documento-contrato.service';
import { PagoService } from '../../pago/pago.service';
import { PazYSalvoService } from '../../recibo/paz-y-salvo.service';
import { ReciboService } from '../../recibo/recibo.service';
import { InquilinoPanelService } from '../../inquilino-panel/inquilino-panel.service';
import { formatearBaseLegalParaModelo } from '../../base-legal/formatear-base-legal';
import {
  conEtiquetasDistintas,
  crearAccion,
  variantesDeCuenta,
  variantesDeDocumento,
  variantesDeMiCuenta,
  variantesDePago,
  variantesDeRecibo,
} from './acciones';
import {
  LecturasAsistenteService,
  ReferenciaContrato,
} from './lecturas-asistente.service';
import {
  ContextoHerramienta,
  DefinicionHerramienta,
  ResultadoHerramienta,
  RolAsistente,
} from './herramientas.tipos';
import {
  DEFINICIONES_HERRAMIENTAS,
  mapearContratosArrendador,
  mapearContratosInquilino,
  mapearDocumentos,
  mapearEstadoCuenta,
  mapearPagos,
  mapearPanel,
  mapearPazYSalvos,
  mapearRecibos,
  comoLista,
  comoRegistro,
  texto,
  numero,
} from './herramientas.registro';

const AVISO_LEGAL = 'No hay información verificada sobre eso en la base legal.';
const errorInvalido = (): ResultadoHerramienta => ({
  ok: false,
  error: 'PARAMETROS_INVALIDOS',
  mensaje: 'Los parámetros no son válidos.',
});
const errorNoDisponible = (): ResultadoHerramienta => ({
  ok: false,
  error: 'HERRAMIENTA_NO_DISPONIBLE',
  mensaje: 'La herramienta no está disponible para este rol.',
});

@Injectable()
export class HerramientasAsistenteService {
  constructor(
    private readonly panel: PanelArrendadorService,
    private readonly pagos: PagoService,
    private readonly contratos: ContratoService,
    private readonly documentos: DocumentoContratoService,
    private readonly panelInquilino: InquilinoPanelService,
    private readonly recibos: ReciboService,
    private readonly pazYSalvo: PazYSalvoService,
    private readonly lecturas: LecturasAsistenteService,
  ) {}

  definicionesPara(rol: RolAsistente): DefinicionHerramienta[] {
    return DEFINICIONES_HERRAMIENTAS.filter((d) => d.roles.includes(rol)).map(
      (d) => ({ ...d, roles: [...d.roles] }),
    );
  }

  async ejecutar(
    nombre: string,
    parametros: unknown,
    contexto: ContextoHerramienta,
  ): Promise<ResultadoHerramienta> {
    const definicion = DEFINICIONES_HERRAMIENTAS.find(
      (d) => d.nombre === nombre,
    );
    if (!definicion || !definicion.roles.includes(contexto.rol))
      return errorNoDisponible();
    const necesitaArrendador =
      definicion.roles.includes('ARRENDADOR') &&
      !definicion.roles.includes('INQUILINO');
    const necesitaInquilino =
      definicion.roles.includes('INQUILINO') &&
      !definicion.roles.includes('ARRENDADOR');
    if (
      (necesitaArrendador && !contexto.arrendadorId) ||
      (necesitaInquilino && !contexto.inquilinoId)
    )
      return errorNoDisponible();
    const validacion = this.validarParametros(nombre, parametros);
    if (validacion === null) return errorInvalido();
    try {
      const id = validacion.contrato_id;
      let respuesta: ResultadoHerramienta;
      switch (nombre) {
        case 'resumen_panel': {
          const panel = await this.panel.obtener(contexto.arrendadorId!);
          const datos = mapearPanel(panel);
          const morososCompletos = Array.isArray(datos.morosos)
            ? datos.morosos
            : [];
          const vencimientos = datos.contratos_por_vencer as {
            contratos?: unknown[];
          };
          const morososRecortados = morososCompletos.slice(0, 10);
          datos.morosos = morososRecortados;
          if (vencimientos.contratos) {
            vencimientos.contratos = vencimientos.contratos.slice(0, 5);
          }
          const acciones = comoLista(panel.morosos)
            .slice(0, 3)
            .flatMap((item) => {
              const m = comoRegistro(item);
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
            });
          respuesta = { ok: true, datos, acciones };
          break;
        }
        case 'pagos_por_validar': {
          const todos = mapearPagos(
            await this.pagos.listar(contexto.arrendadorId!, 'PENDIENTE'),
          );
          const lista = todos.slice(0, 10);
          respuesta = {
            ok: true,
            datos: { total: todos.length, pagos: lista },
            acciones: lista
              .slice(0, 3)
              .flatMap((p) =>
                typeof p.pagoId === 'string'
                  ? [
                      crearAccion(
                        'ABRIR_PANTALLA',
                        variantesDePago(
                          texto(p.inquilino),
                          texto(p.unidad),
                          texto(p.periodo),
                        ),
                        { objeto: 'PAGO', pagoId: p.pagoId },
                      ),
                    ]
                  : [],
              ),
          };
          break;
        }
        case 'listar_contratos': {
          const originales = await this.contratos.listar(
            contexto.arrendadorId!,
          );
          const lista = mapearContratosArrendador(originales).slice(0, 15);
          respuesta = {
            ok: true,
            datos: {
              total: mapearContratosArrendador(originales).length,
              contratos: lista,
            },
          };
          break;
        }
        case 'estado_cuenta_contrato': {
          const estado = await this.contratos.obtenerEstadoCuenta(
            id!,
            contexto.arrendadorId!,
          );
          if (estado === null) return { ok: false, error: 'NO_ENCONTRADO' };
          const de = await this.sinFallar(
            this.lecturas.contratoDelArrendador(contexto.arrendadorId!, id!),
          );
          respuesta = {
            ok: true,
            datos: mapearEstadoCuenta(estado),
            acciones: [
              crearAccion(
                'ABRIR_PANTALLA',
                variantesDeCuenta(
                  de?.inquilino ?? null,
                  de?.unidad ?? null,
                  de?.direccion ?? null,
                ),
                {
                  objeto: 'ESTADO_CUENTA',
                  contratoId: id,
                },
              ),
            ],
          };
          break;
        }
        case 'documentos_contrato': {
          const docs = mapearDocumentos(
            await this.documentos.listar(id!, contexto.arrendadorId!),
          );
          const paz = mapearPazYSalvos(
            await this.pazYSalvo.listarDeArrendador(
              id!,
              contexto.arrendadorId!,
            ),
          );
          respuesta = {
            ok: true,
            datos: { documentos: docs, paz_y_salvos: paz },
            acciones: [
              ...docs.flatMap((d) =>
                typeof d.documentoId === 'string'
                  ? [
                      crearAccion(
                        'ABRIR_DOCUMENTO',
                        variantesDeDocumento(texto(d.tipo), numero(d.version)),
                        {
                          objeto: 'DOCUMENTO_CONTRATO',
                          contratoId: id,
                          documentoId: d.documentoId,
                        },
                      ),
                    ]
                  : [],
              ),
              ...paz.flatMap((d) =>
                typeof d.documentoId === 'string'
                  ? [
                      crearAccion(
                        'ABRIR_DOCUMENTO',
                        [`Paz y salvo ${texto(d.etiqueta) ?? ''}`.trim()],
                        {
                          objeto: 'PAZ_Y_SALVO',
                          contratoId: id,
                          documentoId: d.documentoId,
                        },
                      ),
                    ]
                  : [],
              ),
            ],
          };
          break;
        }
        case 'mis_contratos': {
          const contratos = mapearContratosInquilino(
            await this.panelInquilino.listarContratos(contexto.inquilinoId!),
          );
          respuesta = {
            ok: true,
            datos: {
              total: contratos.length,
              contratos: contratos.slice(0, 10),
            },
          };
          break;
        }
        case 'mi_estado_de_cuenta': {
          const estado = await this.panelInquilino.obtenerEstadoCuenta(
            contexto.inquilinoId!,
            id!,
          );
          const de = await this.sinFallar(
            this.lecturas.contratoDelInquilino(contexto.inquilinoId!, id!),
          );
          respuesta = {
            ok: true,
            datos: mapearEstadoCuenta(estado),
            acciones: [
              crearAccion(
                'ABRIR_PANTALLA',
                variantesDeMiCuenta(de?.unidad ?? null, de?.direccion ?? null),
                { objeto: 'ESTADO_CUENTA', contratoId: id },
              ),
            ],
          };
          break;
        }
        case 'mis_pagos': {
          const todos = mapearPagos(
            await this.pagos.listarMios(contexto.inquilinoId!, id),
          );
          const lista = todos.slice(0, 10);
          respuesta = {
            ok: true,
            datos: { total: todos.length, pagos: lista },
          };
          break;
        }
        case 'mis_recibos': {
          const lista = mapearRecibos(
            await this.recibos.recibosDelInquilino(contexto.inquilinoId!, id!),
          );
          respuesta = {
            ok: true,
            datos: { recibos: lista },
            // Solo los que ya existen y se pueden abrir: consultar nunca emite un recibo.
            acciones: lista
              .filter((r) => r.se_puede_abrir)
              .slice(0, 5)
              .flatMap((r) =>
                typeof r.pagoId === 'string'
                  ? [
                      crearAccion(
                        'ABRIR_DOCUMENTO',
                        variantesDeRecibo(
                          texto(r.periodo),
                          texto(comoRegistro(r.recibo).etiqueta),
                        ),
                        {
                          objeto: 'RECIBO',
                          contratoId: id,
                          pagoId: r.pagoId,
                        },
                      ),
                    ]
                  : [],
              ),
          };
          break;
        }
        case 'consultar_base_legal': {
          const consulta = validacion.consulta!;
          const entradas = buscarBaseLegal(consulta, { rol: contexto.rol });
          respuesta = {
            ok: true,
            datos: {
              entradas: entradas.map((e) => ({
                id: e.id,
                norma: e.norma,
                articulo: e.articulo,
                titulo: e.titulo,
                resumen: e.resumen,
                fuenteUrl: e.fuenteUrl,
                fechaVerificacion: e.fechaVerificacion,
              })),
              ...(entradas.length
                ? { texto: formatearBaseLegalParaModelo(entradas) }
                : { mensaje_si_vacio: AVISO_LEGAL, aviso: AVISO_LEGAL }),
            },
          };
          break;
        }
        default:
          return errorNoDisponible();
      }
      if (respuesta.acciones)
        respuesta.acciones = conEtiquetasDistintas(respuesta.acciones);
      return this.limitarResultado(respuesta);
    } catch (error) {
      if (error instanceof NotFoundException)
        return { ok: false, error: 'NO_ENCONTRADO' };
      return {
        ok: false,
        error: 'ERROR_INTERNO',
        mensaje: 'No fue posible consultar la información.',
      };
    }
  }

  /** De quién es un botón es un detalle: si esa lectura falla, el botón sale con su etiqueta general. */
  private async sinFallar(
    lectura: Promise<ReferenciaContrato | null>,
  ): Promise<ReferenciaContrato | null> {
    try {
      return await lectura;
    } catch {
      return null;
    }
  }

  private validarParametros(
    nombre: string,
    valor: unknown,
  ): { contrato_id?: string; consulta?: string } | null {
    if (typeof valor !== 'object' || valor === null || Array.isArray(valor))
      return null;
    const params = valor as Record<string, unknown>;
    const definicion = DEFINICIONES_HERRAMIENTAS.find(
      (d) => d.nombre === nombre,
    );
    if (
      !definicion ||
      Object.keys(params).some((k) => !(k in definicion.parametros.properties))
    )
      return null;
    if (nombre === 'consultar_base_legal')
      return typeof params.consulta === 'string' &&
        params.consulta.trim().length >= 2 &&
        params.consulta.length <= 300
        ? { consulta: params.consulta }
        : null;
    const requiereContrato = [
      'estado_cuenta_contrato',
      'documentos_contrato',
      'mi_estado_de_cuenta',
      'mis_recibos',
    ].includes(nombre);
    const uuid =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (
      requiereContrato &&
      (typeof params.contrato_id !== 'string' || !uuid.test(params.contrato_id))
    )
      return null;
    if (
      nombre === 'mis_pagos' &&
      params.contrato_id !== undefined &&
      (typeof params.contrato_id !== 'string' || !uuid.test(params.contrato_id))
    )
      return null;
    return typeof params.contrato_id === 'string'
      ? { contrato_id: params.contrato_id }
      : {};
  }

  private limitarResultado(
    resultado: ResultadoHerramienta,
  ): ResultadoHerramienta {
    if (!resultado.datos) return resultado;
    const datos = resultado.datos;
    const arrays: unknown[][] = [];
    const recorrer = (v: unknown): void => {
      if (Array.isArray(v)) {
        arrays.push(v);
        v.forEach(recorrer);
      } else if (typeof v === 'object' && v !== null)
        Object.values(v).forEach(recorrer);
    };
    recorrer(datos);
    let serializado = JSON.stringify(datos);
    while (serializado.length > 6000 && arrays.some((a) => a.length > 0)) {
      arrays.sort((a, b) => b.length - a.length);
      arrays[0]?.pop();
      datos.truncado = true;
      serializado = JSON.stringify(datos);
    }
    return resultado;
  }
}
