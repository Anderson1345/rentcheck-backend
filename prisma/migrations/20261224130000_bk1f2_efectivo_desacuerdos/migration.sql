-- BK1 F2 (B-97, B-45): efectivo, pagos anotados por el arrendador, desacuerdos y anulación.
-- Aditiva: enums y valores nuevos, columnas opcionales (o con valor por defecto) en "Pago", dos tablas nuevas y la clave de
-- idempotencia con dueño arrendador. Sin backfill: ninguna fila existente cambia de significado (todas tienen inquilino).
-- CreateEnum
CREATE TYPE "MedioPago" AS ENUM ('EFECTIVO', 'TRANSFERENCIA', 'CONSIGNACION', 'OTRO');

-- CreateEnum
CREATE TYPE "MotivoAnulacionPago" AS ENUM ('VALOR_EQUIVOCADO', 'MES_EQUIVOCADO', 'PAGO_REPETIDO', 'NO_SE_RECIBIO', 'OTRO');

-- CreateEnum
CREATE TYPE "RespuestaInquilinoPago" AS ENUM ('CONFIRMO', 'NO_FUE_ASI');

-- CreateEnum
CREATE TYPE "TipoDesacuerdo" AS ENUM ('NO_LO_RECIBI', 'NO_LO_ENTREGUE', 'NO_DEBIO_ANULARSE');

-- CreateEnum
CREATE TYPE "ResolucionDesacuerdo" AS ENUM ('SI_LO_RECIBI', 'ME_EQUIVOQUE', 'SI_FUE_ASI', 'PAGO_ANULADO', 'ESTA_BIEN');

-- AlterEnum
ALTER TYPE "EstadoPago" ADD VALUE 'ANULADO';

-- AlterEnum
ALTER TYPE "MotivoRechazoPago" ADD VALUE 'EFECTIVO_NO_RECIBIDO';

-- AlterEnum


ALTER TYPE "TipoAlerta" ADD VALUE 'PAGO_ANOTADO';
ALTER TYPE "TipoAlerta" ADD VALUE 'DESACUERDO_ABIERTO';
ALTER TYPE "TipoAlerta" ADD VALUE 'DESACUERDO_NUEVA_VERSION';
ALTER TYPE "TipoAlerta" ADD VALUE 'DESACUERDO_RESUELTO';

-- AlterEnum


ALTER TYPE "TipoHecho" ADD VALUE 'PAGO_ANOTADO';
ALTER TYPE "TipoHecho" ADD VALUE 'PAGO_RESPONDIDO';
ALTER TYPE "TipoHecho" ADD VALUE 'PAGO_ANULADO';
ALTER TYPE "TipoHecho" ADD VALUE 'DESACUERDO_ABIERTO';
ALTER TYPE "TipoHecho" ADD VALUE 'DESACUERDO_VERSION_AGREGADA';
ALTER TYPE "TipoHecho" ADD VALUE 'DESACUERDO_RESUELTO';

-- AlterTable
ALTER TABLE "Pago" ADD COLUMN     "anulado_en" TIMESTAMPTZ(3),
ADD COLUMN     "entregado_por" TEXT,
ADD COLUMN     "medio" "MedioPago",
ADD COLUMN     "mensaje_anulacion" TEXT,
ADD COLUMN     "motivo_anulacion" "MotivoAnulacionPago",
ADD COLUMN     "recibido_por" TEXT,
ADD COLUMN     "registrado_por" "RolSolicitante" NOT NULL DEFAULT 'INQUILINO',
ADD COLUMN     "respondido_en" TIMESTAMPTZ(3),
ADD COLUMN     "respondido_medio" "MedioHecho",
ADD COLUMN     "respuesta_inquilino" "RespuestaInquilinoPago";

-- AlterTable
ALTER TABLE "ClaveIdempotencia" ADD COLUMN     "arrendador_id" UUID,
ALTER COLUMN "inquilino_id" DROP NOT NULL;

-- CreateTable
CREATE TABLE "Desacuerdo" (
    "id" UUID NOT NULL,
    "contrato_id" UUID NOT NULL,
    "pago_id" UUID,
    "tipo" "TipoDesacuerdo" NOT NULL,
    "abierto_por" "RolSolicitante" NOT NULL,
    "abierto_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resuelto_en" TIMESTAMPTZ(3),
    "resuelto_por" "RolSolicitante",
    "resolucion" "ResolucionDesacuerdo",

    CONSTRAINT "Desacuerdo_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VersionDesacuerdo" (
    "id" UUID NOT NULL,
    "desacuerdo_id" UUID NOT NULL,
    "autor" "RolSolicitante" NOT NULL,
    "medio" "MedioHecho" NOT NULL,
    "texto" TEXT,
    "foto_ruta" TEXT,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VersionDesacuerdo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Desacuerdo_contrato_id_resuelto_en_idx" ON "Desacuerdo"("contrato_id", "resuelto_en");

-- CreateIndex
CREATE INDEX "Desacuerdo_pago_id_abierto_en_idx" ON "Desacuerdo"("pago_id", "abierto_en" DESC);

-- CreateIndex
CREATE INDEX "VersionDesacuerdo_desacuerdo_id_creado_en_idx" ON "VersionDesacuerdo"("desacuerdo_id", "creado_en");

-- CreateIndex
CREATE UNIQUE INDEX "ClaveIdempotencia_arrendador_id_endpoint_clave_key" ON "ClaveIdempotencia"("arrendador_id", "endpoint", "clave");

-- AddForeignKey
ALTER TABLE "Desacuerdo" ADD CONSTRAINT "Desacuerdo_contrato_id_fkey" FOREIGN KEY ("contrato_id") REFERENCES "Contrato"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Desacuerdo" ADD CONSTRAINT "Desacuerdo_pago_id_fkey" FOREIGN KEY ("pago_id") REFERENCES "Pago"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VersionDesacuerdo" ADD CONSTRAINT "VersionDesacuerdo_desacuerdo_id_fkey" FOREIGN KEY ("desacuerdo_id") REFERENCES "Desacuerdo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Escrito a mano (Prisma no modela CHECK ni índices parciales).
-- La clave tiene exactamente un dueño.
ALTER TABLE "ClaveIdempotencia" ADD CONSTRAINT "clave_idempotencia_un_solo_dueno"
  CHECK (num_nonnulls("inquilino_id", "arrendador_id") = 1);

-- Como máximo un desacuerdo abierto por pago (y uno por contrato para los que no son sobre un pago).
CREATE UNIQUE INDEX "desacuerdo_uno_abierto_por_pago" ON "Desacuerdo"("pago_id")
  WHERE "resuelto_en" IS NULL AND "pago_id" IS NOT NULL;
CREATE UNIQUE INDEX "desacuerdo_uno_abierto_por_contrato" ON "Desacuerdo"("contrato_id")
  WHERE "resuelto_en" IS NULL AND "pago_id" IS NULL;

-- El texto de una versión no pasa de 500 caracteres.
ALTER TABLE "VersionDesacuerdo" ADD CONSTRAINT "version_desacuerdo_texto_corto"
  CHECK (char_length("texto") <= 500);
