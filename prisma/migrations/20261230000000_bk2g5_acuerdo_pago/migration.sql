-- CreateEnum
CREATE TYPE "EstadoAcuerdoPago" AS ENUM ('PROPUESTO', 'VIGENTE', 'CUMPLIDO', 'NO_ACEPTADO', 'RETIRADO', 'REEMPLAZADO', 'TERMINADO');

-- AlterEnum
ALTER TYPE "ConceptoPago" ADD VALUE 'CUOTA_ACUERDO';

-- AlterEnum
ALTER TYPE "TipoDocumentoEmitido" ADD VALUE 'ACUERDO_PAGO';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TipoAlerta" ADD VALUE 'ACUERDO_PROPUESTO';
ALTER TYPE "TipoAlerta" ADD VALUE 'ACUERDO_RESPONDIDO';
ALTER TYPE "TipoAlerta" ADD VALUE 'ACUERDO_RETIRADO';
ALTER TYPE "TipoAlerta" ADD VALUE 'ACUERDO_TERMINAR_PEDIDO';
ALTER TYPE "TipoAlerta" ADD VALUE 'ACUERDO_TERMINAR_NO_ACEPTADO';
ALTER TYPE "TipoAlerta" ADD VALUE 'ACUERDO_TERMINADO';
ALTER TYPE "TipoAlerta" ADD VALUE 'ACUERDO_CUMPLIDO';
ALTER TYPE "TipoAlerta" ADD VALUE 'CUOTA_POR_VENCER';
ALTER TYPE "TipoAlerta" ADD VALUE 'CUOTA_VENCIDA';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TipoHecho" ADD VALUE 'ACUERDO_PROPUESTO';
ALTER TYPE "TipoHecho" ADD VALUE 'ACUERDO_CAMBIO_ESTADO';
ALTER TYPE "TipoHecho" ADD VALUE 'ACUERDO_TERMINAR_PEDIDO';
ALTER TYPE "TipoHecho" ADD VALUE 'ACUERDO_TERMINAR_NO_ACEPTADO';

-- AlterTable
ALTER TABLE "Pago" ADD COLUMN     "cuota_id" UUID;

-- AlterTable
ALTER TABLE "DocumentoEmitido" ADD COLUMN     "acuerdo_id" UUID;

-- CreateTable
CREATE TABLE "AcuerdoPago" (
    "id" UUID NOT NULL,
    "contrato_id" UUID NOT NULL,
    "estado" "EstadoAcuerdoPago" NOT NULL DEFAULT 'PROPUESTO',
    "propuesto_por" "RolSolicitante" NOT NULL,
    "huella" TEXT NOT NULL,
    "anterior_id" UUID,
    "propuesto_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "aceptado_en" TIMESTAMPTZ(3),
    "cerrado_en" TIMESTAMPTZ(3),
    "terminar_pedido_por" "RolSolicitante",
    "terminar_pedido_en" TIMESTAMPTZ(3),

    CONSTRAINT "AcuerdoPago_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CubiertoPorAcuerdo" (
    "id" UUID NOT NULL,
    "acuerdo_id" UUID NOT NULL,
    "orden" INTEGER NOT NULL,
    "concepto" "ConceptoPago" NOT NULL,
    "periodo" DATE,
    "cobro_arreglo_id" UUID,
    "valor_centavos" INTEGER NOT NULL,

    CONSTRAINT "CubiertoPorAcuerdo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CuotaAcuerdo" (
    "id" UUID NOT NULL,
    "acuerdo_id" UUID NOT NULL,
    "numero" INTEGER NOT NULL,
    "valor_centavos" INTEGER NOT NULL,
    "vence" DATE NOT NULL,
    "recordada_en" TIMESTAMPTZ(3),
    "vencida_avisada_en" TIMESTAMPTZ(3),

    CONSTRAINT "CuotaAcuerdo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AcuerdoPago_contrato_id_propuesto_en_idx" ON "AcuerdoPago"("contrato_id", "propuesto_en");

-- CreateIndex
CREATE UNIQUE INDEX "CubiertoPorAcuerdo_acuerdo_id_orden_key" ON "CubiertoPorAcuerdo"("acuerdo_id", "orden");

-- CreateIndex
CREATE INDEX "CuotaAcuerdo_vence_idx" ON "CuotaAcuerdo"("vence");

-- CreateIndex
CREATE UNIQUE INDEX "CuotaAcuerdo_acuerdo_id_numero_key" ON "CuotaAcuerdo"("acuerdo_id", "numero");

-- CreateIndex
CREATE INDEX "Pago_cuota_id_idx" ON "Pago"("cuota_id");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentoEmitido_acuerdo_id_key" ON "DocumentoEmitido"("acuerdo_id");

-- AddForeignKey
ALTER TABLE "Pago" ADD CONSTRAINT "Pago_cuota_id_fkey" FOREIGN KEY ("cuota_id") REFERENCES "CuotaAcuerdo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentoEmitido" ADD CONSTRAINT "DocumentoEmitido_acuerdo_id_fkey" FOREIGN KEY ("acuerdo_id") REFERENCES "AcuerdoPago"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AcuerdoPago" ADD CONSTRAINT "AcuerdoPago_contrato_id_fkey" FOREIGN KEY ("contrato_id") REFERENCES "Contrato"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AcuerdoPago" ADD CONSTRAINT "AcuerdoPago_anterior_id_fkey" FOREIGN KEY ("anterior_id") REFERENCES "AcuerdoPago"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CubiertoPorAcuerdo" ADD CONSTRAINT "CubiertoPorAcuerdo_acuerdo_id_fkey" FOREIGN KEY ("acuerdo_id") REFERENCES "AcuerdoPago"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CubiertoPorAcuerdo" ADD CONSTRAINT "CubiertoPorAcuerdo_cobro_arreglo_id_fkey" FOREIGN KEY ("cobro_arreglo_id") REFERENCES "CobroArreglo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CuotaAcuerdo" ADD CONSTRAINT "CuotaAcuerdo_acuerdo_id_fkey" FOREIGN KEY ("acuerdo_id") REFERENCES "AcuerdoPago"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Escritos a mano: Prisma no sabe declarar índices parciales. Una propuesta abierta y un acuerdo vigente por contrato.
CREATE UNIQUE INDEX "acuerdo_pago_una_propuesta" ON "AcuerdoPago"("contrato_id") WHERE "estado" = 'PROPUESTO';
CREATE UNIQUE INDEX "acuerdo_pago_uno_vigente" ON "AcuerdoPago"("contrato_id") WHERE "estado" = 'VIGENTE';
