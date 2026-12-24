# BK1 — Progreso

Rama `feat/bk1-etapas-1-3`, desde `main` = cdd2135. Se actualiza al cerrar cada fase.

## Línea base (24/12/2026)
- `npx tsc --noEmit`: 0 errores.
- `npx jest --maxWorkers=2`: 110 archivos, 1468 pruebas, todas en verde.
- e2e existentes: 73 archivos.

| Fase | Estado | Etiqueta |
|---|---|---|
| F1 HE-B registro de hechos | cerrada | bk1-f1 |
| F2 EF-B efectivo, anotados, desacuerdos y anular | cerrada | bk1-f2 |
| F3 AE-B arriendo que ya existe | cerrada | bk1-f3 |
| F4 EN-B enlaces privados | cerrada | bk1-f4 |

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

## F2 · EF-B — Efectivo, pagos anotados, desacuerdos y anular
**Plan**
1. Migración aditiva: medio, quién anotó, entregó y recibió, respuesta, anulación; `Desacuerdo` y `VersionDesacuerdo`.
2. Efectivo por confirmar: no pone el mes en revisión, no suma y no saca de mora.
3. El arrendador anota un pago (nace aprobado, con recibo) y el inquilino responde.
4. Desacuerdos: dos versiones, solo se agrega, y cierra quien cede.
5. Anular: recibo anulado, cuenta recalculada y aviso al inquilino.
6. Recibo, verificación pública y paz y salvo con las reglas nuevas.

**Decisiones y diferencias**
- Un desacuerdo sobre un pago que anotó el arrendador NO cambia la cuenta: lo dice el encargo de F2, aunque la orden general diga que lo que está en desacuerdo nunca cuenta como pagado. Para quitarlo de la cuenta se anula.
- Un efectivo por confirmar deja el mes en PENDIENTE o VENCIDO, no en EN_REVISION.
- `POSIBLE_PAGO_DUPLICADO` también sale con el mismo valor y el mismo día si no se dijo el mes: sin eso, un segundo toque anotaba el mes siguiente.
- `Idempotency-Key` es opcional al anotar. `ClaveIdempotencia` ahora puede ser de un arrendador.
- Rutas y códigos que el encargo no nombra: `/desacuerdo`, `/desacuerdo/versiones`, `/desacuerdo/resolver`, `PAGO_NO_ADMITE_RESPUESTA`, `PAGO_YA_RESPONDIDO`, `PAGO_NO_ADMITE_DESACUERDO`, `DESACUERDO_YA_ABIERTO`, `SIN_DESACUERDO_ABIERTO`, `RESOLUCION_NO_CORRESPONDE`, `VERSION_VACIA`, `MOTIVO_NO_CORRESPONDE`, `PAGO_CUBIERTO_POR_PAZ_Y_SALVO`. La lista de motivos para anular también es propuesta.
- Al rechazar un efectivo por EFECTIVO_NO_RECIBIDO sale un solo aviso, el de pago rechazado.
- El recibo y el paz y salvo vuelven a comprobar el pago con el contrato bloqueado antes de numerarse.
- **Riesgo para la app publicada:** `app/(inquilino)/enviados.tsx:69` busca el aspecto por `pago.estado` y no conoce `ANULADO`: la pantalla se cae. Los inquilinos necesitan la app nueva antes de que un arrendador use «anular».

**Pruebas existentes modificadas**
- `estado-cuenta.util`, `deuda-contrato.util`, `periodos-fin-contrato`, `panel-arrendador.util`, `panel-arrendador-v2.util`, `precarga` y `recibo-pdf` (spec): los datos de ejemplo llevan los campos nuevos obligatorios. No cambia lo que comprueban.
- `validar-contenido-archivo.spec`: esperaba 9 endpoints de subida y ahora 10, por la foto de un desacuerdo.
- `hechos.e2e-spec`: suma el flujo de F2 y las claves permitidas nuevas.
- Limpieza entre pruebas: borra desacuerdos y versiones antes de los pagos.

**Rotura a propósito:** que un efectivo pendiente pusiera el mes en revisión. La detectó «sin foto queda por confirmar y no cambia la cuenta, lo recibido ni el estado del contrato».

## F3 · AE-B — Registrar un arriendo que ya existe
**Plan**
1. Migración aditiva: origen, acuerdo, `cuentas_desde`, saldo de antes, término, último aumento; `Pago.concepto`; cédula, matrícula y mascotas opcionales.
2. `calcularEstadoCuenta` exige `cuentas_desde` y `concepto` en el tipo: TypeScript señala a quien no los lea.
3. `POST /contratos/existente` (con lugar nuevo o unidad), sin PDF y con código para invitar.
4. Saldo de antes: se abona por los dos caminos de pago, se ve aparte y admite desacuerdo sin pago.
5. `termino_meses` manda en toda prórroga y `ultimo_aumento_previo` en el aumento.
6. Contrato aportado, identidad sin cédula y cédula después.

**Cómo quedó**
- Migración `20261224140000_bk1f3_arriendo_existente`. No cambia ni borra filas.
- Rutas nuevas: `POST /contratos/existente`, `POST /contratos/:id/contrato-aportado`, y el desacuerdo del saldo (`…/saldo-anterior[/desacuerdo[/versiones|/resolver]]`) para las dos partes.
- Rotura a propósito: `calcularEstadoCuenta` sin el corte de `cuentas_desde`. La detectaron 3 unitarias y 5 e2e. Revertida.

**Decisiones**
- `lugar_nuevo` crea la unidad sin estrato, matrícula ni mascotas (null: no se sabe) y el inmueble queda en la lista de siempre.
- `termino_meses` se puede enviar. Sin él y con más de 12 meses entre inicio y fin, se guarda 12: ese arriendo ya se había prorrogado.
- El saldo de antes solo se corrige cerrando su desacuerdo; no baja de lo ya abonado.
- `contrato-aportado` recibe un archivo por petición, hasta 30 por contrato. Repetir el mismo archivo responde 200.
- `genera_otrosi: false` solo sale en arriendos que ya existían; las demás respuestas no cambian.
- El lector de comprobantes con IA no propone abonos al saldo: el concepto lo escoge la persona.
- La cédula agregada después de vincular cambia la copia del contrato, no la cuenta de la persona.
- El asistente dice el saldo de antes aparte de la mora (`saldo_de_antes_por_pagar_cop`).

**Pruebas existentes tocadas**
- `textos-alerta.spec.ts`: las funciones reciben el pago y no el mes. Los textos esperados son los mismos.
- Datos de entrada con los campos nuevos (`cuentas_desde: null`, `concepto: 'CANON'`…), sin cambiar resultados: `estado-cuenta.util`, `deuda-contrato.util`, `panel-arrendador.util`, `panel-arrendador-v2.util`, `periodos-fin-contrato`, `precarga`, `morosos-del-panel`, `recibo-pdf`, `verificacion-html`.
- `validar-contenido-archivo.spec.ts`: 10 → 11 rutas de subida (contrato aportado).
- `datos-app-v5.e2e-spec.ts`: la lista de recibos trae además `concepto`.
- `hechos.e2e-spec.ts`: recorre los tipos nuevos y admite sus campos.

## F4 · EN-B — Enlaces privados
**Plan**
1. Migración aditiva: `EnlacePrivado` con propósito, huella del código, vencimiento, anulación y respuesta; dos tipos de hecho.
2. Rutas del arrendador: crear (dirección una sola vez), listar y anular; máximo 20 vigentes por contrato.
3. Página `/e/:codigo` con el recibo, el PDF por el servidor y un formulario sin JavaScript. Abrirla no escribe nada.
4. Responder usa la misma regla de F2 (`responderPago`), con medio ENLACE. La respuesta de la cuenta manda sobre la del enlace.
5. El código no sale en listas, hechos ni registros del servidor.

**Cómo quedó**
- Migración `20261224150000_bk1f4_enlaces_privados`: una tabla, dos enums y dos valores de `TipoHecho`. No cambia ni borra filas.
- Módulo `src/enlace`. La regla de responder salió de `PagoDesacuerdoService` a `responder-pago.ts` para que la cuenta y el enlace usen la misma.
- Rotura a propósito: aceptar enlaces anulados y dejar que un enlace pise otra respuesta. La detectaron 3 e2e. Revertida.

**Decisiones**
- `POST /pagos/:id/enlaces` recibe `proposito`. RESPONDER_PAGO solo sirve para un pago aprobado que anotó el arrendador y sigue sin respuesta.
- VIGENTE es sin responder, sin vencer y sin anular: esos cuentan para el máximo de 20. Uno respondido se puede abrir hasta que vence.
- Si el recibo falta, se emite al crear el enlace. Abrir la página nunca lo emite.
- Al responder, la página vuelve a abrirse (303): actualizarla no reenvía nada. Quien llega de segundo ve lo que ya se respondió.
- Respuesta de la cuenta después de un enlace: si el enlace abrió un desacuerdo y la cuenta dice «Está bien», se cierra; si repite «No fue así» con texto, se agrega como otra versión.
- `LOG_IP_DIAGNOSTICO` escribía la dirección completa: ahora tapa el código de `/e/:codigo`.
- «Quién recibió» es texto libre: en la página solo sale la primera palabra, y solo si es un nombre.

**Duda para Jesús**
- El PDF que se descarga desde el enlace es el recibo de siempre: trae nombres completos y la dirección del inmueble. La página no los muestra, pero quien tenga el enlace puede bajar el PDF.

**Pruebas existentes tocadas**
- `hechos.e2e-spec.ts`: recorre los dos tipos nuevos y admite `proposito` y `vence`.
