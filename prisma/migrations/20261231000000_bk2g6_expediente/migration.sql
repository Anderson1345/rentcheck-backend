-- CreateEnum
CREATE TYPE "TipoSoporte" AS ENUM ('RESPUESTA_EMPRESA', 'COMUNICACION', 'OTRO');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TipoHecho" ADD VALUE 'AVISO_COBRO_ABIERTO';
ALTER TYPE "TipoHecho" ADD VALUE 'SOPORTE_GUARDADO';
ALTER TYPE "TipoHecho" ADD VALUE 'SOPORTE_RETIRADO';
ALTER TYPE "TipoHecho" ADD VALUE 'EXPEDIENTE_PEDIDO';

-- CreateTable
CREATE TABLE "SoporteContrato" (
    "id" UUID NOT NULL,
    "contrato_id" UUID NOT NULL,
    "subido_por" "RolSolicitante" NOT NULL,
    "tipo" "TipoSoporte" NOT NULL,
    "titulo" TEXT NOT NULL,
    "fecha_documento" DATE NOT NULL,
    "ruta" TEXT NOT NULL,
    "huella" TEXT NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "retirado_en" TIMESTAMPTZ(3),
    "motivo_retiro" TEXT,

    CONSTRAINT "SoporteContrato_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SoporteContrato_contrato_id_creado_en_idx" ON "SoporteContrato"("contrato_id", "creado_en");

-- AddForeignKey
ALTER TABLE "SoporteContrato" ADD CONSTRAINT "SoporteContrato_contrato_id_fkey" FOREIGN KEY ("contrato_id") REFERENCES "Contrato"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

