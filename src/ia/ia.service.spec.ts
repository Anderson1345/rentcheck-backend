import { HttpException, Logger } from '@nestjs/common';
import { IsInt, IsString } from 'class-validator';
import { CanalIaFalso } from './canal-falso';
import {
  CanalIa,
  ErrorProveedorIa,
  RespuestaCanal,
} from './canal-ia.interface';
import { AlmacenUsoIa, RegistroUso } from './ia-uso.service';
import { IaService } from './ia.service';
import { ConfiguracionIa } from './ia.config';

class Datos {
  @IsString()
  nombre!: string;

  @IsInt()
  monto!: number;
}

interface Fila extends RegistroUso {
  creadoEn: Date;
}

class UsoEnMemoria implements AlmacenUsoIa {
  filas: Fila[] = [];
  falla = false;

  registrar(registro: RegistroUso): Promise<void> {
    if (this.falla) return Promise.reject(new Error('base caída (simulado)'));
    this.filas.push({ ...registro, creadoEn: new Date() });
    return Promise.resolve();
  }

  contarIntentos(filtro: {
    usuarioId?: string;
    desde: Date;
    hasta: Date;
  }): Promise<number> {
    return Promise.resolve(
      this.filas.filter(
        (f) =>
          ['OK', 'ERROR', 'TIEMPO'].includes(f.resultado) &&
          f.creadoEn >= filtro.desde &&
          f.creadoEn < filtro.hasta &&
          (filtro.usuarioId === undefined || f.usuarioId === filtro.usuarioId),
      ).length,
    );
  }
}

const OK_VALIDO = { nombre: 'Camilo', monto: 1500 };

function crear(
  config: Partial<ConfiguracionIa> = {},
  canalPropio?: CanalIa | null,
) {
  const canal = new CanalIaFalso();
  const uso = new UsoEnMemoria();
  const completa: ConfiguracionIa = {
    proveedor: 'falso',
    modeloTexto: 'modelo-texto',
    modeloVision: 'modelo-vision',
    tiempoMaximoMs: 10000,
    cuotaUsuarioDia: 30,
    cuotaGlobalDia: 300,
    ...config,
  };
  const elegido =
    canalPropio === undefined
      ? completa.proveedor === null
        ? null
        : canal
      : canalPropio;
  const servicio = new IaService(completa, elegido, uso);
  return { servicio, canal, uso };
}

const peticion = (extra: Record<string, unknown> = {}) => ({
  tarea: 't',
  usuarioId: 'u1',
  instruccionSistema: 'Extrae los datos.',
  texto: 'monto 1500',
  esquema: Datos,
  ...extra,
});

async function error(promesa: Promise<unknown>): Promise<{
  status: number;
  codigo: string;
  mensaje: string;
}> {
  try {
    await promesa;
  } catch (e) {
    if (e instanceof HttpException) {
      const cuerpo = e.getResponse() as { codigo: string; mensaje: string };
      return {
        status: e.getStatus(),
        codigo: cuerpo.codigo,
        mensaje: cuerpo.mensaje,
      };
    }
    throw e;
  }
  throw new Error('debía fallar');
}

describe('IaService', () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe('apagada', () => {
    it('disponible() es false y generarJson responde 503 IA_NO_DISPONIBLE sin tocar nada', async () => {
      const { servicio, uso } = crear({ proveedor: null });
      expect(servicio.disponible()).toBe(false);
      const e = await error(servicio.generarJson(peticion()));
      expect(e.status).toBe(503);
      expect(e.codigo).toBe('IA_NO_DISPONIBLE');
      expect(e.mensaje).not.toBe('');
      expect(uso.filas).toHaveLength(0);
    });

    it('con un proveedor configurado, disponible() es true', () => {
      expect(crear().servicio.disponible()).toBe(true);
    });
  });

  describe('respuesta válida', () => {
    it('devuelve la instancia validada, el proveedor y el modelo de texto', async () => {
      const { servicio, canal } = crear();
      canal.configurar('t', OK_VALIDO);
      const r = await servicio.generarJson(peticion());
      expect(r.datos).toBeInstanceOf(Datos);
      expect(r.datos).toEqual(OK_VALIDO);
      expect(r).toMatchObject({
        desdeCache: false,
        proveedor: 'falso',
        modelo: 'modelo-texto',
      });
      expect(canal.llamadas[0]).toMatchObject({
        tarea: 't',
        modelo: 'modelo-texto',
        texto: 'monto 1500',
        tiempoMaximoMs: 10000,
      });
      expect(canal.llamadas[0].instruccionSistema).toContain(
        'Extrae los datos.',
      );
    });

    it('con imagen usa el modelo de visión y se la pasa al canal', async () => {
      const { servicio, canal } = crear();
      canal.configurar('t', OK_VALIDO);
      const imagen = { datos: Buffer.from([1, 2, 3]), tipoMime: 'image/png' };
      const r = await servicio.generarJson(
        peticion({ imagen, texto: undefined }),
      );
      expect(r.modelo).toBe('modelo-vision');
      expect(canal.llamadas[0].imagen).toEqual(imagen);
    });

    it('sin texto ni imagen es un error de programación, no una llamada', async () => {
      const { servicio, canal } = crear();
      await expect(
        servicio.generarJson(peticion({ texto: undefined })),
      ).rejects.toThrow(/texto o imagen/);
      expect(canal.llamadas).toHaveLength(0);
    });

    it('acepta JSON dentro de bloques de código, con razonamiento <think> o con texto alrededor', async () => {
      const { servicio, canal } = crear();
      const json = JSON.stringify(OK_VALIDO);
      const formas = [
        '```json\n' + json + '\n```',
        '<think>pienso…</think>\n' + json,
        'Aquí está: ' + json + ' Listo.',
      ];
      for (const [i, forma] of formas.entries()) {
        canal.configurar('t', forma);
        const r = await servicio.generarJson(peticion({ texto: `v${i}` }));
        expect(r.datos).toEqual(OK_VALIDO);
      }
    });

    it('rechaza lo que no valida el esquema: tipos malos, campos faltantes o sobrantes', async () => {
      for (const malo of [
        { nombre: 'x', monto: 'mucho' },
        { nombre: 'x' },
        { nombre: 'x', monto: 1, intruso: true },
        'solo texto',
      ]) {
        const { servicio, canal } = crear();
        canal.configurar('t', malo);
        const e = await error(servicio.generarJson(peticion()));
        expect(e.codigo).toBe('IA_NO_DISPONIBLE');
        expect(canal.llamadas).toHaveLength(2);
      }
    });
  });

  describe('una sola reparación', () => {
    it('JSON inválido y luego válido: UN reintento y éxito', async () => {
      const { servicio, canal, uso } = crear();
      canal.configurar('t', ['no es json', OK_VALIDO]);
      const r = await servicio.generarJson(peticion());
      expect(r.datos).toEqual(OK_VALIDO);
      expect(canal.llamadas).toHaveLength(2);
      expect(canal.llamadas[1].instruccionSistema).toContain(
        'Extrae los datos.',
      );
      expect(canal.llamadas[1].instruccionSistema).not.toBe(
        canal.llamadas[0].instruccionSistema,
      );
      expect(uso.filas.map((f) => f.resultado)).toEqual(['ERROR', 'OK']);
    });

    it('inválido otra vez: error 503 IA_NO_DISPONIBLE tras exactamente dos llamadas', async () => {
      const { servicio, canal, uso } = crear();
      canal.configurar('t', 'basura');
      const e = await error(servicio.generarJson(peticion()));
      expect(e).toMatchObject({ status: 503, codigo: 'IA_NO_DISPONIBLE' });
      expect(canal.llamadas).toHaveLength(2);
      expect(uso.filas.map((f) => f.resultado)).toEqual(['ERROR', 'ERROR']);
    });
  });

  describe('fallas del proveedor', () => {
    it.each(['SERVIDOR', 'RECHAZADA', 'RESPUESTA_INVALIDA'] as const)(
      '%s: 503 IA_NO_DISPONIBLE, sin reintento',
      async (tipo) => {
        const { servicio, canal, uso } = crear();
        canal.fallar('t', new ErrorProveedorIa(tipo, 'x'));
        const e = await error(servicio.generarJson(peticion()));
        expect(e).toMatchObject({ status: 503, codigo: 'IA_NO_DISPONIBLE' });
        expect(canal.llamadas).toHaveLength(1);
        expect(uso.filas.map((f) => f.resultado)).toEqual(['ERROR']);
      },
    );

    it('tiempo agotado: 503 IA_NO_DISPONIBLE y se registra TIEMPO', async () => {
      const { servicio, canal, uso } = crear();
      canal.fallar('t', new ErrorProveedorIa('TIEMPO', 'x'));
      const e = await error(servicio.generarJson(peticion()));
      expect(e).toMatchObject({ status: 503, codigo: 'IA_NO_DISPONIBLE' });
      expect(uso.filas.map((f) => f.resultado)).toEqual(['TIEMPO']);
    });

    it('pasa el tiempo máximo configurado al canal', async () => {
      const { servicio, canal } = crear({ tiempoMaximoMs: 2500 });
      canal.configurar('t', OK_VALIDO);
      await servicio.generarJson(peticion());
      expect(canal.llamadas[0].tiempoMaximoMs).toBe(2500);
    });

    it('cualquier otra excepción inesperada del canal también degrada a IA_NO_DISPONIBLE', async () => {
      const roto: CanalIa = {
        proveedor: 'falso',
        llamar: () => Promise.reject(new Error('explotó')),
      };
      const { servicio, uso } = crear({}, roto);
      const e = await error(servicio.generarJson(peticion()));
      expect(e.codigo).toBe('IA_NO_DISPONIBLE');
      expect(uso.filas.map((f) => f.resultado)).toEqual(['ERROR']);
    });
  });

  describe('429 del proveedor', () => {
    it('con Retry-After de 3 s o menos espera y reintenta UNA vez', async () => {
      jest.useFakeTimers();
      const { servicio, canal } = crear();
      canal.configurar('t', [
        new ErrorProveedorIa('CUOTA', 'x', 3000),
        OK_VALIDO,
      ]);
      const promesa = servicio.generarJson(peticion());
      await jest.advanceTimersByTimeAsync(2999);
      expect(canal.llamadas).toHaveLength(1);
      await jest.advanceTimersByTimeAsync(1);
      const r = await promesa;
      expect(r.datos).toEqual(OK_VALIDO);
      expect(canal.llamadas).toHaveLength(2);
    });

    it('sin Retry-After espera un momento corto y reintenta una vez', async () => {
      jest.useFakeTimers();
      const { servicio, canal } = crear();
      canal.configurar('t', [new ErrorProveedorIa('CUOTA', 'x'), OK_VALIDO]);
      const promesa = servicio.generarJson(peticion());
      await jest.advanceTimersByTimeAsync(1000);
      await expect(promesa).resolves.toMatchObject({ desdeCache: false });
      expect(canal.llamadas).toHaveLength(2);
    });

    it('con Retry-After mayor de 3 s no espera: IA_CUOTA_AGOTADA (429) sin reintentar', async () => {
      const { servicio, canal } = crear();
      canal.fallar('t', new ErrorProveedorIa('CUOTA', 'x', 3001));
      const e = await error(servicio.generarJson(peticion()));
      expect(e).toMatchObject({ status: 429, codigo: 'IA_CUOTA_AGOTADA' });
      expect(canal.llamadas).toHaveLength(1);
    });

    it('si el reintento también da 429: IA_CUOTA_AGOTADA tras dos llamadas', async () => {
      jest.useFakeTimers();
      const { servicio, canal } = crear();
      canal.fallar('t', new ErrorProveedorIa('CUOTA', 'x', 1000));
      const promesa = error(servicio.generarJson(peticion()));
      await jest.advanceTimersByTimeAsync(1000);
      expect(await promesa).toMatchObject({
        status: 429,
        codigo: 'IA_CUOTA_AGOTADA',
      });
      expect(canal.llamadas).toHaveLength(2);
    });

    it('la espera por 429 del proveedor no cuenta como cuota propia agotada: cada llamada al proveedor sí cuenta', async () => {
      jest.useFakeTimers();
      const { servicio, canal, uso } = crear();
      canal.configurar('t', [
        new ErrorProveedorIa('CUOTA', 'x', 500),
        OK_VALIDO,
      ]);
      const promesa = servicio.generarJson(peticion());
      await jest.advanceTimersByTimeAsync(500);
      await promesa;
      expect(uso.filas.map((f) => f.resultado)).toEqual(['ERROR', 'OK']);
    });
  });

  describe('caché', () => {
    it('la misma entrada se responde desde la caché sin llamar al proveedor', async () => {
      const { servicio, canal, uso } = crear();
      canal.configurar('t', OK_VALIDO);
      const a = await servicio.generarJson(peticion());
      const b = await servicio.generarJson(peticion());
      expect(a.desdeCache).toBe(false);
      expect(b.desdeCache).toBe(true);
      expect(b.datos).toBeInstanceOf(Datos);
      expect(b.datos).toEqual(OK_VALIDO);
      expect(b).toMatchObject({ proveedor: 'falso', modelo: 'modelo-texto' });
      expect(canal.llamadas).toHaveLength(1);
      expect(uso.filas.map((f) => f.resultado)).toEqual(['OK', 'CACHE']);
    });

    it('otra tarea, otro texto u otra imagen no usan la misma entrada', async () => {
      const { servicio, canal } = crear();
      canal.configurar('t', OK_VALIDO);
      canal.configurar('otra', OK_VALIDO);
      await servicio.generarJson(peticion());
      await servicio.generarJson(peticion({ tarea: 'otra' }));
      await servicio.generarJson(peticion({ texto: 'otro monto' }));
      await servicio.generarJson(
        peticion({
          imagen: { datos: Buffer.from('a'), tipoMime: 'image/png' },
        }),
      );
      await servicio.generarJson(
        peticion({
          imagen: { datos: Buffer.from('b'), tipoMime: 'image/png' },
        }),
      );
      expect(canal.llamadas).toHaveLength(5);
    });

    it('la caché es compartida entre usuarios (misma entrada) pero no consume su cuota', async () => {
      const { servicio, canal } = crear({ cuotaUsuarioDia: 1 });
      canal.configurar('t', OK_VALIDO);
      await servicio.generarJson(peticion({ usuarioId: 'u1' }));
      const b = await servicio.generarJson(peticion({ usuarioId: 'u2' }));
      expect(b.desdeCache).toBe(true);
      expect(canal.llamadas).toHaveLength(1);
    });

    it('vence a las 24 horas', async () => {
      jest.useFakeTimers({ now: new Date('2030-03-15T15:00:00Z') });
      const { servicio, canal } = crear();
      canal.configurar('t', OK_VALIDO);
      await servicio.generarJson(peticion());
      jest.setSystemTime(new Date('2030-03-16T14:59:59Z'));
      expect((await servicio.generarJson(peticion())).desdeCache).toBe(true);
      jest.setSystemTime(new Date('2030-03-16T15:00:00Z'));
      expect((await servicio.generarJson(peticion())).desdeCache).toBe(false);
      expect(canal.llamadas).toHaveLength(2);
    });

    it('solo guarda respuestas válidas', async () => {
      const { servicio, canal } = crear();
      canal.configurar('t', 'basura');
      await error(servicio.generarJson(peticion()));
      canal.configurar('t', OK_VALIDO);
      const r = await servicio.generarJson(peticion());
      expect(r.desdeCache).toBe(false);
    });

    it('no guarda nada si falla el proveedor', async () => {
      const { servicio, canal } = crear();
      canal.fallar('t', new ErrorProveedorIa('SERVIDOR', 'x'));
      await error(servicio.generarJson(peticion()));
      canal.configurar('t', OK_VALIDO);
      expect((await servicio.generarJson(peticion())).desdeCache).toBe(false);
    });
  });

  describe('cuotas por día de Bogotá', () => {
    it('por usuario: al agotarse responde 429 IA_CUOTA_AGOTADA SIN llamar al proveedor', async () => {
      const { servicio, canal, uso } = crear({ cuotaUsuarioDia: 2 });
      canal.configurar('t', OK_VALIDO);
      await servicio.generarJson(peticion({ texto: 'a' }));
      await servicio.generarJson(peticion({ texto: 'b' }));
      const e = await error(servicio.generarJson(peticion({ texto: 'c' })));
      expect(e).toMatchObject({ status: 429, codigo: 'IA_CUOTA_AGOTADA' });
      expect(canal.llamadas).toHaveLength(2);
      expect(uso.filas.at(-1)?.resultado).toBe('CUOTA');
      // Otro usuario sigue teniendo cupo.
      await servicio.generarJson(peticion({ texto: 'c', usuarioId: 'u2' }));
      expect(canal.llamadas).toHaveLength(3);
    });

    it('global: suma de todos los usuarios', async () => {
      const { servicio, canal } = crear({ cuotaGlobalDia: 3 });
      canal.configurar('t', OK_VALIDO);
      await servicio.generarJson(peticion({ texto: 'a', usuarioId: 'u1' }));
      await servicio.generarJson(peticion({ texto: 'b', usuarioId: 'u2' }));
      await servicio.generarJson(peticion({ texto: 'c', usuarioId: 'u3' }));
      const e = await error(
        servicio.generarJson(peticion({ texto: 'd', usuarioId: 'u4' })),
      );
      expect(e.codigo).toBe('IA_CUOTA_AGOTADA');
      expect(canal.llamadas).toHaveLength(3);
    });

    it('los aciertos de caché y los rechazos por cuota no gastan cuota', async () => {
      const { servicio, canal } = crear({ cuotaUsuarioDia: 1 });
      canal.configurar('t', OK_VALIDO);
      await servicio.generarJson(peticion({ texto: 'a' }));
      await servicio.generarJson(peticion({ texto: 'a' }));
      await servicio.generarJson(peticion({ texto: 'a' }));
      await error(servicio.generarJson(peticion({ texto: 'b' })));
      await error(servicio.generarJson(peticion({ texto: 'b' })));
      expect(canal.llamadas).toHaveLength(1);
    });

    it('un intento que llegó al proveedor y falló también cuenta', async () => {
      const { servicio, canal } = crear({ cuotaUsuarioDia: 1 });
      canal.fallar('t', new ErrorProveedorIa('SERVIDOR', 'x'));
      await error(servicio.generarJson(peticion({ texto: 'a' })));
      const e = await error(servicio.generarJson(peticion({ texto: 'b' })));
      expect(e.codigo).toBe('IA_CUOTA_AGOTADA');
      expect(canal.llamadas).toHaveLength(1);
    });

    it('la reparación de JSON inválido también respeta la cuota (no hay segunda llamada si ya se agotó)', async () => {
      const { servicio, canal } = crear({ cuotaUsuarioDia: 1 });
      canal.configurar('t', 'basura');
      const e = await error(servicio.generarJson(peticion()));
      expect(e.codigo).toBe('IA_CUOTA_AGOTADA');
      expect(canal.llamadas).toHaveLength(1);
    });

    it('el día es el de Bogotá: a las 23:59 (UTC-5) cuenta como ayer; pasada la medianoche local, cupo nuevo', async () => {
      jest.useFakeTimers({ now: new Date('2030-03-15T04:59:00Z') }); // 23:59 del 14, Bogotá
      const { servicio, canal } = crear({ cuotaUsuarioDia: 1 });
      canal.configurar('t', OK_VALIDO);
      await servicio.generarJson(peticion({ texto: 'a' }));
      expect(
        (await error(servicio.generarJson(peticion({ texto: 'b' })))).codigo,
      ).toBe('IA_CUOTA_AGOTADA');
      jest.setSystemTime(new Date('2030-03-15T05:00:00Z')); // 00:00 del 15, Bogotá
      await servicio.generarJson(peticion({ texto: 'c' }));
      expect(canal.llamadas).toHaveLength(2);
    });
  });

  describe('UsoIa guarda solo metadatos', () => {
    const SECRETO_TEXTO = 'TEXTO-PRIVADO-DEL-USUARIO-8841';
    const SECRETO_RESPUESTA = 'RESPUESTA-PRIVADA-5520';

    it('ningún registro contiene el texto, la imagen ni la respuesta', async () => {
      const { servicio, canal, uso } = crear();
      const imagen = {
        datos: Buffer.from('BYTES-DE-LA-IMAGEN'),
        tipoMime: 'image/png',
      };
      canal.configurar('t', { nombre: SECRETO_RESPUESTA, monto: 1 });
      await servicio.generarJson(peticion({ texto: SECRETO_TEXTO, imagen }));
      await servicio.generarJson(peticion({ texto: SECRETO_TEXTO, imagen }));
      const volcado = JSON.stringify(uso.filas);
      for (const secreto of [
        SECRETO_TEXTO,
        SECRETO_RESPUESTA,
        'BYTES-DE-LA-IMAGEN',
        imagen.datos.toString('base64'),
      ]) {
        expect(volcado).not.toContain(secreto);
      }
      expect(Object.keys(uso.filas[0]).sort()).toEqual(
        [
          'creadoEn',
          'duracionMs',
          'modelo',
          'proveedor',
          'resultado',
          'tarea',
          'usuarioId',
        ].sort(),
      );
      expect(uso.filas[0]).toMatchObject({
        usuarioId: 'u1',
        tarea: 't',
        proveedor: 'falso',
        modelo: 'modelo-vision',
        resultado: 'OK',
      });
      expect(typeof uso.filas[0].duracionMs).toBe('number');
    });

    it('guarda los tokens que informa el proveedor', async () => {
      const canal: CanalIa = {
        proveedor: 'falso',
        llamar: (): Promise<RespuestaCanal> =>
          Promise.resolve({
            texto: JSON.stringify(OK_VALIDO),
            tokensEntrada: 40,
            tokensSalida: 9,
          }),
      };
      const { servicio, uso } = crear({}, canal);
      await servicio.generarJson(peticion());
      expect(uso.filas[0]).toMatchObject({
        tokensEntrada: 40,
        tokensSalida: 9,
      });
    });

    it('si no se puede escribir el registro, la llamada no falla', async () => {
      const { servicio, canal, uso } = crear();
      uso.falla = true;
      jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      canal.configurar('t', OK_VALIDO);
      await expect(servicio.generarJson(peticion())).resolves.toMatchObject({
        desdeCache: false,
      });
    });
  });

  describe('nada sensible en logs ni en errores', () => {
    it('ni la clave del proveedor ni el contenido del usuario aparecen en los logs ni en el mensaje de error', async () => {
      const CLAVE = 'gsk_clave_que_nunca_debe_salir';
      const CONTENIDO = 'CONTENIDO-PRIVADO-3317';
      const espias = (
        ['log', 'warn', 'error', 'debug', 'verbose'] as const
      ).map((m) =>
        jest.spyOn(Logger.prototype, m).mockImplementation(() => undefined),
      );
      const consola = (['log', 'warn', 'error', 'info', 'debug'] as const).map(
        (m) => jest.spyOn(console, m).mockImplementation(() => undefined),
      );
      const roto: CanalIa = {
        proveedor: 'groq',
        llamar: () =>
          Promise.reject(
            new ErrorProveedorIa(
              'SERVIDOR',
              `falló con ${CLAVE} y ${CONTENIDO}`,
            ),
          ),
      };
      const { servicio } = crear({ proveedor: 'groq', apiKey: CLAVE }, roto);
      const e = await error(
        servicio.generarJson(peticion({ texto: CONTENIDO })),
      );
      const impreso = JSON.stringify(
        [...espias, ...consola].flatMap((s) => s.mock.calls),
      );
      for (const secreto of [CLAVE, CONTENIDO]) {
        expect(impreso).not.toContain(secreto);
        expect(JSON.stringify(e)).not.toContain(secreto);
      }
    });
  });
});
