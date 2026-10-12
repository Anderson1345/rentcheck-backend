-- P1-B1 (B-84): llave Bre-B del arrendador, el dato de recaudo que el inquilino ve para pagarle.
-- Aditiva: una columna nula, sin índices ni valores por defecto. Los arrendadores existentes quedan
-- sin llave (null) hasta que la guarden desde su perfil.
ALTER TABLE "Arrendador" ADD COLUMN "llave_breb" TEXT;
