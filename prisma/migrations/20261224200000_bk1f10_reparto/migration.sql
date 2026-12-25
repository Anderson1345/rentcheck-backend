-- CreateEnum
CREATE TYPE "MetodoReparto" AS ENUM ('PERSONAS', 'PARTES_IGUALES', 'PORCENTAJE');

-- CreateEnum
CREATE TYPE "EstadoParte" AS ENUM ('POR_DAR', 'DICE_QUE_DIO', 'RECIBIDA', 'EN_RECLAMO');

-- CreateEnum
CREATE TYPE "MotivoReclamoParte" AS ENUM ('PERSONAS_EQUIVOCADAS', 'VALOR_NO_COINCIDE', 'NO_VIVIA_AHI', 'YA_LA_DI', 'NO_USO_ESE_SERVICIO', 'OTRO');

-- CreateEnum
CREATE TYPE "ResolucionReclamo" AS ENUM ('ACEPTADO', 'RECHAZADO');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TipoAlerta" ADD VALUE 'REGLA_REPARTO_CAMBIADA';
ALTER TYPE "TipoAlerta" ADD VALUE 'PARTE_ENVIADA';
ALTER TYPE "TipoAlerta" ADD VALUE 'PARTE_CAMBIO';
ALTER TYPE "TipoAlerta" ADD VALUE 'PARTE_DICHA';
ALTER TYPE "TipoAlerta" ADD VALUE 'PARTE_RESPONDIDA';
ALTER TYPE "TipoAlerta" ADD VALUE 'PARTE_RECLAMADA';
ALTER TYPE "TipoAlerta" ADD VALUE 'RECLAMO_RESPONDIDO';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TipoHecho" ADD VALUE 'FACTURA_VALOR_CORREGIDO';
ALTER TYPE "TipoHecho" ADD VALUE 'REGLA_REPARTO_CAMBIADA';
ALTER TYPE "TipoHecho" ADD VALUE 'PARTE_ENVIADA';
ALTER TYPE "TipoHecho" ADD VALUE 'PARTE_DADA';
ALTER TYPE "TipoHecho" ADD VALUE 'PARTE_RECIBIDA';
ALTER TYPE "TipoHecho" ADD VALUE 'PARTE_NO_RECIBIDA';
ALTER TYPE "TipoHecho" ADD VALUE 'PARTE_RECLAMADA';
ALTER TYPE "TipoHecho" ADD VALUE 'RECLAMO_RESUELTO';

-- CreateTable
CREATE TABLE "ReglaReparto" (
    "id" UUID NOT NULL,
    "inmueble_id" UUID NOT NULL,
    "servicio" "TipoServicio" NOT NULL,
    "version" INTEGER NOT NULL,
    "metodo" "MetodoReparto" NOT NULL,
    "vigente_desde" DATE NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ReglaReparto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ParticipanteReparto" (
    "id" UUID NOT NULL,
    "regla_id" UUID NOT NULL,
    "unidad_id" UUID,
    "peso" INTEGER NOT NULL,
    "orden" INTEGER NOT NULL,

    CONSTRAINT "ParticipanteReparto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RepartoFactura" (
    "id" UUID NOT NULL,
    "factura_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "metodo" "MetodoReparto" NOT NULL,
    "regla_id" UUID,
    "huella" TEXT NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "RepartoFactura_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ParteFactura" (
    "id" UUID NOT NULL,
    "reparto_id" UUID NOT NULL,
    "contrato_id" UUID,
    "peso" INTEGER NOT NULL,
    "valor_centavos" INTEGER NOT NULL,
    "orden" INTEGER NOT NULL,
    "estado" "EstadoParte" NOT NULL,
    "entregado_centavos" INTEGER NOT NULL DEFAULT 0,
    "dicho_centavos" INTEGER NOT NULL DEFAULT 0,
    "medio" "MedioPago",
    "dicha_en" TIMESTAMPTZ(3),
    "recibida_en" TIMESTAMPTZ(3),

    CONSTRAINT "ParteFactura_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReclamoParte" (
    "id" UUID NOT NULL,
    "factura_id" UUID NOT NULL,
    "contrato_id" UUID NOT NULL,
    "parte_id" UUID NOT NULL,
    "motivo" "MotivoReclamoParte" NOT NULL,
    "texto" TEXT,
    "foto_ruta" TEXT,
    "creado_en" TIMESTAMPTZ(3) NOT NULL,
    "resuelto_en" TIMESTAMPTZ(3),
    "resolucion" "ResolucionReclamo",
    "explicacion" TEXT,

    CONSTRAINT "ReclamoParte_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ReglaReparto_inmueble_id_servicio_version_key" ON "ReglaReparto"("inmueble_id", "servicio", "version");

-- CreateIndex
CREATE INDEX "ParticipanteReparto_unidad_id_idx" ON "ParticipanteReparto"("unidad_id");

-- CreateIndex
CREATE UNIQUE INDEX "ParticipanteReparto_regla_id_unidad_id_key" ON "ParticipanteReparto"("regla_id", "unidad_id");

-- CreateIndex
CREATE INDEX "RepartoFactura_regla_id_idx" ON "RepartoFactura"("regla_id");

-- CreateIndex
CREATE UNIQUE INDEX "RepartoFactura_factura_id_version_key" ON "RepartoFactura"("factura_id", "version");

-- CreateIndex
CREATE INDEX "ParteFactura_contrato_id_idx" ON "ParteFactura"("contrato_id");

-- CreateIndex
CREATE UNIQUE INDEX "ParteFactura_reparto_id_contrato_id_key" ON "ParteFactura"("reparto_id", "contrato_id");

-- CreateIndex
CREATE INDEX "ReclamoParte_factura_id_contrato_id_idx" ON "ReclamoParte"("factura_id", "contrato_id");

-- CreateIndex
CREATE INDEX "ReclamoParte_contrato_id_idx" ON "ReclamoParte"("contrato_id");

-- CreateIndex
CREATE INDEX "ReclamoParte_parte_id_idx" ON "ReclamoParte"("parte_id");

-- AddForeignKey
ALTER TABLE "ReglaReparto" ADD CONSTRAINT "ReglaReparto_inmueble_id_fkey" FOREIGN KEY ("inmueble_id") REFERENCES "Inmueble"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ParticipanteReparto" ADD CONSTRAINT "ParticipanteReparto_regla_id_fkey" FOREIGN KEY ("regla_id") REFERENCES "ReglaReparto"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ParticipanteReparto" ADD CONSTRAINT "ParticipanteReparto_unidad_id_fkey" FOREIGN KEY ("unidad_id") REFERENCES "Unidad"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepartoFactura" ADD CONSTRAINT "RepartoFactura_factura_id_fkey" FOREIGN KEY ("factura_id") REFERENCES "FacturaServicio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RepartoFactura" ADD CONSTRAINT "RepartoFactura_regla_id_fkey" FOREIGN KEY ("regla_id") REFERENCES "ReglaReparto"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ParteFactura" ADD CONSTRAINT "ParteFactura_reparto_id_fkey" FOREIGN KEY ("reparto_id") REFERENCES "RepartoFactura"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ParteFactura" ADD CONSTRAINT "ParteFactura_contrato_id_fkey" FOREIGN KEY ("contrato_id") REFERENCES "Contrato"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReclamoParte" ADD CONSTRAINT "ReclamoParte_factura_id_fkey" FOREIGN KEY ("factura_id") REFERENCES "FacturaServicio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReclamoParte" ADD CONSTRAINT "ReclamoParte_contrato_id_fkey" FOREIGN KEY ("contrato_id") REFERENCES "Contrato"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReclamoParte" ADD CONSTRAINT "ReclamoParte_parte_id_fkey" FOREIGN KEY ("parte_id") REFERENCES "ParteFactura"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- PostgreSQL deja repetir NULL en un índice único: quien arrienda entra una sola vez.
CREATE UNIQUE INDEX "ParticipanteReparto_arrendador_key" ON "ParticipanteReparto" ("regla_id") WHERE "unidad_id" IS NULL;
CREATE UNIQUE INDEX "ParteFactura_arrendador_key" ON "ParteFactura" ("reparto_id") WHERE "contrato_id" IS NULL;
CREATE UNIQUE INDEX "ReclamoParte_abierto_key" ON "ReclamoParte" ("factura_id", "contrato_id") WHERE "resuelto_en" IS NULL;

ALTER TABLE "ReglaReparto" ADD CONSTRAINT "ReglaReparto_servicio_check" CHECK ("servicio" <> 'ADMINISTRACION');
ALTER TABLE "ParticipanteReparto" ADD CONSTRAINT "ParticipanteReparto_peso_check" CHECK ("peso" >= 0);
ALTER TABLE "ParteFactura" ADD CONSTRAINT "ParteFactura_valores_check" CHECK ("peso" >= 0 AND "valor_centavos" >= 0 AND "entregado_centavos" >= 0 AND "dicho_centavos" >= 0);
ALTER TABLE "ReclamoParte" ADD CONSTRAINT "ReclamoParte_resuelto_check" CHECK (("resuelto_en" IS NULL) = ("resolucion" IS NULL) AND ("resolucion" IS DISTINCT FROM 'RECHAZADO' OR "explicacion" IS NOT NULL));
