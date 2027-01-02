import { Injectable } from '@nestjs/common';
import {
  EstadoContrato,
  EstadoVisita,
  Prisma,
  RolSolicitante,
  TipoDocumentoEmitido,
  TipoDocumentoIdentidad,
} from '@prisma/client';
import { laOtraParte } from '../conversacion/conversacion-propia';
import { datosDeFicha, SELECT_DATOS_FICHA } from '../inmueble/ficha/ficha.util';
import type { Titular } from '../legal/aceptacion-politica';
import type { GruposPazYSalvoDto } from '../recibo/completo/completo.dto';
import { preguntasDe } from '../opinion/preguntas';
import { seVe } from '../opinion/reglas-opinion';
import { PrismaService } from '../prisma/prisma.service';
import { bloqueosDe } from '../reporte/bloqueos-propios';
import { seguimientosQueVe } from '../solicitud-mantenimiento/vista-arreglo';
import { textoDelMes } from '../servicio/al-dia.util';
import { SELECT_SERVICIO } from '../servicio/servicio-unidad.service';
import { etiquetaDocumento } from '../recibo/recibo.util';
import {
  MiContratoDto,
  MiCuentaDto,
  MiFacturaServicioDto,
  MisDatosDto,
} from './dto/mis-datos.dto';

/** Un día de la base (`@db.Date`) como AAAA-MM-DD. */
const dia = (fecha: Date) => fecha.toISOString().slice(0, 10);

const numero = (valor: bigint | null) =>
  valor === null ? null : Number(valor);

const SELECT_FACTURA = {
  servicio: true,
  mes: true,
  valor_centavos: true,
  deuda_anterior_centavos: true,
  numero_cuenta: true,
  numero_factura: true,
  numero_factura_escrito: true,
  subida_por: true,
  pagada_en: true,
  pago_anotado_por: true,
  foto_ruta: true,
  comprobante_ruta: true,
  anulada_en: true,
  mensaje_anulacion: true,
} as const satisfies Prisma.FacturaServicioSelect;

const FACTURAS = {
  select: SELECT_FACTURA,
  orderBy: [{ mes: 'asc' }, { creado_en: 'asc' }],
} satisfies Prisma.Contrato$facturas_servicioArgs;

const SELECT_CONTRATO = {
  facturas_servicio: FACTURAS,
  partes_factura: {
    select: {
      valor_centavos: true,
      entregado_centavos: true,
      estado: true,
      medio: true,
      reparto: {
        select: {
          version: true,
          factura: { select: { servicio: true, mes: true } },
        },
      },
    },
    orderBy: { reparto: { creado_en: 'asc' } },
  },
  reclamos_parte: {
    select: {
      motivo: true,
      texto: true,
      foto_ruta: true,
      explicacion: true,
      creado_en: true,
    },
    orderBy: { creado_en: 'asc' },
  },
  estado: true,
  inquilino_nombre: true,
  inquilino_cedula: true,
  inquilino_tipo_documento: true,
  inquilino_telefono: true,
  canon_centavos: true,
  deposito_centavos: true,
  saldo_anterior_centavos: true,
  dia_pago: true,
  forma_pago: true,
  fecha_inicio: true,
  fecha_fin: true,
  vinculado_en: true,
  datos_recaudo: true,
  datos_fiador_o_poliza: true,
  terminacionAnticipadaMotivo: true,
  arrendador: { select: { nombre: true } },
  unidad: {
    select: { nombre: true, inmueble: { select: { direccion: true } } },
  },
  aviso_no_renovacion: { select: { motivo: true } },
  documentos: {
    select: { tipo: true, version: true },
    orderBy: { version: 'asc' },
  },
  fotos_inventario: {
    select: { zona: true, momento: true },
    orderBy: { creado_en: 'asc' },
  },
  actas_entrega: {
    where: { estado: { not: 'EN_ARMADO' } },
    orderBy: [{ momento: 'asc' }, { version: 'asc' }],
    select: {
      momento: true,
      version: true,
      estado: true,
      observacion: true,
      enviada_en: true,
      respondida_en: true,
      notas: {
        orderBy: { orden: 'asc' },
        select: { texto: true, creada_en: true },
      },
    },
  },
  soportes: {
    orderBy: { creado_en: 'asc' },
    select: {
      tipo: true,
      titulo: true,
      fecha_documento: true,
      subido_por: true,
      creado_en: true,
      retirado_en: true,
      motivo_retiro: true,
    },
  },
  acuerdos_pago: {
    orderBy: { propuesto_en: 'asc' },
    select: {
      estado: true,
      propuesto_por: true,
      propuesto_en: true,
      aceptado_en: true,
      cuotas: {
        orderBy: { numero: 'asc' },
        select: { numero: true, valor_centavos: true, vence: true },
      },
    },
  },
  pagos: {
    select: {
      periodo: true,
      concepto: true,
      monto_centavos: true,
      fecha_reportada: true,
      estado: true,
      medio: true,
      es_de_prueba: true,
      registrado_por: true,
      entregado_por: true,
      recibido_por: true,
      mensaje_rechazo: true,
      mensaje_anulacion: true,
      respuesta_inquilino: true,
      comprobante_ruta: true,
      documento_emitido: { select: { numero: true } },
    },
    orderBy: [{ periodo: 'asc' }, { creado_en: 'asc' }],
  },
  opiniones: {
    orderBy: { enviada_en: 'asc' },
    omit: { id: true, contrato_id: true },
  },
  pagos_en_linea: {
    orderBy: { creado_en: 'asc' },
    select: {
      concepto: true,
      periodo: true,
      valor_centavos: true,
      estado: true,
      creado_en: true,
      motivo_por_aclarar: true,
    },
  },
  documentos_emitidos: {
    where: { tipo: TipoDocumentoEmitido.PAZ_Y_SALVO },
    select: {
      numero: true,
      fecha_corte: true,
      contenido: true,
      anulaciones: {
        select: {
          estado: true,
          motivo: true,
          mensaje: true,
          pedida_en: true,
          cerrada_en: true,
        },
        orderBy: { pedida_en: 'asc' },
      },
    },
    orderBy: { numero: 'asc' },
  },
  desacuerdos: {
    select: {
      versiones: {
        select: { autor: true, texto: true, foto_ruta: true, creado_en: true },
        orderBy: { creado_en: 'asc' },
      },
    },
    orderBy: { abierto_en: 'asc' },
  },
} satisfies Prisma.ContratoSelect;

type ContratoLeido = Prisma.ContratoGetPayload<{
  select: typeof SELECT_CONTRATO;
}>;

function miFactura({
  mes,
  pagada_en,
  foto_ruta,
  comprobante_ruta,
  anulada_en,
  mensaje_anulacion,
  numero_factura_escrito,
  ...factura
}: Prisma.FacturaServicioGetPayload<{
  select: typeof SELECT_FACTURA;
}>): MiFacturaServicioDto {
  return {
    ...factura,
    numero_factura: numero_factura_escrito ?? factura.numero_factura,
    mes: textoDelMes(mes),
    pagada_en: pagada_en && dia(pagada_en),
    tiene_foto: foto_ruta !== null,
    tiene_comprobante: comprobante_ruta !== null,
    anulada: anulada_en !== null,
    mensaje: mensaje_anulacion,
  };
}

const SIN_LO_DE_QUIEN_ARRIENDA = {
  costo_centavos: null,
  lo_arreglo_nombre: null,
  lo_arreglo_telefono: null,
};

/** Nulo se lee como CC (BK4 J5). */
const queDocumentoEs = (
  numero: string | null,
  tipo: TipoDocumentoIdentidad | null,
): TipoDocumentoIdentidad | null =>
  numero === null ? null : (tipo ?? TipoDocumentoIdentidad.CC);

const SELECT_ACEPTACIONES = {
  select: { version: true, medio: true, aceptada_en: true },
  orderBy: { aceptada_en: 'asc' },
} as const;

/**
 * Todo lo que RentCheck tiene de una persona, para leer (BK1 F5, B-46). Los filtros son los del portal de cada rol: no
 * trae nada de la otra parte que la persona no vea ya en la app, ni rutas, ni direcciones de archivos.
 */
@Injectable()
export class MisDatosService {
  constructor(private readonly prisma: PrismaService) {}

  async de({ rol, id }: Titular): Promise<MisDatosDto> {
    const esArrendador = rol === RolSolicitante.ARRENDADOR;
    const dueno = esArrendador ? { arrendador_id: id } : { inquilino_id: id };

    const cuenta = esArrendador
      ? await this.cuentaArrendador(id)
      : await this.cuentaInquilino(id);
    const contratos = await this.prisma.contrato.findMany({
      where: {
        ...dueno,
        ...(esArrendador
          ? {}
          : {
              vinculado_en: { not: null },
              estado: { not: EstadoContrato.CANCELADO },
            }),
      },
      orderBy: { creado_en: 'asc' },
      select: SELECT_CONTRATO,
    });
    const arreglos = await this.prisma.solicitudMantenimiento.findMany({
      where: dueno,
      orderBy: { creado_en: 'asc' },
      select: {
        descripcion: true,
        urgencia: true,
        estado: true,
        adjunto_ruta: true,
        creado_en: true,
        titulo: true,
        costo_centavos: esArrendador,
        lo_arreglo_nombre: esArrendador,
        lo_arreglo_telefono: esArrendador,
        respuesta_inquilino: true,
        seguimientos: {
          where: seguimientosQueVe(rol),
          select: { autor: true, tipo: true, texto: true, creado_en: true },
          orderBy: { creado_en: 'asc' },
        },
        cobros: {
          select: {
            propuesto_por: true,
            valor_centavos: true,
            motivo: true,
            estado: true,
            creado_en: true,
            perdonado_centavos: true,
            perdonado_en: true,
          },
          orderBy: { creado_en: 'asc' },
        },
        unidad: { select: { nombre: true } },
      },
    });
    const avisos = await this.prisma.alerta.findMany({
      // Los que le llegan por ayudar hablan de los arriendos de otra persona.
      where: { ...dueno, acceso_ayudante_id: null },
      orderBy: { creado_en: 'asc' },
      select: { mensaje: true, creado_en: true },
    });
    const cambios = await this.prisma.hecho.findMany({
      where: { actor_id: id },
      orderBy: { secuencia: 'asc' },
      select: { tipo: true, ocurrido_en: true },
    });

    const apagados = await this.prisma.preferenciaAviso.findMany({
      where: { ...dueno, activo: false },
      select: { grupo: true },
    });

    return {
      generado_en: new Date(),
      rol,
      ...cuenta,
      inmuebles: esArrendador ? await this.inmuebles(id) : [],
      contratos: contratos.map((contrato) =>
        this.contrato(contrato, esArrendador),
      ),
      arreglos: arreglos.map(
        ({ unidad, adjunto_ruta, creado_en, ...arreglo }) => ({
          ...SIN_LO_DE_QUIEN_ARRIENDA,
          ...arreglo,
          unidad: unidad.nombre,
          tiene_adjunto: adjunto_ruta !== null,
          pedido_en: creado_en,
        }),
      ),
      mi_arriendo: esArrendador ? [] : await this.miArriendo(id),
      invitaciones_tomadas: esArrendador
        ? await this.invitacionesTomadas(id)
        : [],
      anuncios: esArrendador ? await this.anuncios(id) : [],
      gastos: esArrendador ? await this.gastos(id) : [],
      quienes_te_ayudan: esArrendador ? await this.ayudantes(id) : [],
      a_quien_ayudas: esArrendador ? await this.aQuienAyuda(id) : [],
      historiales_compartidos: esArrendador ? [] : await this.historiales(id),
      guardados: esArrendador ? [] : await this.guardados(id),
      busquedas: esArrendador ? [] : await this.busquedas(id),
      conversaciones: await this.conversaciones({ rol, id }),
      reportes_que_hiciste: esArrendador ? [] : await this.reportes(id),
      bloqueos: (await bloqueosDe(this.prisma, { rol, id })).map(
        ({ nombre, desde }) => ({ nombre, desde }),
      ),
      avisos,
      celulares_con_avisos: await this.prisma.dispositivoPush.count({
        where: { ...dueno, activo: true },
      }),
      avisos_apagados: apagados.map(({ grupo }) => grupo),
      cambios_que_hiciste: cambios,
      usos_de_ia: await this.prisma.usoIa.count({ where: { usuario_id: id } }),
    };
  }

  private async cuentaArrendador(
    id: string,
  ): Promise<Pick<MisDatosDto, 'cuenta' | 'politica_aceptada'>> {
    const { foto_cedula_nit_url, creado_en, aceptaciones, ...cuenta } =
      await this.prisma.arrendador.findUniqueOrThrow({
        where: { id },
        select: {
          nombre: true,
          correo: true,
          correo_verificado_en: true,
          telefono: true,
          cedula: true,
          tipo_documento: true,
          acepta_pago_en_linea: true,
          llave_breb: true,
          matricula_arrendador: true,
          foto_cedula_nit_url: true,
          creado_en: true,
          aceptaciones: SELECT_ACEPTACIONES,
        },
      });
    return {
      cuenta: {
        ...cuenta,
        tipo_documento: queDocumentoEs(cuenta.cedula, cuenta.tipo_documento),
        tiene_foto_de_cedula: foto_cedula_nit_url !== null,
        creada_en: creado_en,
      },
      politica_aceptada: aceptaciones,
    };
  }

  private async cuentaInquilino(
    id: string,
  ): Promise<Pick<MisDatosDto, 'cuenta' | 'politica_aceptada'>> {
    const { foto_cedula_url, creado_en, aceptaciones, ...datos } =
      await this.prisma.inquilino.findUniqueOrThrow({
        where: { id },
        select: {
          nombre: true,
          correo: true,
          correo_verificado_en: true,
          telefono: true,
          cedula: true,
          tipo_documento: true,
          foto_cedula_url: true,
          creado_en: true,
          aceptaciones: SELECT_ACEPTACIONES,
        },
      });
    const cuenta: MiCuentaDto = {
      ...datos,
      tipo_documento: queDocumentoEs(datos.cedula, datos.tipo_documento),
      acepta_pago_en_linea: false,
      llave_breb: null,
      matricula_arrendador: null,
      tiene_foto_de_cedula: foto_cedula_url !== null,
      creada_en: creado_en,
    };
    return { cuenta, politica_aceptada: aceptaciones };
  }

  private async miArriendo(
    inquilinoId: string,
  ): Promise<MisDatosDto['mi_arriendo']> {
    const arriendos = await this.prisma.arriendoPropio.findMany({
      where: { inquilino_id: inquilinoId },
      orderBy: { creado_en: 'asc' },
      select: {
        lugar: true,
        nombre_arrendador: true,
        valor_centavos: true,
        dia_pago: true,
        desde: true,
        estado: true,
        creado_en: true,
        terminado_en: true,
        pagos: {
          orderBy: [{ mes: 'asc' }, { creado_en: 'asc' }],
          select: {
            mes: true,
            valor_centavos: true,
            fecha: true,
            medio: true,
            nota: true,
            foto_ruta: true,
            anulado_en: true,
          },
        },
        danos: {
          orderBy: { creado_en: 'asc' },
          select: {
            que_paso: true,
            avisado_el: true,
            avisado_como: true,
            arreglado_el: true,
            creado_en: true,
            _count: { select: { fotos: true } },
          },
        },
        fotos: {
          where: { dano_id: null },
          orderBy: { subida_en: 'asc' },
          select: { espacio: true, subida_en: true },
        },
        invitaciones: {
          orderBy: { creado_en: 'asc' },
          select: {
            estado: true,
            con_fotos: true,
            con_danos: true,
            creado_en: true,
            respondida_en: true,
            tomada_en: true,
          },
        },
      },
    });
    return arriendos.map(({ desde, pagos, danos, ...arriendo }) => ({
      ...arriendo,
      desde: textoDelMes(desde),
      pagos: pagos.map(({ mes, fecha, foto_ruta, ...pago }) => ({
        ...pago,
        mes: textoDelMes(mes),
        fecha: dia(fecha),
        con_foto: foto_ruta !== null,
      })),
      danos: danos.map(({ avisado_el, arreglado_el, _count, ...dano }) => ({
        ...dano,
        avisado_el: avisado_el && dia(avisado_el),
        arreglado_el: arreglado_el && dia(arreglado_el),
        fotos: _count.fotos,
      })),
    }));
  }

  private async invitacionesTomadas(
    arrendadorId: string,
  ): Promise<MisDatosDto['invitaciones_tomadas']> {
    const tomadas = await this.prisma.invitacionArriendo.findMany({
      where: { tomada_por: arrendadorId },
      orderBy: { tomada_en: 'asc' },
      select: {
        estado: true,
        tomada_en: true,
        resuelta_en: true,
        arriendo: { select: { lugar: true } },
      },
    });
    return tomadas.map(({ arriendo, tomada_en, ...invitacion }) => ({
      ...invitacion,
      tomada_en: tomada_en!,
      lugar: arriendo.lugar,
    }));
  }

  private async anuncios(
    arrendadorId: string,
  ): Promise<MisDatosDto['anuncios']> {
    const anuncios = await this.prisma.anuncio.findMany({
      where: { arrendador_id: arrendadorId },
      orderBy: { creado_en: 'asc' },
      select: {
        codigo: true,
        titulo: true,
        descripcion: true,
        estado: true,
        creado_en: true,
        confirmado_en: true,
        cerrado_en: true,
        motivo_cierre: true,
        explicacion: true,
        unidad: { select: { nombre: true } },
      },
    });
    return anuncios.map(({ unidad, creado_en, ...anuncio }) => ({
      ...anuncio,
      unidad: unidad.nombre,
      publicado_en: creado_en,
    }));
  }

  private async gastos(arrendadorId: string): Promise<MisDatosDto['gastos']> {
    const gastos = await this.prisma.gasto.findMany({
      where: { arrendador_id: arrendadorId },
      orderBy: [{ dia: 'asc' }, { creado_en: 'asc' }],
      select: {
        categoria: true,
        en_que: true,
        valor_centavos: true,
        dia: true,
        archivo_ruta: true,
        anulado_en: true,
        motivo_anulacion: true,
        inmueble: { select: { direccion: true } },
        unidad: { select: { nombre: true } },
      },
    });
    return gastos.map(
      ({ dia: cuando, archivo_ruta, inmueble, unidad, ...gasto }) => ({
        ...gasto,
        dia: dia(cuando),
        direccion: inmueble.direccion,
        unidad: unidad?.nombre ?? null,
        tiene_archivo: archivo_ruta !== null,
      }),
    );
  }

  private ayudantes(
    arrendadorId: string,
  ): Promise<MisDatosDto['quienes_te_ayudan']> {
    return this.prisma.accesoAyudante.findMany({
      where: { arrendador_id: arrendadorId },
      orderBy: { creado_en: 'asc' },
      select: {
        nombre: true,
        permisos: true,
        creado_en: true,
        aceptado_en: true,
        quitado_en: true,
      },
    });
  }

  private async aQuienAyuda(
    arrendadorId: string,
  ): Promise<MisDatosDto['a_quien_ayudas']> {
    const accesos = await this.prisma.accesoAyudante.findMany({
      where: { ayudante_id: arrendadorId },
      orderBy: { creado_en: 'asc' },
      select: {
        nombre: true,
        permisos: true,
        creado_en: true,
        aceptado_en: true,
        quitado_en: true,
        arrendador: { select: { nombre: true } },
      },
    });
    return accesos.map(({ arrendador, ...acceso }) => ({
      ...acceso,
      dueno: arrendador.nombre,
    }));
  }

  private async historiales(
    inquilinoId: string,
  ): Promise<MisDatosDto['historiales_compartidos']> {
    const compartidos = await this.prisma.historialCompartido.findMany({
      where: { inquilino_id: inquilinoId },
      orderBy: { desde: 'asc' },
      select: {
        desde: true,
        hasta: true,
        quitado_en: true,
        contratos: true,
        version_texto: true,
        conversacion: { select: { anuncio: { select: { codigo: true } } } },
      },
    });
    return compartidos.map(({ contratos, conversacion, ...compartido }) => ({
      ...compartido,
      arriendos: contratos.length,
      codigo: conversacion.anuncio.codigo,
    }));
  }

  private async guardados(
    inquilinoId: string,
  ): Promise<MisDatosDto['guardados']> {
    const guardados = await this.prisma.anuncioGuardado.findMany({
      where: { inquilino_id: inquilinoId },
      orderBy: { creado_en: 'asc' },
      select: { creado_en: true, anuncio: { select: { codigo: true } } },
    });
    return guardados.map(({ creado_en, anuncio }) => ({
      codigo: anuncio.codigo,
      guardado_en: creado_en,
    }));
  }

  private async busquedas(
    inquilinoId: string,
  ): Promise<MisDatosDto['busquedas']> {
    const busquedas = await this.prisma.busquedaGuardada.findMany({
      where: { inquilino_id: inquilinoId },
      orderBy: { creado_en: 'asc' },
      select: {
        tipo: true,
        ciudad: true,
        zonas: true,
        maximo_centavos: true,
        mascotas: true,
        amoblado: true,
        parqueadero: true,
        sin_codeudor: true,
        ascensor: true,
        con_historia: true,
        habitaciones_minimas: true,
        frecuencia: true,
        activa: true,
        creado_en: true,
        coincidencias: {
          orderBy: { creado_en: 'asc' },
          select: { creado_en: true, anuncio: { select: { codigo: true } } },
        },
      },
    });
    return busquedas.map(
      ({ frecuencia, activa, creado_en, coincidencias, ...filtros }) => ({
        filtros: {
          ...filtros,
          maximo_centavos: numero(filtros.maximo_centavos),
        },
        frecuencia,
        activa,
        creado_en,
        anuncios_avisados: coincidencias.map((c) => ({
          codigo: c.anuncio.codigo,
          avisado_en: c.creado_en,
        })),
      }),
    );
  }

  /** De la otra persona, solo cuántos mensajes escribió: lo que dicen es suyo. */
  private async conversaciones({
    rol,
    id,
  }: Titular): Promise<MisDatosDto['conversaciones']> {
    const esArrendador = rol === RolSolicitante.ARRENDADOR;
    const conversaciones = await this.prisma.conversacion.findMany({
      where: esArrendador
        ? { anuncio: { arrendador_id: id } }
        : { inquilino_id: id },
      orderBy: { creado_en: 'asc' },
      select: {
        estado: true,
        motivo_cierre: true,
        creado_en: true,
        cerrada_en: true,
        contrato: { select: { estado: true } },
        personas: !esArrendador,
        mascota: !esArrendador,
        codeudor: !esArrendador,
        mudanza_desde: !esArrendador,
        whatsapp_arrendador_en: esArrendador,
        whatsapp_inquilino_en: !esArrendador,
        anuncio: {
          select: {
            codigo: true,
            unidad: {
              select: { inmueble: { select: { direccion: true } } },
            },
          },
        },
        mensajes: {
          where: { autor: rol },
          orderBy: { secuencia: 'asc' },
          select: { texto: true, creado_en: true },
        },
        _count: {
          select: { mensajes: { where: { autor: laOtraParte(rol) } } },
        },
        visitas: {
          orderBy: { propuesta_en: 'asc' },
          select: {
            estado: true,
            propuesta_en: true,
            horarios: true,
            escogido: true,
            recibe: esArrendador,
          },
        },
      },
    });
    return conversaciones.map((c) => ({
      codigo: c.anuncio.codigo,
      estado: c.estado,
      motivo_cierre: c.motivo_cierre,
      creado_en: c.creado_en,
      cerrada_en: c.cerrada_en,
      termino_en_contrato:
        c.contrato !== null && c.contrato.estado !== EstadoContrato.CANCELADO,
      presentacion: esArrendador
        ? null
        : {
            personas: c.personas,
            mascota: c.mascota,
            codeudor: c.codeudor,
            mudanza_desde: c.mudanza_desde && dia(c.mudanza_desde),
          },
      compartiste_whatsapp_en: esArrendador
        ? c.whatsapp_arrendador_en
        : c.whatsapp_inquilino_en,
      // Con la cuenta abierta, ninguno de los suyos está borrado.
      mensajes: c.mensajes.map(({ texto, creado_en }) => ({
        texto: texto ?? '',
        creado_en,
      })),
      mensajes_de_la_otra_persona: c._count.mensajes,
      visitas: c.visitas.map(({ recibe = null, ...visita }) => ({
        ...visita,
        recibe,
        direccion:
          visita.estado === EstadoVisita.CONFIRMADA
            ? c.anuncio.unidad.inmueble.direccion
            : null,
      })),
    }));
  }

  /** Sin el resultado de la revisión ni la nota de quien revisa. */
  private async reportes(
    inquilinoId: string,
  ): Promise<MisDatosDto['reportes_que_hiciste']> {
    const reportes = await this.prisma.reporteAnuncio.findMany({
      where: { inquilino_id: inquilinoId },
      orderBy: { creado_en: 'asc' },
      select: {
        motivo: true,
        texto: true,
        creado_en: true,
        anuncio: { select: { codigo: true } },
      },
    });
    return reportes.map(({ anuncio, ...reporte }) => ({
      ...reporte,
      codigo: anuncio.codigo,
    }));
  }

  private async inmuebles(arrendadorId: string) {
    const inmuebles = await this.prisma.inmueble.findMany({
      where: { arrendador_id: arrendadorId },
      orderBy: { creado_en: 'asc' },
      select: {
        direccion: true,
        barrio: true,
        ciudad: true,
        estrato: true,
        matricula_inmobiliaria: true,
        avaluo_catastral_centavos: true,
        avaluo_anio: true,
        valor_comercial_centavos: true,
        unidades: {
          select: {
            nombre: true,
            tipo: true,
            canon_base_centavos: true,
            ...SELECT_DATOS_FICHA,
            servicios: {
              select: SELECT_SERVICIO,
              orderBy: [{ vigente_desde: 'asc' }, { creado_en: 'asc' }],
            },
            fotos_ficha: {
              where: { retirada_en: null },
              orderBy: { orden: 'asc' },
              select: { espacio: true },
            },
          },
          orderBy: { creado_en: 'asc' },
        },
        documentos: { select: { tipo: true }, orderBy: { creado_en: 'asc' } },
        facturas_servicio: { ...FACTURAS, where: { contrato_id: null } },
      },
    });
    return inmuebles.map(({ facturas_servicio, ...inmueble }) => ({
      ...inmueble,
      avaluo_catastral_centavos: numero(inmueble.avaluo_catastral_centavos),
      valor_comercial_centavos: numero(inmueble.valor_comercial_centavos),
      unidades: inmueble.unidades.map((unidad) => ({
        nombre: unidad.nombre,
        tipo: unidad.tipo,
        canon_base_centavos: unidad.canon_base_centavos,
        ficha: datosDeFicha(unidad),
        fotos_de_la_ficha: unidad.fotos_ficha.map(({ espacio }) => espacio),
        servicios: unidad.servicios.map((s) => ({
          servicio: s.servicio,
          modo: s.modo,
          numero_cuenta: s.numero_cuenta,
          desde: textoDelMes(s.vigente_desde),
        })),
      })),
      documentos: inmueble.documentos.map(({ tipo }) => tipo),
      facturas_compartidas: facturas_servicio.map(miFactura),
    }));
  }

  private contrato(c: ContratoLeido, esArrendador: boolean): MiContratoDto {
    return {
      unidad: c.unidad.nombre,
      direccion: c.unidad.inmueble.direccion,
      estado: c.estado,
      arrendador: c.arrendador.nombre,
      inquilino: {
        nombre: c.inquilino_nombre,
        cedula: c.inquilino_cedula,
        tipo_documento: queDocumentoEs(
          c.inquilino_cedula,
          c.inquilino_tipo_documento,
        ),
        telefono: c.inquilino_telefono,
      },
      canon_centavos: c.canon_centavos,
      deposito_centavos: c.deposito_centavos,
      saldo_anterior_centavos: c.saldo_anterior_centavos,
      dia_pago: c.dia_pago,
      forma_pago: c.forma_pago,
      fecha_inicio: dia(c.fecha_inicio),
      fecha_fin: dia(c.fecha_fin),
      vinculado_en: c.vinculado_en,
      datos_para_pagar: esArrendador ? c.datos_recaudo : null,
      fiador_o_poliza: esArrendador ? c.datos_fiador_o_poliza : null,
      motivo_de_terminacion: c.terminacionAnticipadaMotivo,
      motivo_de_no_renovar: c.aviso_no_renovacion?.motivo ?? null,
      documentos: c.documentos.map(
        ({ tipo, version }) => `${tipo} v${version}`,
      ),
      fotos_del_lugar: c.fotos_inventario.map(
        ({ zona, momento }) => `${zona} (${momento})`,
      ),
      entregas: c.actas_entrega,
      acuerdos_de_pago: c.acuerdos_pago,
      soportes: c.soportes.map((s) => ({
        ...s,
        fecha_documento: dia(s.fecha_documento),
      })),
      pagos: c.pagos.map((pago) => ({
        mes: dia(pago.periodo),
        concepto: pago.concepto,
        monto_centavos: pago.monto_centavos,
        fecha: dia(pago.fecha_reportada),
        estado: pago.estado,
        medio: pago.medio,
        es_de_prueba: pago.es_de_prueba,
        registrado_por: pago.registrado_por,
        entregado_por: pago.entregado_por,
        recibido_por: pago.recibido_por,
        mensaje: pago.mensaje_anulacion ?? pago.mensaje_rechazo,
        respuesta: pago.respuesta_inquilino,
        tiene_comprobante: pago.comprobante_ruta !== null,
        recibo: pago.documento_emitido
          ? etiquetaDocumento(
              TipoDocumentoEmitido.RECIBO,
              pago.documento_emitido.numero,
            )
          : null,
      })),
      paz_y_salvos: c.documentos_emitidos.map((d) => {
        const dice = (d.contenido as unknown as GruposPazYSalvoDto | null)
          ?.dice_arrendador;
        return {
          numero: etiquetaDocumento(TipoDocumentoEmitido.PAZ_Y_SALVO, d.numero),
          hasta: d.fecha_corte && dia(d.fecha_corte),
          estado_del_lugar: dice?.estado_del_lugar ?? null,
          llaves_devueltas: dice?.llaves_devueltas ?? null,
          juegos_de_llaves: dice?.juegos_de_llaves ?? null,
          anulaciones: d.anulaciones,
        };
      }),
      // La de la otra parte, solo cuando ya salió: antes no se sabe ni que existe.
      opiniones: c.opiniones
        .filter(
          (o) =>
            (o.autor === RolSolicitante.ARRENDADOR) === esArrendador ||
            seVe(o, new Date()),
        )
        .map((o) => ({
          autor: o.autor,
          respuestas: preguntasDe(o.autor).map((pregunta) => ({
            pregunta,
            respuesta: o[pregunta],
          })),
          enviada_en: o.enviada_en,
          publicada_en: o.publicada_en,
          retirada_en: o.retirada_en,
          respuesta_de_quien_arrienda: o.respuesta,
        })),
      pagos_en_linea: c.pagos_en_linea.map(
        ({ periodo, motivo_por_aclarar, ...intento }) => ({
          ...intento,
          mes: periodo && textoDelMes(periodo),
          por_aclarar: motivo_por_aclarar !== null,
        }),
      ),
      versiones_de_desacuerdos: c.desacuerdos.flatMap(({ versiones }) =>
        versiones.map(({ foto_ruta, creado_en, ...version }) => ({
          ...version,
          tiene_foto: foto_ruta !== null,
          creada_en: creado_en,
        })),
      ),
      facturas_de_servicios: c.facturas_servicio.map(miFactura),
      partes_de_recibos: c.partes_factura.map(({ reparto, ...parte }) => ({
        ...parte,
        servicio: reparto.factura.servicio,
        mes: textoDelMes(reparto.factura.mes),
        version: reparto.version,
      })),
      reclamos_de_recibos: c.reclamos_parte.map(
        ({ foto_ruta, explicacion, ...reclamo }) => ({
          ...reclamo,
          tiene_foto: foto_ruta !== null,
          respuesta: explicacion,
        }),
      ),
    };
  }
}
