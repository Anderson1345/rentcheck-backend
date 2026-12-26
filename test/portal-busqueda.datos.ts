import type { Prisma, PrismaClient } from '@prisma/client';
import { randomUUID } from 'crypto';
import { sumarDiasUTC } from '../src/common/fechas-contrato.util';
import { hoyEnBogota } from '../src/common/hoy-bogota.util';

/** Al azar pero siempre igual con la misma semilla (mulberry32). */
export function azarDe(semilla: number) {
  let estado = semilla;
  const numero = () => {
    estado = (estado + 0x6d2b79f5) | 0;
    let t = Math.imul(estado ^ (estado >>> 15), 1 | estado);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
  const entero = (desde: number, hasta: number) =>
    desde + Math.floor(numero() * (hasta - desde + 1));
  return {
    pasa: (probabilidad: number) => numero() < probabilidad,
    entero,
    uno: <T>(opciones: readonly T[]): T =>
      opciones[entero(0, opciones.length - 1)],
  };
}
type Azar = ReturnType<typeof azarDe>;

const DIA = 24 * 60 * 60 * 1000;
export const LUGARES = [
  ['Bogotá', 'Suba', 'Niza'],
  ['bogota', 'suba', 'NIZA'],
  ['Bogotá D.C.', 'Súba ', 'Colina  Campestre'],
  ['Bogotá, D. C.', 'Chapinero', 'Chapinero Alto'],
  ['Bogotá', 'Engativá', 'Las Ferias'],
  ['Bogotá', 'Usaquén', 'Cedritos'],
  ['Tunja', null, 'Las Nieves'],
  ['TUNJA', null, null],
  ['Medellín', null, '100%_real'],
  ['Medellín', null, 'El Poblado'],
  // Lo que alguien escribió donde no iba: no se muestra ni se puede buscar.
  ['Bogotá', 'Suba', 'Calle 5 # 3-21'],
  ['Escribe al 3001234567', null, 'Centro'],
] as const;

/** Un contrato cualquiera, en cualquier estado, con sus fechas cerca de hoy y de las fotos. */
function contrato(
  azar: Azar,
  hoy: Date,
  estado: Prisma.ContratoCreateManyInput['estado'],
) {
  const inicio = azar.entero(-500, 20);
  const fin = inicio + azar.entero(0, 400);
  // De noche en Bogotá ya es mañana en UTC.
  const confirmada = new Date(
    sumarDiasUTC(hoy, azar.entero(inicio, fin)).getTime() +
      azar.uno([0, 4, 5, 23]) * 60 * 60 * 1000,
  );
  const conSalida = estado === 'TERMINADO_ANTICIPADAMENTE' || azar.pasa(0.3);
  return {
    estado,
    fecha_inicio: sumarDiasUTC(hoy, inicio),
    fecha_fin: sumarDiasUTC(hoy, fin),
    terminacionAnticipadaConfirmadaEn:
      conSalida && azar.pasa(0.85) ? confirmada : null,
    terminacion_fecha_efectiva:
      conSalida && azar.pasa(0.6)
        ? sumarDiasUTC(hoy, azar.entero(inicio, fin + 5))
        : null,
  };
}

/**
 * Anuncios escritos directo en la base, cada uno en su inmueble. `rareza` es qué tan seguido algo está sin responder, en el
 * límite o en un estado que no deja ver el anuncio; con 0 se ven todos.
 */
export async function sembrarAnuncios(
  prisma: PrismaClient,
  {
    cantidad,
    arrendadorId,
    ahora,
    rareza,
    semilla = 7,
    lugar = (azar) => azar.uno(LUGARES),
  }: {
    cantidad: number;
    arrendadorId: string;
    ahora: Date;
    rareza: number;
    semilla?: number;
    lugar?: (azar: Azar) => readonly [string, string | null, string | null];
  },
): Promise<string[]> {
  const azar = azarDe(semilla);
  const hoy = hoyEnBogota(ahora);
  const inquilino = await prisma.inquilino.create({
    data: { nombre: 'Hermenegildo Tibaduiza' },
  });
  const datos = {
    inmuebles: [] as Prisma.InmuebleCreateManyInput[],
    unidades: [] as Prisma.UnidadCreateManyInput[],
    fotos: [] as Prisma.FotoUnidadCreateManyInput[],
    contratos: [] as Prisma.ContratoCreateManyInput[],
    avisos: [] as Prisma.AvisoNoRenovacionCreateManyInput[],
    arreglos: [] as Prisma.SolicitudMantenimientoCreateManyInput[],
    anuncios: [] as Prisma.AnuncioCreateManyInput[],
  };
  const o = <T>(valor: T): T | null => (azar.pasa(rareza / 8) ? null : valor);
  const plata = () =>
    azar.pasa(rareza / 10) ? 2_147_483_647 : azar.entero(0, 40) * 1_000_000;
  for (let i = 0; i < cantidad; i += 1) {
    const inmueble_id = randomUUID();
    const unidad_id = randomUUID();
    const [ciudad, localidad, barrio] = lugar(azar);
    datos.inmuebles.push({
      id: inmueble_id,
      arrendador_id: arrendadorId,
      direccion: 'Transversal 77 # 131-29',
      ciudad,
      localidad,
      barrio,
    });
    datos.unidades.push({
      id: unidad_id,
      inmueble_id,
      nombre: `Apto ${i}`,
      tipo: azar.uno([
        'APARTAMENTO',
        'APARTAMENTO',
        'CASA',
        'LOCAL',
        'PARQUEADERO',
        'HABITACION',
      ]),
      uso_permitido: azar.pasa(0.15) ? 'COMERCIAL' : 'RESIDENCIAL',
      canon_base_centavos: azar.pasa(rareza / 10)
        ? 0
        : azar.pasa(rareza / 10)
          ? 2_147_483_647
          : azar.entero(5, 60) * 5_000_000,
      metros_cuadrados: o(azar.uno([18, 32.5, 54, 54, 54.25, 90, 120.333])),
      numero_habitaciones: o(azar.entero(0, 4)),
      numero_banos: o(azar.entero(0, 3)),
      ocupantes_maximos: o(azar.entero(1, 6)),
      acepta_mascotas: o(azar.pasa(0.5)),
      piso: o(azar.entero(0, 12)),
      amoblado: o(azar.pasa(0.3)),
      ascensor: azar.uno([null, true, false]),
      parqueadero: o(azar.uno(['NO_TIENE', 'INCLUIDO', 'APARTE'] as const)),
      administracion: o(azar.uno(['NO_HAY', 'INCLUIDA', 'APARTE'] as const)),
      administracion_centavos: o(plata()),
      servicios_incluidos: o(azar.pasa(0.4)),
      servicios_estimado_centavos: o(plata()),
      respaldo_pedido: o(azar.uno(['CODEUDOR', 'POLIZA', 'NINGUNO'] as const)),
      disponible_desde: o(sumarDiasUTC(hoy, azar.entero(-60, 60))),
    });

    const estados: Prisma.ContratoCreateManyInput['estado'][] = [];
    for (let n = azar.entero(0, 2); n > 0; n -= 1) {
      estados.push(
        azar.uno([
          'VENCIDO',
          'TERMINADO_ANTICIPADAMENTE',
          'CANCELADO',
          ...(rareza > 0 ? (['PROXIMO_A_VENCER'] as const) : []),
        ] as const),
      );
    }
    // La base no deja tener dos activos en la misma unidad.
    if (azar.pasa(rareza / 2)) estados.push('ACTIVO');
    if (azar.pasa(rareza / 8)) estados.push('PROGRAMADO');
    // Los días en que empieza o termina algo: ahí es donde se equivoca una comparación de fechas.
    const limites: Date[] = [];
    for (const estado of estados) {
      const id = randomUUID();
      const suyo = contrato(azar, hoy, estado);
      limites.push(
        ...[
          suyo.fecha_inicio,
          suyo.fecha_fin,
          suyo.terminacion_fecha_efectiva,
          suyo.terminacionAnticipadaConfirmadaEn,
        ].flatMap((fecha) => (fecha ? [fecha] : [])),
      );
      datos.contratos.push({
        id,
        arrendador_id: arrendadorId,
        unidad_id,
        inquilino_id: inquilino.id,
        inquilino_nombre: 'Hermenegildo Tibaduiza',
        inquilino_telefono: '3167778899',
        tipo_plantilla: 'VIVIENDA_URBANA_LEY_820',
        canon_centavos: 100_000_000,
        dia_pago: 5,
        forma_pago: 'Transferencia',
        datos_recaudo: 'Cuenta',
        ...suyo,
      });
      if (azar.pasa(0.4)) {
        datos.avisos.push({
          contrato_id: id,
          dado_por: 'INQUILINO',
          cancelado_en: azar.pasa(0.4) ? ahora : null,
        });
      }
    }
    const fotos = azar.pasa(rareza / 8) ? 0 : azar.entero(1, 3);
    for (let orden = 0; orden < fotos; orden += 1) {
      datos.fotos.push({
        unidad_id,
        espacio: 'Sala',
        ruta: `${azar.pasa(rareza / 8) ? 'contratos' : 'inmuebles'}/${inmueble_id}/unidades/${unidad_id}/ficha/foto-${orden}.jpg`,
        miniatura_ruta: azar.pasa(0.5)
          ? `inmuebles/${inmueble_id}/unidades/${unidad_id}/ficha/mini-${orden}.jpg`
          : null,
        orden,
        visible: !azar.pasa(rareza / 4),
        tomada_en: new Date(
          (limites.length > 0 && azar.pasa(rareza * 0.7)
            ? sumarDiasUTC(azar.uno(limites), azar.entero(-1, 1))
            : sumarDiasUTC(hoy, -azar.entero(0, 500))
          ).getTime() +
            // Antes de las 5 de la mañana en UTC, en Bogotá todavía es el día anterior.
            azar.uno([0, 4.99, 5, 23.5]) * 60 * 60 * 1000,
        ),
        creado_en: ahora,
        retirada_en: azar.pasa(rareza / 6) ? ahora : null,
        sin_ubicacion_en: azar.pasa(rareza / 6) ? null : ahora,
        mostrar_habitada_en: azar.pasa(1 - rareza * 0.8) ? ahora : null,
      });
    }

    if (azar.pasa(0.3)) {
      datos.arreglos.push({
        arrendador_id: arrendadorId,
        unidad_id,
        inquilino_id: inquilino.id,
        descripcion: 'Gotea la llave de Hermenegildo',
        urgencia: 'MEDIO',
        estado: azar.uno(['PENDIENTE', 'EN_PROCESO', 'RESUELTO'] as const),
      });
    }

    const estado = azar.pasa(rareza / 8)
      ? azar.uno(['PAUSADO', 'CERRADO'] as const)
      : 'PUBLICADO';
    const creado_en = new Date(ahora.getTime() - azar.entero(1, 5_000) * 1000);
    datos.anuncios.push({
      unidad_id,
      arrendador_id: arrendadorId,
      codigo: `P${i.toString(36).toUpperCase().padStart(5, '0')}${semilla}`,
      estado,
      ...(estado === 'CERRADO'
        ? { cerrado_en: ahora, motivo_cierre: 'SE_ARRENDO' as const }
        : {}),
      oculto_en: azar.pasa(rareza / 10) ? ahora : null,
      confirmado_en: azar.pasa(rareza / 2)
        ? new Date(ahora.getTime() - 15 * DIA + azar.entero(-1, 1))
        : creado_en,
      novedad_en: creado_en,
      creado_en,
    });
  }
  await prisma.inmueble.createMany({ data: datos.inmuebles });
  await prisma.unidad.createMany({ data: datos.unidades });
  await prisma.fotoUnidad.createMany({ data: datos.fotos });
  await prisma.contrato.createMany({ data: datos.contratos });
  await prisma.avisoNoRenovacion.createMany({ data: datos.avisos });
  await prisma.solicitudMantenimiento.createMany({ data: datos.arreglos });
  await prisma.anuncio.createMany({ data: datos.anuncios });
  return datos.anuncios.map(({ codigo }) => codigo);
}

/** Borra lo de `sembrarAnuncios` cuando son miles: `limpiarBd` va en una sola transacción y no alcanza. */
export async function borrarSembrados(prisma: PrismaClient): Promise<void> {
  for (const tabla of [
    'Anuncio',
    'AvisoNoRenovacion',
    'SolicitudMantenimiento',
    'FotoUnidad',
    'Contrato',
    'Unidad',
    'Inmueble',
    'Inquilino',
    'Arrendador',
  ]) {
    await prisma.$executeRawUnsafe(`DELETE FROM "${tabla}"`);
    // Sin esto, borrar la tabla siguiente recorre las filas ya borradas de esta por cada una de las suyas.
    await prisma.$executeRawUnsafe(`VACUUM "${tabla}"`);
  }
}
