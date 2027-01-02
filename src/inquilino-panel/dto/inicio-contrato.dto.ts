import { ApiExtraModels, ApiProperty, getSchemaPath } from '@nestjs/swagger';
import { EstadoCuentaDto } from '../../common/dto-estado-cuenta';
import { PagoRespuestaDto } from '../../pago/dto/pago-respuesta.dto';
import { ServiciosDeUnidadDto } from '../../servicio/dto/servicio.dto';
import { ContratoInquilinoRespuestaDto } from './contrato-inquilino-respuesta.dto';
import {
  PanelEnCursoDto,
  PanelPorEmpezarDto,
  PanelTerminadoDto,
} from './panel-inquilino.dto';

/** Lo que la app pide al abrir un arriendo, en una sola respuesta. Cada parte es la de su ruta, sin cambiarle nada. */
@ApiExtraModels(PanelEnCursoDto, PanelPorEmpezarDto, PanelTerminadoDto)
export class InicioContratoDto {
  /** `GET /inquilino/contratos/:id`. */
  @ApiProperty({ type: () => ContratoInquilinoRespuestaDto })
  contrato!: ContratoInquilinoRespuestaDto;

  @ApiProperty({
    description:
      '`GET /inquilino/contratos/:id/panel`. Con `programado`, todavía no empieza; con `contratoFinalizado: true`, ya terminó.',
    oneOf: [
      { $ref: getSchemaPath(PanelEnCursoDto) },
      { $ref: getSchemaPath(PanelPorEmpezarDto) },
      { $ref: getSchemaPath(PanelTerminadoDto) },
    ],
  })
  panel!: PanelEnCursoDto | PanelPorEmpezarDto | PanelTerminadoDto;

  /** `GET /inquilino/contratos/:id/estado-cuenta`. */
  @ApiProperty({ type: () => EstadoCuentaDto })
  estado_cuenta!: EstadoCuentaDto;

  /** `GET /pagos/mios?contratoId=:id`. */
  @ApiProperty({ type: () => [PagoRespuestaDto] })
  pagos!: PagoRespuestaDto[];

  /** `GET /inquilino/contratos/:id/servicios`. */
  @ApiProperty({ type: () => ServiciosDeUnidadDto })
  servicios!: ServiciosDeUnidadDto;
}
