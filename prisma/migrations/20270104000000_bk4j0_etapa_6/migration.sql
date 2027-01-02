-- CreateEnum
CREATE TYPE "TipoDocumentoIdentidad" AS ENUM ('CC', 'CE', 'PPT', 'PASAPORTE', 'NIT');

-- CreateEnum
CREATE TYPE "CategoriaGasto" AS ENUM ('PREDIAL', 'ADMINISTRACION', 'SEGURO', 'MEJORA', 'ARREGLO', 'SERVICIOS', 'OTRO');

-- CreateEnum
CREATE TYPE "PermisoAyudante" AS ENUM ('PAGOS', 'ARREGLOS', 'CONTRATOS');

-- CreateEnum
CREATE TYPE "QuienQuitoAyudante" AS ENUM ('DUENO', 'AYUDANTE');

-- CreateEnum
CREATE TYPE "RespuestaOpinion" AS ENUM ('BIEN', 'REGULAR', 'MAL');

-- CreateEnum
CREATE TYPE "ProveedorPagoEnLinea" AS ENUM ('DE_MENTIRA', 'WOMPI_PRUEBAS');

-- CreateEnum
CREATE TYPE "EstadoIntentoPago" AS ENUM ('CREADO', 'EN_PROCESO', 'APROBADO', 'RECHAZADO', 'VENCIDO');

-- CreateEnum
CREATE TYPE "MotivoPorAclarar" AS ENUM ('YA_ESTABA_PAGADO', 'CAMBIO_LO_QUE_FALTA', 'CONTRATO_NO_SIGUE', 'OTRO', 'DEVUELTO_CON_PAZ_Y_SALVO');

-- CreateEnum
CREATE TYPE "ResultadoEventoPago" AS ENUM ('APLICADO', 'SIN_EFECTO', 'NO_COINCIDE', 'POR_ACLARAR');

-- AlterEnum
ALTER TYPE "MedioPago" ADD VALUE 'EN_LINEA';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TipoAlerta" ADD VALUE 'AYUDANTE_ACEPTO';
ALTER TYPE "TipoAlerta" ADD VALUE 'AYUDANTE_SE_CERRO';
ALTER TYPE "TipoAlerta" ADD VALUE 'OPINIONES_LISTAS';
ALTER TYPE "TipoAlerta" ADD VALUE 'OPINION_RESPONDIDA';
ALTER TYPE "TipoAlerta" ADD VALUE 'HISTORIAL_COMPARTIDO';
ALTER TYPE "TipoAlerta" ADD VALUE 'PAGO_EN_LINEA_APROBADO';
ALTER TYPE "TipoAlerta" ADD VALUE 'PAGO_EN_LINEA_POR_ACLARAR';
ALTER TYPE "TipoAlerta" ADD VALUE 'PAGO_EN_LINEA_DEVUELTO';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TipoHecho" ADD VALUE 'GASTO_ANOTADO';
ALTER TYPE "TipoHecho" ADD VALUE 'GASTO_CORREGIDO';
ALTER TYPE "TipoHecho" ADD VALUE 'GASTO_ANULADO';
ALTER TYPE "TipoHecho" ADD VALUE 'AYUDANTE_INVITADO';
ALTER TYPE "TipoHecho" ADD VALUE 'AYUDANTE_ACEPTADO';
ALTER TYPE "TipoHecho" ADD VALUE 'AYUDANTE_QUITADO';
ALTER TYPE "TipoHecho" ADD VALUE 'OPINION_ENVIADA';
ALTER TYPE "TipoHecho" ADD VALUE 'OPINION_CAMBIADA';
ALTER TYPE "TipoHecho" ADD VALUE 'OPINION_RETIRADA';
ALTER TYPE "TipoHecho" ADD VALUE 'OPINION_RESPONDIDA';
ALTER TYPE "TipoHecho" ADD VALUE 'HISTORIAL_COMPARTIDO';
ALTER TYPE "TipoHecho" ADD VALUE 'HISTORIAL_QUITADO';
ALTER TYPE "TipoHecho" ADD VALUE 'PAGO_EN_LINEA_EMPEZADO';
ALTER TYPE "TipoHecho" ADD VALUE 'PAGO_EN_LINEA_NO_PASO';
ALTER TYPE "TipoHecho" ADD VALUE 'PAGO_EN_LINEA_APROBADO';
ALTER TYPE "TipoHecho" ADD VALUE 'PAGO_EN_LINEA_POR_ACLARAR';
ALTER TYPE "TipoHecho" ADD VALUE 'PAGO_EN_LINEA_DEVUELTO';

-- AlterTable
ALTER TABLE "Arrendador" ADD COLUMN     "acepta_pago_en_linea" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "tipo_documento" "TipoDocumentoIdentidad";

-- AlterTable
ALTER TABLE "Inquilino" ADD COLUMN     "tipo_documento" "TipoDocumentoIdentidad";

-- AlterTable
ALTER TABLE "Contrato" ADD COLUMN     "inquilino_tipo_documento" "TipoDocumentoIdentidad";

-- AlterTable
ALTER TABLE "Pago" ADD COLUMN     "es_de_prueba" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Alerta" ADD COLUMN     "acceso_ayudante_id" UUID;

-- AlterTable
ALTER TABLE "Hecho" ADD COLUMN     "ayudante_id" UUID;

-- AlterTable
ALTER TABLE "FacturaServicio" ADD COLUMN     "numero_factura_escrito" TEXT;

-- CreateTable
CREATE TABLE "Gasto" (
    "id" UUID NOT NULL,
    "arrendador_id" UUID NOT NULL,
    "inmueble_id" UUID NOT NULL,
    "unidad_id" UUID,
    "categoria" "CategoriaGasto" NOT NULL,
    "en_que" TEXT NOT NULL,
    "valor_centavos" INTEGER NOT NULL,
    "dia" DATE NOT NULL,
    "archivo_ruta" TEXT,
    "archivo_huella" TEXT,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "anulado_en" TIMESTAMPTZ(3),
    "motivo_anulacion" TEXT,

    CONSTRAINT "Gasto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccesoAyudante" (
    "id" UUID NOT NULL,
    "arrendador_id" UUID NOT NULL,
    "ayudante_id" UUID,
    "nombre" TEXT,
    "permisos" "PermisoAyudante"[],
    "codigo_hash" TEXT NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "vence_en" TIMESTAMPTZ(3) NOT NULL,
    "aceptado_en" TIMESTAMPTZ(3),
    "quitado_en" TIMESTAMPTZ(3),
    "quitado_por" "QuienQuitoAyudante",

    CONSTRAINT "AccesoAyudante_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Opinion" (
    "id" UUID NOT NULL,
    "contrato_id" UUID NOT NULL,
    "autor" "RolSolicitante" NOT NULL,
    "agua" "RespuestaOpinion",
    "humedad" "RespuestaOpinion",
    "ruido" "RespuestaOpinion",
    "seguridad" "RespuestaOpinion",
    "arreglos" "RespuestaOpinion",
    "cuido_el_lugar" "RespuestaOpinion",
    "aviso_los_danos" "RespuestaOpinion",
    "convivencia" "RespuestaOpinion",
    "devolucion" "RespuestaOpinion",
    "comunicacion" "RespuestaOpinion",
    "enviada_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publicada_en" TIMESTAMPTZ(3),
    "retirada_en" TIMESTAMPTZ(3),
    "respuesta" TEXT,
    "respondida_en" TIMESTAMPTZ(3),

    CONSTRAINT "Opinion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HistorialCompartido" (
    "id" UUID NOT NULL,
    "inquilino_id" UUID NOT NULL,
    "conversacion_id" UUID NOT NULL,
    "desde" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "hasta" TIMESTAMPTZ(3) NOT NULL,
    "contratos" UUID[],
    "con_opinion" UUID[],
    "version_texto" TEXT NOT NULL,
    "quitado_en" TIMESTAMPTZ(3),

    CONSTRAINT "HistorialCompartido_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IntentoPagoEnLinea" (
    "id" UUID NOT NULL,
    "contrato_id" UUID NOT NULL,
    "inquilino_id" UUID NOT NULL,
    "concepto" "ConceptoPago" NOT NULL,
    "periodo" DATE,
    "cobro_arreglo_id" UUID,
    "cuota_id" UUID,
    "valor_centavos" INTEGER NOT NULL,
    "referencia" TEXT NOT NULL,
    "proveedor" "ProveedorPagoEnLinea" NOT NULL,
    "estado" "EstadoIntentoPago" NOT NULL DEFAULT 'CREADO',
    "transaccion_id" TEXT,
    "codigo_hash" TEXT,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "vence_en" TIMESTAMPTZ(3) NOT NULL,
    "resuelto_en" TIMESTAMPTZ(3),
    "cancelado_en" TIMESTAMPTZ(3),
    "consultado_en" TIMESTAMPTZ(3),
    "pago_id" UUID,
    "por_aclarar_en" TIMESTAMPTZ(3),
    "motivo_por_aclarar" "MotivoPorAclarar",
    "devuelto_en" TIMESTAMPTZ(3),

    CONSTRAINT "IntentoPagoEnLinea_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EventoPagoEnLinea" (
    "id" UUID NOT NULL,
    "evento_id" TEXT NOT NULL,
    "huella" TEXT NOT NULL,
    "resultado" "ResultadoEventoPago" NOT NULL,
    "intento_id" UUID,
    "recibido_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EventoPagoEnLinea_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Gasto_arrendador_id_dia_id_idx" ON "Gasto"("arrendador_id", "dia" DESC, "id" DESC);

-- CreateIndex
CREATE INDEX "Gasto_inmueble_id_dia_idx" ON "Gasto"("inmueble_id", "dia");

-- CreateIndex
CREATE INDEX "Gasto_unidad_id_idx" ON "Gasto"("unidad_id");

-- CreateIndex
CREATE UNIQUE INDEX "AccesoAyudante_codigo_hash_key" ON "AccesoAyudante"("codigo_hash");

-- CreateIndex
CREATE INDEX "AccesoAyudante_arrendador_id_quitado_en_idx" ON "AccesoAyudante"("arrendador_id", "quitado_en");

-- CreateIndex
CREATE INDEX "AccesoAyudante_ayudante_id_quitado_en_idx" ON "AccesoAyudante"("ayudante_id", "quitado_en");

-- CreateIndex
CREATE INDEX "Opinion_publicada_en_enviada_en_idx" ON "Opinion"("publicada_en", "enviada_en");

-- CreateIndex
CREATE UNIQUE INDEX "Opinion_contrato_id_autor_key" ON "Opinion"("contrato_id", "autor");

-- CreateIndex
CREATE INDEX "HistorialCompartido_conversacion_id_desde_idx" ON "HistorialCompartido"("conversacion_id", "desde" DESC);

-- CreateIndex
CREATE INDEX "HistorialCompartido_inquilino_id_idx" ON "HistorialCompartido"("inquilino_id");

-- CreateIndex
CREATE UNIQUE INDEX "IntentoPagoEnLinea_referencia_key" ON "IntentoPagoEnLinea"("referencia");

-- CreateIndex
CREATE UNIQUE INDEX "IntentoPagoEnLinea_transaccion_id_key" ON "IntentoPagoEnLinea"("transaccion_id");

-- CreateIndex
CREATE UNIQUE INDEX "IntentoPagoEnLinea_codigo_hash_key" ON "IntentoPagoEnLinea"("codigo_hash");

-- CreateIndex
CREATE UNIQUE INDEX "IntentoPagoEnLinea_pago_id_key" ON "IntentoPagoEnLinea"("pago_id");

-- CreateIndex
CREATE INDEX "IntentoPagoEnLinea_contrato_id_creado_en_idx" ON "IntentoPagoEnLinea"("contrato_id", "creado_en" DESC);

-- CreateIndex
CREATE INDEX "IntentoPagoEnLinea_inquilino_id_idx" ON "IntentoPagoEnLinea"("inquilino_id");

-- CreateIndex
CREATE INDEX "IntentoPagoEnLinea_estado_vence_en_idx" ON "IntentoPagoEnLinea"("estado", "vence_en");

-- CreateIndex
CREATE INDEX "IntentoPagoEnLinea_cobro_arreglo_id_idx" ON "IntentoPagoEnLinea"("cobro_arreglo_id");

-- CreateIndex
CREATE INDEX "IntentoPagoEnLinea_cuota_id_idx" ON "IntentoPagoEnLinea"("cuota_id");

-- CreateIndex
CREATE UNIQUE INDEX "EventoPagoEnLinea_evento_id_key" ON "EventoPagoEnLinea"("evento_id");

-- CreateIndex
CREATE INDEX "EventoPagoEnLinea_intento_id_idx" ON "EventoPagoEnLinea"("intento_id");

-- CreateIndex
CREATE INDEX "Inquilino_cedula_idx" ON "Inquilino"("cedula");

-- CreateIndex
CREATE INDEX "Alerta_acceso_ayudante_id_idx" ON "Alerta"("acceso_ayudante_id");

-- CreateIndex
CREATE INDEX "Hecho_ayudante_id_idx" ON "Hecho"("ayudante_id");

-- AddForeignKey
ALTER TABLE "Alerta" ADD CONSTRAINT "Alerta_acceso_ayudante_id_fkey" FOREIGN KEY ("acceso_ayudante_id") REFERENCES "AccesoAyudante"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Hecho" ADD CONSTRAINT "Hecho_ayudante_id_fkey" FOREIGN KEY ("ayudante_id") REFERENCES "AccesoAyudante"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Gasto" ADD CONSTRAINT "Gasto_arrendador_id_fkey" FOREIGN KEY ("arrendador_id") REFERENCES "Arrendador"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Gasto" ADD CONSTRAINT "Gasto_inmueble_id_fkey" FOREIGN KEY ("inmueble_id") REFERENCES "Inmueble"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Gasto" ADD CONSTRAINT "Gasto_unidad_id_fkey" FOREIGN KEY ("unidad_id") REFERENCES "Unidad"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccesoAyudante" ADD CONSTRAINT "AccesoAyudante_arrendador_id_fkey" FOREIGN KEY ("arrendador_id") REFERENCES "Arrendador"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccesoAyudante" ADD CONSTRAINT "AccesoAyudante_ayudante_id_fkey" FOREIGN KEY ("ayudante_id") REFERENCES "Arrendador"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Opinion" ADD CONSTRAINT "Opinion_contrato_id_fkey" FOREIGN KEY ("contrato_id") REFERENCES "Contrato"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HistorialCompartido" ADD CONSTRAINT "HistorialCompartido_inquilino_id_fkey" FOREIGN KEY ("inquilino_id") REFERENCES "Inquilino"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HistorialCompartido" ADD CONSTRAINT "HistorialCompartido_conversacion_id_fkey" FOREIGN KEY ("conversacion_id") REFERENCES "Conversacion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntentoPagoEnLinea" ADD CONSTRAINT "IntentoPagoEnLinea_contrato_id_fkey" FOREIGN KEY ("contrato_id") REFERENCES "Contrato"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntentoPagoEnLinea" ADD CONSTRAINT "IntentoPagoEnLinea_inquilino_id_fkey" FOREIGN KEY ("inquilino_id") REFERENCES "Inquilino"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntentoPagoEnLinea" ADD CONSTRAINT "IntentoPagoEnLinea_cobro_arreglo_id_fkey" FOREIGN KEY ("cobro_arreglo_id") REFERENCES "CobroArreglo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntentoPagoEnLinea" ADD CONSTRAINT "IntentoPagoEnLinea_cuota_id_fkey" FOREIGN KEY ("cuota_id") REFERENCES "CuotaAcuerdo"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntentoPagoEnLinea" ADD CONSTRAINT "IntentoPagoEnLinea_pago_id_fkey" FOREIGN KEY ("pago_id") REFERENCES "Pago"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventoPagoEnLinea" ADD CONSTRAINT "EventoPagoEnLinea_intento_id_fkey" FOREIGN KEY ("intento_id") REFERENCES "IntentoPagoEnLinea"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ---- A mano: lo que Prisma no modela ----

-- La identidad es tipo y número (J5). Todo lo de hoy es CC (tipo nulo) y ya era único por número, así que el índice nuevo cabe
-- sin tocar ninguna fila. Primero se crea y después se quita el anterior: en ningún momento queda sin índice único.
CREATE UNIQUE INDEX "Inquilino_documento_key" ON "Inquilino"(COALESCE("tipo_documento", 'CC'::"TipoDocumentoIdentidad"), "cedula");
DROP INDEX "Inquilino_cedula_key";

-- Aquí no se mueve plata (R25): un pago en línea siempre es de prueba. Con ::text porque un valor nuevo de una lista no se
-- puede usar en la misma transacción que lo crea.
ALTER TABLE "Pago" ADD CONSTRAINT "pago_en_linea_es_de_prueba" CHECK ("medio"::text IS DISTINCT FROM 'EN_LINEA' OR "es_de_prueba");

ALTER TABLE "Gasto" ADD CONSTRAINT "gasto_con_valor" CHECK ("valor_centavos" > 0);
ALTER TABLE "Gasto" ADD CONSTRAINT "gasto_archivo_con_huella" CHECK (("archivo_ruta" IS NULL) = ("archivo_huella" IS NULL));

-- Un solo acceso vivo por pareja. Nadie se ayuda a sí mismo. Aceptar y quitar siempre dicen quién.
CREATE UNIQUE INDEX "AccesoAyudante_uno_vivo" ON "AccesoAyudante"("arrendador_id", "ayudante_id") WHERE "quitado_en" IS NULL AND "ayudante_id" IS NOT NULL;
ALTER TABLE "AccesoAyudante" ADD CONSTRAINT "acceso_no_es_uno_mismo" CHECK ("ayudante_id" IS DISTINCT FROM "arrendador_id");
ALTER TABLE "AccesoAyudante" ADD CONSTRAINT "acceso_aceptado_con_cuenta" CHECK (("aceptado_en" IS NULL) = ("ayudante_id" IS NULL));
ALTER TABLE "AccesoAyudante" ADD CONSTRAINT "acceso_quitado_con_quien" CHECK (("quitado_en" IS NULL) = ("quitado_por" IS NULL));

-- Cada quien opina de lo suyo.
ALTER TABLE "Opinion" ADD CONSTRAINT "opinion_de_lo_suyo" CHECK (
  CASE "autor"
    WHEN 'INQUILINO' THEN num_nonnulls("cuido_el_lugar", "aviso_los_danos", "convivencia", "devolucion", "comunicacion") = 0
    ELSE num_nonnulls("agua", "humedad", "ruido", "seguridad", "arreglos", "respuesta") = 0
  END);

ALTER TABLE "HistorialCompartido" ADD CONSTRAINT "historial_termina_despues" CHECK ("hasta" > "desde");

-- Qué paga un intento va completo y es una sola cosa.
ALTER TABLE "IntentoPagoEnLinea" ADD CONSTRAINT "intento_dice_que_paga" CHECK (
  ("periodo" IS NOT NULL) = ("concepto" = 'CANON')
  AND ("cobro_arreglo_id" IS NOT NULL) = ("concepto" = 'ARREGLO')
  AND ("cuota_id" IS NOT NULL) = ("concepto" = 'CUOTA_ACUERDO'));
ALTER TABLE "IntentoPagoEnLinea" ADD CONSTRAINT "intento_con_valor" CHECK ("valor_centavos" > 0);
ALTER TABLE "IntentoPagoEnLinea" ADD CONSTRAINT "intento_por_aclarar_con_motivo" CHECK (("por_aclarar_en" IS NULL) = ("motivo_por_aclarar" IS NULL));
ALTER TABLE "IntentoPagoEnLinea" ADD CONSTRAINT "intento_con_pago_aprobado" CHECK ("pago_id" IS NULL OR "estado" = 'APROBADO');

-- Uno en curso por cada cosa que se paga. Los nulos se cambian por un valor fijo: para un índice único, dos nulos no son iguales.
CREATE UNIQUE INDEX "IntentoPagoEnLinea_uno_en_curso" ON "IntentoPagoEnLinea"(
  "contrato_id",
  "concepto",
  COALESCE("periodo", DATE '1900-01-01'),
  COALESCE("cobro_arreglo_id", "cuota_id", '00000000-0000-0000-0000-000000000000'::uuid)
) WHERE "estado" IN ('CREADO', 'EN_PROCESO');
