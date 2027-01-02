import type { PermisoAyudante } from '@prisma/client';
import type { INestApplication } from '@nestjs/common';
import type { App } from 'supertest/types';
import { ENCABEZADO_AYUDA } from '../src/ayudante/permite-ayudante';
import { Escenario } from './helpers/escenario';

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
