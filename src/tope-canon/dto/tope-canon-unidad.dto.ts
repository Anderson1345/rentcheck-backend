import { ApiProperty } from '@nestjs/swagger';

/** Respuesta de `GET /unidades/:id/tope-canon`. Solo la ve el arrendador (D-24: el inquilino no ve el tope). */
export class TopeCanonUnidadDto {
  /**
   * `false` si el tope legal no corresponde a esta unidad (local, parqueadero o uso comercial);
   * `true` si corresponde (con o sin cifra: ver `motivo_sin_tope`).
   */
  @ApiProperty({ example: true })
  aplica!: boolean;

  /** Canon mensual máximo en centavos (pesos enteros); null si no se puede calcular. */
  @ApiProperty({ type: Number, nullable: true, example: 80_000_000 })
  tope_centavos!: number | null;

  /** De dónde sale el tope; null si no hay tope. */
  @ApiProperty({
    enum: ['DOS_VECES_AVALUO', 'VALOR_COMERCIAL_DECLARADO'],
    nullable: true,
    example: 'DOS_VECES_AVALUO',
  })
  base!: 'DOS_VECES_AVALUO' | 'VALOR_COMERCIAL_DECLARADO' | null;

  /**
   * Por qué no hay `tope_centavos` (null si lo hay):
   * - `NO_APLICA`: local, parqueadero o uso comercial (`aplica` es false).
   * - `SIN_AVALUO`: vivienda sin avalúo catastral ni valor comercial guardados en el inmueble.
   * - `PARTE_DEL_INMUEBLE`: habitación o inmueble con varias unidades; no existe fórmula oficial
   *   para repartir el tope entre ellas (ver `advertencias`).
   */
  @ApiProperty({
    enum: ['NO_APLICA', 'SIN_AVALUO', 'PARTE_DEL_INMUEBLE'],
    nullable: true,
    example: null,
  })
  motivo_sin_tope!: 'NO_APLICA' | 'SIN_AVALUO' | 'PARTE_DEL_INMUEBLE' | null;

  /** Año del avalúo catastral usado; null si no hay avalúo o no se usó. */
  @ApiProperty({ type: Number, nullable: true, example: 2026 })
  avaluo_anio!: number | null;

  /**
   * Avisos que el arrendador debe conocer. Códigos posibles: `AVALUO_SIN_ANIO`,
   * `AVALUO_DE_ANIO_ANTERIOR`, `SIN_RESPALDO_CATASTRAL` (solo valor comercial, sin avalúo),
   * `NO_HAY_FORMULA_OFICIAL_DE_REPARTO` y `DATOS_DE_AVALUO_INVALIDOS`.
   */
  @ApiProperty({
    type: [String],
    example: ['AVALUO_DE_ANIO_ANTERIOR'],
  })
  advertencias!: string[];
}
