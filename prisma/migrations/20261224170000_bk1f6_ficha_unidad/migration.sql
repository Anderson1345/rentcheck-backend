-- CreateEnum
CREATE TYPE "Parqueadero" AS ENUM ('NO_TIENE', 'INCLUIDO', 'APARTE');

-- CreateEnum
CREATE TYPE "AdministracionUnidad" AS ENUM ('NO_HAY', 'INCLUIDA', 'APARTE');

-- CreateEnum
CREATE TYPE "RespaldoPedido" AS ENUM ('CODEUDOR', 'POLIZA', 'NINGUNO');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TipoHecho" ADD VALUE 'FICHA_CAMBIADA';
ALTER TYPE "TipoHecho" ADD VALUE 'FOTO_FICHA_AGREGADA';
ALTER TYPE "TipoHecho" ADD VALUE 'FOTO_FICHA_CAMBIADA';
ALTER TYPE "TipoHecho" ADD VALUE 'FOTO_FICHA_RETIRADA';

-- AlterTable
ALTER TABLE "Unidad" ADD COLUMN     "administracion" "AdministracionUnidad",
ADD COLUMN     "administracion_centavos" INTEGER,
ADD COLUMN     "amoblado" BOOLEAN,
ADD COLUMN     "disponible_desde" DATE,
ADD COLUMN     "parqueadero" "Parqueadero",
ADD COLUMN     "piso" INTEGER,
ADD COLUMN     "respaldo_pedido" "RespaldoPedido",
ADD COLUMN     "servicios_estimado_centavos" INTEGER,
ADD COLUMN     "servicios_incluidos" BOOLEAN;

-- AlterTable
ALTER TABLE "Contrato" ADD COLUMN     "ficha_al_crear" JSONB;

-- AlterTable
ALTER TABLE "FotoInventario" ADD COLUMN     "foto_unidad_id" UUID,
ADD COLUMN     "tomada_en" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "FotoUnidad" (
    "id" UUID NOT NULL,
    "unidad_id" UUID NOT NULL,
    "espacio" TEXT NOT NULL,
    "ruta" TEXT NOT NULL,
    "orden" INTEGER NOT NULL,
    "visible" BOOLEAN NOT NULL DEFAULT true,
    "tomada_en" TIMESTAMPTZ(3) NOT NULL,
    "retirada_en" TIMESTAMPTZ(3),
    "creado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "FotoUnidad_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FotoUnidad_unidad_id_retirada_en_orden_idx" ON "FotoUnidad"("unidad_id", "retirada_en", "orden");

-- CreateIndex
CREATE INDEX "FotoInventario_foto_unidad_id_idx" ON "FotoInventario"("foto_unidad_id");

-- CreateIndex
CREATE UNIQUE INDEX "FotoInventario_contrato_id_foto_unidad_id_key" ON "FotoInventario"("contrato_id", "foto_unidad_id");

-- AddForeignKey
ALTER TABLE "FotoUnidad" ADD CONSTRAINT "FotoUnidad_unidad_id_fkey" FOREIGN KEY ("unidad_id") REFERENCES "Unidad"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FotoInventario" ADD CONSTRAINT "FotoInventario_foto_unidad_id_fkey" FOREIGN KEY ("foto_unidad_id") REFERENCES "FotoUnidad"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

