-- CreateEnum
CREATE TYPE "GrupoAviso" AS ENUM ('PAGOS', 'URGENTE', 'VENCIMIENTOS', 'ARREGLOS', 'CONTRATO');

-- CreateEnum
CREATE TYPE "EstadoEnvioPush" AS ENUM ('ENVIANDO', 'POR_REPETIR', 'ENVIADO', 'ENTREGADO', 'FALLIDO');

-- CreateTable
CREATE TABLE "DispositivoPush" (
    "id" UUID NOT NULL,
    "codigo" TEXT NOT NULL,
    "arrendador_id" UUID,
    "inquilino_id" UUID,
    "activo" BOOLEAN NOT NULL DEFAULT true,
    "registrado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "DispositivoPush_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PreferenciaAviso" (
    "id" UUID NOT NULL,
    "arrendador_id" UUID,
    "inquilino_id" UUID,
    "grupo" "GrupoAviso" NOT NULL,
    "activo" BOOLEAN NOT NULL,

    CONSTRAINT "PreferenciaAviso_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EnvioPush" (
    "id" UUID NOT NULL,
    "alerta_id" UUID NOT NULL,
    "dispositivo_id" UUID NOT NULL,
    "estado" "EstadoEnvioPush" NOT NULL,
    "intentos" INTEGER NOT NULL DEFAULT 1,
    "ticket" TEXT,
    "creado_en" TIMESTAMPTZ(3) NOT NULL,
    "actualizado_en" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "EnvioPush_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DispositivoPush_codigo_key" ON "DispositivoPush"("codigo");

-- CreateIndex
CREATE INDEX "DispositivoPush_arrendador_id_idx" ON "DispositivoPush"("arrendador_id");

-- CreateIndex
CREATE INDEX "DispositivoPush_inquilino_id_idx" ON "DispositivoPush"("inquilino_id");

-- CreateIndex
CREATE UNIQUE INDEX "PreferenciaAviso_arrendador_id_grupo_key" ON "PreferenciaAviso"("arrendador_id", "grupo");

-- CreateIndex
CREATE UNIQUE INDEX "PreferenciaAviso_inquilino_id_grupo_key" ON "PreferenciaAviso"("inquilino_id", "grupo");

-- CreateIndex
CREATE INDEX "EnvioPush_dispositivo_id_idx" ON "EnvioPush"("dispositivo_id");

-- CreateIndex
CREATE INDEX "EnvioPush_estado_actualizado_en_idx" ON "EnvioPush"("estado", "actualizado_en");

-- CreateIndex
CREATE UNIQUE INDEX "EnvioPush_alerta_id_dispositivo_id_key" ON "EnvioPush"("alerta_id", "dispositivo_id");

-- CreateIndex
CREATE INDEX "Alerta_creado_en_idx" ON "Alerta"("creado_en");

-- AddForeignKey
ALTER TABLE "DispositivoPush" ADD CONSTRAINT "DispositivoPush_arrendador_id_fkey" FOREIGN KEY ("arrendador_id") REFERENCES "Arrendador"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DispositivoPush" ADD CONSTRAINT "DispositivoPush_inquilino_id_fkey" FOREIGN KEY ("inquilino_id") REFERENCES "Inquilino"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PreferenciaAviso" ADD CONSTRAINT "PreferenciaAviso_arrendador_id_fkey" FOREIGN KEY ("arrendador_id") REFERENCES "Arrendador"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PreferenciaAviso" ADD CONSTRAINT "PreferenciaAviso_inquilino_id_fkey" FOREIGN KEY ("inquilino_id") REFERENCES "Inquilino"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EnvioPush" ADD CONSTRAINT "EnvioPush_alerta_id_fkey" FOREIGN KEY ("alerta_id") REFERENCES "Alerta"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EnvioPush" ADD CONSTRAINT "EnvioPush_dispositivo_id_fkey" FOREIGN KEY ("dispositivo_id") REFERENCES "DispositivoPush"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Prisma no modela las restricciones CHECK; `prisma migrate diff` no las ve y no hay deriva.
ALTER TABLE "DispositivoPush" ADD CONSTRAINT "dispositivo_un_solo_dueno"
  CHECK (num_nonnulls("arrendador_id", "inquilino_id") = 1);
ALTER TABLE "PreferenciaAviso" ADD CONSTRAINT "preferencia_un_solo_dueno"
  CHECK (num_nonnulls("arrendador_id", "inquilino_id") = 1);
