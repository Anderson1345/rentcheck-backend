-- BK3 H4. La búsqueda del portal mira los contratos y los arreglos de cada unidad: sin estos índices recorre las dos tablas
-- una vez por anuncio (6,5 s con 5.000 anuncios; con ellos, 40 ms). Solo agrega índices.
CREATE INDEX "Contrato_unidad_id_estado_idx" ON "Contrato"("unidad_id", "estado");
CREATE INDEX "SolicitudMantenimiento_unidad_id_estado_idx" ON "SolicitudMantenimiento"("unidad_id", "estado");
