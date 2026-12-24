import type {
  MiParteDto,
  ReglaDelInquilinoDto,
  ReglaRepartoDto,
  RepartoDto,
  VistaPreviaRepartoDto,
} from '../src/servicio/reparto/dto/reparto.dto';
import type { AlDiaDto } from '../src/servicio/dto/servicio.dto';
import { AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { archivoDePrueba } from './helpers/archivos.helper';
import {
  autenticarInquilino,
  crearContrato,
} from './helpers/crear-datos.helper';
import { Escenario, idDe } from './helpers/escenario';
import { primerDiaDelMes } from './helpers/fechas.helper';

const cuerpo = <T>(respuesta: { body: unknown }) => respuesta.body as T;
const codigoDe = (respuesta: { body: unknown }) =>
  (respuesta.body as { codigo: string }).codigo;
const mes = (n = 0) => primerDiaDelMes(n).slice(0, 7);

interface Vecino {
  id: string;
  token: string;
  unidadId: string;
  nombreUnidad: string;
  persona: string;
}

describe('El recibo que se reparte (BK1 F10)', () => {
  let entorno: AppDePrueba;
  let e: Escenario;
  let inmuebleId: string;
  let ana: Vecino;
  let beto: Vecino;
  let consecutivo = 0;

  beforeAll(async () => {
    entorno = await levantarApp();
  });
  afterAll(() => entorno.cerrar());

  async function unidadNueva(nombre: string) {
    const id = idDe(
      await e
        .post(`/inmuebles/${inmuebleId}/unidades`, {
          nombre,
          tipo: 'APARTAMENTO',
          canon_base_centavos: 100_000_000,
          uso_permitido: 'RESIDENCIAL',
          numero_habitaciones: 2,
          numero_banos: 1,
          metros_cuadrados: 50,
          ocupantes_maximos: 9,
          acepta_mascotas: true,
        })
        .expect(201),
    );
    await e
      .post(`/inmuebles/${inmuebleId}/unidades/${id}/servicios`, {
        servicios: [{ servicio: 'AGUA', modo: 'SE_REPARTE' }],
      })
      .expect(200);
    return id;
  }

  async function vecino(nombreUnidad: string, persona: string) {
    consecutivo += 1;
    const unidadId = await unidadNueva(nombreUnidad);
    const contrato = await crearContrato(entorno.app, e.token, unidadId, '', {
      inquilino_id: undefined,
      inquilino_nuevo: {
        nombre: persona,
        cedula: String(70_000_000 + consecutivo),
        telefono: '3114567890',
      },
    });
    const token = await autenticarInquilino(
      entorno.app,
      contrato.codigo_acceso?.codigo ?? '',
      `reparto-${consecutivo}@correo.com`,
    );
    return { id: contrato.id, token, unidadId, nombreUnidad, persona };
  }

  beforeEach(async () => {
    e = await Escenario.crear(entorno.app);
    inmuebleId = idDe(
      await e
        .post('/inmuebles', {
          direccion: 'Calle 45 # 6-78',
          ciudad: 'Tunja',
          estrato: 3,
          matricula_inmobiliaria: `RE-${consecutivo}`,
        })
        .expect(201),
    );
    ana = await vecino('Apto Girasol', 'Eustaquia Valderrama');
    beto = await vecino('Apto Magnolia', 'Hermenegildo Zapata');
  });

  const regla = (
    metodo: string,
    pesos: [Vecino | null, number][],
    extra: object = {},
  ) => ({
    servicio: 'AGUA',
    metodo,
    participantes: participantes(pesos),
    ...extra,
  });
  const participantes = (pesos: [Vecino | null, number][]) =>
    pesos.map(([v, peso]) => ({ unidad_id: v?.unidadId, peso }));
  const guardarRegla = (datos: object) =>
    e.post(`/inmuebles/${inmuebleId}/reglas-reparto`, datos);
  const factura = async (valor = 12_000_000, extra: object = {}) =>
    idDe(
      await e
        .post(`/inmuebles/${inmuebleId}/facturas-servicio`, {
          servicio: 'AGUA',
          mes: mes(),
          valor_centavos: valor,
          ...extra,
        })
        .expect(201),
    );
  const previa = async (id: string, ajuste: object = {}) =>
    cuerpo<VistaPreviaRepartoDto>(
      await e
        .post(`/facturas-servicio/${id}/reparto/vista-previa`, ajuste)
        .expect(200),
    );
  const enviar = async (id: string, ajuste: object = {}) =>
    cuerpo<RepartoDto>(
      await e
        .post(`/facturas-servicio/${id}/reparto`, {
          ...ajuste,
          huella: (await previa(id, ajuste)).huella,
        })
        .expect(200),
    );
  const ver = async (id: string) =>
    cuerpo<RepartoDto>(
      await e.get(`/facturas-servicio/${id}/reparto`).expect(200),
    );
  const partesDe = async (v: Vecino) =>
    cuerpo<MiParteDto[]>(
      await e.get(`/inquilino/contratos/${v.id}/partes`, v.token).expect(200),
    );
  const parteDe = async (v: Vecino) => (await partesDe(v))[0];
  const deQuien = (reparto: RepartoDto, v: Vecino | null) =>
    reparto.partes.find((p) => p.contrato_id === (v?.id ?? null))!;
  const comoInquilino = (v: Vecino, parte: string, que: string, datos = {}) =>
    e.post(
      `/inquilino/contratos/${v.id}/partes/${parte}/${que}`,
      datos,
      v.token,
    );
  const agua = async (v: Vecino) =>
    cuerpo<AlDiaDto>(
      await e.get(`/inquilino/contratos/${v.id}/al-dia`, v.token).expect(200),
    ).servicios[0];
  const alertasDe = async (v: Vecino) =>
    (
      await entorno.prisma.alerta.findMany({
        where: { contrato_id: v.id, inquilino_id: { not: null } },
        orderBy: { creado_en: 'asc' },
      })
    ).map((a) => a.tipo);
  const repartido = async (valor?: number) => {
    await guardarRegla(
      regla('PERSONAS', [
        [ana, 3],
        [beto, 5],
      ]),
    ).expect(200);
    const id = await factura(valor);
    await enviar(id);
    return id;
  };

  describe('la regla', () => {
    it('rige hacia adelante, avisa a quienes participan y repetirla no hace nada', async () => {
      const hoy = regla('PERSONAS', [
        [ana, 3],
        [beto, 5],
        [null, 1],
      ]);
      for (let i = 0; i < 2; i += 1) await guardarRegla(hoy).expect(200);
      expect(await alertasDe(ana)).toEqual(['REGLA_REPARTO_CAMBIADA']);
      const reglas = cuerpo<ReglaRepartoDto[]>(
        await guardarRegla(
          regla(
            'PARTES_IGUALES',
            [
              [ana, 1],
              [beto, 1],
            ],
            { desde: mes(1) },
          ),
        ).expect(200),
      );
      expect(
        reglas.map((r) => [r.version, r.metodo, r.desde, r.rige_hoy]),
      ).toEqual([
        [1, 'PERSONAS', mes(), true],
        [2, 'PARTES_IGUALES', mes(1), false],
      ]);
      // La factura de este mes va con la de este mes.
      expect((await previa(await factura())).metodo).toBe('PERSONAS');

      const mias = await e
        .get(`/inquilino/contratos/${ana.id}/reglas-reparto`, ana.token)
        .expect(200);
      expect(cuerpo<ReglaDelInquilinoDto[]>(mias)[0].participantes).toEqual([
        { quien: 'TU', peso: 3 },
        { quien: 'OTRA_UNIDAD', peso: 5 },
        { quien: 'QUIEN_ARRIENDA', peso: 1 },
      ]);
      sinNadaDeOtros(mias.text, beto);
    });

    it('rechaza lo que no cuadra', async () => {
      const mal = async (datos: object, estado = 400) =>
        codigoDe(await guardarRegla(datos).expect(estado));
      expect(
        await mal(
          regla('PORCENTAJE', [
            [ana, 33.33],
            [beto, 66.66],
          ]),
        ),
      ).toBe('PORCENTAJES_NO_SUMAN_100');
      expect(await mal(regla('PERSONAS', [[ana, 1.5]]))).toBe(
        'PERSONAS_INVALIDAS',
      );
      expect(await mal(regla('PERSONAS', [[null, 1]]))).toBe('SIN_UNIDADES');
      expect(await mal(regla('PERSONAS', [[ana, 1]], { desde: mes(-1) }))).toBe(
        'MES_PASADO',
      );
      expect(
        await mal(
          regla('PERSONAS', [[ana, 1]], { servicio: 'ADMINISTRACION' }),
        ),
      ).toBe('ADMINISTRACION_NO_SE_REPARTE');
      expect(
        await mal(regla('PERSONAS', [[ana, 1]], { servicio: 'LUZ' }), 409),
      ).toBe('SERVICIO_NO_CORRESPONDE');
      expect(
        await mal(
          regla('PERSONAS', [
            [ana, 1],
            [ana, 2],
          ]),
        ),
      ).toBe('VALIDACION');
      await guardarRegla(
        regla('PORCENTAJE', [
          [ana, 33.33],
          [beto, 66.67],
        ]),
      ).expect(200);
    });
  });

  describe('repartir', () => {
    it.each([
      ['PERSONAS', [3, 5, 1], 10_000_001],
      ['PARTES_IGUALES', [1, 1, 1], 10_000_000],
      ['PORCENTAJE', [33.33, 33.33, 33.34], 9_999_999],
    ])(
      '%s: la suma es exactamente la factura y la deuda vieja no se reparte',
      async (metodo, pesos, valor) => {
        await guardarRegla(
          regla(metodo, [
            [ana, pesos[0]],
            [beto, pesos[1]],
            [null, pesos[2]],
          ]),
        ).expect(200);
        const id = await factura(valor, { deuda_anterior_centavos: 900_000 });
        const vista = await previa(id);
        expect(vista.partes.reduce((s, p) => s + p.valor_centavos, 0)).toBe(
          valor,
        );
        expect(vista.partes.map((p) => p.peso)).toEqual(pesos);
        expect(vista.deuda_anterior_centavos).toBe(900_000);
        // Ver no manda nada.
        expect(await partesDe(ana)).toEqual([]);
        const enviado = await enviar(id);
        expect(enviado.partes.map((p) => p.valor_centavos)).toEqual(
          vista.partes.map((p) => p.valor_centavos),
        );
      },
    );

    it('mandarlo dos veces, o al tiempo, no cobra dos veces', async () => {
      await guardarRegla(
        regla('PERSONAS', [
          [ana, 3],
          [beto, 5],
        ]),
      ).expect(200);
      const id = await factura();
      const { huella } = await previa(id);
      const juntas = await Promise.all(
        [1, 2, 3].map(() =>
          e.post(`/facturas-servicio/${id}/reparto`, { huella }),
        ),
      );
      expect(juntas.map((r) => r.status)).toEqual([200, 200, 200]);
      expect((await ver(id)).version).toBe(1);
      expect(await partesDe(ana)).toHaveLength(1);
      expect(
        (await alertasDe(ana)).filter((t) => t === 'PARTE_ENVIADA'),
      ).toHaveLength(1);
      expect(
        await entorno.prisma.parteFactura.count({
          where: { reparto: { factura_id: id } },
        }),
      ).toBe(2);
    });

    it('si algo cambió desde la vista previa no manda nada', async () => {
      await guardarRegla(
        regla('PERSONAS', [
          [ana, 3],
          [beto, 5],
        ]),
      ).expect(200);
      const id = await factura();
      const { huella } = await previa(id);
      await guardarRegla(
        regla('PERSONAS', [
          [ana, 4],
          [beto, 5],
        ]),
      ).expect(200);
      expect(
        codigoDe(
          await e
            .post(`/facturas-servicio/${id}/reparto`, { huella })
            .expect(409),
        ),
      ).toBe('REPARTO_CAMBIO');
      await e.get(`/facturas-servicio/${id}/reparto`).expect(404);
    });

    describe('una unidad sin arriendo ese mes', () => {
      let sola: string;
      beforeEach(async () => {
        sola = await unidadNueva('Apto Vacío');
      });
      const conVacia = (
        metodo: string,
        pesos: [Vecino | null, number][],
        vacia: number,
      ) => ({
        ...regla(metodo, pesos),
        participantes: [
          ...participantes(pesos),
          { unidad_id: sola, peso: vacia },
        ],
      });
      const resumen = ({ partes }: VistaPreviaRepartoDto) =>
        partes.map((p) => [p.unidad, p.peso, p.valor_centavos]);
      const vacio = (asume: boolean) => [
        {
          unidad: 'Apto Vacío',
          motivo: 'SIN_ARRIENDO',
          la_asume_quien_arrienda: asume,
        },
      ];

      it('por personas no cuenta: ahí no vive nadie', async () => {
        // La de 4 está vacía: la de 3 paga todo.
        await guardarRegla(conVacia('PERSONAS', [[ana, 3]], 4)).expect(200);
        const vista = await previa(await factura());
        expect(vista.no_participan).toEqual(vacio(false));
        expect(resumen(vista)).toEqual([[ana.nombreUnidad, 3, 12_000_000]]);
        // Nunca tuvo arriendo: se puede eliminar aunque esté en la regla.
        await e
          .eliminar(`/inmuebles/${inmuebleId}/unidades/${sola}`)
          .expect(200);
      });

      it('50 y 50: la otra paga 50 y quien arrienda, 50; quien vive ahí lo ve sin saber cuál unidad', async () => {
        await guardarRegla(conVacia('PORCENTAJE', [[ana, 50]], 50)).expect(200);
        const id = await factura();
        const vista = await previa(id);
        expect(vista.no_participan).toEqual(vacio(true));
        expect(resumen(vista)).toEqual([
          [ana.nombreUnidad, 50, 6_000_000],
          [null, 50, 6_000_000],
        ]);
        await enviar(id);
        const mias = await e
          .get(`/inquilino/contratos/${ana.id}/partes`, ana.token)
          .expect(200);
        expect(cuerpo<MiParteDto[]>(mias)[0]).toMatchObject({
          peso: 50,
          valor_centavos: 6_000_000,
          calculo: '50 % de $120.000 son $60.000.',
          participantes: [
            { quien: 'TU', peso: 50 },
            { quien: 'QUIEN_ARRIENDA', peso: 50 },
          ],
        });
        expect(mias.text).not.toContain('Apto Vacío');
        expect(mias.text).not.toContain(sola);
      });

      it('partes iguales: se suma a la que quien arrienda ya tenía', async () => {
        await guardarRegla(
          conVacia(
            'PARTES_IGUALES',
            [
              [ana, 1],
              [beto, 1],
              [null, 1],
            ],
            1,
          ),
        ).expect(200);
        const vista = await previa(await factura());
        expect(vista.no_participan).toEqual(vacio(true));
        expect(resumen(vista)).toEqual([
          [ana.nombreUnidad, 1, 3_000_000],
          [beto.nombreUnidad, 1, 3_000_000],
          [null, 2, 6_000_000],
        ]);
      });

      it('si ese mes el servicio no se repartía, sigue sin contar en ningún método', async () => {
        const id = await factura();
        for (const metodo of ['PORCENTAJE', 'PARTES_IGUALES', 'PERSONAS']) {
          await entorno.prisma.servicioUnidad.updateMany({
            where: { unidad_id: beto.unidadId },
            data: { modo: 'SE_REPARTE' },
          });
          await guardarRegla(
            regla(metodo, [
              [ana, 50],
              [beto, 50],
            ]),
          ).expect(200);
          await entorno.prisma.servicioUnidad.updateMany({
            where: { unidad_id: beto.unidadId },
            data: { modo: 'QUIEN_VIVE_AHI' },
          });
          const vista = await previa(id);
          expect(vista.no_participan).toEqual([
            {
              unidad: beto.nombreUnidad,
              motivo: 'NO_SE_REPARTE',
              la_asume_quien_arrienda: false,
            },
          ]);
          expect(vista.partes.map((p) => p.valor_centavos)).toEqual([
            12_000_000,
          ]);
        }
      });

      it('un reparto de antes no cambia solo, y su reclamo se puede responder', async () => {
        await guardarRegla(conVacia('PORCENTAJE', [[ana, 50]], 50)).expect(200);
        const ids = [await factura(), await factura(9_000_000)];
        for (const id of ids) {
          await enviar(id);
          // Como quedaba antes: la otra unidad pagaba todo y quien arrienda no salía.
          const { id: reparto } =
            await entorno.prisma.repartoFactura.findFirstOrThrow({
              where: { factura_id: id },
            });
          await entorno.prisma.parteFactura.deleteMany({
            where: { reparto_id: reparto, contrato_id: null },
          });
          const { valor_centavos } =
            await entorno.prisma.facturaServicio.findUniqueOrThrow({
              where: { id },
            });
          await entorno.prisma.parteFactura.updateMany({
            where: { reparto_id: reparto },
            data: { valor_centavos },
          });
          await entorno.prisma.repartoFactura.update({
            where: { id: reparto },
            data: { huella: `de-antes-${id}` },
          });
        }
        const viejas = await partesDe(ana);
        expect(viejas.map((p) => p.valor_centavos).sort()).toEqual([
          12_000_000, 9_000_000,
        ]);
        for (const p of viejas) {
          await comoInquilino(ana, p.id, 'reclamo', {
            motivo: 'VALOR_NO_COINCIDE',
          }).expect(200);
        }
        const [aceptar, rechazar] = ids;
        const reclamoDe = async (id: string) =>
          deQuien(await ver(id), ana).reclamos[0].id;

        const { huella, cambia } = await previa(aceptar);
        expect(cambia).toBe(true);
        const nuevo = cuerpo<RepartoDto>(
          await e
            .post(`/reclamos-parte/${await reclamoDe(aceptar)}/aceptar`, {
              huella,
            })
            .expect(200),
        );
        expect(deQuien(nuevo, ana).valor_centavos).toBe(6_000_000);
        expect(deQuien(nuevo, null).valor_centavos).toBe(6_000_000);

        const igual = cuerpo<RepartoDto>(
          await e
            .post(`/reclamos-parte/${await reclamoDe(rechazar)}/rechazar`, {
              explicacion: 'Así se había acordado.',
            })
            .expect(200),
        );
        expect(igual.version).toBe(1);
        expect(deQuien(igual, ana).valor_centavos).toBe(9_000_000);
      });
    });

    it('sin regla lo dice, y una factura de una sola unidad no se reparte', async () => {
      const id = await factura();
      const ruta = `/facturas-servicio/${id}/reparto/vista-previa`;
      expect(codigoDe(await e.post(ruta).expect(409))).toBe('SIN_REGLA');
      expect(
        codigoDe(await e.post(ruta, { metodo: 'PERSONAS' }).expect(400)),
      ).toBe('AJUSTE_INCOMPLETO');
      const vista = await previa(id, {
        metodo: 'PERSONAS',
        participantes: participantes([
          [ana, 1],
          [beto, 1],
        ]),
      });
      expect(vista.partes).toHaveLength(2);
    });
  });

  describe('lo que ve quien vive ahí', () => {
    it('la factura, su parte y la cuenta; de los demás solo el peso', async () => {
      await repartido();
      const respuesta = await e
        .get(`/inquilino/contratos/${ana.id}/partes?mes=${mes()}`, ana.token)
        .expect(200);
      const [mia] = cuerpo<MiParteDto[]>(respuesta);
      expect(mia).toMatchObject({
        valor_centavos: 4_500_000,
        estado: 'POR_DAR',
        calculo: '3 de 8 personas de $120.000 son $45.000.',
        participantes: [
          { quien: 'TU', peso: 3 },
          { quien: 'OTRA_UNIDAD', peso: 5 },
        ],
      });
      expect(mia.factura.valor_centavos).toBe(12_000_000);
      sinNadaDeOtros(respuesta.text, beto);
      const deBeto = (await parteDe(beto)).id;
      expect(respuesta.text).not.toContain(deBeto);
      // Ni con el id de la parte de otra unidad.
      await comoInquilino(ana, deBeto, 'dada').expect(404);
      await comoInquilino(ana, deBeto, 'reclamo', {
        motivo: 'YA_LA_DI',
      }).expect(404);
      await e
        .get(`/inquilino/contratos/${beto.id}/partes`, ana.token)
        .expect(404);
    });

    it('si dice que ya la dio queda por confirmar, y solo al recibirla cuenta', async () => {
      const id = await repartido();
      expect(await agua(ana)).toMatchObject({
        estado: 'FALTA',
        valor_centavos: 4_500_000,
      });
      const parte = await parteDe(ana);
      const dada = cuerpo<MiParteDto>(
        await comoInquilino(ana, parte.id, 'dada', {
          medio: 'TRANSFERENCIA',
        }).expect(200),
      );
      expect(dada).toMatchObject({
        estado: 'DICE_QUE_DIO',
        entregado_centavos: 0,
        medio: 'TRANSFERENCIA',
      });
      expect(await agua(ana)).toMatchObject({
        estado: 'POR_CONFIRMAR',
        dicho_por: 'INQUILINO',
      });
      expect(
        codigoDe(await comoInquilino(ana, parte.id, 'dada').expect(409)),
      ).toBe('PARTE_NO_ESTA_POR_DAR');
      await e.post(`/partes-factura/${parte.id}/no-recibida`).expect(200);
      expect((await parteDe(ana)).estado).toBe('POR_DAR');
      await comoInquilino(ana, parte.id, 'dada').expect(200);
      await e.post(`/partes-factura/${parte.id}/recibida`).expect(200);
      expect(await agua(ana)).toMatchObject({ estado: 'PAGADO' });
      expect(
        codigoDe(
          await e.post(`/partes-factura/${parte.id}/recibida`).expect(409),
        ),
      ).toBe('PARTE_YA_RECIBIDA');
      // Que alguien dé su parte no quiere decir que la empresa ya recibió la plata.
      expect((await ver(id)).factura.estado).toBe('FALTA');
    });
  });

  describe('rehacer', () => {
    it('crea otra versión, conserva la anterior y lo entregado; solo muestra la diferencia', async () => {
      const id = await repartido();
      const parte = await parteDe(ana);
      await e
        .post(`/partes-factura/${parte.id}/recibida`, { medio: 'EFECTIVO' })
        .expect(200);
      const ajuste = {
        metodo: 'PARTES_IGUALES',
        participantes: participantes([
          [ana, 1],
          [beto, 1],
        ]),
      };
      const vista = await previa(id, ajuste);
      expect(vista.cambia).toBe(true);
      expect(vista.partes[0]).toMatchObject({
        valor_anterior_centavos: 4_500_000,
        valor_centavos: 6_000_000,
        entregado_centavos: 4_500_000,
        diferencia_centavos: 1_500_000,
      });
      const nuevo = await enviar(id, ajuste);
      expect(nuevo.version).toBe(2);
      expect(deQuien(nuevo, ana)).toMatchObject({
        estado: 'POR_DAR',
        entregado_centavos: 4_500_000,
        diferencia_centavos: 1_500_000,
      });
      expect(await parteDe(ana)).toMatchObject({
        version: 2,
        valor_anterior_centavos: 4_500_000,
        diferencia_centavos: 1_500_000,
      });
      const viejas = await entorno.prisma.parteFactura.findMany({
        where: { reparto: { factura_id: id, version: 1 } },
        orderBy: { orden: 'asc' },
      });
      expect(viejas.map((p) => p.valor_centavos)).toEqual([
        4_500_000, 7_500_000,
      ]);
      expect((await alertasDe(beto)).slice(-1)).toEqual(['PARTE_CAMBIO']);
      // Sobre la versión vieja ya no se hace nada.
      expect(
        codigoDe(await comoInquilino(ana, parte.id, 'dada').expect(409)),
      ).toBe('REPARTO_CAMBIO');
      // Lo que falta es la diferencia, no todo otra vez.
      const actual = await parteDe(ana);
      await comoInquilino(ana, actual.id, 'dada').expect(200);
      await e.post(`/partes-factura/${actual.id}/recibida`).expect(200);
      expect(await parteDe(ana)).toMatchObject({
        estado: 'RECIBIDA',
        entregado_centavos: 6_000_000,
        diferencia_centavos: 0,
      });
    });

    it('sacar a quien ya dio algo no borra lo que entregó', async () => {
      const id = await repartido();
      await e
        .post(`/partes-factura/${(await parteDe(ana)).id}/recibida`)
        .expect(200);
      const nuevo = await enviar(id, {
        metodo: 'PERSONAS',
        participantes: participantes([[beto, 1]]),
      });
      expect(deQuien(nuevo, ana)).toMatchObject({
        valor_centavos: 0,
        entregado_centavos: 4_500_000,
        diferencia_centavos: -4_500_000,
      });
      expect(nuevo.partes.reduce((s, p) => s + p.valor_centavos, 0)).toBe(
        12_000_000,
      );
    });

    it('anular la factura avisa a quienes tenían parte y sale del tablero', async () => {
      const id = await repartido();
      await e
        .post(`/facturas-servicio/${id}/anular`, {
          motivo: 'OTRO',
          mensaje: `Era de ${beto.persona}`,
        })
        .expect(200);
      expect((await alertasDe(ana)).slice(-1)).toEqual(['PARTE_CAMBIO']);
      expect((await agua(ana)).estado).toBe('SIN_RECIBO');
      const respuesta = await e
        .get(`/inquilino/contratos/${ana.id}/partes`, ana.token)
        .expect(200);
      expect(
        cuerpo<MiParteDto[]>(respuesta)[0].factura.anulada_en,
      ).not.toBeNull();
      sinNadaDeOtros(respuesta.text, beto);
      expect(
        codigoDe(
          await comoInquilino(ana, (await parteDe(ana)).id, 'dada').expect(409),
        ),
      ).toBe('FACTURA_ANULADA');
      await e.post(`/facturas-servicio/${id}/reparto/vista-previa`).expect(409);
    });
  });

  describe('reclamo', () => {
    const reclamar = async (v: Vecino) => {
      const parte = await parteDe(v);
      return cuerpo<MiParteDto>(
        await e
          .subir(
            `/inquilino/contratos/${v.id}/partes/${parte.id}/reclamo`,
            v.token,
          )
          .field('motivo', 'PERSONAS_EQUIVOCADAS')
          .field('texto', 'Somos dos')
          .attach('foto', archivoDePrueba('png', 'reclamo'), {
            filename: 'f.png',
            contentType: 'image/png',
          })
          .expect(200),
      );
    };

    it('su parte queda en espera; al aceptar cambia para todos y nadie sabe quién reclamó', async () => {
      const id = await repartido();
      const antesDeBeto = await alertasDe(beto);
      const mia = await reclamar(ana);
      expect(mia.estado).toBe('EN_RECLAMO');
      expect(mia.reclamos[0].foto_url).toBeTruthy();
      expect((await agua(ana)).estado).toBe('POR_CONFIRMAR');
      expect(
        codigoDe(
          await e.post(`/partes-factura/${mia.id}/recibida`).expect(409),
        ),
      ).toBe('PARTE_EN_RECLAMO');
      expect(
        codigoDe(
          await comoInquilino(ana, mia.id, 'reclamo', {
            motivo: 'YA_LA_DI',
          }).expect(409),
        ),
      ).toBe('PARTE_EN_RECLAMO');

      const reclamo = deQuien(await ver(id), ana).reclamos[0];
      const ruta = `/reclamos-parte/${reclamo.id}/aceptar`;
      const { huella: igual } = await previa(id);
      expect(codigoDe(await e.post(ruta, { huella: igual }).expect(409))).toBe(
        'REPARTO_SIN_CAMBIOS',
      );
      const ajuste = {
        metodo: 'PERSONAS',
        participantes: participantes([
          [ana, 2],
          [beto, 5],
        ]),
      };
      const vista = await previa(id, ajuste);
      const cambiado = cuerpo<RepartoDto>(
        await e.post(ruta, { ...ajuste, huella: vista.huella }).expect(200),
      );
      expect(cambiado.version).toBe(2);
      expect(deQuien(cambiado, ana)).toMatchObject({ estado: 'POR_DAR' });
      expect(await alertasDe(beto)).toEqual([...antesDeBeto, 'PARTE_CAMBIO']);

      const deBeto = await e
        .get(`/inquilino/contratos/${beto.id}/partes`, beto.token)
        .expect(200);
      expect(cuerpo<MiParteDto[]>(deBeto)[0]).toMatchObject({
        version: 2,
        reclamos: [],
      });
      expect(deBeto.text).not.toMatch(/Somos dos|PERSONAS_EQUIVOCADAS/);
      sinNadaDeOtros(deBeto.text, ana);
      const hechosDeBeto = await e
        .get(`/inquilino/contratos/${beto.id}/hechos`, beto.token)
        .expect(200);
      expect(hechosDeBeto.text).not.toMatch(/RECLAM/);
      expect(
        codigoDe(
          await e.post(ruta, { ...ajuste, huella: vista.huella }).expect(409),
        ),
      ).toBe('RECLAMO_YA_RESUELTO');
    });

    it('rechazarlo pide explicación, la parte vuelve a donde estaba y se puede leer por qué', async () => {
      const id = await repartido();
      await reclamar(ana);
      const { id: reclamo } = deQuien(await ver(id), ana).reclamos[0];
      const ruta = `/reclamos-parte/${reclamo}/rechazar`;
      expect(codigoDe(await e.post(ruta).expect(400))).toBe(
        'EXPLICACION_REQUERIDA',
      );
      await e
        .post(ruta, { explicacion: 'En el contrato dice tres' })
        .expect(200);
      expect(await parteDe(ana)).toMatchObject({
        estado: 'POR_DAR',
        version: 1,
        reclamos: [
          {
            resolucion: 'RECHAZADO',
            explicacion: 'En el contrato dice tres',
          },
        ],
      });
      expect((await alertasDe(ana)).slice(-1)).toEqual(['RECLAMO_RESPONDIDO']);
    });

    it('el motivo OTRO pide contar qué pasa', async () => {
      await repartido();
      expect(
        codigoDe(
          await comoInquilino(ana, (await parteDe(ana)).id, 'reclamo', {
            motivo: 'OTRO',
          }).expect(400),
        ),
      ).toBe('MENSAJE_REQUERIDO');
    });
  });

  it('otro arrendador no ve ni toca nada', async () => {
    const id = await repartido();
    const { id: parte } = await parteDe(ana);
    const otro = await Escenario.crear(entorno.app);
    const { huella } = await previa(id);
    await otro.get(`/inmuebles/${inmuebleId}/reglas-reparto`).expect(404);
    await otro
      .post(
        `/inmuebles/${inmuebleId}/reglas-reparto`,
        regla('PERSONAS', [[ana, 1]]),
      )
      .expect(404);
    await otro.get(`/facturas-servicio/${id}/reparto`).expect(404);
    await otro.post(`/facturas-servicio/${id}/reparto`, { huella }).expect(404);
    await otro.post(`/partes-factura/${parte}/recibida`).expect(404);
    await otro
      .post(`/reclamos-parte/${parte}/rechazar`, { explicacion: 'x y z' })
      .expect(404);
  });

  function sinNadaDeOtros(texto: string, otro: Vecino) {
    for (const dato of [
      otro.id,
      otro.unidadId,
      otro.nombreUnidad,
      otro.persona,
    ]) {
      expect(texto).not.toContain(dato);
    }
  }
});
