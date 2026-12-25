-- CreateEnum
CREATE TYPE "EstadoActaEntrega" AS ENUM ('EN_ARMADO', 'ENVIADA', 'ACEPTADA', 'ACEPTADA_CON_NOTAS');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TipoAlerta" ADD VALUE 'ENTREGA_ENVIADA';
ALTER TYPE "TipoAlerta" ADD VALUE 'ENTREGA_RESPONDIDA';
ALTER TYPE "TipoAlerta" ADD VALUE 'ENTREGA_SIN_RESPONDER';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TipoHecho" ADD VALUE 'ENTREGA_ENVIADA';
ALTER TYPE "TipoHecho" ADD VALUE 'ENTREGA_RESPONDIDA';

-- AlterTable
ALTER TABLE "FotoInventario" ADD COLUMN     "acta_id" UUID,
ADD COLUMN     "subida_por" "RolSolicitante" NOT NULL DEFAULT 'ARRENDADOR';

-- CreateTable
CREATE TABLE "ActaEntrega" (
    "id" UUID NOT NULL,
    "contrato_id" UUID NOT NULL,
    "momento" "Momento" NOT NULL,
    "version" INTEGER NOT NULL,
    "estado" "EstadoActaEntrega" NOT NULL DEFAULT 'EN_ARMADO',
    "juegos_de_llaves" INTEGER,
    "lectura_agua" TEXT,
    "lectura_luz" TEXT,
    "lectura_gas" TEXT,
    "observacion" TEXT,
    "huella" TEXT,
    "creada_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "enviada_en" TIMESTAMPTZ(3),
    "respondida_en" TIMESTAMPTZ(3),
    "recordada_en" TIMESTAMPTZ(3),

    CONSTRAINT "ActaEntrega_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FotoDeActa" (
    "acta_id" UUID NOT NULL,
    "foto_id" UUID NOT NULL,
    "orden" INTEGER NOT NULL,

    CONSTRAINT "FotoDeActa_pkey" PRIMARY KEY ("acta_id","foto_id")
);

-- CreateTable
CREATE TABLE "NotaEntrega" (
    "id" UUID NOT NULL,
    "acta_id" UUID NOT NULL,
    "foto_id" UUID,
    "texto" TEXT NOT NULL,
    "foto_propia_id" UUID,
    "orden" INTEGER NOT NULL,
    "creada_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "NotaEntrega_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ActaEntrega_contrato_id_momento_version_key" ON "ActaEntrega"("contrato_id", "momento", "version");

-- CreateIndex
CREATE INDEX "FotoDeActa_foto_id_idx" ON "FotoDeActa"("foto_id");

-- CreateIndex
CREATE INDEX "NotaEntrega_acta_id_idx" ON "NotaEntrega"("acta_id");

-- CreateIndex
CREATE INDEX "NotaEntrega_foto_id_idx" ON "NotaEntrega"("foto_id");

-- CreateIndex
CREATE INDEX "NotaEntrega_foto_propia_id_idx" ON "NotaEntrega"("foto_propia_id");

-- CreateIndex
CREATE INDEX "FotoInventario_acta_id_idx" ON "FotoInventario"("acta_id");

-- AddForeignKey
ALTER TABLE "FotoInventario" ADD CONSTRAINT "FotoInventario_acta_id_fkey" FOREIGN KEY ("acta_id") REFERENCES "ActaEntrega"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActaEntrega" ADD CONSTRAINT "ActaEntrega_contrato_id_fkey" FOREIGN KEY ("contrato_id") REFERENCES "Contrato"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FotoDeActa" ADD CONSTRAINT "FotoDeActa_acta_id_fkey" FOREIGN KEY ("acta_id") REFERENCES "ActaEntrega"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FotoDeActa" ADD CONSTRAINT "FotoDeActa_foto_id_fkey" FOREIGN KEY ("foto_id") REFERENCES "FotoInventario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotaEntrega" ADD CONSTRAINT "NotaEntrega_acta_id_fkey" FOREIGN KEY ("acta_id") REFERENCES "ActaEntrega"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotaEntrega" ADD CONSTRAINT "NotaEntrega_foto_id_fkey" FOREIGN KEY ("foto_id") REFERENCES "FotoInventario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NotaEntrega" ADD CONSTRAINT "NotaEntrega_foto_propia_id_fkey" FOREIGN KEY ("foto_propia_id") REFERENCES "FotoInventario"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

