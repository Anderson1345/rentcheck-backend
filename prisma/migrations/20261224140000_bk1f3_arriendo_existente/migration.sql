-- CreateEnum
CREATE TYPE "OrigenContrato" AS ENUM ('CREADO_EN_RENTCHECK', 'YA_EXISTIA');

-- CreateEnum
CREATE TYPE "AcuerdoContrato" AS ENUM ('DE_PALABRA', 'ESCRITO');

-- CreateEnum
CREATE TYPE "ConceptoPago" AS ENUM ('CANON', 'SALDO_ANTERIOR');

-- AlterEnum
ALTER TYPE "TipoDocumentoContrato" ADD VALUE 'CONTRATO_APORTADO';

-- AlterEnum
ALTER TYPE "TipoDesacuerdo" ADD VALUE 'SALDO_NO_ES_ASI';

-- AlterEnum
ALTER TYPE "ResolucionDesacuerdo" ADD VALUE 'SALDO_CORREGIDO';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TipoHecho" ADD VALUE 'SALDO_ANTERIOR_CORREGIDO';
ALTER TYPE "TipoHecho" ADD VALUE 'CONTRATO_APORTADO';

-- AlterTable
ALTER TABLE "Inmueble" ALTER COLUMN "matricula_inmobiliaria" DROP NOT NULL;

-- AlterTable
ALTER TABLE "Unidad" ALTER COLUMN "acepta_mascotas" DROP NOT NULL;

-- AlterTable
ALTER TABLE "Inquilino" ALTER COLUMN "cedula" DROP NOT NULL;

-- AlterTable
ALTER TABLE "Contrato" ADD COLUMN     "acuerdo" "AcuerdoContrato",
ADD COLUMN     "cuentas_desde" DATE,
ADD COLUMN     "origen" "OrigenContrato" NOT NULL DEFAULT 'CREADO_EN_RENTCHECK',
ADD COLUMN     "saldo_anterior_centavos" INTEGER,
ADD COLUMN     "termino_meses" INTEGER,
ADD COLUMN     "ultimo_aumento_previo" DATE,
ALTER COLUMN "inquilino_cedula" DROP NOT NULL;

-- AlterTable
ALTER TABLE "Pago" ADD COLUMN     "concepto" "ConceptoPago" NOT NULL DEFAULT 'CANON';


-- Escrito a mano (Prisma no modela CHECK). Las filas que ya existen tienen todo esto en NULL.
-- El saldo de antes solo existe con el mes desde el que se llevan las cuentas, que empieza un día 1.
ALTER TABLE "Contrato" ADD CONSTRAINT "contrato_cuentas_desde_dia_uno"
  CHECK (EXTRACT(DAY FROM "cuentas_desde") = 1);
ALTER TABLE "Contrato" ADD CONSTRAINT "contrato_saldo_anterior_valido"
  CHECK ("saldo_anterior_centavos" IS NULL OR ("saldo_anterior_centavos" >= 0 AND "cuentas_desde" IS NOT NULL));
ALTER TABLE "Contrato" ADD CONSTRAINT "contrato_termino_meses_valido"
  CHECK ("termino_meses" >= 1);
