import { NotFoundException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PanelArrendadorService } from '../../arrendador/panel-arrendador.service';
import { ContratoService } from '../../contrato/contrato.service';
import { DocumentoContratoService } from '../../contrato/documento-contrato.service';
import { InquilinoPanelService } from '../../inquilino-panel/inquilino-panel.service';
import { PagoService } from '../../pago/pago.service';
import { PazYSalvoService } from '../../recibo/paz-y-salvo.service';
import { ReciboService } from '../../recibo/recibo.service';
import { HerramientasAsistenteService } from './herramientas-asistente.service';

const mocks = () => ({
  obtener: jest.fn(),
  listar: jest.fn(),
  listarMios: jest.fn(),
  obtenerEstadoCuenta: jest.fn(),
  listarContratos: jest.fn(),
  recibosDelInquilino: jest.fn(),
  listarDeArrendador: jest.fn(),
});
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
  it('convierte NotFoundException y oculta errores internos', async () => {
    contratoMock.obtenerEstadoCuenta
      .mockRejectedValueOnce(new NotFoundException('dato privado'))
      .mockRejectedValueOnce(new Error('secreto privado'));
    const ctx = { rol: 'ARRENDADOR' as const, arrendadorId: 'a' };
    expect(
      await service.ejecutar(
        'estado_cuenta_contrato',
        { contrato_id: 'c' },
        ctx,
      ),
    ).toMatchObject({ error: 'NO_ENCONTRADO' });
    expect(
      await service.ejecutar(
        'estado_cuenta_contrato',
        { contrato_id: 'c' },
        ctx,
      ),
    ).toMatchObject({
      error: 'ERROR_INTERNO',
      mensaje: 'No fue posible consultar la información.',
    });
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
