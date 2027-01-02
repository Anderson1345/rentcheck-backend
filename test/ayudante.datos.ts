import type { PermisoAyudante } from '@prisma/client';
import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types';
import { ENCABEZADO_AYUDA } from '../src/ayudante/permite-ayudante';
import type { Test } from 'supertest';
import type { AppDePrueba } from './helpers/app-de-prueba';
import { archivoDePrueba } from './helpers/archivos.helper';
import { crearInmueble } from './helpers/crear-datos.helper';
import { Escenario, idDe } from './helpers/escenario';
import { enDias } from './helpers/fechas.helper';

export const TODOS: PermisoAyudante[] = ['PAGOS', 'ARREGLOS', 'CONTRATOS'];

export const codigoDe = (respuesta: { body: unknown }) =>
  (respuesta.body as { codigo: string }).codigo;

/** El dueño invita y otra cuenta acepta, por la API. */
export async function invitarYAceptar(
  dueno: Escenario,
  quien: Escenario,
  permisos: PermisoAyudante[],
  nombre = 'Paola',
): Promise<string> {
  const { codigo } = (
    await dueno.post('/ayudantes', { nombre, permisos }).expect(201)
  ).body as { codigo: string };
  return (
    (
      await quien
        .post('/ayudantes/invitaciones/aceptar', { codigo })
        .expect(200)
    ).body as { acceso_id: string }
  ).acceso_id;
}

/** Alguien que ayuda: las mismas peticiones del escenario, con su token y el encabezado. */
export class Ayudante {
  private constructor(
    readonly cuenta: Escenario,
    readonly acceso: string,
  ) {}

  static async crear(
    app: INestApplication<App>,
    dueno: Escenario,
    permisos: PermisoAyudante[] = TODOS,
    nombre = 'Paola',
  ): Promise<Ayudante> {
    const cuenta = await Escenario.crear(app, 'Paola Andrea Ríos');
    return new Ayudante(
      cuenta,
      await invitarYAceptar(dueno, cuenta, permisos, nombre),
    );
  }

  get(ruta: string) {
    return this.cuenta.get(ruta).set(ENCABEZADO_AYUDA, this.acceso);
  }
  post(ruta: string, cuerpo: object = {}) {
    return this.cuenta.post(ruta, cuerpo).set(ENCABEZADO_AYUDA, this.acceso);
  }
  patch(ruta: string, cuerpo: object = {}) {
    return this.cuenta.patch(ruta, cuerpo).set(ENCABEZADO_AYUDA, this.acceso);
  }
  subir(ruta: string) {
    return this.cuenta.subir(ruta).set(ENCABEZADO_AYUDA, this.acceso);
  }
}

/** Lo que nunca le puede salir a quien ayuda, con valores que no se repiten en ninguna otra parte. */
export const SECRETOS = {
  cedula_del_dueno: '900123456',
  cedula_de_quien_vive: '71234098',
  cedula_nueva: '71234099',
  cedula_corregida: '71234100',
  correo: 'correo-secreto@correo.com',
  matricula: '50C-998877',
  matricula_arrendador: 'MA-556677',
  avaluo: '43219876',
  comercial: '87654321',
  tope: '432198',
  recaudo: 'Cuenta 4455667788',
  llave: 'llave-secreta-42',
  fiador: 'Fiador con cédula 51888777',
  foto_cedula: 'foto-de-la-cedula',
  gasto: 'Póliza secreta',
};
export const TELEFONO = '3114567890';

/** Un mes atrás de hoy, al día 1. */
const mes = (atras: number) => {
  const hoy = new Date(`${enDias(0)}T00:00:00Z`);
  return new Date(
    Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth() - atras, 1),
  ).toISOString();
};

type Pedir = (quien: Ayudante | Escenario) => Test;

/**
 * Un dueño con de todo y, por cada ruta que acepta ayuda, una petición que de verdad funciona. Las que escriben van en un
 * orden en que una no le daña la otra.
 */
export async function montar({ app, prisma }: AppDePrueba) {
  const dueno = await Escenario.crear(app);
  const anio = new Date(enDias(0)).getUTCFullYear() - 1;
  for (const a of [anio, anio - 1]) {
    await prisma.configuracionIpc.upsert({
      where: { anio: a },
      create: { anio: a, porcentaje: 5 },
      update: {},
    });
  }
  await prisma.arrendador.update({
    where: { id: dueno.arrendadorId },
    data: {
      correo: SECRETOS.correo,
      llave_breb: SECRETOS.llave,
      matricula_arrendador: SECRETOS.matricula_arrendador,
      tipo_documento: 'CC',
      foto_cedula_nit_url: `arrendadores/${SECRETOS.foto_cedula}.png`,
    },
  });
  const persona = {
    nombre: 'Fermin Zubizarreta',
    cedula: SECRETOS.cedula_de_quien_vive,
    telefono: TELEFONO,
  };
  const privado = {
    inquilino_nuevo: persona,
    datos_recaudo: SECRETOS.recaudo,
    datos_fiador_o_poliza: SECRETOS.fiador,
  };
  const viejo = await dueno.vinculado({
    ...privado,
    fecha_inicio: enDias(-400),
    fecha_fin: enDias(60),
  });
  const nuevo = await dueno.contrato(privado);
  const libre = await crearInmueble(app, dueno.token, 'LIBRE');
  await prisma.inmueble.updateMany({
    data: {
      matricula_inmobiliaria: SECRETOS.matricula,
      avaluo_catastral_centavos: BigInt(SECRETOS.avaluo),
      avaluo_anio: anio + 1,
      valor_comercial_centavos: BigInt(SECRETOS.comercial),
    },
  });
  await prisma.contrato.updateMany({
    data: { inquilino_tipo_documento: 'CC' },
  });

  const pago = async (atras: number) =>
    idDe(
      await dueno
        .reportar(viejo, { periodo: mes(atras), medio: 'TRANSFERENCIA' })
        .expect(201),
    );
  const [aprobado, anulado, porAprobar, porRechazar] = [
    await pago(11),
    await pago(10),
    await pago(9),
    await pago(8),
  ];
  for (const id of [aprobado, anulado]) {
    await dueno.patch(`/pagos/${id}/aprobar`).expect(200);
  }
  await dueno
    .post(`/pagos/${anulado}/anular`, { motivo: 'VALOR_EQUIVOCADO' })
    .expect(200);
  const unidad = viejo.contrato.unidad.id;
  const pedirArreglo = async () =>
    idDe(
      await dueno
        .subir('/solicitudes-mantenimiento', viejo.inquilino)
        .field('unidadId', unidad)
        .field('descripcion', 'Gotea la llave')
        .field('urgencia', 'ALTO')
        .expect(201),
    );
  const arreglo = await pedirArreglo();
  const { inmueble_id } = await prisma.unidad.findUniqueOrThrow({
    where: { id: unidad },
  });
  await prisma.gasto.create({
    data: {
      arrendador_id: dueno.arrendadorId,
      inmueble_id,
      categoria: 'SEGURO',
      en_que: SECRETOS.gasto,
      valor_centavos: 7_654_321,
      dia: new Date(enDias(-1)),
    },
  });

  const rutas: Record<string, Pedir> = {
    'GET /inmuebles': (q) => q.get('/inmuebles'),
    'GET /inmuebles/:id': (q) => q.get(`/inmuebles/${inmueble_id}`),
    'GET /inmuebles/:inmuebleId/unidades/:unidadId/ficha': (q) =>
      q.get(`/inmuebles/${inmueble_id}/unidades/${unidad}/ficha`),
    'GET /contratos': (q) => q.get('/contratos'),
    'GET /contratos/:id': (q) => q.get(`/contratos/${viejo.id}`),
    'GET /ayudantes/inicio': (q) => q.get('/ayudantes/inicio'),

    'GET /pagos': (q) => q.get('/pagos'),
    'GET /pagos/:id': (q) => q.get(`/pagos/${aprobado}`),
    'GET /contratos/:id/estado-cuenta': (q) =>
      q.get(`/contratos/${viejo.id}/estado-cuenta`),
    'GET /pagos/:id/recibo': (q) => q.get(`/pagos/${aprobado}/recibo`),
    'GET /pagos/:id/recibo/anulado/pdf': (q) =>
      q.get(`/pagos/${anulado}/recibo/anulado/pdf`),
    'GET /contratos/:id/recibos': (q) =>
      q.get(`/contratos/${viejo.id}/recibos`),
    'GET /contratos/:id/avisos-cobro': (q) =>
      q.get(`/contratos/${viejo.id}/avisos-cobro`),
    'POST /contratos/:id/avisos-cobro': (q) =>
      q.post(`/contratos/${viejo.id}/avisos-cobro`, { medio: 'WHATSAPP' }),
    'PATCH /pagos/:id/aprobar': (q) => q.patch(`/pagos/${porAprobar}/aprobar`),
    'PATCH /pagos/:id/rechazar': (q) =>
      q.patch(`/pagos/${porRechazar}/rechazar`, {
        motivo: 'PAGO_NO_VISIBLE',
      }),
    'POST /contratos/:id/pagos': (q) =>
      q.post(`/contratos/${viejo.id}/pagos`, {
        monto_centavos: 1_000_000,
        fecha: enDias(0),
        periodo: mes(7),
        medio: 'EFECTIVO',
      }),

    'GET /solicitudes-mantenimiento': (q) =>
      q.get('/solicitudes-mantenimiento'),
    'GET /solicitudes-mantenimiento/:id': (q) =>
      q.get(`/solicitudes-mantenimiento/${arreglo}`),
    'POST /contratos/:id/arreglos': (q) =>
      q.post(`/contratos/${viejo.id}/arreglos`, {
        descripcion: 'Se cambió la chapa',
      }),
    'PATCH /solicitudes-mantenimiento/:id': (q) =>
      q.patch(`/solicitudes-mantenimiento/${arreglo}`, {
        costo_centavos: 5_000,
        visita_en: enDias(2),
        lo_arreglo_nombre: 'Don Julio',
      }),
    'POST /solicitudes-mantenimiento/:id/seguimientos': (q) =>
      q
        .subir(`/solicitudes-mantenimiento/${arreglo}/seguimientos`)
        .field('tipo', 'FOTO')
        .attach('archivo', archivoDePrueba('png', 'seguimiento'), {
          filename: 'foto.png',
          contentType: 'image/png',
        }),
    'PATCH /solicitudes-mantenimiento/:id/estado': (q) =>
      q.patch(`/solicitudes-mantenimiento/${arreglo}/estado`, {
        estado: 'EN_PROCESO',
      }),

    'GET /contratos/vista-previa-primer-cobro': (q) =>
      q.get(
        `/contratos/vista-previa-primer-cobro?fecha_inicio=${enDias(1)}&fecha_fin=${enDias(366)}&dia_pago=5&canon_centavos=1000000`,
      ),
    'GET /contratos/por-decidir': (q) => q.get('/contratos/por-decidir'),
    'GET /contratos/:id/incremento/vista-previa': (q) =>
      q.get(`/contratos/${viejo.id}/incremento/vista-previa`),
    'GET /contratos/:id/prorroga/vista-previa': (q) =>
      q.get(`/contratos/${viejo.id}/prorroga/vista-previa`),
    'PATCH /contratos/:id': (q) =>
      q.patch(`/contratos/${nuevo.id}`, {
        canon_centavos: 1_100_000,
        confirmar_supera_tope: true,
      }),
    'PATCH /contratos/:id/inquilino': (q) =>
      q.patch(`/contratos/${nuevo.id}/inquilino`, {
        cedula: SECRETOS.cedula_corregida,
      }),
    'POST /contratos': (q) =>
      q.post('/contratos', {
        unidad_id: libre.unidades[0].id,
        inquilino_nuevo: { ...persona, cedula: SECRETOS.cedula_nueva },
        tipo_plantilla: 'VIVIENDA_URBANA_LEY_820',
        canon_centavos: 1_000_000,
        dia_pago: 5,
        forma_pago: 'Transferencia',
        fecha_inicio: enDias(0),
        fecha_fin: enDias(365),
        confirmar_supera_tope: true,
      }),
    'POST /contratos/:id/aplicar-incremento': (q) =>
      q.post(`/contratos/${viejo.id}/aplicar-incremento`, {
        confirmar_supera_tope: true,
      }),
    'POST /contratos/:id/aviso-no-renovacion': (q) =>
      q.post(`/contratos/${viejo.id}/aviso-no-renovacion`),
    'POST /contratos/:id/cancelar-aviso-no-renovacion': (q) =>
      q.post(`/contratos/${viejo.id}/cancelar-aviso-no-renovacion`),
    'POST /contratos/:id/prorrogar': (q) =>
      q.post(`/contratos/${viejo.id}/prorrogar`),
  };
  return { dueno, viejo, nuevo, libre, unidad, arreglo, inmueble_id, rutas };
}
