-- CreateEnum
CREATE TYPE "FranjaVisita" AS ENUM ('MANANA', 'TARDE');

-- CreateEnum
CREATE TYPE "RespuestaArreglo" AS ENUM ('QUEDO_BIEN', 'SIGUE_DANADO');

-- CreateEnum
CREATE TYPE "TipoSeguimientoArreglo" AS ENUM ('NOTA', 'FOTO', 'FACTURA');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TipoAlerta" ADD VALUE 'ARREGLO_ANOTADO';
ALTER TYPE "TipoAlerta" ADD VALUE 'ARREGLO_VISITA';
ALTER TYPE "TipoAlerta" ADD VALUE 'ARREGLO_SEGUIMIENTO';
ALTER TYPE "TipoAlerta" ADD VALUE 'ARREGLO_REABIERTO';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TipoHecho" ADD VALUE 'ARREGLO_ANOTADO';
ALTER TYPE "TipoHecho" ADD VALUE 'ARREGLO_VISITA';
ALTER TYPE "TipoHecho" ADD VALUE 'ARREGLO_DATOS_CAMBIADOS';
ALTER TYPE "TipoHecho" ADD VALUE 'ARREGLO_SEGUIMIENTO';
ALTER TYPE "TipoHecho" ADD VALUE 'ARREGLO_QUEDO_BIEN';
ALTER TYPE "TipoHecho" ADD VALUE 'ARREGLO_REABIERTO';

-- AlterTable
ALTER TABLE "SolicitudMantenimiento" ADD COLUMN     "anotada_por" "RolSolicitante" NOT NULL DEFAULT 'INQUILINO',
ADD COLUMN     "contrato_id" UUID,
ADD COLUMN     "costo_centavos" INTEGER,
ADD COLUMN     "lo_arreglo_nombre" TEXT,
ADD COLUMN     "lo_arreglo_telefono" TEXT,
ADD COLUMN     "pedida_el" DATE,
ADD COLUMN     "pedida_por" "RolSolicitante" NOT NULL DEFAULT 'INQUILINO',
ADD COLUMN     "respondida_en" TIMESTAMPTZ(3),
ADD COLUMN     "respuesta_inquilino" "RespuestaArreglo",
ADD COLUMN     "titulo" TEXT,
ADD COLUMN     "veces_reabierta" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "visita_en" DATE,
ADD COLUMN     "visita_franja" "FranjaVisita";

-- CreateTable
CREATE TABLE "SeguimientoArreglo" (
    "id" UUID NOT NULL,
    "solicitud_id" UUID NOT NULL,
    "autor" "RolSolicitante" NOT NULL,
    "tipo" "TipoSeguimientoArreglo" NOT NULL,
    "texto" TEXT,
    "archivo_ruta" TEXT,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SeguimientoArreglo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SeguimientoArreglo_solicitud_id_creado_en_idx" ON "SeguimientoArreglo"("solicitud_id", "creado_en");

-- CreateIndex
CREATE INDEX "SolicitudMantenimiento_contrato_id_idx" ON "SolicitudMantenimiento"("contrato_id");

-- AddForeignKey
ALTER TABLE "SolicitudMantenimiento" ADD CONSTRAINT "SolicitudMantenimiento_contrato_id_fkey" FOREIGN KEY ("contrato_id") REFERENCES "Contrato"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SeguimientoArreglo" ADD CONSTRAINT "SeguimientoArreglo_solicitud_id_fkey" FOREIGN KEY ("solicitud_id") REFERENCES "SolicitudMantenimiento"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

