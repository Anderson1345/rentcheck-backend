import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard } from '@nestjs/throttler';
import { Readable } from 'node:stream';
import { App } from 'supertest/types';
import { AlmacenamientoService } from '../../src/almacenamiento/almacenamiento.service';
import { AppModule } from '../../src/app.module';
import { configurarApp } from '../../src/configurar-app';
import type { CanalCorreo } from '../../src/correo/canal-correo.interface';
import { CANAL_CORREO } from '../../src/correo/correo.constants';
import { CANAL_PUSH, CanalPush } from '../../src/push/canal-push.interface';
import { PrismaService } from '../../src/prisma/prisma.service';
import { limpiarBd } from './limpiar-bd';

/** Bucket en memoria: guarda lo subido para poder comprobar huérfanos y descargar, sin salir a la red. */
export class BucketEnMemoria {
  readonly archivos = new Map<string, Buffer>();

  subirArchivo(buffer: Buffer, ruta: string): Promise<string> {
    this.archivos.set(ruta, buffer);
    return Promise.resolve(ruta);
  }

  eliminarArchivo(ruta: string): Promise<void> {
    this.archivos.delete(ruta);
    return Promise.resolve();
  }

  descargarArchivo(ruta: string): Promise<Buffer> {
    const archivo = this.archivos.get(ruta);
    return archivo
      ? Promise.resolve(archivo)
      : Promise.reject(new Error('El archivo no existe.'));
  }

  /** Cuántas veces se pidió firmar en lote: una lista hace una sola. */
  lotesFirmados = 0;

  async generarUrlsFirmadas(
    rutas: string[],
  ): Promise<Map<string, string | null>> {
    this.lotesFirmados += 1;
    return new Map(
      await Promise.all(
        rutas.map(
          async (ruta) => [ruta, await this.generarUrlFirmada(ruta)] as const,
        ),
      ),
    );
  }

  async flujoDeArchivo(ruta: string): Promise<Readable> {
    return Readable.from([await this.descargarArchivo(ruta)]);
  }

  generarUrlFirmada(ruta: string): Promise<string> {
    return Promise.resolve(
      `https://bucket.invalid/${Buffer.from(ruta).toString('hex').slice(0, 24)}`,
    );
  }
}

export interface AppDePrueba {
  app: INestApplication<App>;
  prisma: PrismaService;
  bucket: BucketEnMemoria;
  cerrar: () => Promise<void>;
}

/**
 * La aplicación completa con la configuración real, la base de pruebas limpia y el bucket en memoria. Sin límite
 * de peticiones por minuto, salvo `conLimite` (para probar el límite mismo). `correo` y `push` reemplazan esos canales.
 */
export async function levantarApp(
  opciones: {
    conLimite?: boolean;
    correo?: CanalCorreo;
    push?: CanalPush;
  } = {},
): Promise<AppDePrueba> {
  if (!opciones.conLimite) {
    jest.spyOn(ThrottlerGuard.prototype, 'canActivate').mockResolvedValue(true);
  }
  const bucket = new BucketEnMemoria();
  const constructor = Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(AlmacenamientoService)
    .useValue(bucket);
  if (opciones.correo) {
    constructor.overrideProvider(CANAL_CORREO).useValue(opciones.correo);
  }
  if (opciones.push) {
    constructor.overrideProvider(CANAL_PUSH).useValue(opciones.push);
  }
  const modulo = await constructor.compile();
  const app = modulo.createNestApplication<INestApplication<App>>();
  configurarApp(app);
  await app.init();
  const prisma = app.get(PrismaService);
  await limpiarBd(prisma);
  return {
    app,
    prisma,
    bucket,
    cerrar: async () => {
      try {
        await limpiarBd(prisma);
      } finally {
        await app.close();
      }
    },
  };
}
