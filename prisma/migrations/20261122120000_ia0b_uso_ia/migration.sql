-- IA0-B: registro de uso del módulo de IA (solo metadatos: nunca texto, imagen ni respuesta).
-- Aditiva: un enum y una tabla nueva con dos índices. No toca ninguna tabla ni índice existente.
-- CreateEnum
CREATE TYPE "ResultadoUsoIa" AS ENUM ('OK', 'CACHE', 'ERROR', 'CUOTA', 'TIEMPO');

-- CreateTable
CREATE TABLE "UsoIa" (
    "id" UUID NOT NULL,
    "usuario_id" TEXT,
    "tarea" TEXT NOT NULL,
    "proveedor" TEXT NOT NULL,
    "modelo" TEXT NOT NULL,
    "resultado" "ResultadoUsoIa" NOT NULL,
    "duracion_ms" INTEGER NOT NULL,
    "tokens_entrada" INTEGER,
    "tokens_salida" INTEGER,
    "creado_en" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UsoIa_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "UsoIa_creado_en_idx" ON "UsoIa"("creado_en");

-- CreateIndex
CREATE INDEX "UsoIa_usuario_id_creado_en_idx" ON "UsoIa"("usuario_id", "creado_en");
