# BK2 · Avance

Encargo: `..\_diseno\backend\BK2-ENCARGO.md`. Rama: `feat/bk2-etapa-4`, creada desde `main` en `cb8fe70`.
Si la sesión se corta: `git log --oneline cb8fe70..` y las etiquetas `bk2-g*` dicen qué fases están cerradas; se sigue con la primera sin etiqueta.

## Línea base (main, cb8fe70)

- `npx tsc --noEmit`: 0 errores.
- `npx jest --maxWorkers=2`: 124 archivos, 1.567 pruebas, todas en verde.
- OpenAPI de main: 190 operaciones. Copia en `..\_bk2-openapi\openapi-main-cb8fe70.json`, fuera del repositorio. Es igual al `openapi.json` de `..\_diseno\app`.

## Fases

| Fase | Estado | Commit | Migración |
|---|---|---|---|
| G1 | cerrada | etiqueta `bk2-g1` | `20261226000000_bk2g1_anulacion_paz_y_salvo` |
| G2 | | | |
| G3 | | | |
| G4 | | | |
| G5 | | | |
| G6 | | | |
| G7 | | | |
| G8 | | | |

## G1 · Pendientes de BK1 y de la app

**Plan**
1. Tabla `AnulacionPazYSalvo` (una abierta por documento, con índice único parcial), sus hechos y sus avisos. El arrendador pide o retira; responde el inquilino desde su cuenta, con el contrato bloqueado.
2. `corregirSaldo`, un reparto nuevo y aceptar un reclamo comprueban que no haya un paz y salvo vigente que los contradiga, dentro de la transacción.
3. Política opcional en `registro` y `completar-registro`, en la transacción de la cuenta.
4. PDF «ANULADO» hecho al pedirlo, sin tocar el original ni su huella.
5. Claves de idempotencia en enlaces y fotos de la ficha.
6. Campos que faltan en respuestas: solo se agregan.
7. Historia de la unidad: une contratos y hechos de la ficha con las reglas de `src/historia`.
8. `responder-varios`: uno por uno con `responderPago`, solo para confirmar.

**Hecho**
- Pruebas nuevas: `anulacion-paz-y-salvo` (7), `pendientes-bk1` (12), `comparar-meses.spec` (3) y un caso en `hechos`.
- e2e relacionadas: 9 archivos y 165 pruebas; 7 y 165; 8 y 110; 5 y 68. Al final, todas en verde menos una de `avisos-celular` (ver dudas).
- Rutas nuevas: 7. OpenAPI: 175 rutas, 197 operaciones. Nada perdido; un tipo ampliado a propósito (`EnlaceCreadoDto.url`).
- Rotura a propósito: que pedir la anulación anulara sin exigir la cuenta del inquilino, y que responder no mirara el estado. Fallaron 5 de las 7 pruebas de `anulacion-paz-y-salvo`.
- Pruebas existentes modificadas: `alertas-feed` (totales de la API: 168→175 rutas, 190→197 operaciones, 312→325 esquemas; y `factura_id` en las llaves de una alerta) y `hechos` (se agrega un caso: exige que se vean todos los tipos).

## Decisiones y dudas

- **G1.** El recibo anulado va en rutas propias (`…/recibo/anulado/pdf`). `GET /pagos/:id/recibo` responde JSON y sigue en 409 para un pago anulado, porque la app publicada lo usa. Si nunca hubo recibo, 404.
- **G1.** `EnlaceCreadoDto.url` pasa de texto a «texto o null». Lo pide el encargo; el `null` solo llega a quien mande `Idempotency-Key`, que la app publicada no manda ahí.
- **G1.** El total comparable de los 12 meses va en un campo aparte, `comparacion_12_meses`, porque `ultimos_12_meses` es una lista. Compara hasta 11 meses terminados y deja por fuera los anteriores al primer ingreso registrado.
- **G1.** La primera vez que se reparte una factura no se bloquea por un paz y salvo completo: el documento la dejó «sin comprobar». Solo se bloquea rehacer. También cuenta un contrato que entraría con parte al rehacer.
- **G1.** Un código con saldo todavía editable no tiene inquilino vinculado: su paz y salvo no se puede anular hasta que se vincule, y desde ahí el saldo solo cambia con un desacuerdo.
- **G1.** Cambia el texto de la política (tabla nueva): `VERSION_POLITICA` = 2026-12-25.
- **Pruebas de noche.** `avisos-celular` › «una consulta o una petición que falla no despachan» falla entre las 9 p. m. y las 7 a. m. de Bogotá: la prueba anterior rechaza una promesa que nadie espera porque de noche no se envía. Se comprobó en main (ver abajo).


