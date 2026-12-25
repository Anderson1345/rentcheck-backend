-- BK1 F1 (B-99, B-76): registro de hechos y fecha en que se resolvió un pago o un arreglo.
-- Aditiva: tres enums, una tabla nueva con sus índices y claves foráneas ON DELETE RESTRICT, y dos columnas
-- nulas. Sin backfill: los pagos y arreglos que ya existen quedan con la fecha en NULL.
-- CreateEnum
CREATE TYPE "TipoHecho" AS ENUM ('PAGO_REPORTADO', 'PAGO_REEMPLAZADO', 'PAGO_APROBADO', 'PAGO_NO_APROBADO', 'CONTRATO_CREADO', 'CONTRATO_VINCULADO', 'CONTRATO_CORREGIDO', 'CONTRATO_ACTIVADO', 'CONTRATO_VENCIDO', 'CONTRATO_CANCELADO', 'CONTRATO_TERMINADO', 'INCREMENTO_APLICADO', 'PRORROGA_APLICADA', 'AVISO_NO_RENOVACION_DADO', 'AVISO_NO_RENOVACION_CANCELADO', 'TERMINACION_SOLICITADA', 'TERMINACION_CONFIRMADA', 'TERMINACION_CANCELADA', 'ARREGLO_PEDIDO', 'ARREGLO_CAMBIO_ESTADO', 'FOTO_INVENTARIO_AGREGADA', 'RECIBO_EMITIDO', 'PAZ_Y_SALVO_EMITIDO', 'CODIGO_ACCESO_REGENERADO');

-- CreateEnum
CREATE TYPE "ActorHecho" AS ENUM ('ARRENDADOR', 'INQUILINO', 'SISTEMA');

-- CreateEnum
CREATE TYPE "MedioHecho" AS ENUM ('APP', 'ENLACE', 'SISTEMA');

-- AlterTable
ALTER TABLE "Pago" ADD COLUMN     "resuelto_en" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "SolicitudMantenimiento" ADD COLUMN     "resuelta_en" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "Hecho" (
    "id" UUID NOT NULL,
    "secuencia" BIGSERIAL NOT NULL,
    "arrendador_id" UUID NOT NULL,
    "contrato_id" UUID,
    "unidad_id" UUID,
    "tipo" "TipoHecho" NOT NULL,
    "actor" "ActorHecho" NOT NULL,
    "actor_id" UUID,
    "medio" "MedioHecho" NOT NULL,
    "pago_id" UUID,
    "solicitud_id" UUID,
    "documento_emitido_id" UUID,
    "incremento_id" UUID,
    "prorroga_id" UUID,
    "antes" JSONB,
    "despues" JSONB,
    "ocurrido_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Hecho_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Hecho_secuencia_key" ON "Hecho"("secuencia");

-- CreateIndex
CREATE INDEX "Hecho_contrato_id_ocurrido_en_secuencia_idx" ON "Hecho"("contrato_id", "ocurrido_en" DESC, "secuencia" DESC);

-- CreateIndex
CREATE INDEX "Hecho_arrendador_id_ocurrido_en_idx" ON "Hecho"("arrendador_id", "ocurrido_en" DESC);

-- CreateIndex
CREATE INDEX "Hecho_unidad_id_ocurrido_en_idx" ON "Hecho"("unidad_id", "ocurrido_en" DESC);

-- CreateIndex
CREATE INDEX "Hecho_solicitud_id_idx" ON "Hecho"("solicitud_id");

-- CreateIndex
CREATE INDEX "Hecho_pago_id_idx" ON "Hecho"("pago_id");

-- AddForeignKey
ALTER TABLE "Hecho" ADD CONSTRAINT "Hecho_arrendador_id_fkey" FOREIGN KEY ("arrendador_id") REFERENCES "Arrendador"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Hecho" ADD CONSTRAINT "Hecho_contrato_id_fkey" FOREIGN KEY ("contrato_id") REFERENCES "Contrato"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Hecho" ADD CONSTRAINT "Hecho_unidad_id_fkey" FOREIGN KEY ("unidad_id") REFERENCES "Unidad"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Hecho" ADD CONSTRAINT "Hecho_pago_id_fkey" FOREIGN KEY ("pago_id") REFERENCES "Pago"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Hecho" ADD CONSTRAINT "Hecho_solicitud_id_fkey" FOREIGN KEY ("solicitud_id") REFERENCES "SolicitudMantenimiento"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Hecho" ADD CONSTRAINT "Hecho_documento_emitido_id_fkey" FOREIGN KEY ("documento_emitido_id") REFERENCES "DocumentoEmitido"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Hecho" ADD CONSTRAINT "Hecho_incremento_id_fkey" FOREIGN KEY ("incremento_id") REFERENCES "IncrementoIPC"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Hecho" ADD CONSTRAINT "Hecho_prorroga_id_fkey" FOREIGN KEY ("prorroga_id") REFERENCES "Prorroga"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- El registro solo se agrega. Prisma no modela los disparadores; `prisma migrate diff` no los ve y no hay deriva.
-- La única excepción es la variable de sesión `rentcheck.permitir_limpiar_hechos` = 'si', local a la transacción
-- (SET LOCAL / set_config(..., true)), que solo usan la limpieza de las pruebas y la siembra de desarrollo.
CREATE FUNCTION "hecho_solo_se_agrega"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'UPDATE' AND current_setting('rentcheck.permitir_limpiar_hechos', true) = 'si' THEN
    IF TG_LEVEL = 'ROW' THEN
      RETURN OLD;
    END IF;
    RETURN NULL;
  END IF;
  RAISE EXCEPTION 'HECHO_INMUTABLE: el registro de hechos solo se agrega (% rechazado).', TG_OP;
END;
$$;

CREATE TRIGGER "hecho_no_se_cambia" BEFORE UPDATE OR DELETE ON "Hecho"
  FOR EACH ROW EXECUTE FUNCTION "hecho_solo_se_agrega"();

CREATE TRIGGER "hecho_no_se_vacia" BEFORE TRUNCATE ON "Hecho"
  FOR EACH STATEMENT EXECUTE FUNCTION "hecho_solo_se_agrega"();
