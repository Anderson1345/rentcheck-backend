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
| G2 | cerrada | etiqueta `bk2-g2` | `20261227000000_bk2g2_arreglos_completos` |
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

## G2 · Arreglos completos

**Plan**
1. Columnas opcionales en `SolicitudMantenimiento` y tabla `SeguimientoArreglo` (solo se agrega).
2. `ArregloService`: anotar, cambiar, seguimientos y respuesta. El servicio de siempre sigue con pedir, listar y cambiar el estado.
3. Una sola función separa lo que solo ve quien arrienda (`separarLoDeQuienArrienda`), para que un campo nuevo no se escape en una lista.
4. Bloqueo en orden fijo: contrato y después arreglo. Quien esperaba compara con el estado que había visto.
5. Hechos, alertas, historia, cierre, mis datos, baja y política, en esta fase.
6. Los arreglos anotados siguen a la persona cuando el contrato pasa a su cuenta.

**Hecho**
- Pruebas nuevas: `arreglos-completos` (10) y un caso en `hechos`.
- e2e: 9 archivos y 148 pruebas; 7 y 96. Unitarias completas: 125 archivos, 1.570 pruebas.
- Rutas nuevas: 5. OpenAPI: 179 rutas, 202 operaciones, 336 esquemas.
- Roturas a propósito: (a) mostrarle al inquilino el costo y la factura; la detectó «el inquilino no ve el costo…». (b) No comparar con el estado visto antes de esperar; la detectó «reabrir y resolver al mismo tiempo: gana una sola».
- Pruebas existentes modificadas: `mantenimiento-app` (el detalle ahora apunta a `DetalleSolicitud…Dto`, que trae todo lo de antes y además seguimientos y normas), `validar-contenido-archivo.spec` (13→15 rutas de subida, las dos con validador), `alertas-feed` (totales) y `hechos` (un caso nuevo y dos llaves permitidas: `visita_en`, `visita_franja`).

## Decisiones y dudas

- **G1.** El recibo anulado va en rutas propias (`…/recibo/anulado/pdf`). `GET /pagos/:id/recibo` responde JSON y sigue en 409 para un pago anulado, porque la app publicada lo usa. Si nunca hubo recibo, 404.
- **G1.** `EnlaceCreadoDto.url` pasa de texto a «texto o null». Lo pide el encargo; el `null` solo llega a quien mande `Idempotency-Key`, que la app publicada no manda ahí.
- **G1.** El total comparable de los 12 meses va en un campo aparte, `comparacion_12_meses`, porque `ultimos_12_meses` es una lista. Compara hasta 11 meses terminados y deja por fuera los anteriores al primer ingreso registrado.
- **G1.** La primera vez que se reparte una factura no se bloquea por un paz y salvo completo: el documento la dejó «sin comprobar». Solo se bloquea rehacer. También cuenta un contrato que entraría con parte al rehacer.
- **G1.** Un código con saldo todavía editable no tiene inquilino vinculado: su paz y salvo no se puede anular hasta que se vincule, y desde ahí el saldo solo cambia con un desacuerdo.
- **G1.** Cambia el texto de la política (tabla nueva): `VERSION_POLITICA` = 2026-12-25.
- **Pruebas de noche.** `avisos-celular` › «una consulta o una petición que falla no despachan» falla entre las 9 p. m. y las 7 a. m. de Bogotá: la prueba anterior rechaza una promesa que nadie espera porque de noche no se envía. Se comprobó en main (ver abajo).
- **G2.** Las rutas del inquilino van en `/inquilino/solicitudes/:id/…`, que ya existe, y no en `/inquilino/solicitudes-mantenimiento/:id/…`.
- **G2.** Se agregó `anotada_por`: si quien arrienda escribe un arreglo «pedido» por quien vive ahí, siempre se ve quién lo anotó.
- **G2.** `pedida_el` guarda el día real de un arreglo anotado después. `creado_en` no se cambia: es cuándo entró a RentCheck, y con eso el cierre de un mes pasado no se mueve.
- **G2.** Reabrir agrega su texto o foto aunque ya haya 20 seguimientos: el tope no puede impedir decir que sigue dañado.
- **G2.** Al resolver de nuevo, la respuesta anterior se vacía para que se pueda volver a responder. Lo que se dijo queda en los seguimientos y en los hechos.
- **G2.** El nombre y el teléfono de quien lo arregló se borran al cerrar la cuenta de quien arrienda.
- **G2.** Cambiar el costo, el título, quién lo hizo o subir una factura deja un hecho que solo ve quien arrienda y dice solo qué campo cambió.
- **G2.** Se avisan además la visita y los seguimientos (`ARREGLO_VISITA`, `ARREGLO_SEGUIMIENTO`); el encargo pedía avisar al anotar y al reabrir.
