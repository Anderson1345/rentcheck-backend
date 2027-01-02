import { Ayudante, codigoDe, montar, SECRETOS, TODOS } from './ayudante.datos';
import { PUEDE } from './ayudante-rutas.datos';
import { AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { archivoDePrueba } from './helpers/archivos.helper';
import { Escenario, idDe } from './helpers/escenario';
import { enDias } from './helpers/fechas.helper';
import { limpiarBd } from './helpers/limpiar-bd';
import { textoVisibleDelPdf } from './helpers/texto-pdf.helper';

interface Pago {
  id: string;
  lo_anoto: string | null;
  quien_anoto: string;
}

describe('Lo que hace quien ayuda (e2e, BK4 J3)', () => {
  let prueba: AppDePrueba;

  beforeAll(async () => {
    prueba = await levantarApp();
  });
  afterAll(() => prueba.cerrar());
  beforeEach(() => limpiarBd(prueba.prisma));

  const escriben = Object.values(PUEDE)
    .flat()
    .filter((ruta) => !ruta.startsWith('GET'));

  const delContrato = (id: string, clave?: string) => {
    const cuerpo = {
      monto_centavos: 1_000_000,
      fecha: enDias(0),
      medio: 'EFECTIVO',
    };
    return (quien: Ayudante | Escenario, cambios: object = {}) => {
      const peticion = quien.post(`/contratos/${id}/pagos`, {
        ...cuerpo,
        ...cambios,
      });
      return clave ? peticion.set('Idempotency-Key', clave) : peticion;
    };
  };

  it('cada cosa que hace queda a nombre del dueño y dice por cuál acceso, también con archivo', async () => {
    const { dueno, rutas } = await montar(prueba);
    const paola = await Ayudante.crear(prueba.app, dueno);
    for (const ruta of escriben) {
      const desde = await prueba.prisma.hecho.count();
      const r = await rutas[ruta](paola);
      expect(`${ruta} ${r.status < 300 ? 'bien' : r.text}`).toBe(
        `${ruta} bien`,
      );
      const nuevos = await prueba.prisma.hecho.findMany({
        orderBy: { secuencia: 'asc' },
        skip: desde,
        select: { actor: true, actor_id: true, ayudante_id: true, tipo: true },
      });
      const suyos = nuevos.filter((h) => h.actor === 'ARRENDADOR');
      expect(suyos.length).toBeGreaterThan(0);
      for (const h of suyos) {
        expect(h).toMatchObject({
          actor_id: dueno.arrendadorId,
          ayudante_id: paola.acceso,
        });
      }
      // El recibo lo emite el sistema, no ella.
      for (const h of nuevos.filter((x) => x.actor !== 'ARRENDADOR')) {
        expect(h).toMatchObject({ actor: 'SISTEMA', ayudante_id: null });
      }
    }
    const desde = await prueba.prisma.hecho.count();
    await rutas['POST /contratos/:id/avisos-cobro'](dueno);
    await rutas['POST /contratos/:id/arreglos'](dueno).expect(201);
    const [suyo] = await prueba.prisma.hecho.findMany({
      orderBy: { secuencia: 'asc' },
      skip: desde,
    });
    expect(suyo.ayudante_id).toBeNull();
  });

  it('si le quitan el acceso a mitad de cualquier operación, no queda nada a medias', async () => {
    const { dueno, rutas } = await montar(prueba);
    // Para que cancelar el aviso tenga qué cancelar.
    await rutas['POST /contratos/:id/aviso-no-renovacion'](dueno).expect(201);
    const { prisma, bucket } = prueba;
    const foto = async () => {
      const tablas = await prisma.$queryRaw<{ tablename: string }[]>`
        SELECT tablename FROM pg_tables WHERE schemaname = 'public'
          AND tablename NOT IN ('AccesoAyudante', '_prisma_migrations') ORDER BY 1`;
      const huellas: Record<string, string> = {};
      for (const { tablename } of tablas) {
        const [{ h }] = await prisma.$queryRawUnsafe<{ h: string }[]>(
          `SELECT coalesce(md5(string_agg(t::text, '|' ORDER BY t::text)), '') h FROM "${tablename}" t`,
        );
        huellas[tablename] = h;
      }
      return { huellas, archivos: [...bucket.archivos.keys()].sort() };
    };
    for (const ruta of escriben) {
      if (ruta === 'POST /contratos/:id/aviso-no-renovacion') {
        await rutas['POST /contratos/:id/cancelar-aviso-no-renovacion'](
          dueno,
        ).expect(201);
      }
      const paola = await Ayudante.crear(prueba.app, dueno);
      const antes = await foto();
      let salio = false;
      // La quitan (sin confirmar todavía) justo cuando la petición ya pasó el guardia.
      const pendiente = await prisma.$transaction(
        async (tx) => {
          await tx.accesoAyudante.update({
            where: { id: paola.acceso },
            data: { quitado_en: new Date(), quitado_por: 'DUENO' },
          });
          const respuesta = rutas[ruta](paola).then((r) => {
            salio = true;
            return r;
          });
          for (let i = 0; i < 200 && !salio; i += 1) {
            const [{ n }] = await tx.$queryRaw<{ n: number }[]>`
              SELECT count(*)::int n FROM pg_locks WHERE NOT granted`;
            if (n > 0) break;
            await new Promise((seguir) => setTimeout(seguir, 20));
          }
          expect(`${ruta} ${salio ? 'no esperó' : 'esperó'}`).toBe(
            `${ruta} esperó`,
          );
          // En un objeto: devolver la promesa haría esperar la respuesta antes de confirmar.
          return { respuesta };
        },
        { timeout: 15_000 },
      );
      const r = await pendiente.respuesta;
      expect([ruta, r.status, codigoDe(r)]).toEqual([
        ruta,
        404,
        'ACCESO_NO_ENCONTRADO',
      ]);
      expect([ruta, await foto()]).toEqual([ruta, antes]);
      if (ruta === 'POST /contratos/:id/aviso-no-renovacion') {
        await rutas[ruta](dueno).expect(201);
      }
    }
  }, 60_000);

  it('quitarla espera a lo que esté guardando, y eso queda completo', async () => {
    const { dueno, viejo, rutas } = await montar(prueba);
    const paola = await Ayudante.crear(prueba.app, dueno);
    const [pago, quitar] = await Promise.all([
      rutas['POST /contratos/:id/pagos'](paola),
      dueno.post(`/ayudantes/${paola.acceso}/quitar`),
    ]);
    expect(quitar.status).toBe(204);
    expect([201, 404]).toContain(pago.status);
    expect(
      await prueba.prisma.pago.count({
        where: { contrato_id: viejo.id, registrado_por: 'ARRENDADOR' },
      }),
    ).toBe(pago.status === 201 ? 1 : 0);
    await rutas['GET /pagos'](paola).expect(404);
  });

  describe('quién hizo qué', () => {
    it('el pago, la historia y el recibo dicen «Lo anotó Paola», a las dos partes, y nunca su correo ni su celular', async () => {
      const dueno = await Escenario.crear(prueba.app);
      const { id, inquilino } = await dueno.vinculado();
      const paola = await Ayudante.crear(prueba.app, dueno, ['PAGOS']);
      const suyo = (await delContrato(id)(paola).expect(201)).body as Pago;
      expect(suyo).toMatchObject({
        quien_anoto: 'ARRENDADOR',
        lo_anoto: 'Lo anotó Paola',
      });
      const propio = (
        await delContrato(id)(dueno, { monto_centavos: 5_000 }).expect(201)
      ).body as Pago;
      expect(propio.lo_anoto).toBeNull();
      const reportado = (await dueno.reportar({ id, inquilino }).expect(201))
        .body as Pago;
      expect(reportado.lo_anoto).toBeNull();
      await paola.patch(`/pagos/${reportado.id}/aprobar`).expect(200);

      const visto: unknown[] = [];
      for (const [ruta, token] of [
        ['/pagos', dueno.token],
        ['/pagos/mios', inquilino],
      ]) {
        const lista = (await dueno.get(ruta, token).expect(200)).body as Pago[];
        expect(
          Object.fromEntries(lista.map((p) => [p.id, p.lo_anoto])),
        ).toEqual({
          [suyo.id]: 'Lo anotó Paola',
          [propio.id]: null,
          [reportado.id]: null,
        });
        visto.push(lista);
      }
      for (const [ruta, token] of [
        [`/contratos/${id}/historia`, dueno.token],
        [`/inquilino/contratos/${id}/historia`, inquilino],
      ]) {
        const { items } = (await dueno.get(ruta, token).expect(200)).body as {
          items: { tipo: string; pago_id: string; lo_hizo: string | null }[];
        };
        const de = (tipo: string, pago: string) =>
          items.find((i) => i.tipo === tipo && i.pago_id === pago)?.lo_hizo;
        expect(de('PAGO_ANOTADO', suyo.id)).toBe('Lo anotó Paola');
        expect(de('PAGO_ANOTADO', propio.id)).toBeNull();
        expect(de('PAGO_REPORTADO', reportado.id)).toBeNull();
        expect(de('PAGO_APROBADO', reportado.id)).toBe('Lo hizo Paola');
        visto.push(items);
      }
      const { correo, telefono } =
        await prueba.prisma.arrendador.findUniqueOrThrow({
          where: { id: paola.cuenta.arrendadorId },
        });
      for (const privado of [correo, telefono, 'Ríos', paola.acceso]) {
        expect(JSON.stringify(visto)).not.toContain(privado);
      }

      const recibo = async (pagoId: string) => {
        const { ruta } = await prueba.prisma.documentoEmitido.findFirstOrThrow({
          where: { pago_id: pagoId },
        });
        return textoVisibleDelPdf(prueba.bucket.archivos.get(ruta)!);
      };
      const delAyudante = await recibo(suyo.id);
      expect(delAyudante).toContain('Rosalba Quintanilla');
      expect(delAyudante).toContain('Lo anotó Paola, en nombre del arrendador');
      expect(await recibo(propio.id)).toContain('Lo anotó el arrendador');
      const aprobado = await recibo(reportado.id);
      expect(aprobado).toContain('Lo anotó el inquilino');
      expect(aprobado).not.toContain('Paola');
    });

    it('si se cierra la cuenta de quien ayudaba, lo suyo sigue dicho sin su nombre', async () => {
      const dueno = await Escenario.crear(prueba.app);
      const { id } = await dueno.vinculado();
      const paola = await Ayudante.crear(prueba.app, dueno, ['PAGOS']);
      const pago = idDe(await delContrato(id)(paola).expect(201));
      await paola.cuenta
        .post('/cuenta/baja', { contrasena: 'clave123', entiendo: true })
        .expect(200);
      expect(
        (await dueno.get(`/pagos/${pago}`).expect(200)).body,
      ).toMatchObject({
        lo_anoto: 'Lo anotó alguien que le ayudaba a quien arrienda',
      });
    });
  });

  it('la clave de idempotencia de una persona no sirve para lo de otra', async () => {
    const dueno = await Escenario.crear(prueba.app);
    const { id } = await dueno.vinculado();
    const paola = await Ayudante.crear(prueba.app, dueno, ['PAGOS']);
    const lina = await Ayudante.crear(prueba.app, dueno, ['PAGOS'], 'Lina');
    const anotar = delContrato(id, 'la-misma-clave');
    const mismo = { periodo: undefined, confirmar_duplicado: true };
    const suyo = idDe(await anotar(paola, mismo).expect(201));
    const otraVez = await anotar(paola, mismo).expect(201);
    expect(otraVez.headers['idempotent-replayed']).toBe('true');
    expect(idDe(otraVez)).toBe(suyo);
    // Con otro cuerpo, la clave de otra persona no da 422: es otra clave.
    for (const quien of [lina, dueno]) {
      const r = await anotar(quien, { ...mismo, monto_centavos: 4_000 });
      expect(r.status).toBe(201);
      expect(r.headers['idempotent-replayed']).toBeUndefined();
      expect(idDe(r)).not.toBe(suyo);
    }
  });

  describe('lo que no puede, aunque la ruta sí', () => {
    const sinPermiso = async (
      peticion: ReturnType<Ayudante['post']>,
    ): Promise<void> => {
      expect(codigoDe(await peticion.expect(403))).toBe('NO_LO_PUEDES_HACER');
    };

    it('no escribe a dónde se paga, no cambia el depósito ni usa una conversación; los datos de recaudo salen de los del dueño', async () => {
      const { dueno, nuevo, libre, rutas } = await montar(prueba);
      const paola = await Ayudante.crear(prueba.app, dueno, ['CONTRATOS']);
      const contrato = {
        unidad_id: libre.unidades[0].id,
        inquilino_nuevo: {
          nombre: 'Alguien',
          cedula: SECRETOS.cedula_nueva,
          telefono: '3001112233',
        },
        tipo_plantilla: 'VIVIENDA_URBANA_LEY_820',
        canon_centavos: 1_000_000,
        dia_pago: 5,
        forma_pago: 'Transferencia',
        fecha_inicio: enDias(0),
        fecha_fin: enDias(365),
        confirmar_supera_tope: true,
      };
      await sinPermiso(
        paola.post('/contratos', { ...contrato, datos_recaudo: 'La mía' }),
      );
      await sinPermiso(
        paola.post('/contratos', {
          ...contrato,
          conversacion_id: '0b1f8c8e-8f5e-4d6c-9a1b-2c3d4e5f6a7b',
        }),
      );
      for (const cambio of [
        { datos_recaudo: 'La mía' },
        { deposito_centavos: 0 },
        { canon_centavos: 1_200_000, datos_recaudo: 'La mía' },
      ]) {
        await sinPermiso(paola.patch(`/contratos/${nuevo.id}`, cambio));
      }
      const creado = idDe(await rutas['POST /contratos'](paola).expect(201));
      const recaudo = async (id: string) =>
        (await prueba.prisma.contrato.findUniqueOrThrow({ where: { id } }))
          .datos_recaudo;
      expect(await recaudo(creado)).toBe(SECRETOS.recaudo);
      expect(await recaudo(nuevo.id)).toBe(SECRETOS.recaudo);
      // Para el dueño sigue siendo obligatorio.
      const sin = await dueno.post('/contratos', contrato).expect(400);
      expect(JSON.stringify(sin.body)).toContain('datos_recaudo');
    });

    it('sin contratos anteriores usa la llave del dueño y, si tampoco hay, lo dice', async () => {
      const dueno = await Escenario.crear(prueba.app);
      const paola = await Ayudante.crear(prueba.app, dueno, ['CONTRATOS']);
      const inmueble = (
        await dueno
          .post('/inmuebles', {
            direccion: 'Calle 1 # 2-3',
            ciudad: 'Tunja',
            matricula_inmobiliaria: '50C-1',
            estrato: 3,
          })
          .expect(201)
      ).body as { unidades: { id: string }[] };
      const crear = () =>
        paola.post('/contratos', {
          unidad_id: inmueble.unidades[0].id,
          inquilino_nuevo: {
            nombre: 'Alguien',
            cedula: '70111222',
            telefono: '3001112233',
          },
          tipo_plantilla: 'VIVIENDA_URBANA_LEY_820',
          canon_centavos: 1_000_000,
          dia_pago: 5,
          forma_pago: 'Transferencia',
          fecha_inicio: enDias(0),
          fecha_fin: enDias(365),
          confirmar_supera_tope: true,
        });
      expect(codigoDe(await crear().expect(409))).toBe(
        'FALTAN_DATOS_DE_RECAUDO',
      );
      await dueno
        .patch('/arrendadores/perfil', { llave_breb: 'rosalba-llave' })
        .expect(200);
      const creado = await crear().expect(201);
      expect(creado.text).not.toContain('rosalba-llave');
      expect(
        await prueba.prisma.contrato.findUniqueOrThrow({
          where: { id: idDe(creado) },
          select: { datos_recaudo: true },
        }),
      ).toEqual({ datos_recaudo: 'Llave Bre-B rosalba-llave' });
    });

    it('el tope legal no se puede averiguar probando valores: por debajo y por encima responde igual', async () => {
      const { dueno, nuevo, libre, viejo } = await montar(prueba);
      const paola = await Ayudante.crear(prueba.app, dueno, ['CONTRATOS']);
      const tope = Number(SECRETOS.tope);
      const respuestas = new Set<string>();
      for (const canon_centavos of [1_000, tope - 1, tope + 1, 2_000_000]) {
        for (const r of [
          await paola.patch(`/contratos/${nuevo.id}`, { canon_centavos }),
          await paola.post('/contratos', {
            unidad_id: libre.unidades[0].id,
            inquilino_nuevo: {
              nombre: 'Alguien',
              cedula: '70111222',
              telefono: '3001112233',
            },
            tipo_plantilla: 'VIVIENDA_URBANA_LEY_820',
            canon_centavos,
            dia_pago: 5,
            forma_pago: 'Transferencia',
            fecha_inicio: enDias(0),
            fecha_fin: enDias(365),
          }),
        ]) {
          expect(r.status).toBe(409);
          respuestas.add(r.text.replace(String(canon_centavos), 'X'));
        }
      }
      const aumento = await paola.post(
        `/contratos/${viejo.id}/aplicar-incremento`,
      );
      expect(codigoDe(aumento)).toBe('CONFIRMA_EL_TOPE_LEGAL');
      expect([...respuestas]).toHaveLength(1);
      expect([...respuestas][0]).toContain('CONFIRMA_EL_TOPE_LEGAL');
      const previa = await paola
        .get(`/contratos/${viejo.id}/incremento/vista-previa`)
        .expect(200);
      expect(previa.body).toMatchObject({
        tope_canon_centavos: null,
        supera_tope_legal: false,
        advertencias_tope: [expect.stringContaining('tope legal') as string],
      });
      // Al dueño le sigue saliendo el de siempre.
      expect(
        codigoDe(
          await dueno.patch(`/contratos/${nuevo.id}`, {
            canon_centavos: 2_000_000,
          }),
        ),
      ).toBe('CANON_SUPERA_TOPE_LEGAL');
      await dueno
        .patch(`/contratos/${nuevo.id}`, { canon_centavos: tope - 1 })
        .expect(200);
    });

    it('un pago de una cuota es de un acuerdo: lo ve, pero no lo anota, no lo aprueba ni lo rechaza', async () => {
      const dueno = await Escenario.crear(prueba.app);
      const { id, inquilino } = await dueno.existenteVinculado({
        saldo_anterior_centavos: 500_000,
      });
      const paola = await Ayudante.crear(prueba.app, dueno, ['PAGOS']);
      const acuerdo = (
        await dueno
          .post(`/contratos/${id}/acuerdos`, {
            cubre: [{ concepto: 'SALDO_ANTERIOR' }],
            cuotas: [
              { valor_centavos: 250_000, vence: enDias(5) },
              { valor_centavos: 250_000, vence: enDias(35) },
            ],
          })
          .expect(201)
      ).body as { id: string; cuotas: { id: string }[] };
      await dueno
        .post(
          `/inquilino/contratos/${id}/acuerdos/${acuerdo.id}/aceptar`,
          { entiendo: true },
          inquilino,
        )
        .expect(200);
      const cuota = {
        concepto: 'CUOTA_ACUERDO',
        cuota_id: acuerdo.cuotas[0].id,
        monto_centavos: 250_000,
      };
      await sinPermiso(delContrato(id)(paola, cuota));
      const pago = idDe(
        await dueno
          .reportar({ id, inquilino }, { ...cuota, monto_centavos: '250000' })
          .expect(201),
      );
      await paola.get(`/pagos/${pago}`).expect(200);
      await sinPermiso(paola.patch(`/pagos/${pago}/aprobar`));
      await sinPermiso(paola.patch(`/pagos/${pago}/rechazar`));
      await dueno.patch(`/pagos/${pago}/aprobar`).expect(200);
    });
  });

  it('un archivo que no se pudo guardar por perder el acceso no queda en el almacén', async () => {
    const { dueno, arreglo } = await montar(prueba);
    const paola = await Ayudante.crear(prueba.app, dueno, TODOS);
    const antes = prueba.bucket.archivos.size;
    const subir = jest
      .spyOn(prueba.bucket, 'subirArchivo')
      .mockImplementationOnce(async (buffer: Buffer, ruta: string) => {
        prueba.bucket.archivos.set(ruta, buffer);
        await dueno.post(`/ayudantes/${paola.acceso}/quitar`).expect(204);
        return ruta;
      });
    const r = await paola
      .subir(`/solicitudes-mantenimiento/${arreglo}/seguimientos`)
      .field('tipo', 'FOTO')
      .attach('archivo', archivoDePrueba('png', 'tarde'), {
        filename: 'foto.png',
        contentType: 'image/png',
      });
    expect(subir).toHaveBeenCalled();
    subir.mockRestore();
    expect(codigoDe(r)).toBe('ACCESO_NO_ENCONTRADO');
    expect(prueba.bucket.archivos.size).toBe(antes);
    expect(await prueba.prisma.seguimientoArreglo.count()).toBe(0);
  });
});
