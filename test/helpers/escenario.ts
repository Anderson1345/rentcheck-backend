import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { archivoDePrueba } from './archivos.helper';
import {
  autenticarInquilino,
  crearContrato,
  crearInmueble,
  registrarArrendador,
  RespuestaCrearContrato,
} from './crear-datos.helper';
import { enDias, primerDiaDelMes } from './fechas.helper';

export interface Vinculado {
  contrato: RespuestaCrearContrato;
  /** Id del contrato. */
  id: string;
  /** Token del inquilino. */
  inquilino: string;
}

let consecutivo = 0;

/** Un arrendador con sesión y lo necesario para crearle contratos y hablarle a la API como él o como su inquilino. */
export class Escenario {
  private constructor(
    readonly app: INestApplication<App>,
    readonly token: string,
    readonly arrendadorId: string,
  ) {}

  static async crear(
    app: INestApplication<App>,
    nombre = 'Rosalba Quintanilla',
  ): Promise<Escenario> {
    consecutivo += 1;
    const sesion = await registrarArrendador(
      app,
      nombre,
      `arrendador-${consecutivo}@correo.com`,
    );
    return new Escenario(app, sesion.access_token, sesion.arrendador.id);
  }

  get(ruta: string, token = this.token) {
    return request(this.app.getHttpServer())
      .get(ruta)
      .set('Authorization', `Bearer ${token}`);
  }

  post(ruta: string, cuerpo: object = {}, token = this.token) {
    return request(this.app.getHttpServer())
      .post(ruta)
      .set('Authorization', `Bearer ${token}`)
      .send(cuerpo);
  }

  patch(ruta: string, cuerpo: object = {}, token = this.token) {
    return request(this.app.getHttpServer())
      .patch(ruta)
      .set('Authorization', `Bearer ${token}`)
      .send(cuerpo);
  }

  eliminar(ruta: string, token = this.token) {
    return request(this.app.getHttpServer())
      .delete(ruta)
      .set('Authorization', `Bearer ${token}`);
  }

  /** Petición multipart sin campos todavía (agrégalos con `.field` y `.attach`). */
  subir(ruta: string, token = this.token) {
    return request(this.app.getHttpServer())
      .post(ruta)
      .set('Authorization', `Bearer ${token}`);
  }

  async contrato(
    datos: Record<string, unknown> = {},
  ): Promise<RespuestaCrearContrato> {
    consecutivo += 1;
    const inmueble = await crearInmueble(
      this.app,
      this.token,
      `ESC-${consecutivo}`,
    );
    return crearContrato(this.app, this.token, inmueble.unidades[0].id, '', {
      inquilino_id: undefined,
      inquilino_nuevo: {
        nombre: 'Fermin Zubizarreta',
        cedula: String(60_000_000 + consecutivo),
        telefono: '3114567890',
      },
      ...datos,
    });
  }

  /** Cuerpo de un arriendo de hace casi tres años, sin cédula, con cuentas desde este mes y en un lugar nuevo. */
  cuerpoExistente(datos: Record<string, unknown> = {}) {
    consecutivo += 1;
    return {
      lugar_nuevo: {
        nombre: `Apto ${consecutivo}`,
        direccion: `Calle ${consecutivo} # 1-23`,
        ciudad: 'Tunja',
        tipo: 'APARTAMENTO',
      },
      inquilino_nuevo: {
        nombre: 'Saturnino Echavarria',
        telefono: '3205551234',
      },
      canon_centavos: 1_000_000,
      dia_pago: 5,
      fecha_inicio: enDias(-1000),
      acuerdo: 'DE_PALABRA',
      cuentas_desde: primerDiaDelMes(),
      ...datos,
    };
  }

  existente(datos: Record<string, unknown> = {}) {
    return this.post('/contratos/existente', this.cuerpoExistente(datos));
  }

  /** Un arriendo existente con el inquilino ya vinculado a su cuenta. */
  async existenteVinculado(
    datos: Record<string, unknown> = {},
  ): Promise<Vinculado> {
    const contrato = (await this.existente(datos).expect(201))
      .body as RespuestaCrearContrato;
    const inquilino = await autenticarInquilino(
      this.app,
      contrato.codigo_acceso?.codigo ?? '',
      `inquilino-${consecutivo}@correo.com`,
    );
    return { contrato, inquilino, id: contrato.id };
  }

  /** Un contrato con el inquilino ya vinculado a su cuenta. */
  async vinculado(datos: Record<string, unknown> = {}): Promise<Vinculado> {
    const contrato = await this.contrato(datos);
    const inquilino = await autenticarInquilino(
      this.app,
      contrato.codigo_acceso?.codigo ?? '',
      `inquilino-${consecutivo}@correo.com`,
    );
    return { contrato, inquilino, id: contrato.id };
  }

  /** Reporte del inquilino. `medio` y `foto` opcionales; por defecto, como la app de hoy: con foto y sin medio. */
  reportar(
    { id, inquilino }: Pick<Vinculado, 'id' | 'inquilino'>,
    {
      foto = true,
      ...campos
    }: { foto?: boolean } & Record<string, string | boolean> = {},
  ) {
    const peticion = this.subir('/pagos', inquilino)
      .field('contratoId', id)
      .field('monto_centavos', String(campos.monto_centavos ?? '1000000'))
      .field('fecha_reportada', enDias(0));
    for (const [campo, valor] of Object.entries(campos)) {
      if (campo !== 'monto_centavos') void peticion.field(campo, String(valor));
    }
    return foto
      ? peticion.attach('comprobante', archivoDePrueba('png', 'pago'), {
          filename: 'comprobante.png',
          contentType: 'image/png',
        })
      : peticion;
  }
}

export const idDe = (respuesta: { body: unknown }) =>
  (respuesta.body as { id: string }).id;
