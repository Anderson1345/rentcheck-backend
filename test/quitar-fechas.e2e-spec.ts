import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { Escenario, idDe } from './helpers/escenario';
import { enDias, primerDiaDelMes } from './helpers/fechas.helper';

/** En un PATCH, null quita una fecha opcional ya guardada; que no llegue el campo significa «no cambia» (BK3 H1). */
describe('Quitar una fecha ya guardada (BK3 H1)', () => {
  let app: AppDePrueba['app'];
  let cerrar: AppDePrueba['cerrar'];
  let e: Escenario;

  beforeAll(async () => {
    ({ app, cerrar } = await levantarApp());
    e = await Escenario.crear(app);
  });
  afterAll(() => cerrar());

  it('daño de «Mi arriendo»: cuándo se avisó y cuándo quedó arreglado', async () => {
    const { inquilino } = await e.vinculado();
    const arriendo = idDe(
      await e
        .post(
          '/inquilino/mi-arriendo',
          {
            lugar: 'Mi apartamento',
            valor_centavos: 1_000_000,
            dia_pago: 5,
            desde: primerDiaDelMes(-1).slice(0, 7),
          },
          inquilino,
        )
        .expect(201),
    );
    const danos = `/inquilino/mi-arriendo/${arriendo}/danos`;
    const fechas = { avisado_el: enDias(-3), arreglado_el: enDias(-1) };
    const dano = idDe(
      await e
        .post(danos, { que_paso: 'Gotea el techo', ...fechas }, inquilino)
        .expect(201),
    );
    const editar = async (cambio: object) =>
      (await e.patch(`${danos}/${dano}`, cambio, inquilino).expect(200))
        .body as object;
    expect(await editar({ que_paso: 'Gotea el baño' })).toMatchObject(fechas);
    expect(await editar({ avisado_el: null })).toMatchObject({
      avisado_el: null,
      arreglado_el: fechas.arreglado_el,
      que_paso: 'Gotea el baño',
    });
    expect(await editar({ arreglado_el: null })).toMatchObject({
      avisado_el: null,
      arreglado_el: null,
    });
    expect(await editar({ avisado_el: enDias(0) })).toMatchObject({
      avisado_el: enDias(0),
    });
    // Lo obligatorio no se quita.
    expect(await editar({ que_paso: null })).toMatchObject({
      que_paso: 'Gotea el baño',
    });
  });

  it('arreglo: el día de la visita, y con él su franja', async () => {
    const v = await e.vinculado();
    const visita = { visita_en: enDias(2), visita_franja: 'MANANA' };
    const id = idDe(
      await e
        .post(`/contratos/${v.id}/arreglos`, {
          descripcion: 'Cambio de la chapa',
          ...visita,
        })
        .expect(201),
    );
    const ruta = `/solicitudes-mantenimiento/${id}`;
    const cambiar = async (cambio: object) => {
      const { visita_en, visita_franja } = (
        await e.patch(ruta, cambio).expect(200)
      ).body as { visita_en: string | null; visita_franja: string | null };
      return [visita_en?.slice(0, 10) ?? null, visita_franja];
    };
    expect(await cambiar({ titulo: 'Chapa' })).toEqual([
      visita.visita_en,
      'MANANA',
    ]);
    expect(await cambiar({ visita_franja: null })).toEqual([
      visita.visita_en,
      null,
    ]);
    expect(await cambiar({ visita_en: null })).toEqual([null, null]);
  });

  it('Swagger dice que se pueden mandar en null', () => {
    const documento = SwaggerModule.createDocument(
      app,
      new DocumentBuilder().build(),
    );
    const esquemas = (documento.components?.schemas ?? {}) as Record<
      string,
      { properties: Record<string, { nullable?: boolean }> }
    >;
    for (const [esquema, campo] of [
      ['EditarDanoPropioDto', 'avisado_el'],
      ['EditarDanoPropioDto', 'arreglado_el'],
      ['CambiarArregloDto', 'visita_en'],
    ]) {
      expect([campo, esquemas[esquema].properties[campo].nullable]).toEqual([
        campo,
        true,
      ]);
    }
  });
});
