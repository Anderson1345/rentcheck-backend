-- CreateEnum
CREATE TYPE "MedioAceptacionPolitica" AS ENUM ('REGISTRO', 'APP');

-- AlterEnum
ALTER TYPE "TipoAlerta" ADD VALUE 'INQUILINO_CERRO_CUENTA';

-- AlterEnum
ALTER TYPE "PropositoCodigoCorreo" ADD VALUE 'YA_TIENE_CUENTA';

-- AlterEnum
ALTER TYPE "TipoHecho" ADD VALUE 'CUENTA_CERRADA';

-- AlterTable
ALTER TABLE "Arrendador" ADD COLUMN     "baja_en" TIMESTAMPTZ(3),
ADD COLUMN     "sesiones_desde" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "Inquilino" ADD COLUMN     "baja_en" TIMESTAMPTZ(3),
ADD COLUMN     "sesiones_desde" TIMESTAMPTZ(3),
ALTER COLUMN "telefono" DROP NOT NULL;

-- CreateTable
CREATE TABLE "AceptacionPolitica" (
    "id" UUID NOT NULL,
    "arrendador_id" UUID,
    "inquilino_id" UUID,
    "version" TEXT NOT NULL,
    "medio" "MedioAceptacionPolitica" NOT NULL,
    "aceptada_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "AceptacionPolitica_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "AceptacionPolitica_arrendador_id_version_key" ON "AceptacionPolitica"("arrendador_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "AceptacionPolitica_inquilino_id_version_key" ON "AceptacionPolitica"("inquilino_id", "version");

-- AddForeignKey
ALTER TABLE "AceptacionPolitica" ADD CONSTRAINT "AceptacionPolitica_arrendador_id_fkey" FOREIGN KEY ("arrendador_id") REFERENCES "Arrendador"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AceptacionPolitica" ADD CONSTRAINT "AceptacionPolitica_inquilino_id_fkey" FOREIGN KEY ("inquilino_id") REFERENCES "Inquilino"("id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- Prisma no modela lo que sigue; `prisma migrate diff` no lo ve y no hay deriva.
ALTER TABLE "AceptacionPolitica" ADD CONSTRAINT "aceptacion_un_solo_dueno"
  CHECK (num_nonnulls("arrendador_id", "inquilino_id") = 1);

-- Solo se agrega, con la misma excepción que el registro de hechos (BK1 F1).
CREATE FUNCTION "aceptacion_solo_se_agrega"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'UPDATE' AND current_setting('rentcheck.permitir_limpiar_hechos', true) = 'si' THEN
    IF TG_LEVEL = 'ROW' THEN
      RETURN OLD;
    END IF;
    RETURN NULL;
  END IF;
  RAISE EXCEPTION 'ACEPTACION_INMUTABLE: las aceptaciones de la política solo se agregan (% rechazado).', TG_OP;
END;
$$;

CREATE TRIGGER "aceptacion_no_se_cambia" BEFORE UPDATE OR DELETE ON "AceptacionPolitica"
  FOR EACH ROW EXECUTE FUNCTION "aceptacion_solo_se_agrega"();

CREATE TRIGGER "aceptacion_no_se_vacia" BEFORE TRUNCATE ON "AceptacionPolitica"
  FOR EACH STATEMENT EXECUTE FUNCTION "aceptacion_solo_se_agrega"();
