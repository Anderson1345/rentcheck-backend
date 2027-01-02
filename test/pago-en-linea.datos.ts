import { createHash } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import type { App } from 'supertest/types';
import type { Escenario, Vinculado } from './helpers/escenario';

/** Evidentemente inventadas: solo importa cómo empiezan. */
export const LLAVES = {
  WOMPI_LLAVE_PUBLICA: 'pub_test_inventada',
  WOMPI_LLAVE_PRIVADA: 'prv_test_inventada',
  WOMPI_SECRETO_EVENTOS: 'test_events_inventado',
  WOMPI_SECRETO_INTEGRIDAD: 'test_integrity_inventado',
};

/** Se llama antes de levantar la aplicación: la configuración se lee al arrancar. */
export function configurar(
  modo?: 'desactivado' | 'de_mentira' | 'wompi_pruebas',
): void {
  delete process.env.PAGOS_EN_LINEA;
  for (const variable of Object.keys(LLAVES)) delete process.env[variable];
  if (modo) process.env.PAGOS_EN_LINEA = modo;
  if (modo === 'wompi_pruebas') Object.assign(process.env, LLAVES);
}

export interface PagoEnLinea {
  id: string;
  estado: string;
  cancelado: boolean;
  se_puede_cancelar: boolean;
  concepto: string;
  periodo: string | null;
  valor_centavos: number;
  direccion_para_pagar: string | null;
  pago_id: string | null;
  vence_en: string;
  por_aclarar: { motivo: string; mensaje: string } | null;
  devuelto_en: string | null;
  de_prueba: true;
}

export const codigoDe = (r: { body: unknown }) =>
  (r.body as { codigo?: string }).codigo;

export const encender = (e: Escenario, acepta = true) =>
  e.patch('/arrendadores/perfil', { acepta_pago_en_linea: acepta }).expect(200);

/** Lo que hace quien vive ahí, desde su cuenta. */
export class QuienPaga {
  constructor(
    private readonly e: Escenario,
    private readonly v: Vinculado,
  ) {}

  private get ruta() {
    return `/inquilino/contratos/${this.v.id}/pago-en-linea`;
  }
  pedir(cuerpo: object = {}, clave?: string) {
    const peticion = this.e.post(this.ruta, cuerpo, this.v.inquilino);
    return clave ? peticion.set('Idempotency-Key', clave) : peticion;
  }
  async empezar(cuerpo: object = {}): Promise<PagoEnLinea> {
    return (await this.pedir(cuerpo).expect(201)).body as PagoEnLinea;
  }
  async ver(id: string): Promise<PagoEnLinea> {
    return (
      await this.e
        .get(`/inquilino/pagos-en-linea/${id}`, this.v.inquilino)
        .expect(200)
    ).body as PagoEnLinea;
  }
  cancelar(id: string) {
    return this.e.post(
      `/inquilino/pagos-en-linea/${id}/cancelar`,
      {},
      this.v.inquilino,
    );
  }
  async lista() {
    return (await this.e.get(this.ruta, this.v.inquilino).expect(200)).body as {
      disponible: boolean;
      pagos: PagoEnLinea[];
    };
  }
}

/** La página de la pasarela de mentira, como la abre un navegador. */
export class Pagina {
  readonly ruta: string;
  readonly codigo: string;

  constructor(
    private readonly app: INestApplication<App>,
    direccion: string,
  ) {
    const url = new URL(direccion);
    this.ruta = url.pathname;
    this.codigo = url.searchParams.get('codigo') ?? '';
  }
  abrir(codigo = this.codigo, ruta = this.ruta) {
    return request(this.app.getHttpServer()).get(ruta).query({ codigo });
  }
  enviar(resultado = 'APROBADO', codigo = this.codigo, ruta = this.ruta) {
    return request(this.app.getHttpServer())
      .post(ruta)
      .type('form')
      .send({ codigo, resultado });
  }
}

interface TransaccionWompi {
  id: string;
  reference: string;
  amount_in_cents: number;
  currency: string;
  status: string;
}

/** Wompi de mentira: reemplaza `fetch` solo para su dirección de pruebas. Ninguna prueba sale a la red. */
export class WompiFalso {
  readonly transacciones = new Map<string, TransaccionWompi>();
  readonly pedidos: { url: string; llave: string | null }[] = [];
  caido = false;
  private readonly original = globalThis.fetch;
  private consecutivo = 0;

  constructor() {
    globalThis.fetch = (
      destino: string | URL | Request,
      opciones?: RequestInit,
    ) => {
      const url = destino instanceof Request ? destino.url : destino.toString();
      if (!url.includes('wompi.co')) return this.original(destino, opciones);
      this.pedidos.push({
        url,
        llave: new Headers(opciones?.headers).get('authorization'),
      });
      return this.contestar(new URL(url));
    };
  }
  quitar(): void {
    globalThis.fetch = this.original;
  }

  private async contestar(url: URL): Promise<Response> {
    await new Promise((listo) => setTimeout(listo, 5));
    if (this.caido) throw new TypeError('fetch failed');
    const referencia = url.searchParams.get('reference');
    const data = referencia
      ? [...this.transacciones.values()].filter(
          (t) => t.reference === referencia,
        )
      : this.transacciones.get(
          decodeURIComponent(url.pathname.split('/').at(-1)!),
        );
    return data
      ? Response.json({ data })
      : Response.json({ error: {} }, { status: 404 });
  }

  /** Lo que se hizo en la página de Wompi: la referencia y el valor salen de la dirección firmada. */
  pagar(
    direccion: string,
    status = 'APPROVED',
    cambios: Partial<TransaccionWompi> = {},
  ): TransaccionWompi {
    const url = new URL(direccion);
    this.consecutivo += 1;
    const transaccion = {
      id: `11${this.consecutivo}-inventada`,
      reference: url.searchParams.get('reference')!,
      amount_in_cents: Number(url.searchParams.get('amount-in-cents')),
      currency: 'COP',
      status,
      ...cambios,
    };
    this.transacciones.set(transaccion.id, transaccion);
    return transaccion;
  }
  cambiar(transaccion: TransaccionWompi, status: string): TransaccionWompi {
    transaccion.status = status;
    return transaccion;
  }
}

/** El aviso como lo arma Wompi: firma solo tres campos, la hora y el secreto. */
export function avisoDe(
  transaccion: TransaccionWompi,
  {
    timestamp = 1_900_000_000,
    secreto = LLAVES.WOMPI_SECRETO_EVENTOS,
  }: { timestamp?: number; secreto?: string } = {},
) {
  const { id, status, amount_in_cents } = transaccion;
  return {
    event: 'transaction.updated',
    data: { transaction: { ...transaccion } },
    environment: 'test',
    signature: {
      properties: [
        'transaction.id',
        'transaction.status',
        'transaction.amount_in_cents',
      ],
      checksum: createHash('sha256')
        .update(`${id}${status}${amount_in_cents}${timestamp}${secreto}`)
        .digest('hex'),
    },
    timestamp,
    sent_at: '2030-03-17T10:00:00.000Z',
  };
}

export const avisar = (app: INestApplication<App>, cuerpo: object) =>
  request(app.getHttpServer()).post('/pagos-en-linea/evento').send(cuerpo);

export interface PagosPorMes {
  recibido_de_prueba_centavos: number;
}
