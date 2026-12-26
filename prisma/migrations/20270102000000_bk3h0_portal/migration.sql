-- CreateEnum
CREATE TYPE "EstadoAnuncio" AS ENUM ('PUBLICADO', 'PAUSADO', 'CERRADO');

-- CreateEnum
CREATE TYPE "MotivoCierreAnuncio" AS ENUM ('SE_ARRENDO', 'LO_QUITO', 'REPORTES');

-- CreateEnum
CREATE TYPE "FrecuenciaBusqueda" AS ENUM ('APENAS_SALGA', 'UNA_VEZ_AL_DIA');

-- CreateEnum
CREATE TYPE "MascotaPresentacion" AS ENUM ('NO', 'GATO', 'PERRO', 'OTRA');

-- CreateEnum
CREATE TYPE "CodeudorPresentacion" AS ENUM ('SI', 'NO', 'LO_BUSCO');

-- CreateEnum
CREATE TYPE "EstadoConversacion" AS ENUM ('ABIERTA', 'CERRADA');

-- CreateEnum
CREATE TYPE "MotivoCierreConversacion" AS ENUM ('SE_ARRENDO', 'ANUNCIO_QUITADO', 'LA_CERRO_QUIEN_ARRIENDA', 'LA_CERRO_QUIEN_BUSCA', 'CUENTA_CERRADA');

-- CreateEnum
CREATE TYPE "EstadoVisita" AS ENUM ('PROPUESTA', 'CONFIRMADA', 'NINGUNO_SIRVE', 'CANCELADA', 'REEMPLAZADA', 'NO_VINO');

-- CreateEnum
CREATE TYPE "MotivoReporteAnuncio" AS ENUM ('PIDE_PLATA_ANTES', 'NO_EXISTE', 'YA_SE_ARRENDO', 'ME_TRATO_MAL', 'OTRO');

-- CreateEnum
CREATE TYPE "EstadoReporteAnuncio" AS ENUM ('POR_REVISAR', 'CONFIRMADO', 'DESCARTADO');

-- AlterEnum
ALTER TYPE "EstadoCobroArreglo" ADD VALUE 'PERDONADO';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TipoAlerta" ADD VALUE 'COBRO_ARREGLO_PERDONADO';
ALTER TYPE "TipoAlerta" ADD VALUE 'INVITACION_ARRIENDO_ANULADA';
ALTER TYPE "TipoAlerta" ADD VALUE 'ANUNCIO_POR_CONFIRMAR';
ALTER TYPE "TipoAlerta" ADD VALUE 'ANUNCIO_EN_REVISION';
ALTER TYPE "TipoAlerta" ADD VALUE 'ANUNCIO_REVISADO';
ALTER TYPE "TipoAlerta" ADD VALUE 'ANUNCIO_ARRENDADO';
ALTER TYPE "TipoAlerta" ADD VALUE 'BUSQUEDA_CON_ANUNCIOS';
ALTER TYPE "TipoAlerta" ADD VALUE 'CONVERSACION_NUEVA';
ALTER TYPE "TipoAlerta" ADD VALUE 'CONVERSACION_CERRADA';
ALTER TYPE "TipoAlerta" ADD VALUE 'MENSAJE_NUEVO';
ALTER TYPE "TipoAlerta" ADD VALUE 'WHATSAPP_COMPARTIDO';
ALTER TYPE "TipoAlerta" ADD VALUE 'VISITA_PROPUESTA';
ALTER TYPE "TipoAlerta" ADD VALUE 'VISITA_RESPONDIDA';
ALTER TYPE "TipoAlerta" ADD VALUE 'VISITA_CANCELADA';
ALTER TYPE "TipoAlerta" ADD VALUE 'VISITA_HOY';
ALTER TYPE "TipoAlerta" ADD VALUE 'CONTRATO_PARA_ACEPTAR';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TipoHecho" ADD VALUE 'COBRO_ARREGLO_PERDONADO';
ALTER TYPE "TipoHecho" ADD VALUE 'ANUNCIO_PUBLICADO';
ALTER TYPE "TipoHecho" ADD VALUE 'ANUNCIO_CAMBIADO';
ALTER TYPE "TipoHecho" ADD VALUE 'ANUNCIO_PAUSADO';
ALTER TYPE "TipoHecho" ADD VALUE 'ANUNCIO_ACTIVADO';
ALTER TYPE "TipoHecho" ADD VALUE 'ANUNCIO_CONFIRMADO';
ALTER TYPE "TipoHecho" ADD VALUE 'ANUNCIO_OCULTO';
ALTER TYPE "TipoHecho" ADD VALUE 'ANUNCIO_REVISADO';
ALTER TYPE "TipoHecho" ADD VALUE 'ANUNCIO_CERRADO';
ALTER TYPE "TipoHecho" ADD VALUE 'CONVERSACION_ABIERTA';
ALTER TYPE "TipoHecho" ADD VALUE 'CONVERSACION_CERRADA';
ALTER TYPE "TipoHecho" ADD VALUE 'WHATSAPP_COMPARTIDO';
ALTER TYPE "TipoHecho" ADD VALUE 'VISITA_PROPUESTA';
ALTER TYPE "TipoHecho" ADD VALUE 'VISITA_CAMBIO_ESTADO';

-- AlterEnum
ALTER TYPE "GrupoAviso" ADD VALUE 'MENSAJES';

-- AlterTable
ALTER TABLE "Arrendador" ADD COLUMN     "matricula_arrendador" TEXT;

-- AlterTable
ALTER TABLE "Inmueble" ADD COLUMN     "localidad" TEXT;

-- AlterTable
ALTER TABLE "Unidad" ADD COLUMN     "ascensor" BOOLEAN;

-- AlterTable
ALTER TABLE "FotoUnidad" ADD COLUMN     "miniatura_ruta" TEXT,
ADD COLUMN     "mostrar_habitada_en" TIMESTAMPTZ(3),
ADD COLUMN     "sin_ubicacion_en" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "CobroArreglo" ADD COLUMN     "perdonado_centavos" INTEGER,
ADD COLUMN     "perdonado_en" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "Alerta" ADD COLUMN     "anuncio_id" UUID,
ADD COLUMN     "conversacion_id" UUID;

-- CreateTable
CREATE TABLE "Anuncio" (
    "id" UUID NOT NULL,
    "unidad_id" UUID NOT NULL,
    "arrendador_id" UUID NOT NULL,
    "codigo" TEXT NOT NULL,
    "titulo" TEXT,
    "descripcion" TEXT,
    "estado" "EstadoAnuncio" NOT NULL DEFAULT 'PUBLICADO',
    "confirmado_en" TIMESTAMPTZ(3) NOT NULL,
    "recordado_en" TIMESTAMPTZ(3),
    "novedad_en" TIMESTAMPTZ(3) NOT NULL,
    "oculto_en" TIMESTAMPTZ(3),
    "explicacion" TEXT,
    "explicado_en" TIMESTAMPTZ(3),
    "cerrado_en" TIMESTAMPTZ(3),
    "motivo_cierre" "MotivoCierreAnuncio",
    "contrato_id" UUID,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Anuncio_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AnuncioGuardado" (
    "id" UUID NOT NULL,
    "inquilino_id" UUID NOT NULL,
    "anuncio_id" UUID NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AnuncioGuardado_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BusquedaGuardada" (
    "id" UUID NOT NULL,
    "inquilino_id" UUID NOT NULL,
    "tipo" "TipoUnidad",
    "ciudad" TEXT,
    "zonas" TEXT[],
    "maximo_centavos" BIGINT,
    "mascotas" BOOLEAN,
    "amoblado" BOOLEAN,
    "parqueadero" BOOLEAN,
    "sin_codeudor" BOOLEAN,
    "ascensor" BOOLEAN,
    "con_historia" BOOLEAN,
    "habitaciones_minimas" INTEGER,
    "frecuencia" "FrecuenciaBusqueda" NOT NULL,
    "activa" BOOLEAN NOT NULL DEFAULT true,
    "desde" TIMESTAMPTZ(3) NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BusquedaGuardada_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CoincidenciaBusqueda" (
    "id" UUID NOT NULL,
    "busqueda_id" UUID NOT NULL,
    "anuncio_id" UUID NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CoincidenciaBusqueda_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Conversacion" (
    "id" UUID NOT NULL,
    "anuncio_id" UUID NOT NULL,
    "inquilino_id" UUID NOT NULL,
    "personas" INTEGER,
    "mascota" "MascotaPresentacion",
    "codeudor" "CodeudorPresentacion",
    "mudanza_desde" DATE,
    "estado" "EstadoConversacion" NOT NULL DEFAULT 'ABIERTA',
    "motivo_cierre" "MotivoCierreConversacion",
    "cerrada_en" TIMESTAMPTZ(3),
    "whatsapp_arrendador_en" TIMESTAMPTZ(3),
    "whatsapp_inquilino_en" TIMESTAMPTZ(3),
    "leida_arrendador_en" TIMESTAMPTZ(3),
    "leida_inquilino_en" TIMESTAMPTZ(3),
    "contrato_id" UUID,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Conversacion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MensajeConversacion" (
    "id" UUID NOT NULL,
    "secuencia" BIGSERIAL NOT NULL,
    "conversacion_id" UUID NOT NULL,
    "autor" "RolSolicitante" NOT NULL,
    "texto" TEXT,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MensajeConversacion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Visita" (
    "id" UUID NOT NULL,
    "conversacion_id" UUID NOT NULL,
    "estado" "EstadoVisita" NOT NULL DEFAULT 'PROPUESTA',
    "horarios" TIMESTAMPTZ(3)[],
    "escogido" TIMESTAMPTZ(3),
    "recibe" TEXT,
    "cancelada_por" "RolSolicitante",
    "propuesta_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "respondida_en" TIMESTAMPTZ(3),
    "cerrada_en" TIMESTAMPTZ(3),
    "recordada_en" TIMESTAMPTZ(3),

    CONSTRAINT "Visita_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReporteAnuncio" (
    "id" UUID NOT NULL,
    "anuncio_id" UUID NOT NULL,
    "inquilino_id" UUID NOT NULL,
    "conversacion_id" UUID,
    "motivo" "MotivoReporteAnuncio" NOT NULL,
    "texto" TEXT,
    "estado" "EstadoReporteAnuncio" NOT NULL DEFAULT 'POR_REVISAR',
    "nota" TEXT,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revisado_en" TIMESTAMPTZ(3),

    CONSTRAINT "ReporteAnuncio_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Bloqueo" (
    "id" UUID NOT NULL,
    "arrendador_id" UUID NOT NULL,
    "inquilino_id" UUID NOT NULL,
    "bloqueado_por" "RolSolicitante" NOT NULL,
    "creado_en" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Bloqueo_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Anuncio_codigo_key" ON "Anuncio"("codigo");

-- CreateIndex
CREATE INDEX "Anuncio_unidad_id_idx" ON "Anuncio"("unidad_id");

-- CreateIndex
CREATE INDEX "Anuncio_arrendador_id_creado_en_idx" ON "Anuncio"("arrendador_id", "creado_en" DESC);

-- CreateIndex
CREATE INDEX "Anuncio_estado_confirmado_en_idx" ON "Anuncio"("estado", "confirmado_en");

-- CreateIndex
CREATE INDEX "Anuncio_contrato_id_idx" ON "Anuncio"("contrato_id");

-- CreateIndex
CREATE INDEX "AnuncioGuardado_anuncio_id_idx" ON "AnuncioGuardado"("anuncio_id");

-- CreateIndex
CREATE UNIQUE INDEX "AnuncioGuardado_inquilino_id_anuncio_id_key" ON "AnuncioGuardado"("inquilino_id", "anuncio_id");

-- CreateIndex
CREATE INDEX "BusquedaGuardada_inquilino_id_idx" ON "BusquedaGuardada"("inquilino_id");

-- CreateIndex
CREATE INDEX "BusquedaGuardada_activa_frecuencia_idx" ON "BusquedaGuardada"("activa", "frecuencia");

-- CreateIndex
CREATE INDEX "CoincidenciaBusqueda_anuncio_id_idx" ON "CoincidenciaBusqueda"("anuncio_id");

-- CreateIndex
CREATE UNIQUE INDEX "CoincidenciaBusqueda_busqueda_id_anuncio_id_key" ON "CoincidenciaBusqueda"("busqueda_id", "anuncio_id");

-- CreateIndex
CREATE UNIQUE INDEX "Conversacion_contrato_id_key" ON "Conversacion"("contrato_id");

-- CreateIndex
CREATE INDEX "Conversacion_inquilino_id_estado_idx" ON "Conversacion"("inquilino_id", "estado");

-- CreateIndex
CREATE INDEX "Conversacion_estado_cerrada_en_idx" ON "Conversacion"("estado", "cerrada_en");

-- CreateIndex
CREATE UNIQUE INDEX "Conversacion_anuncio_id_inquilino_id_key" ON "Conversacion"("anuncio_id", "inquilino_id");

-- CreateIndex
CREATE UNIQUE INDEX "MensajeConversacion_secuencia_key" ON "MensajeConversacion"("secuencia");

-- CreateIndex
CREATE INDEX "MensajeConversacion_conversacion_id_secuencia_idx" ON "MensajeConversacion"("conversacion_id", "secuencia");

-- CreateIndex
CREATE INDEX "Visita_conversacion_id_propuesta_en_idx" ON "Visita"("conversacion_id", "propuesta_en");

-- CreateIndex
CREATE INDEX "Visita_estado_escogido_idx" ON "Visita"("estado", "escogido");

-- CreateIndex
CREATE INDEX "ReporteAnuncio_anuncio_id_estado_idx" ON "ReporteAnuncio"("anuncio_id", "estado");

-- CreateIndex
CREATE INDEX "ReporteAnuncio_estado_creado_en_idx" ON "ReporteAnuncio"("estado", "creado_en");

-- CreateIndex
CREATE INDEX "ReporteAnuncio_conversacion_id_idx" ON "ReporteAnuncio"("conversacion_id");

-- CreateIndex
CREATE UNIQUE INDEX "ReporteAnuncio_inquilino_id_anuncio_id_key" ON "ReporteAnuncio"("inquilino_id", "anuncio_id");

-- CreateIndex
CREATE INDEX "Bloqueo_inquilino_id_idx" ON "Bloqueo"("inquilino_id");

-- CreateIndex
CREATE UNIQUE INDEX "Bloqueo_arrendador_id_inquilino_id_bloqueado_por_key" ON "Bloqueo"("arrendador_id", "inquilino_id", "bloqueado_por");

-- CreateIndex
CREATE INDEX "Alerta_anuncio_id_idx" ON "Alerta"("anuncio_id");

-- CreateIndex
CREATE INDEX "Alerta_conversacion_id_idx" ON "Alerta"("conversacion_id");

-- AddForeignKey
ALTER TABLE "Alerta" ADD CONSTRAINT "Alerta_anuncio_id_fkey" FOREIGN KEY ("anuncio_id") REFERENCES "Anuncio"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Alerta" ADD CONSTRAINT "Alerta_conversacion_id_fkey" FOREIGN KEY ("conversacion_id") REFERENCES "Conversacion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Anuncio" ADD CONSTRAINT "Anuncio_unidad_id_fkey" FOREIGN KEY ("unidad_id") REFERENCES "Unidad"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Anuncio" ADD CONSTRAINT "Anuncio_arrendador_id_fkey" FOREIGN KEY ("arrendador_id") REFERENCES "Arrendador"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Anuncio" ADD CONSTRAINT "Anuncio_contrato_id_fkey" FOREIGN KEY ("contrato_id") REFERENCES "Contrato"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnuncioGuardado" ADD CONSTRAINT "AnuncioGuardado_inquilino_id_fkey" FOREIGN KEY ("inquilino_id") REFERENCES "Inquilino"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnuncioGuardado" ADD CONSTRAINT "AnuncioGuardado_anuncio_id_fkey" FOREIGN KEY ("anuncio_id") REFERENCES "Anuncio"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BusquedaGuardada" ADD CONSTRAINT "BusquedaGuardada_inquilino_id_fkey" FOREIGN KEY ("inquilino_id") REFERENCES "Inquilino"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoincidenciaBusqueda" ADD CONSTRAINT "CoincidenciaBusqueda_busqueda_id_fkey" FOREIGN KEY ("busqueda_id") REFERENCES "BusquedaGuardada"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CoincidenciaBusqueda" ADD CONSTRAINT "CoincidenciaBusqueda_anuncio_id_fkey" FOREIGN KEY ("anuncio_id") REFERENCES "Anuncio"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Conversacion" ADD CONSTRAINT "Conversacion_anuncio_id_fkey" FOREIGN KEY ("anuncio_id") REFERENCES "Anuncio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Conversacion" ADD CONSTRAINT "Conversacion_inquilino_id_fkey" FOREIGN KEY ("inquilino_id") REFERENCES "Inquilino"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Conversacion" ADD CONSTRAINT "Conversacion_contrato_id_fkey" FOREIGN KEY ("contrato_id") REFERENCES "Contrato"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MensajeConversacion" ADD CONSTRAINT "MensajeConversacion_conversacion_id_fkey" FOREIGN KEY ("conversacion_id") REFERENCES "Conversacion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Visita" ADD CONSTRAINT "Visita_conversacion_id_fkey" FOREIGN KEY ("conversacion_id") REFERENCES "Conversacion"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReporteAnuncio" ADD CONSTRAINT "ReporteAnuncio_anuncio_id_fkey" FOREIGN KEY ("anuncio_id") REFERENCES "Anuncio"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReporteAnuncio" ADD CONSTRAINT "ReporteAnuncio_inquilino_id_fkey" FOREIGN KEY ("inquilino_id") REFERENCES "Inquilino"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReporteAnuncio" ADD CONSTRAINT "ReporteAnuncio_conversacion_id_fkey" FOREIGN KEY ("conversacion_id") REFERENCES "Conversacion"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bloqueo" ADD CONSTRAINT "Bloqueo_arrendador_id_fkey" FOREIGN KEY ("arrendador_id") REFERENCES "Arrendador"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bloqueo" ADD CONSTRAINT "Bloqueo_inquilino_id_fkey" FOREIGN KEY ("inquilino_id") REFERENCES "Inquilino"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Un solo anuncio sin cerrar por unidad.
CREATE UNIQUE INDEX "Anuncio_uno_sin_cerrar" ON "Anuncio"("unidad_id") WHERE "cerrado_en" IS NULL;

-- Una sola visita propuesta o confirmada por conversación.
CREATE UNIQUE INDEX "Visita_una_abierta" ON "Visita"("conversacion_id") WHERE "estado" IN ('PROPUESTA', 'CONFIRMADA');

-- El estado y la fecha de cierre no se pueden contradecir.
ALTER TABLE "Anuncio" ADD CONSTRAINT "anuncio_cerrado_con_fecha" CHECK (("estado" = 'CERRADO') = ("cerrado_en" IS NOT NULL));
ALTER TABLE "Conversacion" ADD CONSTRAINT "conversacion_cerrada_con_fecha" CHECK (("estado" = 'CERRADA') = ("cerrada_en" IS NOT NULL));
