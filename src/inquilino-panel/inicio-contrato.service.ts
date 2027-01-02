import { Injectable } from '@nestjs/common';
import { PagoService } from '../pago/pago.service';
import { ServicioUnidadService } from '../servicio/servicio-unidad.service';
import { InquilinoPanelService } from './inquilino-panel.service';

/** Abrir la app con una sola petición (BK4 J1). Aquí no hay reglas: cada parte sale de la misma función que su ruta. */
@Injectable()
export class InicioContratoService {
  constructor(
    private readonly panel: InquilinoPanelService,
    private readonly pagos: PagoService,
    private readonly servicios: ServicioUnidadService,
  ) {}

  /** De a una: cinco a la vez, con varias personas abriendo la app, ocuparían todas las conexiones de la base. */
  async ver(inquilinoId: string, contratoId: string) {
    return {
      contrato: await this.panel.obtenerContrato(inquilinoId, contratoId),
      panel: await this.panel.obtenerPanel(inquilinoId, contratoId),
      estado_cuenta: await this.panel.obtenerEstadoCuenta(
        inquilinoId,
        contratoId,
      ),
      pagos: await this.pagos.listarMios(inquilinoId, contratoId),
      servicios: await this.servicios.verDelInquilino(contratoId, inquilinoId),
    };
  }
}
