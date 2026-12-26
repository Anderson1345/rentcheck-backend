import type { Prisma } from '@prisma/client';
import { randomBytes } from 'crypto';
import request from 'supertest';
import { VERSION_POLITICA } from '../../src/legal/politica';
import { PrismaService } from '../../src/prisma/prisma.service';
import { archivoDePrueba } from './archivos.helper';
import { Escenario, idDe } from './escenario';
import { enDias } from './fechas.helper';

/** Lo que NO es público (R16): valores que una prueba puede buscar en cualquier respuesta. */
export const LUGAR_PRIVADO = {
  direccion: 'Transversal 77 # 131-29 Interior 4',
  matricula_inmobiliaria: '50N-2099887',
  avaluo_catastral_centavos: 23_456_789_100,
  unidad: 'El de la esquina de Gertrudis',
} as const;

export interface UnidadConFicha {
  inmuebleId: string;
  unidadId: string;
  fotoId: string;
  /** `/inmuebles/:id/unidades/:id`. */
  ruta: string;
}

let consecutivo = 0;

/** Una unidad libre, con todo lo que pide la ficha y una foto que se puede mostrar. */
export async function unidadConFicha(
  escenario: Escenario,
  {
    inmueble = {},
    unidad = {},
    ficha = {},
  }: {
    inmueble?: Record<string, unknown>;
    unidad?: Record<string, unknown>;
    ficha?: Record<string, unknown>;
  } = {},
): Promise<UnidadConFicha> {
  consecutivo += 1;
  const inmuebleId = idDe(
    await escenario
      .post('/inmuebles', {
        direccion: LUGAR_PRIVADO.direccion,
        ciudad: 'Bogotá',
        barrio: 'Niza',
        localidad: 'Suba',
        estrato: 3,
        matricula_inmobiliaria: LUGAR_PRIVADO.matricula_inmobiliaria,
        avaluo_catastral_centavos: LUGAR_PRIVADO.avaluo_catastral_centavos,
        avaluo_anio: Number(enDias(0).slice(0, 4)),
        ...inmueble,
      })
      .expect(201),
  );
  const unidadId = idDe(
    await escenario
      .post(`/inmuebles/${inmuebleId}/unidades`, {
        nombre: `${LUGAR_PRIVADO.unidad} ${consecutivo}`,
        tipo: 'APARTAMENTO',
        metros_cuadrados: 54,
        numero_habitaciones: 2,
        numero_banos: 1,
        canon_base_centavos: 120_000_000,
        ocupantes_maximos: 3,
        acepta_mascotas: true,
        uso_permitido: 'RESIDENCIAL',
        ...unidad,
      })
      .expect(201),
  );
  const ruta = `/inmuebles/${inmuebleId}/unidades/${unidadId}`;
  await escenario
    .patch(`${ruta}/ficha`, {
      piso: 3,
      amoblado: false,
      parqueadero: 'NO_TIENE',
      administracion: 'APARTE',
      administracion_centavos: 18_000_000,
      servicios_incluidos: false,
      servicios_estimado_centavos: 15_000_000,
      respaldo_pedido: 'CODEUDOR',
      disponible_desde: enDias(0),
      ...ficha,
    })
    .expect(200);
  const fotoId = idDe(
    await escenario
      .subir(`${ruta}/fotos`)
      .field('espacio', 'Sala')
      .attach('foto', archivoDePrueba('png', `ficha ${consecutivo}`), {
        filename: 'sala.png',
        contentType: 'image/png',
      })
      .expect(201),
  );
  return { inmuebleId, unidadId, fotoId, ruta };
}

export interface AnuncioDePrueba extends UnidadConFicha {
  id: string;
  codigo: string;
}

/** Un anuncio publicado, escrito directo en la base: para probar lo que pasa después de publicar. */
export async function anuncioPublicado(
  escenario: Escenario,
  datos: Partial<Prisma.AnuncioUncheckedCreateInput> = {},
  lugar?: UnidadConFicha,
): Promise<AnuncioDePrueba> {
  const unidad = lugar ?? (await unidadConFicha(escenario));
  const prisma = escenario.app.get(PrismaService, { strict: false });
  const ahora = new Date();
  await prisma.fotoUnidad.updateMany({
    where: { unidad_id: unidad.unidadId, sin_ubicacion_en: null },
    data: { sin_ubicacion_en: ahora },
  });
  const { id, codigo } = await prisma.anuncio.create({
    data: {
      unidad_id: unidad.unidadId,
      arrendador_id: escenario.arrendadorId,
      codigo: randomBytes(5).toString('hex').toUpperCase(),
      confirmado_en: ahora,
      novedad_en: ahora,
      ...datos,
    },
    select: { id: true, codigo: true },
  });
  return { ...unidad, id, codigo };
}

export interface QuienBusca {
  id: string;
  token: string;
  correo: string;
}

/** Una cuenta libre de quien busca: sin contratos y, por defecto, con el correo comprobado. */
export async function quienBusca(
  escenario: Escenario,
  {
    nombre = 'Hermenegildo Tibaduiza',
    telefono = '3167778899',
    correoComprobado = true,
  } = {},
): Promise<QuienBusca> {
  consecutivo += 1;
  const correo = `busca-${consecutivo}-${randomBytes(3).toString('hex')}@correo.com`;
  const registro = await request(escenario.app.getHttpServer())
    .post('/auth/inquilino/registro')
    .send({
      nombre,
      correo,
      telefono,
      contrasena: 'clave1234',
      acepta_politica: true,
      politica_version: VERSION_POLITICA,
    })
    .expect(201);
  const prisma = escenario.app.get(PrismaService, { strict: false });
  const { id } = await prisma.inquilino.update({
    where: { correo },
    data: { correo_verificado_en: correoComprobado ? new Date() : null },
    select: { id: true },
  });
  const { access_token } = registro.body as { access_token: string };
  return { id, correo, token: access_token };
}
