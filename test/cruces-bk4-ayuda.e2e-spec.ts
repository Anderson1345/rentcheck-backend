import { Ayudante } from './ayudante.datos';
import { AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { crearInmueble } from './helpers/crear-datos.helper';
import { Escenario } from './helpers/escenario';
import { enDias } from './helpers/fechas.helper';
import { limpiarBd } from './helpers/limpiar-bd';

interface ContratoVisto {
  id: string;
  inquilino_id?: string | null;
  inquilino: { id: string | null };
  codigo_acceso?: unknown;
}

/** Lo que encontró la revisión entre agentes sobre quien ayuda y los documentos (BK4 J7). */
describe('Cruces de la etapa 6: quien ayuda (BK4 J7)', () => {
  let prueba: AppDePrueba;
  let dueno: Escenario;

  beforeAll(async () => {
    prueba = await levantarApp();
  });
  beforeEach(async () => {
    await limpiarBd(prueba.prisma);
    dueno = await Escenario.crear(prueba.app);
  });
  afterAll(() => prueba.cerrar());

  const NUMERO = '71234098';
  const persona = (cedula: string, tipo_documento?: string) => ({
    nombre: 'Fermin Zubizarreta',
    telefono: '3114567890',
    cedula,
    ...(tipo_documento ? { tipo_documento } : {}),
  });

  describe('quien ayuda no averigua el documento de nadie probando', () => {
    it('otro contrato con ese número no dice que es la misma persona', async () => {
      await dueno.contrato({ inquilino_nuevo: persona(NUMERO, 'CE') });
      const paola = await Ayudante.crear(prueba.app, dueno, ['CONTRATOS']);
      const libre = await crearInmueble(prueba.app, dueno.token, 'LIBRE');
      const creado = (
        await paola
          .post('/contratos', {
            unidad_id: libre.unidades[0].id,
            inquilino_nuevo: persona(NUMERO, 'CE'),
            tipo_plantilla: 'VIVIENDA_URBANA_LEY_820',
            canon_centavos: 1_000_000,
            dia_pago: 5,
            forma_pago: 'Transferencia',
            fecha_inicio: enDias(0),
            fecha_fin: enDias(365),
            confirmar_supera_tope: true,
          })
          .expect(201)
      ).body as ContratoVisto;
      const lista = (await paola.get('/contratos').expect(200))
        .body as ContratoVisto[];
      const uno = (await paola.get(`/contratos/${creado.id}`).expect(200))
        .body as ContratoVisto;
      const vistos = [creado, uno, ...lista].flatMap((c) => [
        c.inquilino.id,
        c.inquilino_id ?? null,
      ]);
      expect(new Set(vistos)).toEqual(new Set([null]));
      // Al dueño le sigue saliendo.
      const suyos = (await dueno.get('/contratos').expect(200))
        .body as ContratoVisto[];
      expect(suyos[0].inquilino.id).toBe(suyos[1].inquilino.id);
      expect(suyos[0].inquilino.id).toEqual(expect.any(String));
    });

    it('corregir con el número que ya está responde igual que con otro', async () => {
      const paola = await Ayudante.crear(prueba.app, dueno, ['CONTRATOS']);
      const claves = async (cedula: string) => {
        const { id } = await dueno.contrato({
          inquilino_nuevo: persona(NUMERO),
        });
        const r = await paola
          .patch(`/contratos/${id}/inquilino`, { cedula })
          .expect(200);
        await prueba.prisma.contrato.update({
          where: { id },
          data: { estado: 'CANCELADO' },
        });
        return Object.keys(r.body as object).sort();
      };
      expect(await claves(NUMERO)).toEqual(await claves('71234099'));
    });

    it('el tipo solo, sin el número, da siempre el mismo error y no cambia nada', async () => {
      const paola = await Ayudante.crear(prueba.app, dueno, ['CONTRATOS']);
      const respuestas = new Set<string>();
      for (const [numero, tipo] of [
        [NUMERO, 'CC'],
        ['345678', 'CE'],
        ['AB12345', 'PASAPORTE'],
        ['890903938-8', 'NIT'],
      ]) {
        const { id } = await dueno.contrato({
          inquilino_nuevo: persona(numero, tipo),
        });
        for (const tipo_documento of ['CC', 'NIT', 'PASAPORTE']) {
          const r = await paola.patch(`/contratos/${id}/inquilino`, {
            tipo_documento,
          });
          respuestas.add(`${r.status} ${r.text}`);
        }
        const r = await paola.patch(`/contratos/${id}/inquilino`, {
          cedula: 'XY98765',
        });
        respuestas.add(`${r.status} ${(r.body as { codigo: string }).codigo}`);
        expect(
          await prueba.prisma.contrato.findUniqueOrThrow({
            where: { id },
            select: { inquilino_cedula: true, inquilino_tipo_documento: true },
          }),
        ).toEqual({ inquilino_cedula: numero, inquilino_tipo_documento: tipo });
      }
      expect([...respuestas]).toHaveLength(2);
    });
  });

  it('si se cierra la cuenta de quien ayudaba, su nombre no sigue en los avisos del dueño', async () => {
    const paola = await Ayudante.crear(prueba.app, dueno, ['PAGOS'], 'Paola');
    await paola.cuenta
      .post('/cuenta/baja', { contrasena: 'clave123', entiendo: true })
      .expect(200);
    for (const ruta of ['/alertas/feed', '/alertas', '/cuenta/mis-datos']) {
      expect((await dueno.get(ruta).expect(200)).text).not.toContain('Paola');
    }
  });

  it('corregir un contrato del dueño no le da a quien ayuda un código para entrar a sus papeles', async () => {
    const { id } = await dueno.contrato({ inquilino_nuevo: persona(NUMERO) });
    const paola = await Ayudante.crear(prueba.app, dueno, ['CONTRATOS']);
    const codigo = () =>
      prueba.prisma.codigoAcceso.findUniqueOrThrow({
        where: { contrato_id: id },
        select: { codigo: true },
      });
    const antes = await codigo();
    const r = await paola
      .patch(`/contratos/${id}/inquilino`, { cedula: '71234099' })
      .expect(200);
    expect(r.text).not.toMatch(/RC-|codigo_acceso/);
    // El anterior dejó de servir y el nuevo lo tiene el dueño.
    const nuevo = await codigo();
    expect(nuevo).not.toEqual(antes);
    expect((await dueno.get(`/contratos/${id}`).expect(200)).text).toContain(
      nuevo.codigo,
    );
  });
});
