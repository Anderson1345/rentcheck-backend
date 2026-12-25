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
| F5 PD-B cuenta libre, datos personales y baja | cerrada | bk1-f5 |
| F6 FU-B ficha única de la unidad | cerrada | bk1-f6 |
| F7 NT-B avisos al celular | cerrada | bk1-f7 |
| F8 IA3-B asistente estable y 12 meses | cerrada | bk1-f8 |
| F9 SV-B1 servicios y administración | cerrada | bk1-f9 |
| F10 SV-B2 el recibo que se reparte | cerrada | bk1-f10 |
| F11 HA-B historia y cierre del mes | cerrada | bk1-f11 |
| F12 CL-B contratos por decidir | cerrada | bk1-f12 |
| F13 SV-B3 paz y salvo completo y hoja | cerrada | bk1-f13 |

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

## F5 · PD-B — Cuenta libre, datos personales y baja
**Plan**
1. Migración aditiva: `AceptacionPolitica` (solo se agrega), `sesiones_desde` y `baja_en` en las dos cuentas, `Inquilino.telefono` opcional y un valor nuevo en tres enums.
2. `POST /auth/inquilino/registro` y vincular con una cuenta sin cédula: pasa solo el contrato del código.
3. Política en HTML y su versión; aceptar; aviso `requiere_aceptar_politica` al entrar y en el perfil.
4. `GET /cuenta/mis-datos`, `POST /cuenta/cerrar-sesiones` y `POST /cuenta/baja`.
5. El JWT se comprueba contra la cuenta en cada petición: abierta y emitido después de `sesiones_desde`.

**Cómo quedó**
- Migración `20261224160000_bk1f5_cuenta_datos`. No cambia ni borra filas.
- Módulos `src/legal` y `src/cuenta`; `src/auth/sesion.service.ts`.
- La prueba de la baja recorre todas las rutas con sesión que publica Swagger, con el token de quien arrienda y con el de quien vive ahí: todas dan 401.
- Rotura a propósito: revivir la cuenta cerrada con un código pendiente y no mirar `baja_en` ni `sesiones_desde`. La detectaron 4 e2e. Revertida.

**Decisiones**
- La baja borra también la cédula y la llave Bre-B de la cuenta. El encargo no las nombra, pero son datos personales. La cédula del contrato firmado se conserva.
- Un código pendiente de una cuenta cerrada crea una persona nueva y pasa solo ese contrato: revivir la anterior le habría dado los demás.
- Con proveedor de correo, registrar un correo que ya tiene cuenta responde lo mismo que uno nuevo, y al dueño le llega un aviso sin código (con el límite de 60 s y 5 por hora de los códigos).
- El texto de la política sale de una lista con cada tabla de la base: una tabla nueva no compila hasta decidir qué se dice de ella.
- `cerrar-sesiones` devuelve un token nuevo para seguir en ese celular. Un token emitido en el mismo segundo sigue sirviendo, porque `iat` va en segundos.
- Contraseña equivocada en la baja: 403 `CONTRASENA_INCORRECTA` y no 401, que la app entiende como sesión vencida. Cinco seguidas bloquean 15 minutos.
- Los enlaces privados que ya se mandaron siguen abriendo hasta que vencen: quien no usa la app los necesita para ver su recibo.
- Los avisos no se borran con la baja: no llevan datos de la cuenta y no se pueden ver.
- Documentos que faltan y no se pueden generar: 503 `DOCUMENTOS_SIN_GENERAR` y la cuenta sigue abierta.

**Duda para Jesús**
- Sin proveedor de correo, registrar un correo repetido da el 409 de siempre, que deja ver que hay una cuenta: la respuesta buena trae la sesión y no hay cómo igualarlas. Con `CORREO_PROVEEDOR=resend` no pasa.
- El texto de la política es un borrador: lo debe revisar una persona experta antes de publicarla.

**Pruebas existentes tocadas**
- `fotos-perfil.e2e-spec.ts`: la lista exacta de campos del perfil suma `requiere_aceptar_politica`, que pide el encargo.
- `hechos.e2e-spec.ts`: recorre `CUENTA_CERRADA`. `alertas-feed.e2e-spec.ts`: el conteo de la API suma lo nuevo.

## F6 · FU-B — Ficha única de la unidad
**Plan**
1. Migración aditiva: datos opcionales en `Unidad`, tabla `FotoUnidad`, origen de la foto en `FotoInventario` y `Contrato.ficha_al_crear`.
2. `src/inmueble/ficha`: ver, cambiar, y las fotos (subir, cambiar, ordenar, quitar). `faltan` lo calcula una función pura.
3. Entrega desde la ficha: copia los archivos, todas o ninguna.
4. Al crear un contrato (nuevo o que ya existía) se guarda la ficha de ese día, con la unidad bloqueada.

**Cómo quedó**
- Migración `20261224170000_bk1f6_ficha_unidad`. No cambia ni borra filas.
- En esta fase escribí la implementación antes de correr las pruebas nuevas: no hubo corrida en rojo previa. Lo que demuestra que las pruebas detectan el fallo es la rotura.
- Rotura a propósito: la entrega apuntaba al archivo de la ficha y «No» contaba como sin responder. La detectaron 3 e2e. «Editar o quitar la ficha» no la detectó la primera vez: miraba la carpeta y no el archivo de la entrega. La corregí, repetí la rotura y la detectó. Revertida.

**Decisiones**
- `servicios_incluidos` es sí o no (el encargo no da el tipo). El detalle por servicio llega con F9.
- `faltan` solo pide lo que aplica: a un parqueadero no se le preguntan habitaciones; a un local, mascotas; el valor de la administración, solo si va aparte.
- La ficha también deja llenar área, habitaciones, baños, ocupantes y mascotas. `PATCH` de la unidad sigue igual.
- Quitar una foto la retira siempre (la fila queda) y borra su archivo; la copia de la entrega es otra. Cerrar la cuenta también las borra.
- Repetir la entrega con la misma foto no la duplica (índice único por contrato y foto).
- La entrega desde la ficha pide un contrato ACTIVO o PROGRAMADO. Subir una foto directa sigue sin pedirlo, como hoy.
- Los hechos de la ficha llevan la unidad en `despues` y no en `Hecho.unidad_id`: esa clave foránea impediría eliminar una unidad sin contratos, que hoy se puede.

**Pruebas existentes tocadas**
- `validar-contenido-archivo.spec.ts`: 11 → 12 subidas, por la foto de la ficha (lleva el validador).
- `hechos.e2e-spec.ts`: recorre los 4 tipos nuevos. `alertas-feed.e2e-spec.ts`: el conteo de la API.

## F7 · NT-B — Avisos al celular
**Plan**
1. Migración aditiva: `DispositivoPush`, `PreferenciaAviso`, `EnvioPush` e índice por fecha en `Alerta`.
2. `src/push`: canal (desactivado, falso, expo), reglas (grupo, texto y noche de cada `TipoAlerta`, exhaustivas) y despacho.
3. El envío se aparta en la base antes de salir (pareja única alerta + celular).
4. Un interceptor despacha después de responder; `POST /interno/despachar-avisos` para la mañana.
5. Cerrar sesiones, recuperar la contraseña y cerrar la cuenta quitan los celulares.

**Cómo quedó**
- Migración `20261224180000_bk1f7_avisos_celular`. No cambia ni borra filas. Pruebas en rojo antes: 17 de 17.
- Nunca se llamó a Expo: el canal se prueba con `fetch` simulado y las e2e con un canal de prueba.
- Rotura a propósito: sin silencio de noche y enviando aunque otro despacho ya tuviera el aviso. La detectaron 5 e2e. Revertida.

**Decisiones**
- Rutas: `POST /avisos/dispositivos`, `POST /avisos/dispositivos/quitar`, `GET` y `PATCH /avisos/preferencias`. Quitar va por POST porque el código no debe ir en la dirección.
- `URGENTE` del arrendador reúne arreglos y desacuerdos, pero de noche solo salen un arreglo nuevo de urgencia alta y un desacuerdo abierto o con versión nueva. A quien vive en arriendo no le llega nada de noche: su rol no tiene grupo URGENTE.
- Volver a registrar el mismo celular con la misma cuenta no reinicia desde cuándo recibe: si no, abrir la app en la mañana perdería lo de la noche.
- Se repite solo lo que el proveedor rechazó con 429, 500, 502 o 503, hasta 3 intentos. Un corte o un 504 no se repite: pudo haber llegado.
- Una alerta ya leída en la app no se manda.
- `cerrar-sesiones` quita todos los celulares, también el que lo pide: la app lo registra otra vez con el token nuevo.
- `Alerta.push_enviado_en` (reservada antes) sigue sin uso: con varios celulares, el estado va en `EnvioPush`.
- La purga de alertas leídas borra primero sus envíos.

**Duda para Jesús**
- Cuando alguien reporta un pago no existe una alerta para quien arrienda (solo aparece en la cola de la app), así que tampoco llega al celular. El Contexto lo pide como aviso. No lo agregué: necesita un tipo de alerta nuevo, que la app publicada vería en su lista sin conocerlo.

**Pruebas existentes tocadas**
- `cuenta.e2e-spec.ts` (de F5): recuperar la contraseña también quita el celular. `alertas-feed.e2e-spec.ts`: el conteo de la API.

## F8 · IA3-B — Asistente estable y ventana de 12 meses
**Plan**
1. Medir 12 preguntas con el canal falso, antes de tocar nada.
2. Panel: `ultimos_12_meses` en la función pura, con prueba en enero.
3. Menos texto por llamada: herramientas útiles, historial corto y cada monto una vez.
4. Límite del proveedor desde sus cabeceras, antes de llamar.
5. Sugerencias exactas de la pantalla, sin modelo.

**Medición** (caracteres enviados, todas las llamadas de la pregunta; el modelo se simula: pide la herramienta que sirve si se la ofrecen)

| Rol | Pregunta | Llamadas antes | Caracteres antes | Llamadas ahora | Caracteres ahora |
| --- | --- | --- | --- | --- | --- |
| Arrendador | ¿Quién me debe? | 2 | 15.259 | 1 | 6.937 |
| Arrendador | ¿Cuánto me falta por cobrar este mes? | 1 | 7.171 | 1 | 6.959 |
| Arrendador | ¿Cómo me fue este año? | 2 | 15.498 | 0 | 0 |
| Arrendador | ¿Qué unidades tengo libres? | 2 | 14.720 | 0 | 0 |
| Arrendador | Prepara los cobros | 1 | 7.152 | 0 | 0 |
| Arrendador | ¿Cuánto puedo subir el arriendo? | 2 | 17.636 | 2 | 17.212 |
| Inquilino | ¿Cuánto debo? | 1 | 5.592 | 1 | 5.592 |
| Inquilino | ¿Cuándo es mi próximo pago? | 2 | 12.590 | 0 | 0 |
| Inquilino | ¿Cuándo se acaba mi contrato? | 2 | 11.565 | 2 | 11.565 |
| Inquilino | Muéstrame mis recibos | 2 | 11.331 | 2 | 11.331 |
| Inquilino | ¿Con cuánto tiempo aviso que me voy? | 2 | 15.192 | 0 | 0 |
| Inquilino | Se dañó la llave del lavaplatos | 1 | 5.610 | 1 | 5.610 |
| **Total** | | **20** | **139.316** | **10** | **65.206** |

Con 10 turnos largos de conversación, una llamada pasó de 16.176 a 10.608 caracteres. Se repite con `MOSTRAR_GASTO=1 npm run test:e2e -- asistente-gasto`.

**Cómo quedó**
- `ultimos_12_meses`: 12 meses seguidos con `actual_centavos`, `anterior_centavos` y `por_inmueble`. Misma regla que los meses de `anio`.
- Una herramienta que no tendría qué leer (sin unidades, sin contratos, sin comprobantes) no se describe, y `resumen_panel` tampoco si el resumen inicial ya trae a todos. Si el modelo la pide igual, se ejecuta como siempre.
- Del historial, los dos últimos turnos van enteros y cuatro más van recortados. Las herramientas de borrador siguen recibiendo todo.
- Límite del proveedor: con `x-ratelimit-*` se calcula si la petición cabe. Si falta poco, espera dentro del mismo presupuesto de 12 s; si falta mucho, responde 429 con la espera real sin llamar. Un `Retry-After` de más de 8 s vale para todas las personas.
- Sin modelo: «Prepara los cobros», «¿Cómo me fue este año?», «¿Qué unidades tengo libres?», «¿Cuándo es mi próximo pago?» y «¿Con cuánto tiempo aviso que me voy?». No gastan cuota de IA.
- Rotura a propósito: no mirar el límite, comparar siempre con el año pasado y aceptar preguntas parecidas. Las detectaron las pruebas. Revertidas.

**Diferencias y decisiones**
- El encargo dice `reintentar_en`; la API y la app publicada ya usan `detalles.reintentar_en_segundos`. Se conservó ese nombre.
- «Escribir un contrato en una frase» y «Reportar un daño» traen un ejemplo para editar: siguen con el modelo.
- El aviso de salida se responde sin modelo solo para vivienda (la Ley 820 no cubre local ni parqueadero).
- Las fichas se estiman por lo bajo (4 caracteres cada una): solo se frena lo que con seguridad no cabe.
- La medición es con un modelo simulado: dice cuánto se manda, no qué decidiría el modelo real.

**Pruebas existentes tocadas**
- `panel-arrendador.util.spec.ts`: el caso «todo en cero» compara el Panel completo; se le agregó el campo nuevo.

## Cierre del bloque B
La corrida completa encontró 3 fallas: `ficha_al_crear` salía en tres respuestas de contratos (error de F6, corregido en `1302f66`), la pausa del proveedor de F8 frenaba la prueba siguiente de `leer-comprobante` (se cambió la prueba) y una por un archivo sin terminar de F9 que yo tenía en la carpeta. Reporte en `BK1-B.md`.

## F9 · SV-B1 — Servicios y administración
**Plan**
1. `ServicioUnidad` (solo se agregan filas) y `FacturaServicio`, con índice que impide repetir la factura.
2. Regla pura `filaEnMes`: quién paga en cada mes. Pruebas en rojo: 16 e2e daban 404.
3. Subir, subir ya pagada, anotar el pago, confirmar y anular; los dos roles, con `Idempotency-Key`.
4. Tablero `al-dia` igual para las dos partes.
5. Hechos, mis datos, política y borrado de inmuebles.

**Cómo quedó**
- La factura de una unidad cuelga del contrato (`/contratos/:id/facturas-servicio` y su ruta de inquilino). La compartida, del inmueble (`/inmuebles/:id/facturas-servicio`).
- Pago a la empresa: `/facturas-servicio/:id/pago` y `/anular`. Lo que dice el inquilino sin comprobante queda `POR_CONFIRMAR` hasta que el arrendador lo confirme o haya comprobante. La palabra del arrendador vale como pagado.
- Rotura a propósito: «sin recibo» contado como «falta» y el cambio de quién paga aplicado a los meses pasados. La detectaron 2 unitarias y 5 e2e. Revertida.

**Diferencias y decisiones**
- Quién paga solo se cambia desde el mes actual en adelante (400 `MES_PASADO`).
- En el tablero, un pago de arriendo con un desacuerdo abierto sale `POR_CONFIRMAR`. El estado de cuenta lo sigue sumando hasta que se anule, como quedó en F2.
- El mes debe ser del contrato y no puede ser futuro (`MES_FUERA_DEL_CONTRATO`, `MES_FUTURO`).
- El inquilino ve el número de cuenta solo de lo que le toca pagar, y solo puede anular lo que subió y nadie ha confirmado.
- Una factura compartida sin repartir se muestra `SIN_RECIBO` a cada unidad: el reparto es F10.
- La foto es opcional: se puede escribir la factura a mano.
- Una unidad que nunca tuvo contratos se puede seguir eliminando. Un inmueble con facturas no: 409 `INMUEBLE_CON_FACTURAS`.
- Otros códigos: `SERVICIO_NO_CORRESPONDE`, `POSIBLE_FACTURA_REPETIDA`, `FACTURA_YA_PAGADA`, `FACTURA_ANULADA`, `FACTURA_CAMBIO`, `FACTURA_NO_SE_PUEDE_ANULAR`, `FECHA_DE_PAGO_REQUERIDA`, `CONSUMO_INVALIDO`, `ADMINISTRACION_NO_SE_REPARTE`, `MENSAJE_REQUERIDO`.

**Pruebas existentes modificadas:** `test/hechos.e2e-spec.ts` (recorre los 5 tipos nuevos), `test/alertas-feed.e2e-spec.ts` (144 rutas, 163 operaciones, 243 esquemas), `src/common/validar-contenido-archivo.spec.ts` (reconoce también `interceptorArchivosValidados`) y `test/helpers/limpiar-bd.ts` (tablas nuevas).

## F10 · SV-B2 — El recibo que se reparte
**Plan**
1. `repartir`: función pura única, con 10.000 casos generados.
2. `ReglaReparto` y `RepartoFactura` por versiones; `ParteFactura` y `ReclamoParte`. Pruebas en rojo: 18 e2e daban 404.
3. Vista previa con huella; se manda solo lo que se vio.
4. Lo que ve quien vive ahí, sin datos de los demás.
5. Reclamos, avisos, hechos, tablero, mis datos y política.

**Cómo quedó**
- Rutas del arrendador: `/inmuebles/:id/reglas-reparto`, `/facturas-servicio/:id/reparto` (y `/vista-previa`), `/partes-factura/:id/recibida|no-recibida`, `/reclamos-parte/:id/aceptar|rechazar`. Del inquilino, bajo `/inquilino/contratos/:id`: `/reglas-reparto`, `/partes`, `/partes/:id/dada|reclamo`.
- El estado de una parte lo saca solo `estadoDeParte` de sus cuentas: lo que se dice que se dio no cuenta hasta que se reciba.
- Mandar dos veces la misma huella no hace nada. Si algo cambió desde la vista previa: 409 `REPARTO_CAMBIO`.
- Rehacer crea otra versión y conserva lo entregado y lo dicho. Quien sale del reparto pero ya dio algo sigue, con valor 0 y la diferencia a la vista.
- Rotura a propósito: redondear cada parte por su lado y mandar aunque la huella sea la misma. La detectaron 2 unitarias y 3 e2e. Revertida.

**Diferencias y decisiones**
- Un ajuste solo para una factura (otro método, otros participantes o el valor corregido) no cambia la regla.
- **Duda:** una unidad sin arriendo ese mes no participa, y su peso se reparte entre los demás. En PORCENTAJE eso sube lo de todos: con 50 y 50 y una unidad vacía, la otra paga el 100 %. Para que el arrendador asuma lo vacío debe ponerse como participante. ¿Es lo que se quiere?
- Si en el mes hubo dos arriendos en la misma unidad, participa el que tuvo más días.
- Los porcentajes admiten dos decimales.
- Aceptar un reclamo exige que el reparto cambie (409 `REPARTO_SIN_CAMBIOS`).
- El inquilino no ve lo que se escribió al anular una factura compartida: puede nombrar a otra persona. Las demás partes ven que el reparto cambió, no quién reclamó.
- Al anular una factura repartida, quienes tenían parte reciben aviso y queda en su historia.

**Pruebas existentes modificadas:** `test/hechos.e2e-spec.ts` (8 tipos nuevos), `test/alertas-feed.e2e-spec.ts` (155 rutas, 176 operaciones, 267 esquemas), `src/common/validar-contenido-archivo.spec.ts` (12 a 13 rutas de subida: foto del reclamo), `test/helpers/limpiar-bd.ts` (tablas nuevas) y `test/avisos-celular.e2e-spec.ts`: registrar un celular despacha en segundo plano con la hora real y, después de las 3 p. m., se cruzaba con la hora simulada de la prueba. Ahora espera a que termine; no cambió nada de lo que comprueba.

## F11 · HA-B — Historia del arriendo y cierre del mes
**Plan**
1. Sin tablas nuevas: solo el valor `CIERRE_ACEPTADO` en `TipoHecho`.
2. Una frase y un filtro por cada tipo de hecho; un tipo nuevo no compila sin los dos.
3. Reconstruir desde las tablas lo que no tiene hecho y agrupar pagos seguidos a tiempo. Pruebas en rojo: 10 e2e.
4. Cierre de un mes terminado, con huella y conforme de cada parte.
5. PDF de los dos, por flujo y sin guardarlos.

**Cómo quedó**
- `GET /contratos/:id/historia` (filtro `grupo`, `limite`, `cursor`) y `/historia/pdf`; `GET /contratos/:id/meses/:mes/cierre`, `/cierre/pdf` y `POST .../cierre/conforme`. Las mismas del inquilino, bajo `/inquilino/contratos/:id`.
- Lo reconstruido lleva `reconstruido: true`, con `actor` y `ocurrido_en` en null: solo se da el día.
- Aceptar dos veces lo mismo deja un solo hecho. Si algo cambia, el estado pasa a `CAMBIO` y sale «Cambió después de que lo aceptaron.». No bloquea nada.
- Roturas a propósito: (1) el conforme no mira la huella; la detectó «anular un pago después de aceptarlo hace visible el cambio». (2) Se reconstruye un pago que ya tiene hecho: al principio **ninguna prueba la vio**. Se agregó «un arriendo con todos sus hechos no reconstruye nada», que sí la detecta. Revertidas.

**Diferencias y decisiones**
- El servidor arma la historia completa en cada consulta y entrega una parte: un arriendo tiene pocos cientos de entradas.
- Se agrupan dos o más meses seguidos a tiempo y sin novedad. Un pago tarde, no aprobado, anulado o en desacuerdo sale con todo lo suyo.
- El cierre muestra los arreglos como estaban al terminar el mes: que uno se resuelva después no lo cambia.
- El cierre de un mes incluye los pagos de ese mes aunque se hayan hecho después.
- Una solicitud vieja no guarda su contrato: se asigna al arriendo que estaba en curso cuando se pidió.
- El hecho de una foto de inventario no dice cuál foto es: si hay menos hechos que fotos, se reconstruyen las más viejas.
- Códigos: 400 `MES_SIN_TERMINAR`, 409 `CIERRE_CAMBIO`.

**Pruebas existentes modificadas:** `test/hechos.e2e-spec.ts` (tipo nuevo y clave `huella`), `test/alertas-feed.e2e-spec.ts` (165 rutas, 186 operaciones, 281 esquemas).

## F12 · CL-B — Contratos por decidir
**Plan**
1. Sin tablas nuevas: solo el valor `CONTRATO_POR_DECIDIR` en `TipoAlerta`.
2. Un solo filtro (`contratosPorDecidir`) para la lista, el Panel y la alerta. En rojo: 5 de 6 e2e sin la ruta y sin el filtro.
3. `GET /contratos/por-decidir` con el límite, la base legal, cómo ha pagado, el aumento, los arreglos y los desacuerdos.
4. Panel y alerta 15 días antes.

**Cómo quedó**
- Lista ordenada por fecha límite; lo que no la tiene va por su fecha de fin. Pasada la fecha sigue saliendo, con `limite_vencido: true`.
- En vivienda, la nota dice que avisar a tiempo no basta y van los ids de la base legal. En local y parqueadero, `fecha_limite: null` y una frase; sin plazo inventado.
- El aumento es la vista previa que ya existía; si no se puede, `sin_aumento_por` lleva su código.
- Lo que está por confirmar va aparte (`por_confirmar`): ni pagado ni debido.
- Rotura a propósito: un aviso cancelado saca el contrato de la lista y lo no vencido cuenta como pagado. La detectaron 2 e2e. Revertida.

**Diferencias y decisiones**
- Un contrato con terminación anticipada ya confirmada no sale: ya está decidido.
- **Corrección a F8:** para un contrato que termina el 30 de junio, el límite salía el 31 de marzo, porque `sumarMesesUTC` pasa de fin de mes a fin de mes. Ahora es el 30 de marzo, la fecha más segura para quien avisa. Cambia en `limiteDeAviso`, así que el asistente, la lista, el Panel y la alerta dicen lo mismo. No estaba publicado.
- La fecha más cercana del Panel es la próxima que no ha pasado; `null` si no hay ninguna.
- La alerta va solo al arrendador.

**Pruebas existentes modificadas:** `test/tareas-diarias.e2e-spec.ts` (una tarea más: 10 a 11; en la prueba con dos fallas, las que terminan bien pasan de 8 a 9), `test/alertas-feed.e2e-spec.ts` (166 rutas, 187 operaciones, 284 esquemas).

## F13 · SV-B3 — Paz y salvo completo y hoja para la empresa
**Plan**
1. `DocumentoEmitido` gana `alcance` y `contenido`; lo de antes queda en null y es de cánones.
2. `gruposDelPazYSalvo`: única regla de qué tiene respaldo. Pruebas en rojo: 9 e2e.
3. Vista previa, emisión, PDF y página con los mismos tres grupos.
4. Hoja para la empresa de servicios, por flujo y sin guardarla.

**Cómo quedó**
- `GET /contratos/:id/paz-y-salvo/vista-previa`; `POST /contratos/:id/paz-y-salvo` con `{ alcance: 'COMPLETO', estado_del_lugar, llaves_devueltas }`. Sin cuerpo, como lo manda la app, sale el de cánones.
- Un mes de un servicio tiene respaldo solo si TODO lo de ese mes lo tiene. En un recibo compartido hace falta que la parte esté recibida y que haya comprobante del pago a la empresa.
- No procede con lo de siempre y, además, con partes sin dar o sin confirmar (`PARTES_SIN_DAR`) o con un reclamo abierto (`DESACUERDO_ABIERTO`).
- La página pública muestra los tres grupos, pero de lo que escribió quien arrienda solo dice que está en el documento.
- `GET /contratos/:id/hoja-empresa/pdf`: solo vivienda (409 `SOLO_VIVIENDA`); lo que falta sale como una línea para llenar a mano.
- Rotura a propósito: respaldo sin mirar el comprobante. La detectaron 1 unitaria y 2 e2e. Revertida.

**Diferencias y decisiones**
- Un recibo propio sin pagar no impide emitirlo: va en «Sin comprobar». El encargo solo nombra las partes de servicios.
- Emitir el completo dos veces el mismo día con lo mismo devuelve el mismo documento. Si cambia un renglón o lo que escribió quien arrienda, sale otro y el anterior se conserva.
- Si algo cambia mientras se hace el PDF: 409 `PAZ_Y_SALVO_CAMBIO`.
- Los meses de servicios son los del arriendo, como en el tablero, no los períodos del canon: la prueba encontró que con esos salía un mes que no había llegado.
- «Mis datos» incluye los paz y salvos con lo que escribió quien arrienda.
- **Duda:** anular una factura después de emitir un paz y salvo completo se permite y no cambia el documento. ¿Debe avisarse o impedirse?

**Pruebas existentes modificadas:** `test/hechos.e2e-spec.ts` (clave `alcance`), `test/alertas-feed.e2e-spec.ts` (168 rutas, 189 operaciones, 293 esquemas).

## Cierre del bloque C
- Todas las e2e: 86 archivos, 1.137 pruebas, sin fallas. Unitarias: 124 archivos, 1.563 pruebas.
- La prueba manual mostró «de el agua» en la historia y en los avisos del reparto. Corregido en `296a795` con `conDe` (`textos-reparto.ts`) y su prueba.
- Reporte: `BK1-C.md`. Las 13 fases están cerradas; no queda nada pendiente de código en este encargo.

## BK1-C — Ajustes y lo que le falta a la app
**Cómo quedó** (un commit por punto; detalle en `BK1-C2.md`)
- Punto 1 (`9488d0d`): lo de una unidad vacía lo asume quien arrienda en porcentaje y partes iguales; por personas no cuenta. Reemplaza la duda del bloque C.
- Punto 2 (`f1f4d50`): 409 `FACTURA_CUBIERTA_POR_PAZ_Y_SALVO`. Reemplaza la duda de F13.
- Punto 3 (`1bdc8e4`): `PATCH /contratos/:id/saldo-anterior`, con su hecho.
- Punto 4 (`3535470`): alerta `PAGO_REPORTADO` y la única migración, `20261225000000_bk1c_pago_reportado`.
- Punto 5 (`b294c76`): `pendientes` en el Panel y en cada contrato de `GET /inquilino/contratos`.
- Punto 6 (`2629c7b`): aviso junto al PDF en la página del enlace.
- Punto 7: `..\_diseno\app\openapi.json`, 190 operaciones.
- Todas las e2e: 88 archivos, 1.168 pruebas, sin fallas. Unitarias: 124 archivos, 1.567 pruebas.
