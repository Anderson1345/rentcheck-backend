-- CreateEnum
CREATE TYPE "MotivoAnulacionPazYSalvo" AS ENUM ('DATO_EQUIVOCADO', 'CUENTA_EQUIVOCADA', 'OTRO');

-- CreateEnum
CREATE TYPE "EstadoAnulacionPazYSalvo" AS ENUM ('PEDIDA', 'ACEPTADA', 'NO_ACEPTADA', 'RETIRADA');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TipoAlerta" ADD VALUE 'ANULACION_PAZ_Y_SALVO_PEDIDA';
ALTER TYPE "TipoAlerta" ADD VALUE 'ANULACION_PAZ_Y_SALVO_RESPONDIDA';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TipoHecho" ADD VALUE 'ANULACION_PAZ_Y_SALVO_PEDIDA';
ALTER TYPE "TipoHecho" ADD VALUE 'ANULACION_PAZ_Y_SALVO_RETIRADA';
ALTER TYPE "TipoHecho" ADD VALUE 'ANULACION_PAZ_Y_SALVO_NO_ACEPTADA';
ALTER TYPE "TipoHecho" ADD VALUE 'PAZ_Y_SALVO_ANULADO';

-- AlterTable
ALTER TABLE "Alerta" ADD COLUMN     "factura_id" UUID;

-- CreateTable
CREATE TABLE "AnulacionPazYSalvo" (
    "id" UUID NOT NULL,
    "documento_id" UUID NOT NULL,
    "contrato_id" UUID NOT NULL,
    "motivo" "MotivoAnulacionPazYSalvo" NOT NULL,
    "mensaje" TEXT,
    "estado" "EstadoAnulacionPazYSalvo" NOT NULL DEFAULT 'PEDIDA',
    "pedida_en" TIMESTAMPTZ(3) NOT NULL,
    "cerrada_en" TIMESTAMPTZ(3),

    CONSTRAINT "AnulacionPazYSalvo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AnulacionPazYSalvo_documento_id_pedida_en_idx" ON "AnulacionPazYSalvo"("documento_id", "pedida_en" DESC);

-- CreateIndex
CREATE INDEX "AnulacionPazYSalvo_contrato_id_idx" ON "AnulacionPazYSalvo"("contrato_id");

-- AddForeignKey
ALTER TABLE "AnulacionPazYSalvo" ADD CONSTRAINT "AnulacionPazYSalvo_documento_id_fkey" FOREIGN KEY ("documento_id") REFERENCES "DocumentoEmitido"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnulacionPazYSalvo" ADD CONSTRAINT "AnulacionPazYSalvo_contrato_id_fkey" FOREIGN KEY ("contrato_id") REFERENCES "Contrato"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Alerta" ADD CONSTRAINT "Alerta_factura_id_fkey" FOREIGN KEY ("factura_id") REFERENCES "FacturaServicio"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Una sola solicitud abierta por documento.
CREATE UNIQUE INDEX "anulacion_paz_y_salvo_una_abierta" ON "AnulacionPazYSalvo"("documento_id") WHERE "estado" = 'PEDIDA';
