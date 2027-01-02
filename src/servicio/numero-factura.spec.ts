import { huellaDe } from '../historia/cierre.service';
import {
  type FacturaLeida,
  FacturaServicioService,
} from './factura-servicio.service';

const fila = (datos: Partial<FacturaLeida> = {}): FacturaLeida => ({
  id: 'f1',
  inmueble_id: 'i1',
  contrato_id: 'c1',
  servicio: 'AGUA',
  mes: new Date(Date.UTC(2000, 0, 1)),
  consumo_desde: null,
  consumo_hasta: null,
  numero_cuenta: '1020',
  numero_factura: 'G1',
  numero_factura_escrito: null,
  valor_centavos: 100,
  deuda_anterior_centavos: 0,
  vence: null,
  foto_ruta: null,
  subida_por: 'INQUILINO',
  creado_en: new Date(Date.UTC(2000, 0, 2)),
  pagada_en: null,
  comprobante_ruta: null,
  pago_anotado_por: null,
  pago_confirmado_en: null,
  anulada_en: null,
  motivo_anulacion: null,
  mensaje_anulacion: null,
  ...datos,
});
const vistaSinEnlaces = (factura: FacturaLeida) =>
  FacturaServicioService.prototype.vistaSinEnlaces(factura);

describe('El número de una factura se muestra como se escribió (BK4 J1)', () => {
  it('sale lo escrito, y el campo con que se guarda no', () => {
    const vista = vistaSinEnlaces(fila({ numero_factura_escrito: 'G-1' }));
    expect(vista.numero_factura).toBe('G-1');
    expect(vista).not.toHaveProperty('numero_factura_escrito');
    expect(
      vistaSinEnlaces(fila({ numero_factura: null })).numero_factura,
    ).toBeNull();
  });

  it('una de antes sale igual, en el mismo orden: un mes ya aceptado conserva su huella', () => {
    // La huella que daba el código antes de este cambio. Si cambia, los cierres aceptados saldrían como «cambió».
    expect(huellaDe(vistaSinEnlaces(fila()))).toBe(
      '61ef3b231c0c5c70330f8d5a388654e7a9a78e448298e51065a8c0cbdff1c7db',
    );
  });
});
