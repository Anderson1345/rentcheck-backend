import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PanelArrendadorService } from '../../arrendador/panel-arrendador.service';
import { ContratoService } from '../../contrato/contrato.service';
import { DocumentoContratoService } from '../../contrato/documento-contrato.service';
import { InquilinoPanelService } from '../../inquilino-panel/inquilino-panel.service';
import { PagoService } from '../../pago/pago.service';
import { PazYSalvoService } from '../../recibo/paz-y-salvo.service';
import { ReciboService } from '../../recibo/recibo.service';
import { TopeCanonService } from '../../tope-canon/tope-canon.service';
import { LecturasAsistenteService } from './lecturas-asistente.service';
import { HerramientasAsistenteService } from './herramientas-asistente.service';

const mocks = () => ({
  obtener: jest.fn(),
  listar: jest.fn(),
  listarMios: jest.fn(),
  obtenerEstadoCuenta: jest.fn(),
  listarContratos: jest.fn(),
  recibosDelInquilino: jest.fn(),
  listarDeArrendador: jest.fn(),
  contratoDelArrendador: jest.fn(),
  contratoDelInquilino: jest.fn(),
});
const UUIDS = [
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222',
  '33333333-3333-4333-8333-333333333333',
  '44444444-4444-4444-8444-444444444444',
];
describe('HerramientasAsistenteService', () => {
  let service: HerramientasAsistenteService;
  let pagoMock: ReturnType<typeof mocks>;
  let contratoMock: ReturnType<typeof mocks>;
  let panelMock: ReturnType<typeof mocks>;
  beforeEach(async () => {
    pagoMock = mocks();
    contratoMock = mocks();
    panelMock = mocks();
    const module = await Test.createTestingModule({
      providers: [
        HerramientasAsistenteService,
        { provide: PanelArrendadorService, useValue: panelMock },
        { provide: PagoService, useValue: pagoMock },
        { provide: ContratoService, useValue: contratoMock },
        { provide: DocumentoContratoService, useValue: mocks() },
        { provide: InquilinoPanelService, useValue: mocks() },
        { provide: ReciboService, useValue: mocks() },
        { provide: PazYSalvoService, useValue: mocks() },
        { provide: LecturasAsistenteService, useValue: mocks() },
        { provide: TopeCanonService, useValue: mocks() },
      ],
    }).compile();
    service = module.get(HerramientasAsistenteService);
  });
  it('filtra definiciones por rol e incluye búsqueda legal en ambos', () => {
    expect(
      service.definicionesPara('ARRENDADOR').map((d) => d.nombre),
    ).not.toContain('mis_pagos');
    expect(
      service.definicionesPara('INQUILINO').map((d) => d.nombre),
    ).not.toContain('pagos_por_validar');
    expect(
      service.definicionesPara('ARRENDADOR').map((d) => d.nombre),
    ).toContain('consultar_base_legal');
    expect(
      service.definicionesPara('INQUILINO').map((d) => d.nombre),
    ).toContain('consultar_base_legal');
  });
  it('rechaza rol incorrecto y parámetros desconocidos', async () => {
    expect(
      await service.ejecutar(
        'pagos_por_validar',
        {},
        { rol: 'INQUILINO', inquilinoId: 'i' },
      ),
    ).toMatchObject({ error: 'HERRAMIENTA_NO_DISPONIBLE' });
    expect(
      await service.ejecutar(
        'resumen_panel',
        { arrendadorId: 'del-modelo' },
        { rol: 'ARRENDADOR', arrendadorId: 'token' },
      ),
    ).toMatchObject({ error: 'PARAMETROS_INVALIDOS' });
  });
  it('usa el ID del contexto y limita los resultados', async () => {
    panelMock.obtener.mockResolvedValue({
      mes: '2026-11',
      calculado_para: '2026-11-22',
      ingresos_mes_centavos: 0,
      mora: { contratos: 20, periodos: 20, total_centavos: 0 },
      morosos: Array.from({ length: 10 }, (_, i) => ({
        contrato_id: `c${i}`,
        unidad: { id: `u${i}`, nombre: 'u'.repeat(1000) },
        inmueble: { id: `i${i}`, direccion: 'secreto' },
        inquilino: { nombre: 'n'.repeat(1000) },
        periodos: 1,
        monto_centavos: 0,
        dias_mora: 1,
        periodo_mas_antiguo: '2026-01-01',
      })),
      recaudo: {},
      ocupacion: {},
      pendientes: { contratos_por_vencer: { cantidad: 0, contratos: [] } },
    });
    const r = await service.ejecutar(
      'resumen_panel',
      {},
      { rol: 'ARRENDADOR', arrendadorId: 'token-id' },
    );
    expect(panelMock.obtener).toHaveBeenCalledWith('token-id');
    expect(JSON.stringify(r.datos).length).toBeLessThanOrEqual(6000);
    expect(r.datos?.truncado).toBe(true);
  });
  it('crea hasta tres acciones con los ids de los morosos ya mapeados', async () => {
    panelMock.obtener.mockResolvedValue({
      mora: { contratos: 4, periodos: 4, total_centavos: 400 },
      morosos: UUIDS.map((id) => ({
        contrato_id: id,
        unidad: { nombre: 'Unidad' },
        inquilino: { nombre: 'Inquilino' },
        periodos: 1,
        monto_centavos: 100,
        dias_mora: 5,
      })),
      recaudo: {},
      ocupacion: {},
      pendientes: { contratos_por_vencer: { cantidad: 0, contratos: [] } },
    });
    const resultado = await service.ejecutar(
      'resumen_panel',
      {},
      { rol: 'ARRENDADOR', arrendadorId: 'token-id' },
    );
    expect(resultado.acciones).toHaveLength(3);
    expect(
      resultado.acciones?.map((accion) => accion.destino.contratoId),
    ).toEqual(UUIDS.slice(0, 3));
  });
  it('convierte NotFoundException y oculta errores internos', async () => {
    contratoMock.obtenerEstadoCuenta
      .mockRejectedValueOnce(new NotFoundException('dato privado'))
      .mockRejectedValueOnce(new Error('secreto privado'));
    const ctx = { rol: 'ARRENDADOR' as const, arrendadorId: 'a' };
    expect(
      await service.ejecutar(
        'estado_cuenta_contrato',
        { contrato_id: UUIDS[0] },
        ctx,
      ),
    ).toMatchObject({ error: 'NO_ENCONTRADO' });
    expect(
      await service.ejecutar(
        'estado_cuenta_contrato',
        { contrato_id: UUIDS[0] },
        ctx,
      ),
    ).toMatchObject({
      error: 'ERROR_INTERNO',
      mensaje: 'No fue posible consultar la información.',
    });
  });
  it('rechaza contratos que no sean UUID antes de consultar servicios', async () => {
    const contexto = { rol: 'ARRENDADOR' as const, arrendadorId: 'a' };
    for (const contratoId of ['abc', '1; drop']) {
      const resultado = await service.ejecutar(
        'estado_cuenta_contrato',
        { contrato_id: contratoId },
        contexto,
      );
      expect(resultado).toMatchObject({ error: 'PARAMETROS_INVALIDOS' });
    }
    for (const nombre of [
      'documentos_contrato',
      'mi_estado_de_cuenta',
      'mis_recibos',
      'mis_pagos',
    ]) {
      const esArrendador = nombre === 'documentos_contrato';
      const resultado = await service.ejecutar(
        nombre,
        { contrato_id: 'abc' },
        esArrendador ? contexto : { rol: 'INQUILINO', inquilinoId: 'i' },
      );
      expect(resultado).toMatchObject({ error: 'PARAMETROS_INVALIDOS' });
    }
    expect(contratoMock.obtenerEstadoCuenta).not.toHaveBeenCalled();
    expect(contratoMock.listar).not.toHaveBeenCalled();
    expect(pagoMock.listarMios).not.toHaveBeenCalled();
  });
  it('aplica visibilidad de base legal y valida consultas', async () => {
    const inq = await service.ejecutar(
      'consultar_base_legal',
      { consulta: 'tope del canon' },
      { rol: 'INQUILINO', inquilinoId: 'i' },
    );
    expect(JSON.stringify(inq)).not.toContain('ley820-art18-tope-canon');
    const arr = await service.ejecutar(
      'consultar_base_legal',
      { consulta: 'tope del canon' },
      { rol: 'ARRENDADOR', arrendadorId: 'a' },
    );
    expect((arr.datos?.entradas as { id: string }[])[0]?.id).toBe(
      'ley820-art18-tope-canon',
    );
    expect(
      await service.ejecutar(
        'consultar_base_legal',
        { consulta: '' },
        { rol: 'INQUILINO', inquilinoId: 'i' },
      ),
    ).toMatchObject({ error: 'PARAMETROS_INVALIDOS' });
    expect(
      await service.ejecutar(
        'consultar_base_legal',
        { consulta: 'receta de arepas' },
        { rol: 'INQUILINO', inquilinoId: 'i' },
      ),
    ).toMatchObject({
      ok: true,
      datos: {
        entradas: [],
        aviso: 'No hay información verificada sobre eso en la base legal.',
      },
    });
  });
  it('resuelve el servicio con providers simulados en el módulo de pruebas Nest', () => {
    expect(service).toBeInstanceOf(HerramientasAsistenteService);
  });
});
