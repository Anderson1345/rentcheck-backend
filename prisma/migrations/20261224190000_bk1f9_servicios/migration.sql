-- CreateEnum
CREATE TYPE "TipoServicio" AS ENUM ('AGUA', 'LUZ', 'GAS', 'INTERNET', 'ADMINISTRACION');

-- CreateEnum
CREATE TYPE "ModoServicio" AS ENUM ('QUIEN_VIVE_AHI', 'SE_REPARTE', 'VA_EN_EL_ARRIENDO', 'NO_HAY');

-- CreateEnum
CREATE TYPE "MotivoAnulacionFactura" AS ENUM ('VALOR_EQUIVOCADO', 'MES_EQUIVOCADO', 'REPETIDA', 'NO_ES_DE_AQUI', 'OTRO');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TipoHecho" ADD VALUE 'SERVICIO_CONFIGURADO';
ALTER TYPE "TipoHecho" ADD VALUE 'FACTURA_SUBIDA';
ALTER TYPE "TipoHecho" ADD VALUE 'FACTURA_PAGO_ANOTADO';
ALTER TYPE "TipoHecho" ADD VALUE 'FACTURA_PAGO_CONFIRMADO';
ALTER TYPE "TipoHecho" ADD VALUE 'FACTURA_ANULADA';

-- CreateTable
CREATE TABLE "ServicioUnidad" (
    "id" UUID NOT NULL,
    "unidad_id" UUID NOT NULL,
    "servicio" "TipoServicio" NOT NULL,
    "modo" "ModoServicio" NOT NULL,
    "numero_cuenta" TEXT,
    "vigente_desde" DATE NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ServicioUnidad_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FacturaServicio" (
    "id" UUID NOT NULL,
    "inmueble_id" UUID NOT NULL,
    "unidad_id" UUID,
    "contrato_id" UUID,
    "servicio" "TipoServicio" NOT NULL,
    "mes" DATE NOT NULL,
    "consumo_desde" DATE,
    "consumo_hasta" DATE,
    "numero_cuenta" TEXT,
    "numero_factura" TEXT,
    "valor_centavos" INTEGER NOT NULL,
    "deuda_anterior_centavos" INTEGER NOT NULL DEFAULT 0,
    "vence" DATE,
    "foto_ruta" TEXT,
    "subida_por" "RolSolicitante" NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL,
    "pagada_en" DATE,
    "comprobante_ruta" TEXT,
    "pago_anotado_por" "RolSolicitante",
    "pago_anotado_en" TIMESTAMPTZ(3),
    "pago_confirmado_en" TIMESTAMPTZ(3),
    "anulada_en" TIMESTAMPTZ(3),
    "motivo_anulacion" "MotivoAnulacionFactura",
    "mensaje_anulacion" TEXT,

    CONSTRAINT "FacturaServicio_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ServicioUnidad_unidad_id_servicio_vigente_desde_idx" ON "ServicioUnidad"("unidad_id", "servicio", "vigente_desde");

-- CreateIndex
CREATE INDEX "FacturaServicio_contrato_id_mes_idx" ON "FacturaServicio"("contrato_id", "mes");

-- CreateIndex
CREATE INDEX "FacturaServicio_inmueble_id_mes_idx" ON "FacturaServicio"("inmueble_id", "mes");

-- AddForeignKey
ALTER TABLE "ServicioUnidad" ADD CONSTRAINT "ServicioUnidad_unidad_id_fkey" FOREIGN KEY ("unidad_id") REFERENCES "Unidad"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FacturaServicio" ADD CONSTRAINT "FacturaServicio_inmueble_id_fkey" FOREIGN KEY ("inmueble_id") REFERENCES "Inmueble"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FacturaServicio" ADD CONSTRAINT "FacturaServicio_unidad_id_fkey" FOREIGN KEY ("unidad_id") REFERENCES "Unidad"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FacturaServicio" ADD CONSTRAINT "FacturaServicio_contrato_id_fkey" FOREIGN KEY ("contrato_id") REFERENCES "Contrato"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- La misma factura no entra dos veces, ni si dos personas la suben al tiempo.
CREATE UNIQUE INDEX "FacturaServicio_sin_repetir_key" ON "FacturaServicio" ("inmueble_id", "servicio", COALESCE("numero_cuenta", ''), "numero_factura") WHERE "numero_factura" IS NOT NULL AND "anulada_en" IS NULL;

ALTER TABLE "ServicioUnidad" ADD CONSTRAINT "ServicioUnidad_administracion_check" CHECK ("servicio" <> 'ADMINISTRACION' OR "modo" <> 'SE_REPARTE');
ALTER TABLE "FacturaServicio" ADD CONSTRAINT "FacturaServicio_valores_check" CHECK ("valor_centavos" > 0 AND "deuda_anterior_centavos" >= 0);
ALTER TABLE "FacturaServicio" ADD CONSTRAINT "FacturaServicio_compartida_check" CHECK (("unidad_id" IS NULL) = ("contrato_id" IS NULL));
ALTER TABLE "FacturaServicio" ADD CONSTRAINT "FacturaServicio_pago_check" CHECK (("pagada_en" IS NULL) = ("pago_anotado_por" IS NULL) AND ("pagada_en" IS NOT NULL OR ("comprobante_ruta" IS NULL AND "pago_confirmado_en" IS NULL)));
