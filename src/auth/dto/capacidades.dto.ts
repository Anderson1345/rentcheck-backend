import { ApiProperty } from '@nestjs/swagger';

// Solo DOCUMENTA la respuesta de GET /auth/capacidades (RP08-A): el servicio sigue devolviendo el mismo
// objeto de siempre, sin pasar por este DTO, así que el JSON no cambia (lo comprueba test/capacidades).

export class CapacidadIaDto {
  /** true solo si hay un proveedor de IA configurado (IA_PROVEEDOR). Sin él no se ofrece ninguna función de IA. */
  @ApiProperty({ example: false })
  activa!: boolean;
}

export class CapacidadPortalDto {
  /** false solo si el servidor lo tiene apagado (PORTAL_ACTIVO=no): entonces sus rutas responden 404. */
  @ApiProperty({ example: true })
  activo!: boolean;
}

export class CapacidadPagosEnLineaDto {
  /** true solo si el servidor los tiene encendidos (PAGOS_EN_LINEA). Además, cada arrendador lo enciende en su perfil. */
  @ApiProperty({ example: false })
  activo!: boolean;

  /** Siempre true: son una demostración y no mueven plata. */
  @ApiProperty({ type: Boolean, example: true })
  de_prueba!: true;
}

export class CapacidadesDto {
  /** true solo si hay un proveedor de correo configurado (CORREO_PROVEEDOR distinto de desactivado). */
  @ApiProperty({ example: false })
  verificacion_correo!: boolean;

  /** Depende del mismo proveedor de correo: siempre igual a `verificacion_correo`. */
  @ApiProperty({ example: false })
  recuperacion_contrasena!: boolean;

  @ApiProperty({ type: CapacidadIaDto })
  ia!: CapacidadIaDto;

  /** Buscar y publicar lugares en arriendo (BK3). */
  @ApiProperty({ type: CapacidadPortalDto })
  portal!: CapacidadPortalDto;

  /** Pago en línea de prueba (BK4). */
  @ApiProperty({ type: CapacidadPagosEnLineaDto })
  pagos_en_linea!: CapacidadPagosEnLineaDto;
}
