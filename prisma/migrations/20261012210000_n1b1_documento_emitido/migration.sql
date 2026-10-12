-- N1-B1: documentos que RentCheck emite y numera por arrendador (recibos de pago; el paz y salvo llega en N1-B2).
-- Aditiva: un enum y una tabla nueva con sus índices únicos (arrendador, tipo, número), código de verificación y
-- pago; claves foráneas ON DELETE RESTRICT. No toca ninguna tabla ni índice existente.
-- CreateEnum
CREATE TYPE "TipoDocumentoEmitido" AS ENUM ('RECIBO', 'PAZ_Y_SALVO');

-- CreateTable
CREATE TABLE "DocumentoEmitido" (
    "id" UUID NOT NULL,
    "arrendador_id" UUID NOT NULL,
    "contrato_id" UUID NOT NULL,
    "tipo" "TipoDocumentoEmitido" NOT NULL,
    "numero" INTEGER NOT NULL,
    "codigo_verificacion" TEXT NOT NULL,
    "ruta" TEXT NOT NULL,
    "hash_sha256" TEXT NOT NULL,
    "emitido_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "pago_id" UUID,
    "fecha_corte" DATE,
    "anulado_en" TIMESTAMP(3),

    CONSTRAINT "DocumentoEmitido_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DocumentoEmitido_pago_id_key" ON "DocumentoEmitido"("pago_id");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentoEmitido_arrendador_id_tipo_numero_key" ON "DocumentoEmitido"("arrendador_id", "tipo", "numero");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentoEmitido_codigo_verificacion_key" ON "DocumentoEmitido"("codigo_verificacion");

-- AddForeignKey
ALTER TABLE "DocumentoEmitido" ADD CONSTRAINT "DocumentoEmitido_arrendador_id_fkey" FOREIGN KEY ("arrendador_id") REFERENCES "Arrendador"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentoEmitido" ADD CONSTRAINT "DocumentoEmitido_contrato_id_fkey" FOREIGN KEY ("contrato_id") REFERENCES "Contrato"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentoEmitido" ADD CONSTRAINT "DocumentoEmitido_pago_id_fkey" FOREIGN KEY ("pago_id") REFERENCES "Pago"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
