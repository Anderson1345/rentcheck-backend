import { HttpStatus, INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configurarApp } from '../src/configurar-app';

interface DocumentoOpenApi {
  paths: Record<
    string,
    {
      get?: {
        responses: Record<
          string,
          { content?: Record<string, { schema?: { $ref?: string } }> }
        >;
      };
    }
  >;
  components: {
    schemas: Record<
      string,
      {
        properties?: Record<
          string,
          { type?: string; $ref?: string; example?: unknown }
        >;
        required?: string[];
      }
    >;
  };
}

describe('GET /auth/capacidades (e2e, RP08-A)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    configurarApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  describe('la forma del JSON no cambia (se escribió contra el comportamiento de antes del DTO)', () => {
    it('200 público con exactamente { verificacion_correo, recuperacion_contrasena, ia: { activa } }', async () => {
      const r = await request(app.getHttpServer())
        .get('/auth/capacidades')
        .expect(HttpStatus.OK);
      const cuerpo = r.body as {
        verificacion_correo: unknown;
        recuperacion_contrasena: unknown;
        ia: { activa: unknown };
      };
      expect(typeof cuerpo.verificacion_correo).toBe('boolean');
      expect(typeof cuerpo.recuperacion_contrasena).toBe('boolean');
      expect(typeof cuerpo.ia.activa).toBe('boolean');
    });

    it('mismas claves, en el mismo orden y sin ninguna de más', async () => {
      const r = await request(app.getHttpServer()).get('/auth/capacidades');
      const cuerpo = r.body as Record<string, unknown>;
      expect(Object.keys(cuerpo)).toEqual([
        'verificacion_correo',
        'recuperacion_contrasena',
        'ia',
        'portal',
        'pagos_en_linea',
      ]);
      expect(Object.keys(cuerpo.ia as object)).toEqual(['activa']);
      // El texto crudo (lo que ve la app), sin que ningún DTO lo reordene ni agregue campos.
      expect(r.text).toMatch(
        /^\{"verificacion_correo":(true|false),"recuperacion_contrasena":(true|false),"ia":\{"activa":(true|false)\},"portal":\{"activo":(true|false)\},"pagos_en_linea":\{"activo":(true|false),"de_prueba":true\}\}$/,
      );
    });

    it('correo y verificación van de la mano: recuperación = verificación', async () => {
      const r = await request(app.getHttpServer()).get('/auth/capacidades');
      const cuerpo = r.body as {
        verificacion_correo: boolean;
        recuperacion_contrasena: boolean;
      };
      expect(cuerpo.recuperacion_contrasena).toBe(cuerpo.verificacion_correo);
    });
  });

  describe('Swagger documenta la respuesta', () => {
    let documento: DocumentoOpenApi;

    beforeAll(() => {
      documento = SwaggerModule.createDocument(
        app,
        new DocumentBuilder().setTitle('t').build(),
      ) as unknown as DocumentoOpenApi;
    });

    it('la respuesta 200 apunta al esquema CapacidadesDto', () => {
      const ok = documento.paths['/auth/capacidades']?.get?.responses['200'];
      expect(ok?.content?.['application/json']?.schema?.$ref).toBe(
        '#/components/schemas/CapacidadesDto',
      );
    });

    it('CapacidadesDto trae verificacion_correo, recuperacion_contrasena e ia, todos requeridos', () => {
      const esquema = documento.components.schemas.CapacidadesDto;
      expect(Object.keys(esquema?.properties ?? {})).toEqual([
        'verificacion_correo',
        'recuperacion_contrasena',
        'ia',
        'portal',
        'pagos_en_linea',
      ]);
      expect(esquema.properties?.verificacion_correo.type).toBe('boolean');
      expect(esquema.properties?.recuperacion_contrasena.type).toBe('boolean');
      expect(esquema.properties?.ia.$ref).toBe(
        '#/components/schemas/CapacidadIaDto',
      );
      expect([...(esquema.required ?? [])].sort()).toEqual([
        'ia',
        'pagos_en_linea',
        'portal',
        'recuperacion_contrasena',
        'verificacion_correo',
      ]);
    });

    it('CapacidadIaDto trae activa (boolean, requerido)', () => {
      const esquema = documento.components.schemas.CapacidadIaDto;
      expect(Object.keys(esquema?.properties ?? {})).toEqual(['activa']);
      expect(esquema.properties?.activa.type).toBe('boolean');
      expect(esquema.required).toEqual(['activa']);
    });
  });
});
