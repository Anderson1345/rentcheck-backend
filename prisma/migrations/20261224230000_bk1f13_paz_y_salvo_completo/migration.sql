-- CreateEnum
CREATE TYPE "AlcancePazYSalvo" AS ENUM ('CANONES', 'COMPLETO');

-- AlterTable
ALTER TABLE "DocumentoEmitido" ADD COLUMN     "alcance" "AlcancePazYSalvo",
ADD COLUMN     "contenido" JSONB;


-- Las filas de antes tienen los dos en NULL: son de cánones.
ALTER TABLE "DocumentoEmitido" ADD CONSTRAINT "DocumentoEmitido_alcance_check" CHECK (("alcance" IS NULL OR "tipo" = 'PAZ_Y_SALVO') AND (("alcance" IS NOT DISTINCT FROM 'COMPLETO') = ("contenido" IS NOT NULL)));
