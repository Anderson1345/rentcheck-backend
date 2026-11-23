-- RP06-A: avalúo catastral, año del avalúo, valor comercial declarado y barrio del inmueble.
-- Aditiva: cuatro columnas nulas, sin valores por defecto, sin índices y sin tocar filas existentes
-- (todo inmueble de hoy queda con null y por eso no tiene tope del canon calculado).
-- Los montos son BIGINT: un avalúo de $400.000.000 son 40.000.000.000 centavos y no caben en un INTEGER.
ALTER TABLE "Inmueble"
  ADD COLUMN "avaluo_catastral_centavos" BIGINT,
  ADD COLUMN "avaluo_anio" INTEGER,
  ADD COLUMN "valor_comercial_centavos" BIGINT,
  ADD COLUMN "barrio" TEXT;
