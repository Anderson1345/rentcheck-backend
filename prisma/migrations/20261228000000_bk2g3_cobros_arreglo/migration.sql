-- CreateEnum
CREATE TYPE "SentidoCobroArreglo" AS ENUM ('LO_PAGA_EL_INQUILINO', 'SE_LE_DESCUENTA');

-- CreateEnum
CREATE TYPE "EstadoCobroArreglo" AS ENUM ('PROPUESTO', 'ACEPTADO', 'NO_ACEPTADO', 'RETIRADO');

-- AlterEnum
ALTER TYPE "ConceptoPago" ADD VALUE 'ARREGLO';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TipoAlerta" ADD VALUE 'COBRO_ARREGLO_PROPUESTO';
ALTER TYPE "TipoAlerta" ADD VALUE 'COBRO_ARREGLO_RESPONDIDO';
ALTER TYPE "TipoAlerta" ADD VALUE 'COBRO_ARREGLO_RETIRADO';
ALTER TYPE "TipoAlerta" ADD VALUE 'DESCUENTO_QUITAR_PEDIDO';
ALTER TYPE "TipoAlerta" ADD VALUE 'DESCUENTO_QUITAR_RESPONDIDO';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TipoHecho" ADD VALUE 'COBRO_ARREGLO_PROPUESTO';
ALTER TYPE "TipoHecho" ADD VALUE 'COBRO_ARREGLO_RESPONDIDO';
ALTER TYPE "TipoHecho" ADD VALUE 'COBRO_ARREGLO_RETIRADO';
ALTER TYPE "TipoHecho" ADD VALUE 'DESCUENTO_QUITAR_PEDIDO';
ALTER TYPE "TipoHecho" ADD VALUE 'DESCUENTO_QUITAR_RESPONDIDO';

-- AlterTable
ALTER TABLE "Pago" ADD COLUMN     "cobro_arreglo_id" UUID;

-- CreateTable
CREATE TABLE "CobroArreglo" (
    "id" UUID NOT NULL,
    "solicitud_id" UUID NOT NULL,
    "contrato_id" UUID NOT NULL,
    "sentido" "SentidoCobroArreglo" NOT NULL,
    "valor_centavos" INTEGER NOT NULL,
    "motivo" TEXT,
    "estado" "EstadoCobroArreglo" NOT NULL DEFAULT 'PROPUESTO',
    "propuesto_por" "RolSolicitante" NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cerrado_en" TIMESTAMPTZ(3),
    "quitar_pedido_por" "RolSolicitante",
    "quitar_pedido_en" TIMESTAMPTZ(3),

    CONSTRAINT "CobroArreglo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DescuentoCanon" (
    "id" UUID NOT NULL,
    "contrato_id" UUID NOT NULL,
    "cobro_id" UUID NOT NULL,
    "periodo" DATE NOT NULL,
    "valor_centavos" INTEGER NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "quitado_en" TIMESTAMPTZ(3),

    CONSTRAINT "DescuentoCanon_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CobroArreglo_solicitud_id_creado_en_idx" ON "CobroArreglo"("solicitud_id", "creado_en");

-- CreateIndex
CREATE INDEX "CobroArreglo_contrato_id_idx" ON "CobroArreglo"("contrato_id");

-- CreateIndex
CREATE INDEX "DescuentoCanon_contrato_id_periodo_idx" ON "DescuentoCanon"("contrato_id", "periodo");

-- CreateIndex
CREATE UNIQUE INDEX "DescuentoCanon_cobro_id_periodo_key" ON "DescuentoCanon"("cobro_id", "periodo");

-- CreateIndex
CREATE INDEX "Pago_cobro_arreglo_id_idx" ON "Pago"("cobro_arreglo_id");

-- AddForeignKey
ALTER TABLE "Pago" ADD CONSTRAINT "Pago_cobro_arreglo_id_fkey" FOREIGN KEY ("cobro_arreglo_id") REFERENCES "CobroArreglo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CobroArreglo" ADD CONSTRAINT "CobroArreglo_solicitud_id_fkey" FOREIGN KEY ("solicitud_id") REFERENCES "SolicitudMantenimiento"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CobroArreglo" ADD CONSTRAINT "CobroArreglo_contrato_id_fkey" FOREIGN KEY ("contrato_id") REFERENCES "Contrato"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DescuentoCanon" ADD CONSTRAINT "DescuentoCanon_contrato_id_fkey" FOREIGN KEY ("contrato_id") REFERENCES "Contrato"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DescuentoCanon" ADD CONSTRAINT "DescuentoCanon_cobro_id_fkey" FOREIGN KEY ("cobro_id") REFERENCES "CobroArreglo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Un solo cobro propuesto o aceptado por arreglo y sentido.
CREATE UNIQUE INDEX "cobro_arreglo_uno_vivo" ON "CobroArreglo"("solicitud_id", "sentido") WHERE "estado" IN ('PROPUESTO', 'ACEPTADO');
