import { DocumentoContratoService } from '../src/contrato/documento-contrato.service';
import { type AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { Escenario } from './helpers/escenario';

interface ConRuta {
  asegurarRutaDelContrato(...datos: unknown[]): Promise<void>;
}

/**
 * Lo que encontró la segunda corrida completa de H9: guardar el original y anotar su ruta en el contrato son dos pasos, y sin
 * ruta el original parece corregido. Quien leía en medio hacía otro «original» igual.
 */
describe('Hacer los documentos de un contrato dos veces a la vez (BK3 H9)', () => {
  let prueba: AppDePrueba;
  let e: Escenario;

  beforeAll(async () => {
    prueba = await levantarApp();
    e = await Escenario.crear(prueba.app);
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(() => prueba.cerrar());

  it('quien llega entre el original y su ruta no hace otro original', async () => {
    const servicio = prueba.app.get(DocumentoContratoService, {
      strict: false,
    });
    const { id } = await e.contrato();
    // Como si nunca se hubiera podido hacer.
    await prueba.prisma.documentoContrato.deleteMany({
      where: { contrato_id: id },
    });
    await prueba.prisma.contrato.update({
      where: { id },
      data: { pdf_contrato_ruta: null },
    });

    const interno = servicio as unknown as ConRuta;
    const anotar = interno.asegurarRutaDelContrato.bind(
      servicio,
    ) as ConRuta['asegurarRutaDelContrato'];
    let llegoAlMedio = () => {};
    const enMedio = new Promise<void>((listo) => (llegoAlMedio = listo));
    jest
      .spyOn(interno, 'asegurarRutaDelContrato')
      .mockImplementation(async (...datos) => {
        llegoAlMedio();
        await new Promise((listo) => setTimeout(listo, 400));
        await anotar(...datos);
      });

    const primera = servicio.generarFaltantes(id);
    await enMedio;
    const segunda = servicio.generarFaltantes(id);
    const [una, otra] = await Promise.all([primera, segunda]);

    expect(una.generados).toEqual([{ tipo: 'CONTRATO_ORIGINAL', version: 1 }]);
    expect(otra).toMatchObject({ generados: [], ya_existian: 1, fallo: null });
    expect(
      await prueba.prisma.documentoContrato.count({
        where: { contrato_id: id },
      }),
    ).toBe(1);
  });
});
