import { EstadoContrato } from '@prisma/client';
import {
  construirPanel,
  type ContratoParaPanel,
} from '../../common/panel-arrendador.util';
import { armarPrecargaArrendador } from '../precarga';
import { HerramientasAsistenteService } from './herramientas-asistente.service';

// IA2-BV5 G-9: el Panel lista hasta 50 morosos con teléfono; el asistente sigue con 10 y sin él.
const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

it('el asistente recibe máximo 10 morosos y nunca el teléfono', async () => {
  const contratos: ContratoParaPanel[] = Array.from({ length: 12 }, (_, i) => ({
    id: `00000000-0000-4000-8000-0000000000${10 + i}`,
    unidad_id: `u${i}`,
    unidad: `Apto ${i}`,
    inmueble_id: 'i1',
    inmueble: 'Calle 1',
    inquilino_nombre: `Persona ${i}`,
    inquilino_telefono: '3001112233',
    estado: EstadoContrato.ACTIVO,
    fecha_inicio: d('2026-09-01'),
    fecha_fin: d('2027-08-31'),
    dia_pago: 5,
    canon_centavos: 1_000_000,
    cuentas_desde: null,
    ultimo_aumento_previo: null,
    terminacionAnticipadaSolicitada: false,
    terminacionAnticipadaSolicitadaPor: null,
    terminacionAnticipadaSolicitadaEn: null,
    terminacionAnticipadaMotivo: null,
    terminacionAnticipadaConfirmadaEn: null,
    terminacion_fecha_efectiva: null,
    terminacion_confirmada_por: null,
    incrementos_ipc: [],
    pagos: [],
  }));
  const panel = construirPanel(
    {
      contratos,
      unidades: [],
      inmuebles: [],
      comprobantes_pendientes: 0,
      solicitudes: [],
      ipc_configurado: true,
    },
    d('2026-10-20'),
  );
  expect(panel.morosos).toHaveLength(12);
  expect(panel.morosos[0].telefono).toBe('3001112233');

  const servicio = new HerramientasAsistenteService(
    ...([
      { obtener: () => Promise.resolve(panel) },
    ] as unknown as ConstructorParameters<typeof HerramientasAsistenteService>),
  );
  const r = await servicio.ejecutar(
    'resumen_panel',
    {},
    { rol: 'ARRENDADOR', arrendadorId: 'a' },
  );
  expect(r.datos?.morosos).toHaveLength(10);
  for (const salida of [r, armarPrecargaArrendador(panel)]) {
    expect(JSON.stringify(salida)).not.toMatch(
      /3001112233|telefono|periodos_detalle/,
    );
  }
});
