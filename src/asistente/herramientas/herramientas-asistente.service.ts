import { Injectable, NotFoundException } from '@nestjs/common';
import type { Conversacion } from '../borradores/conversacion';
import { prepararArreglo } from '../borradores/preparar-arreglo';
import { prepararCobros } from '../borradores/preparar-cobros';
import { prepararContrato } from '../borradores/preparar-contrato';
import { PanelArrendadorService } from '../../arrendador/panel-arrendador.service';
import { buscarBaseLegal } from '../../base-legal/buscar-base-legal';
import { ContratoService } from '../../contrato/contrato.service';
import { DocumentoContratoService } from '../../contrato/documento-contrato.service';
import { PagoService } from '../../pago/pago.service';
import { PazYSalvoService } from '../../recibo/paz-y-salvo.service';
import { ReciboService } from '../../recibo/recibo.service';
import { InquilinoPanelService } from '../../inquilino-panel/inquilino-panel.service';
import { TopeCanonService } from '../../tope-canon/tope-canon.service';
import { formatearBaseLegalParaModelo } from '../../base-legal/formatear-base-legal';
import { hoyEnBogota } from '../../common/hoy-bogota.util';
import { conPlataDeVerdad } from '../plata-de-verdad';
import {
  armarPrecargaArrendador,
  armarPrecargaInquilino,
  type Precarga,
} from '../precarga';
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
  tarjetaDeEstadoDeCuenta,
  tarjetaDeIngresos,
  tarjetaDeMora,
  tarjetaDeSolicitudes,
  tarjetaDeTope,
  tarjetaDeUnidades,
} from '../tarjetas';
import {
  ContextoHerramienta,
  DefinicionHerramienta,
  ResultadoHerramienta,
  RolAsistente,
} from './herramientas.tipos';
import type { EstadoSolicitudMantenimiento } from '@prisma/client';
import {
  DEFINICIONES_HERRAMIENTAS,
  mapearIngresosDelAnio,
  mapearInmuebles,
  mapearSolicitudes,
  mapearTope,
  mapearContratosArrendador,
  mapearContratosInquilino,
  mapearDocumentos,
  loDePrueba,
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

/** Máximo de inmuebles que se le entregan al modelo. */
export const MAXIMO_INMUEBLES = 15;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Los parámetros que escribió el modelo, contra la definición de la herramienta: ninguno de más, los obligatorios
 * presentes y cada uno con su formato. null si algo no cumple (y entonces no se consulta nada).
 */
function validarParametros(
  definicion: DefinicionHerramienta,
  valor: unknown,
): Record<string, string> | null {
  if (typeof valor !== 'object' || valor === null || Array.isArray(valor))
    return null;
  const params = valor as Record<string, unknown>;
  const { properties, required } = definicion.parametros;
  if (Object.keys(params).some((k) => !Object.hasOwn(properties, k)))
    return null;
  const validos: Record<string, string> = {};
  for (const [nombre, regla] of Object.entries(properties)) {
    const v = params[nombre];
    if (v === undefined) {
      if (required.includes(nombre)) return null;
      continue;
    }
    if (
      typeof v !== 'string' ||
      (regla.format === 'uuid' && !UUID.test(v)) ||
      (regla.enum && !regla.enum.includes(v)) ||
      v.trim().length < (regla.minLength ?? 0) ||
      v.length > (regla.maxLength ?? Infinity)
    )
      return null;
    validos[nombre] = v;
  }
  return validos;
}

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
    private readonly tope: TopeCanonService,
  ) {}

  definicionesPara(rol: RolAsistente): DefinicionHerramienta[] {
    return DEFINICIONES_HERRAMIENTAS.filter((d) => d.roles.includes(rol)).map(
      (d) => ({ ...d, roles: [...d.roles] }),
    );
  }

  /**
   * RESUMEN_INICIAL del mensaje: una lectura con el dueño del token, antes de la primera llamada al modelo. No es
   * una herramienta (no cuenta como ejecución ni sale en `herramientas_usadas`).
   */
  async precargar(
    contexto: ContextoHerramienta,
    ahora: Date,
  ): Promise<Precarga> {
    if (contexto.rol === 'ARRENDADOR') {
      return armarPrecargaArrendador(
        conPlataDeVerdad(await this.panel.obtener(contexto.arrendadorId!)),
      );
    }
    return armarPrecargaInquilino(
      await this.lecturas.contratosDelInquilino(contexto.inquilinoId!),
      hoyEnBogota(ahora),
    );
  }

  async plazosDelInquilino(inquilinoId: string) {
    return await this.lecturas.plazosDelInquilino(inquilinoId);
  }

  async ejecutar(
    nombre: string,
    parametros: unknown,
    contexto: ContextoHerramienta,
    conversacion?: Conversacion,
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
    if (definicion.borrador) {
      return conversacion
        ? this.preparar(
            nombre,
            comoRegistro(parametros),
            contexto,
            conversacion,
          )
        : errorInvalido();
    }
    const validacion = validarParametros(definicion, parametros);
    if (validacion === null) return errorInvalido();
    try {
      const id: string | undefined = validacion.contrato_id;
      let respuesta: ResultadoHerramienta;
      switch (nombre) {
        case 'resumen_panel': {
          const panel = conPlataDeVerdad(
            await this.panel.obtener(contexto.arrendadorId!),
          );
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
          respuesta = {
            ok: true,
            datos,
            acciones,
            tarjeta: tarjetaDeMora(panel),
          };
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
            id,
            contexto.arrendadorId!,
          );
          if (estado === null) return { ok: false, error: 'NO_ENCONTRADO' };
          const de = await this.sinFallar(
            this.lecturas.contratoDelArrendador(contexto.arrendadorId!, id),
          );
          respuesta = {
            ok: true,
            datos: {
              ...mapearEstadoCuenta(estado),
              ...loDePrueba('pagado_de_prueba', de?.de_prueba_centavos),
            },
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
            tarjeta: tarjetaDeEstadoDeCuenta(estado, de?.unidad ?? null, id),
          };
          break;
        }
        case 'documentos_contrato': {
          const docs = mapearDocumentos(
            await this.documentos.listar(id, contexto.arrendadorId!),
          );
          const paz = mapearPazYSalvos(
            await this.pazYSalvo.listarDeArrendador(id, contexto.arrendadorId!),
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
        case 'solicitudes_mantenimiento':
        case 'mis_solicitudes': {
          // Sin botones: la app publicada no tiene un destino para una solicitud.
          const r =
            nombre === 'mis_solicitudes'
              ? await this.lecturas.solicitudesDelInquilino(
                  contexto.inquilinoId!,
                  id,
                )
              : await this.lecturas.solicitudesDelArrendador(
                  contexto.arrendadorId!,
                  validacion.estado as EstadoSolicitudMantenimiento | undefined,
                );
          respuesta = {
            ok: true,
            datos: { ...r, solicitudes: mapearSolicitudes(r.solicitudes) },
            tarjeta: tarjetaDeSolicitudes(r),
          };
          break;
        }
        case 'inmuebles_y_unidades': {
          const [inmuebles, panel] = await Promise.all([
            this.lecturas.inmueblesDelArrendador(contexto.arrendadorId!),
            this.panel.obtener(contexto.arrendadorId!),
          ]);
          // El estado de cada unidad es el del panel: una sola definición.
          const estados = new Map(
            panel.ocupacion.unidades_detalle.map((u) => [
              u.unidad_id,
              u.estado,
            ]),
          );
          const conEstado = inmuebles.map((i) => ({
            ...i,
            unidades: i.unidades.map((u) => ({
              ...u,
              estado: estados.get(u.id) ?? null,
            })),
          }));
          // Primero los que tienen algo libre: si la lista se recorta, no se esconden.
          const libres = (i: (typeof conEstado)[number]) =>
            i.unidades.some((u) => u.estado === 'LIBRE') ? 0 : 1;
          conEstado.sort((a, b) => libres(a) - libres(b));
          respuesta = {
            ok: true,
            datos: {
              total: inmuebles.length,
              total_unidades: panel.ocupacion.unidades,
              unidades_libres: panel.ocupacion.unidades_detalle.filter(
                (u) => u.estado === 'LIBRE',
              ).length,
              inmuebles: mapearInmuebles(conEstado.slice(0, MAXIMO_INMUEBLES)),
            },
            tarjeta: tarjetaDeUnidades(conEstado),
          };
          break;
        }
        case 'ingresos_del_anio': {
          const panel = conPlataDeVerdad(
            await this.panel.obtener(contexto.arrendadorId!),
          );
          respuesta = {
            ok: true,
            datos: mapearIngresosDelAnio(panel),
            tarjeta: tarjetaDeIngresos(panel),
          };
          break;
        }
        case 'tope_legal_unidad': {
          const tope = await this.tope.obtenerTopeUnidad(
            contexto.arrendadorId!,
            validacion.unidad_id,
          );
          respuesta = {
            ok: true,
            datos: mapearTope(tope),
            tarjeta: tarjetaDeTope(tope),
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
            id,
          );
          const de = await this.sinFallar(
            this.lecturas.contratoDelInquilino(contexto.inquilinoId!, id),
          );
          respuesta = {
            ok: true,
            datos: {
              ...mapearEstadoCuenta(estado),
              ...loDePrueba('pagado_de_prueba', de?.de_prueba_centavos),
            },
            acciones: [
              crearAccion(
                'ABRIR_PANTALLA',
                variantesDeMiCuenta(de?.unidad ?? null, de?.direccion ?? null),
                { objeto: 'ESTADO_CUENTA', contratoId: id },
              ),
            ],
            tarjeta: tarjetaDeEstadoDeCuenta(estado, de?.unidad ?? null, id),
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
            await this.recibos.recibosDelInquilino(contexto.inquilinoId!, id),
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
          const consulta = validacion.consulta;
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

  /** Borradores: solo leen. Lo que no se puede comprobar queda por llenar, no es un error. */
  private async preparar(
    nombre: string,
    parametros: Record<string, unknown>,
    contexto: ContextoHerramienta,
    conversacion: Conversacion,
  ): Promise<ResultadoHerramienta> {
    try {
      switch (nombre) {
        case 'preparar_contrato':
          return await prepararContrato(
            {
              lecturas: this.lecturas,
              tope: this.tope,
              contratos: this.contratos,
            },
            contexto.arrendadorId!,
            parametros,
            conversacion,
          );
        case 'preparar_cobros':
          return await prepararCobros(
            { panel: this.panel },
            contexto.arrendadorId!,
            parametros,
          );
        case 'preparar_arreglo':
          return await prepararArreglo(
            { lecturas: this.lecturas },
            contexto.inquilinoId!,
            parametros,
            conversacion,
          );
        default:
          return errorNoDisponible();
      }
    } catch {
      return {
        ok: false,
        error: 'ERROR_INTERNO',
        mensaje: 'No fue posible preparar el borrador.',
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
