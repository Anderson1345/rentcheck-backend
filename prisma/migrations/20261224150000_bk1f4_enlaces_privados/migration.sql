-- CreateEnum
CREATE TYPE "PropositoEnlace" AS ENUM ('VER_RECIBO', 'RESPONDER_PAGO');

-- CreateEnum
CREATE TYPE "RespuestaEnlace" AS ENUM ('ESTA_BIEN', 'NO_FUE_ASI');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TipoHecho" ADD VALUE 'ENLACE_CREADO';
ALTER TYPE "TipoHecho" ADD VALUE 'ENLACE_ANULADO';

-- CreateTable
CREATE TABLE "EnlacePrivado" (
    "id" UUID NOT NULL,
    "contrato_id" UUID NOT NULL,
    "pago_id" UUID,
    "proposito" "PropositoEnlace" NOT NULL,
    "codigo_hash" TEXT NOT NULL,
    "creado_por" UUID NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "vence_en" TIMESTAMPTZ(3) NOT NULL,
    "anulado_en" TIMESTAMPTZ(3),
    "respondido_en" TIMESTAMPTZ(3),
    "respuesta" "RespuestaEnlace",

    CONSTRAINT "EnlacePrivado_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EnlacePrivado_codigo_hash_key" ON "EnlacePrivado"("codigo_hash");

-- CreateIndex
CREATE INDEX "EnlacePrivado_contrato_id_creado_en_idx" ON "EnlacePrivado"("contrato_id", "creado_en" DESC);

-- CreateIndex
CREATE INDEX "EnlacePrivado_pago_id_idx" ON "EnlacePrivado"("pago_id");

-- AddForeignKey
ALTER TABLE "EnlacePrivado" ADD CONSTRAINT "EnlacePrivado_contrato_id_fkey" FOREIGN KEY ("contrato_id") REFERENCES "Contrato"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EnlacePrivado" ADD CONSTRAINT "EnlacePrivado_pago_id_fkey" FOREIGN KEY ("pago_id") REFERENCES "Pago"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

