# BK1 — Progreso

Rama `feat/bk1-etapas-1-3`, desde `main` = cdd2135. Se actualiza al cerrar cada fase.

## Línea base (24/12/2026)
- `npx tsc --noEmit`: 0 errores.
- `npx jest --maxWorkers=2`: 110 archivos, 1468 pruebas, todas en verde.
- e2e existentes: 73 archivos.

| Fase | Estado | Etiqueta |
|---|---|---|
| F1 HE-B registro de hechos | cerrada | bk1-f1 |

## F1 · HE-B — Registro de hechos
**Plan**
1. Modelo `Hecho` y disparadores que rechazan UPDATE, DELETE y TRUNCATE.
2. `registrarHecho(tx, datos)` en `src/hecho/`, con `antes` y `despues` tipados por `TipoHecho`.
3. Registrar en cada transacción que ya existe; las tres escrituras sin transacción (vencer, código nuevo, foto) pasan a tenerla.
4. `Pago.resuelto_en` y `SolicitudMantenimiento.resuelta_en`.
5. Dos rutas con cursor; el inquilino no ve lo que solo es del arrendador.

**Decisiones y diferencias**
- `Hecho.secuencia` (no está en el encargo): desempata los hechos del mismo milisegundo, por ejemplo «reemplazado» y «reportado».
- `TRUNCATE` también se rechaza: un disparador por fila no lo ve.
- El motivo de una terminación o de un aviso es texto libre de la persona: no va en el hecho.
- De una corrección se guarda el valor de montos, días y estado; de los textos y de los datos del inquilino, solo el nombre del campo.
- El inquilino no ve `CONTRATO_CORREGIDO` (solo ocurre antes de que vincule) ni `CODIGO_ACCESO_REGENERADO`.
- Cambiar la cédula del inquilino deja dos hechos, porque son dos cambios: la corrección y el código nuevo.
- `RECIBO_EMITIDO` lleva actor SISTEMA: RentCheck lo emite al aprobar o al pedirlo.
- Un pago reemplazado queda con `resuelto_en` en null: nadie lo resolvió; el hecho dice cuándo se reemplazó.
- La siembra de desarrollo no borraba `DocumentoEmitido` y fallaba si había recibos; se corrigió de paso.

**Pruebas existentes modificadas** (solo la limpieza entre pruebas; no cambia lo que comprueban)
- `alertas-cron`, `alertas-retencion`, `precio-sugerido`: borraban contratos directo; ahora limpian antes los hechos, que tienen clave foránea RESTRICT.

**Rotura a propósito:** registrar el vencimiento aunque otra corrida ya lo hubiera aplicado. La detectó «el cron registra como SISTEMA, y dos corridas a la vez dejan un solo hecho por cambio».
