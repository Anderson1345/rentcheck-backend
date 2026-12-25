import { HttpException, Logger } from '@nestjs/common';
import { IsInt, IsString } from 'class-validator';
import { CanalIaFalso } from './canal-falso';
import {
  CanalIa,
  ErrorProveedorIa,
  RespuestaCanal,
} from './canal-ia.interface';
import { AlmacenUsoIa, RegistroUso } from './ia-uso.service';
import { crearPresupuestoEspera, IaService } from './ia.service';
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
          // Igual que UsoIaService: cuentan los intentos que RESPONDIERON (OK, o ERROR con tokens: JSON que
          // no validó); un 429, un 5xx o un tiempo agotado no cuentan.
          (f.resultado === 'OK' ||
            (f.resultado === 'ERROR' && f.tokensEntrada !== undefined)) &&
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

    it('el tiempo máximo de la petición (RP19-A) manda sobre el global; sin él se usa el global', async () => {
      const { servicio, canal } = crear();
      canal.configurar('t', OK_VALIDO);
      await servicio.generarJson(peticion({ tiempoMaximoMs: 20000 }));
      await servicio.generarJson(peticion({ texto: 'otro texto' }));
      expect(canal.llamadas[0].tiempoMaximoMs).toBe(20000);
      expect(canal.llamadas[1].tiempoMaximoMs).toBe(10000);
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

  describe('429 del proveedor (proveedor ocupado)', () => {
    it('con Retry-After de 8 s o menos espera y reintenta UNA vez', async () => {
      jest.useFakeTimers();
      const { servicio, canal } = crear();
      canal.configurar('t', [
        new ErrorProveedorIa('CUOTA', 'x', 8000),
        OK_VALIDO,
      ]);
      const promesa = servicio.generarJson(peticion());
      await jest.advanceTimersByTimeAsync(7999);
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

    it('con Retry-After mayor de 8 s no espera: 429 IA_PROVEEDOR_OCUPADO (no IA_CUOTA_AGOTADA) sin reintentar', async () => {
      const { servicio, canal } = crear();
      canal.fallar('t', new ErrorProveedorIa('CUOTA', 'x', 8001));
      const e = await error(servicio.generarJson(peticion()));
      expect(e).toMatchObject({ status: 429, codigo: 'IA_PROVEEDOR_OCUPADO' });
      expect(canal.llamadas).toHaveLength(1);
    });

    it('un Retry-After de 4 s (que antes se rechazaba por pasar de 3 s) ahora se espera', async () => {
      jest.useFakeTimers();
      const { servicio, canal } = crear();
      canal.configurar('t', [
        new ErrorProveedorIa('CUOTA', 'x', 4000),
        OK_VALIDO,
      ]);
      const promesa = servicio.generarJson(peticion());
      await jest.advanceTimersByTimeAsync(4000);
      await expect(promesa).resolves.toMatchObject({ desdeCache: false });
    });

    it('si el reintento también da 429: IA_PROVEEDOR_OCUPADO tras dos llamadas', async () => {
      jest.useFakeTimers();
      const { servicio, canal } = crear();
      canal.fallar('t', new ErrorProveedorIa('CUOTA', 'x', 1000));
      const promesa = error(servicio.generarJson(peticion()));
      await jest.advanceTimersByTimeAsync(1000);
      expect(await promesa).toMatchObject({
        status: 429,
        codigo: 'IA_PROVEEDOR_OCUPADO',
      });
      expect(canal.llamadas).toHaveLength(2);
    });

    it('el mensaje es el de "muy ocupado" y trae reintentar_en_segundos (redondeado hacia arriba) cuando el proveedor da Retry-After', async () => {
      const { servicio, canal } = crear();
      canal.fallar('t', new ErrorProveedorIa('CUOTA', 'x', 20_500));
      try {
        await servicio.generarJson(peticion());
        throw new Error('debía fallar');
      } catch (e) {
        expect(e).toBeInstanceOf(HttpException);
        expect((e as HttpException).getStatus()).toBe(429);
        expect((e as HttpException).getResponse()).toEqual({
          codigo: 'IA_PROVEEDOR_OCUPADO',
          mensaje:
            'El asistente está muy ocupado. Intenta de nuevo en unos segundos.',
          detalles: { reintentar_en_segundos: 21 },
        });
      }
    });

    it('sin Retry-After del proveedor no inventa reintentar_en_segundos', async () => {
      jest.useFakeTimers();
      const { servicio, canal } = crear();
      canal.fallar('t', new ErrorProveedorIa('CUOTA', 'x'));
      const promesa = servicio
        .generarJson(peticion())
        .catch((e: HttpException) => e);
      await jest.advanceTimersByTimeAsync(1000);
      const e = (await promesa) as HttpException;
      expect(e.getResponse()).toEqual({
        codigo: 'IA_PROVEEDOR_OCUPADO',
        mensaje:
          'El asistente está muy ocupado. Intenta de nuevo en unos segundos.',
      });
    });

    it('cuota propia sigue siendo IA_CUOTA_AGOTADA: si al volver de la espera ya no hay cupo, se informa la cuota propia', async () => {
      jest.useFakeTimers();
      const { servicio, canal, uso } = crear({ cuotaUsuarioDia: 1 });
      canal.configurar('t', [
        new ErrorProveedorIa('CUOTA', 'x', 500),
        OK_VALIDO,
      ]);
      // El intento fallido no cuenta (no respondió): sigue habiendo cupo y el reintento sale bien.
      const promesa = servicio.generarJson(peticion());
      await jest.advanceTimersByTimeAsync(500);
      await expect(promesa).resolves.toMatchObject({ desdeCache: false });
      expect(uso.filas.map((f) => f.resultado)).toEqual(['ERROR', 'OK']);
      // Ahora sí se llegó al límite propio: IA_CUOTA_AGOTADA, sin llamar al proveedor.
      const e = await error(
        servicio.generarJson(peticion({ texto: 'otro texto' })),
      );
      expect(e).toMatchObject({ status: 429, codigo: 'IA_CUOTA_AGOTADA' });
    });

    it('un intento que terminó en 429 NO consume la cuota del usuario', async () => {
      const { servicio, canal } = crear({ cuotaUsuarioDia: 2 });
      canal.fallar('t', new ErrorProveedorIa('CUOTA', 'x', 9000));
      for (let i = 0; i < 5; i++) {
        const e = await error(
          servicio.generarJson(peticion({ texto: `intento ${i}` })),
        );
        // Siempre "proveedor ocupado", nunca "cuota propia agotada" por culpa de los 429.
        expect(e.codigo).toBe('IA_PROVEEDOR_OCUPADO');
      }
    });

    describe('presupuesto de espera por mensaje', () => {
      it('máximo 2 esperas: la tercera 429 del mismo mensaje no espera y responde IA_PROVEEDOR_OCUPADO', async () => {
        jest.useFakeTimers();
        const { servicio, canal } = crear();
        const presupuestoEspera = crearPresupuestoEspera();
        for (const texto of ['paso 1', 'paso 2']) {
          canal.configurar('t', [
            new ErrorProveedorIa('CUOTA', 'x', 1000),
            OK_VALIDO,
          ]);
          const p = servicio.generarJson(
            peticion({ texto, presupuestoEspera }),
          );
          await jest.advanceTimersByTimeAsync(1000);
          await p;
        }
        expect(presupuestoEspera.esperas).toBe(2);
        canal.fallar('t', new ErrorProveedorIa('CUOTA', 'x', 500));
        const llamadasAntes = canal.llamadas.length;
        const e = await error(
          servicio.generarJson(
            peticion({ texto: 'paso 3', presupuestoEspera }),
          ),
        );
        expect(e).toMatchObject({
          status: 429,
          codigo: 'IA_PROVEEDOR_OCUPADO',
        });
        expect(canal.llamadas.length - llamadasAntes).toBe(1); // sin reintento
      });

      it('máximo 12 s en total: una espera que lo rebasa no se hace', async () => {
        jest.useFakeTimers();
        const { servicio, canal } = crear();
        const presupuestoEspera = crearPresupuestoEspera();
        canal.configurar('t', [
          new ErrorProveedorIa('CUOTA', 'x', 8000),
          OK_VALIDO,
        ]);
        const primero = servicio.generarJson(
          peticion({ texto: 'paso 1', presupuestoEspera }),
        );
        await jest.advanceTimersByTimeAsync(8000);
        await primero;
        expect(presupuestoEspera).toMatchObject({
          esperas: 1,
          msGastados: 8000,
        });

        // 8 + 5 = 13 s > 12 s: no espera.
        canal.fallar('t', new ErrorProveedorIa('CUOTA', 'x', 5000));
        const e = await error(
          servicio.generarJson(
            peticion({ texto: 'paso 2', presupuestoEspera }),
          ),
        );
        expect(e.codigo).toBe('IA_PROVEEDOR_OCUPADO');

        // 8 + 4 = 12 s: justo cabe.
        canal.configurar('t', [
          new ErrorProveedorIa('CUOTA', 'x', 4000),
          OK_VALIDO,
        ]);
        const tercero = servicio.generarJson(
          peticion({ texto: 'paso 3', presupuestoEspera }),
        );
        await jest.advanceTimersByTimeAsync(4000);
        await expect(tercero).resolves.toMatchObject({ desdeCache: false });
        expect(presupuestoEspera).toMatchObject({
          esperas: 2,
          msGastados: 12_000,
        });
      });

      it('sin presupuesto en la petición, cada generarJson tiene el suyo (los otros módulos no cambian)', async () => {
        jest.useFakeTimers();
        const { servicio, canal } = crear();
        for (const texto of ['a', 'b', 'c']) {
          canal.configurar('t', [
            new ErrorProveedorIa('CUOTA', 'x', 1000),
            OK_VALIDO,
          ]);
          const p = servicio.generarJson(peticion({ texto }));
          await jest.advanceTimersByTimeAsync(1000);
          await expect(p).resolves.toBeDefined();
        }
      });

      it('crearPresupuestoEspera empieza en cero', () => {
        expect(crearPresupuestoEspera()).toEqual({ esperas: 0, msGastados: 0 });
      });
    });

    it('la espera por 429 del proveedor queda registrada como ERROR sin tokens (no cuenta) y el reintento como OK', async () => {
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
      expect(uso.filas[0].tokensEntrada).toBeUndefined();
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

    it.each(['SERVIDOR', 'RECHAZADA', 'RESPUESTA_INVALIDA', 'TIEMPO'] as const)(
      'un intento sin respuesta del proveedor (%s) NO consume la cuota del usuario (RP10-A)',
      async (tipo) => {
        const { servicio, canal } = crear({ cuotaUsuarioDia: 1 });
        canal.fallar('t', new ErrorProveedorIa(tipo, 'x'));
        for (const texto of ['a', 'b', 'c']) {
          const e = await error(servicio.generarJson(peticion({ texto })));
          // Siempre "no disponible": el fallo del proveedor nunca se vuelve "cuota agotada".
          expect(e.codigo).toBe('IA_NO_DISPONIBLE');
        }
        expect(canal.llamadas).toHaveLength(3);
      },
    );

    it('una respuesta con JSON inválido SÍ cuenta (el proveedor respondió y gastó una llamada), aunque no reporte tokens', async () => {
      const { servicio, canal, uso } = crear({ cuotaUsuarioDia: 1 });
      canal.configurar('t', 'basura');
      await error(servicio.generarJson(peticion()));
      // El canal falso no reporta tokens: el servicio anota 0 para marcar "respondió".
      // Ese intento ya agotó la cuota de 1: la reparación se bloquea (fila CUOTA) sin llamar de nuevo.
      expect(uso.filas.map((f) => f.resultado)).toEqual(['ERROR', 'CUOTA']);
      expect(uso.filas[0].tokensEntrada).toBe(0);
      expect(uso.filas[0].tokensSalida).toBe(0);
      expect(
        await uso.contarIntentos({
          desde: new Date(0),
          hasta: new Date(Date.now() + 1000),
        }),
      ).toBe(1);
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

  describe('no manda una petición que va a fallar (BK1 F8)', () => {
    /** Responde con 0 fichas libres de 6.000, que se llenan en `reinicioMs`. */
    const agotado = (reinicioMs: number) => {
      const llamar = jest.fn<Promise<RespuestaCanal>, []>(() =>
        Promise.resolve({
          texto: JSON.stringify(OK_VALIDO),
          limite: { tokens: { maximo: 6_000, quedan: 0, reinicioMs } },
        }),
      );
      return { proveedor: 'falso' as const, llamar };
    };
    const pedir = (servicio: IaService, texto: string) =>
      servicio.generarJson({
        tarea: 't',
        usuarioId: 'u',
        instruccionSistema: 'x'.repeat(8_000),
        texto,
        esquema: Datos,
      });

    it('si la espera es larga responde ocupado con los segundos reales, sin llamar', async () => {
      const canal = agotado(60_000);
      const { servicio, uso } = crear({}, canal);
      await pedir(servicio, 'uno');
      const error: unknown = await pedir(servicio, 'dos').catch(
        (e: unknown) => e,
      );
      expect((error as HttpException).getResponse()).toMatchObject({
        codigo: 'IA_PROVEEDOR_OCUPADO',
        // 8.003 caracteres son unas 2.001 fichas: a 100 por segundo, 21 s.
        detalles: { reintentar_en_segundos: 21 },
      });
      expect(canal.llamar).toHaveBeenCalledTimes(1);
      // No gasta la cuota de la persona.
      expect(uso.filas.map((f) => [f.resultado, f.tokensEntrada])).toEqual([
        ['OK', undefined],
        ['ERROR', undefined],
      ]);
    });

    it('si la espera es corta, espera y la manda una sola vez', async () => {
      const canal = agotado(60);
      const { servicio } = crear({}, canal);
      await pedir(servicio, 'uno');
      await expect(pedir(servicio, 'dos')).resolves.toMatchObject({
        datos: OK_VALIDO,
      });
      expect(canal.llamar).toHaveBeenCalledTimes(2);
    });

    it('tras un 429 con Retry-After largo, la siguiente persona no lo repite', async () => {
      const llamar = jest.fn(() =>
        Promise.reject(new ErrorProveedorIa('CUOTA', 'x', 20_000)),
      );
      const { servicio } = crear({}, { proveedor: 'falso', llamar });
      await expect(pedir(servicio, 'uno')).rejects.toThrow();
      await expect(pedir(servicio, 'dos')).rejects.toMatchObject({
        response: { detalles: { reintentar_en_segundos: 20 } },
      });
      expect(llamar).toHaveBeenCalledTimes(1);
    });
  });
});
