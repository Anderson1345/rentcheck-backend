-- CreateEnum
CREATE TYPE "EstadoArriendoPropio" AS ENUM ('ACTIVO', 'TERMINADO', 'PASO_A_CONTRATO');

-- CreateEnum
CREATE TYPE "EstadoInvitacionArriendo" AS ENUM ('ABIERTA', 'TOMADA', 'ACEPTADA', 'NO_ES', 'ANULADA');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TipoAlerta" ADD VALUE 'INVITACION_ARRIENDO_MARCADA';
ALTER TYPE "TipoAlerta" ADD VALUE 'INVITACION_ARRIENDO_TOMADA';
ALTER TYPE "TipoAlerta" ADD VALUE 'INVITACION_ARRIENDO_RESPONDIDA';

-- CreateTable
CREATE TABLE "ArriendoPropio" (
    "id" UUID NOT NULL,
    "inquilino_id" UUID NOT NULL,
    "lugar" TEXT NOT NULL,
    "nombre_arrendador" TEXT,
    "valor_centavos" INTEGER NOT NULL,
    "dia_pago" INTEGER NOT NULL,
    "desde" DATE NOT NULL,
    "estado" "EstadoArriendoPropio" NOT NULL DEFAULT 'ACTIVO',
    "contrato_id" UUID,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "terminado_en" TIMESTAMPTZ(3),

    CONSTRAINT "ArriendoPropio_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PagoPropio" (
    "id" UUID NOT NULL,
    "arriendo_id" UUID NOT NULL,
    "mes" DATE NOT NULL,
    "valor_centavos" INTEGER NOT NULL,
    "fecha" DATE NOT NULL,
    "medio" "MedioPago" NOT NULL,
    "nota" TEXT,
    "foto_ruta" TEXT,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "anulado_en" TIMESTAMPTZ(3),
    "pago_id" UUID,

    CONSTRAINT "PagoPropio_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DanoPropio" (
    "id" UUID NOT NULL,
    "arriendo_id" UUID NOT NULL,
    "que_paso" TEXT NOT NULL,
    "avisado_el" DATE,
    "avisado_como" TEXT,
    "arreglado_el" DATE,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DanoPropio_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FotoPropia" (
    "id" UUID NOT NULL,
    "arriendo_id" UUID NOT NULL,
    "dano_id" UUID,
    "espacio" TEXT,
    "ruta" TEXT NOT NULL,
    "subida_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FotoPropia_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvitacionArriendo" (
    "id" UUID NOT NULL,
    "arriendo_id" UUID NOT NULL,
    "codigo_hash" TEXT NOT NULL,
    "con_fotos" BOOLEAN NOT NULL,
    "con_danos" BOOLEAN NOT NULL,
    "estado" "EstadoInvitacionArriendo" NOT NULL DEFAULT 'ABIERTA',
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "vence_en" TIMESTAMPTZ(3) NOT NULL,
    "respondida_en" TIMESTAMPTZ(3),
    "pagos_vistos" UUID[],
    "pagos_marcados" UUID[],
    "tomada_por" UUID,
    "tomada_en" TIMESTAMPTZ(3),
    "propuesta" JSONB,
    "pagos_aceptados" UUID[],
    "resuelta_en" TIMESTAMPTZ(3),

    CONSTRAINT "InvitacionArriendo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ArriendoPropio_contrato_id_key" ON "ArriendoPropio"("contrato_id");

-- CreateIndex
CREATE INDEX "ArriendoPropio_inquilino_id_estado_idx" ON "ArriendoPropio"("inquilino_id", "estado");

-- CreateIndex
CREATE UNIQUE INDEX "PagoPropio_pago_id_key" ON "PagoPropio"("pago_id");

-- CreateIndex
CREATE INDEX "PagoPropio_arriendo_id_mes_idx" ON "PagoPropio"("arriendo_id", "mes");

-- CreateIndex
CREATE INDEX "DanoPropio_arriendo_id_creado_en_idx" ON "DanoPropio"("arriendo_id", "creado_en");

-- CreateIndex
CREATE INDEX "FotoPropia_arriendo_id_subida_en_idx" ON "FotoPropia"("arriendo_id", "subida_en");

-- CreateIndex
CREATE UNIQUE INDEX "InvitacionArriendo_codigo_hash_key" ON "InvitacionArriendo"("codigo_hash");

-- CreateIndex
CREATE INDEX "InvitacionArriendo_arriendo_id_idx" ON "InvitacionArriendo"("arriendo_id");

-- CreateIndex
CREATE INDEX "InvitacionArriendo_tomada_por_idx" ON "InvitacionArriendo"("tomada_por");

-- AddForeignKey
ALTER TABLE "ArriendoPropio" ADD CONSTRAINT "ArriendoPropio_inquilino_id_fkey" FOREIGN KEY ("inquilino_id") REFERENCES "Inquilino"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ArriendoPropio" ADD CONSTRAINT "ArriendoPropio_contrato_id_fkey" FOREIGN KEY ("contrato_id") REFERENCES "Contrato"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PagoPropio" ADD CONSTRAINT "PagoPropio_arriendo_id_fkey" FOREIGN KEY ("arriendo_id") REFERENCES "ArriendoPropio"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PagoPropio" ADD CONSTRAINT "PagoPropio_pago_id_fkey" FOREIGN KEY ("pago_id") REFERENCES "Pago"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DanoPropio" ADD CONSTRAINT "DanoPropio_arriendo_id_fkey" FOREIGN KEY ("arriendo_id") REFERENCES "ArriendoPropio"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FotoPropia" ADD CONSTRAINT "FotoPropia_arriendo_id_fkey" FOREIGN KEY ("arriendo_id") REFERENCES "ArriendoPropio"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FotoPropia" ADD CONSTRAINT "FotoPropia_dano_id_fkey" FOREIGN KEY ("dano_id") REFERENCES "DanoPropio"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvitacionArriendo" ADD CONSTRAINT "InvitacionArriendo_arriendo_id_fkey" FOREIGN KEY ("arriendo_id") REFERENCES "ArriendoPropio"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvitacionArriendo" ADD CONSTRAINT "InvitacionArriendo_tomada_por_fkey" FOREIGN KEY ("tomada_por") REFERENCES "Arrendador"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Una sola invitación en curso por arriendo.
CREATE UNIQUE INDEX "InvitacionArriendo_una_en_curso" ON "InvitacionArriendo"("arriendo_id") WHERE "estado" IN ('ABIERTA', 'TOMADA');
