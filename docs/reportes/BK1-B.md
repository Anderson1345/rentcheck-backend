# BK1 — Reporte del bloque B (F5 a F8)

Rama `feat/bk1-etapas-1-3`, después del bloque A. Sin push ni merge.

## 1. Resumen
- Las cuatro fases están cerradas, cada una con su commit y su etiqueta.
- Quien vive en arriendo puede crear su cuenta sin código; todos pueden ver sus datos, cerrar sesiones y cerrar la cuenta.
- Cada unidad tiene una ficha con fotos, que sirve para armar la entrega y queda guardada al crear el contrato.
- Los avisos al celular están listos y apagados: no sale nada hasta poner `PUSH_PROVEEDOR=expo`.
- El asistente gasta la mitad en las 12 preguntas medidas y contesta sin IA las sugerencias que no necesitan redacción.

## 2. Por fase
| Fase | Commit | Migración | Qué hace su SQL |
|---|---|---|---|
| F5 cuenta, datos y baja | `0bc2137` (`bk1-f5`) | `20261224160000_bk1f5_cuenta_datos` | Tabla `AceptacionPolitica`; `sesiones_desde` y `baja_en` opcionales en las dos cuentas; el teléfono del inquilino deja de ser obligatorio (`DROP NOT NULL`); un valor nuevo en tres enums |
| F6 ficha de la unidad | `dea0f8d` (`bk1-f6`) y arreglo `1302f66` | `20261224170000_bk1f6_ficha_unidad` | Columnas opcionales en `Unidad`; tabla `FotoUnidad`; origen de la foto en `FotoInventario`; `Contrato.ficha_al_crear`, opcional |
| F7 avisos al celular | `8734c10` (`bk1-f7`) | `20261224180000_bk1f7_avisos_celular` | Tablas `DispositivoPush`, `PreferenciaAviso` y `EnvioPush` con dos enums; índice por fecha en `Alerta` |
| F8 asistente y 12 meses | `b9c6d60` (`bk1-f8`) | Ninguna | — |

Archivos principales
- F5: `src/legal/`, `src/cuenta/`, `src/auth/sesion.service.ts`, `src/auth/jwt.strategy.ts`, `src/contrato/vinculacion-contrato.service.ts`.
- F6: `src/inmueble/ficha/`, `src/foto-inventario/`.
- F7: `src/push/`, `src/interno/`.
- F8: `src/ia/ritmo-proveedor.ts`, `src/asistente/respuestas-directas.ts`, `src/asistente/prompt-asistente.ts`, `src/common/panel-arrendador.util.ts`.

Al aplicar las tres migraciones a la base de desarrollo se contaron y resumieron las filas de 9 tablas antes y después: idénticas.

## 3. Rutas nuevas
401 sin sesión del rol y el mismo 404 para lo ajeno y lo inexistente. `VALIDACION` (400) aplica a todo cuerpo.

| Método y ruta | Quién | Otros códigos |
|---|---|---|
| POST `/auth/inquilino/registro` | Público | 409 de correo repetido, solo sin proveedor de correo; 429 |
| GET `/legal/politica` y `/legal/politica/version` | Público | — |
| POST `/cuenta/politica/aceptar` | Los dos roles | `POLITICA_DESACTUALIZADA` |
| GET `/cuenta/mis-datos` | Los dos | — |
| POST `/cuenta/cerrar-sesiones` | Los dos | — |
| POST `/cuenta/baja` | Los dos | 403 `CONTRASENA_INCORRECTA`; 409 `TIENE_CONTRATOS_VIGENTES`; 429; 503 `DOCUMENTOS_SIN_GENERAR` |
| GET y PATCH `/inmuebles/:id/unidades/:id/ficha` | Arrendador | `SIN_CAMPOS`, `ADMINISTRACION_SIN_VALOR` |
| POST `…/fotos` | Arrendador | `FECHA_FUTURA`; 409 `LIMITE_DE_FOTOS`; 413; 415 |
| PATCH `…/fotos/orden` | Arrendador | 409 `FOTOS_DESACTUALIZADAS` |
| PATCH y DELETE `…/fotos/:fotoId` | Arrendador | `SIN_CAMPOS` |
| POST `/contratos/:id/fotos-inventario/desde-ficha` | Arrendador | 409 `CONTRATO_NO_ACTIVO`; `FOTOS_SIN_COPIAR` |
| POST `/avisos/dispositivos` y `/avisos/dispositivos/quitar` | Los dos | — |
| GET y PATCH `/avisos/preferencias` | Los dos | `GRUPO_NO_APLICA` |
| POST `/interno/despachar-avisos` | Cron, con `X-Tareas-Secret` (fuera de Swagger) | 401; 503 `TAREAS_NO_CONFIGURADAS` |

## 4. Cambios en respuestas que ya existían
Se comparó el OpenAPI con el que se generó la app (`rentcheck-mobile/docs/api/openapi.json`, 110 operaciones) con el de ahora (150). Quitado: 0. Entradas obligatorias nuevas: 0. Tipos cambiados: 0.
- Campos nuevos: `requiere_aceptar_politica` al entrar y en los perfiles; `ultimos_12_meses` en el Panel; `foto_unidad_id` y `tomada_en` en las fotos de inventario.
- Valor nuevo: `INQUILINO_CERRO_CUENTA` en `TipoAlerta`.
- Un token emitido antes de cerrar sesiones, o de una cuenta cerrada, ahora da 401.
- El asistente puede responder 429 `IA_PROVEEDOR_OCUPADO` sin haber llamado al proveedor, con la espera real en `detalles.reintentar_en_segundos`. La forma no cambia.
- Lo que ya se listó en el bloque A (nulos y valores nuevos) sigue igual.

## 5. Verificación
```
npx prisma generate                 → bien
npx tsc --noEmit                    → 0 errores
npm run lint                        → 0 errores, sin cambios
npx jest --maxWorkers=2             → 117 archivos, 1536 pruebas, todas en verde
npm run build                       → bien
```
Todas las e2e, en grupos de 7 archivos y un solo proceso:
```
Grupo 1: alertas-cron alertas-eventos alertas-feed alertas-retencion app archivo-muy-grande arriendo-existente
  Test Suites: 7 passed, 7 total
  Tests:       108 passed, 108 total
Grupo 2: asistente-borradores asistente-gasto asistente-herramientas asistente avisos-celular capacidades codigo-correo
  Test Suites: 7 passed, 7 total
  Tests:       88 passed, 88 total
Grupo 3: consistencia-escrituras contrato-correccion-tope contrato-correccion contrato-fecha-fin contrato-pdf contrato-programado contrato-tope-canon
  Test Suites: 7 passed, 7 total
  Tests:       91 passed, 91 total
Grupo 4: contrato cuenta datos-app-v5 documentos-contrato efectivo-desacuerdos enlaces-privados estado-pago-plantilla
  Test Suites: 7 passed, 7 total
  Tests:       106 passed, 106 total
Grupo 5: fechas-helper ficha-unidad firma-tolerante foto-inventario fotos-perfil hechos ia-cuota-conteo
  Test Suites: 1 failed, 6 passed, 7 total
  Tests:       1 failed, 78 passed, 79 total
Grupo 6: ia idempotencia-subida-fallida idempotencia incremento-prorroga inmueble-avaluo inmueble-documentos inmueble-foto-portada
  Test Suites: 7 passed, 7 total
  Tests:       59 passed, 59 total
Grupo 7: inquilino-contratos inquilino-identidad leer-comprobante limpieza-fotos listas-rediseno llave-breb mantenimiento-app
  Test Suites: 2 failed, 5 passed, 7 total
  Tests:       2 failed, 96 passed, 98 total
Grupo 8: migracion-alerta-leida-en migracion-fotos-data no-renovacion pago-concurrencia pago-motivo-rechazo pago-periodo-cuenta pago
  Test Suites: 7 passed, 7 total
  Tests:       94 passed, 94 total
Grupo 9: pagos-por-periodo panel-arrendador paz-y-salvo perfil-inquilino precio-sugerido puntualidad-panel recaudo-contrato-cerrado
  Test Suites: 7 passed, 7 total
  Tests:       143 passed, 143 total
Grupo 10: recibo recuperacion-contrasena referencia-pago reglas-creacion seguridad solicitud-mantenimiento tareas-diarias
  Test Suites: 7 passed, 7 total
  Tests:       92 passed, 92 total
Grupo 11: terminacion-anticipada tope-canon unidad-bloqueo validar-contenido verificacion-correo verificacion-paz-y-salvo verificacion-publica
  Test Suites: 7 passed, 7 total
  Tests:       71 passed, 71 total
Grupo 12: vinculacion-transaccion vinculacion vista-previa zip-por-flujo
  Test Suites: 4 passed, 4 total
  Tests:       44 passed, 44 total
Total: 81 archivos, 1073 pruebas
```
**Esa corrida tuvo 3 fallas.** No se repitió completa: se arregló cada causa y se volvieron a correr los archivos afectados.

| Prueba | Causa | Arreglo |
|---|---|---|
| `listas-rediseno` | Error real de F6: `GET /contratos`, el detalle y la creación devolvían `ficha_al_crear`, un campo interno sin documentar | Commit `1302f66`: el campo ya no sale. Hay una prueba nueva en `ficha-unidad` |
| `leer-comprobante` | Efecto de la regla de F8: si el proveedor pide esperar 30 s, se espera, y la prueba siguiente caía en esa pausa | Se cambió la prueba (sección 8) |
| `fotos-perfil` | No era del código: yo tenía en la carpeta un archivo sin terminar de la fase 9 | Se sacó y se repitió |

```
Después del arreglo
ficha-unidad, leer-comprobante, listas-rediseno, fotos-perfil     → 4 archivos, 76 pruebas, en verde
contrato (7 archivos)                                             → 7 archivos, 85 pruebas, en verde
inquilino-contratos, arriendo-existente, vista-previa             → 3 archivos, 71 pruebas, en verde
asistente e IA                                                    → 13 archivos, 146 pruebas, en verde
```

## 6. Roturas a propósito
| Fase | Qué se rompió | Qué lo detectó |
|---|---|---|
| F5 | Revivir una cuenta cerrada con un código pendiente y no mirar `baja_en` ni `sesiones_desde` | 4 e2e de `cuenta` |
| F6 | La entrega apuntaba al archivo de la ficha y «No» contaba como sin responder | 3 e2e de `ficha-unidad` (una hubo que reforzarla: la primera vez no lo vio) |
| F7 | Sin silencio de noche y enviar aunque otro despacho ya tuviera el aviso | 5 e2e de `avisos-celular` |
| F8 | No mirar el límite del proveedor, comparar siempre con el año pasado y aceptar preguntas parecidas | 6 unitarias de `ia.service`, `ritmo-proveedor`, `panel-arrendador-v2` y `respuestas-directas` |

Todas se revirtieron y la suite volvió a verde.

### Gasto del asistente (F8)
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

## 7. Prueba manual
`npx prisma migrate status` mostró la base `rentcheck` en `localhost:5432`. Servidor en el puerto 3000, con el correo apagado y con los canales **falsos** de IA y de avisos: no salió nada a Expo, a Groq ni a Resend. Ids reemplazados. Dejó en la base de desarrollo cuentas de prueba con correo `manual-…@ejemplo.invalid`.
```
# Lo que ya hace la app publicada
POST /auth/arrendador/registro → 201
POST /inmuebles → 201
GET /arrendadores/panel → 200 {"mes":"2026-12","anio.total_actual_centavos":0}
# F5: cuenta libre, política y datos
GET /legal/politica/version → 200
GET /legal/politica → 200
POST /auth/inquilino/registro → 400 VALIDACION
POST /auth/inquilino/registro → 201
GET /inquilino/perfil → 200 {"requiere_aceptar_politica":false}
# F6: ficha de la unidad
GET /inmuebles/:id/unidades/:id/ficha → 200 {"faltan":["metros_cuadrados","numero_habitaciones","numero_banos","ocupantes_maximos","piso","amoblado","parqueadero","administracion","servicios_incluidos","respaldo_pedido","disponible_desde","fotos"]}
PATCH /inmuebles/:id/unidades/:id/ficha → 200 {"faltan":["metros_cuadrados","numero_habitaciones","numero_banos","ocupantes_maximos","parqueadero","administracion","servicios_incluidos","respaldo_pedido","disponible_desde","fotos"]}
PATCH /inmuebles/:id/unidades/:id/ficha → 400 SIN_CAMPOS
POST /inmuebles/:id/unidades/:id/fotos → 201
# Contrato y vínculo con la cuenta libre
POST /contratos → 201 {"estado":"ACTIVO"}
# F7: avisos al celular (proveedor falso)
POST /avisos/dispositivos → 400 VALIDACION
POST /avisos/dispositivos → 200 {"listo":true}
GET /avisos/preferencias → 200 {"disponible":true,"preferencias":[{"grupo":"PAGOS","activo":true},{"grupo":"URGENTE","activo":true},{"grupo":"VENCIMIENTOS","activo":true}]}
PATCH /avisos/preferencias → 400 GRUPO_NO_APLICA
POST /inquilino/contratos/vincular → 200
POST /contratos/:id/fotos-inventario/desde-ficha → 201 {"length":1}
POST /interno/despachar-avisos → 401 NO_AUTENTICADO
POST /interno/despachar-avisos?esperar=true (con el secreto) → 200 {"enviados":0,"fallidos":0,"por_repetir":0}
POST /pagos → 201 {"estado":"PENDIENTE"}
PATCH /pagos/:id/aprobar → 200 {"estado":"APROBADO"}
# F8: Panel y asistente (canal falso)
GET /arrendadores/panel → 200 {"ingresos_mes_centavos":100000000}
  ultimos_12_meses: 12 meses, de 2026-01 a 2026-12 · último 100000000
POST /asistente/mensaje «¿Cómo me fue este año?» → 200 "En lo que va de 2026 has recibido $1.000.000."
POST /asistente/mensaje «¿Qué unidades tengo libres?» → 200 "Hoy no tienes unidades libres."
POST /asistente/mensaje «Prepara los cobros» → 200 "Preparé 1 cobro por $1.000.000 en total.\nPersona Uno (Unidad principal): $1.000.000, 1 mes, 19 días de mora.\nNo envié nada: revisa cada mensaje y confírmalo en la app, que cuida el horario permitido para cobrar."
POST /asistente/mensaje «¿Cuándo es mi próximo pago?» → 200 "Tu próximo pago es de $1.000.000, a más tardar el 5 de enero de 2027.\nAdemás, tienes 1 mes vencido por $1.000.000."
POST /asistente/mensaje «¿Con cuánto tiempo aviso que me voy?» → 200 "Si te vas cuando termine el plazo, avisa por escrito al menos 3 meses antes y guarda la constancia: así no pagas indemnización.\nSi te vas antes de que termine, también son 3 meses de aviso, por correo autorizado, y pagas una indemnización de 3 meses de arriendo.\nTu contrato va hasta el 25 de octubre de 2027: para irte ese día, avisa a más tardar el 25 de julio de 2027."
POST /asistente/mensaje «¿Cuánto me falta por cobrar?» → 200 "Hola, puedo ayudarte con tus contratos, pagos y dudas sobre arriendos. ¿Qué necesitas?"
# F5: cerrar sesiones y cerrar la cuenta
GET /cuenta/mis-datos → 200 {"celulares_con_avisos":1,"avisos_apagados":[]}
POST /cuenta/cerrar-sesiones → 200
GET /inquilino/perfil → 401 NO_AUTENTICADO
GET /inquilino/perfil → 200
POST /cuenta/baja → 403 CONTRASENA_INCORRECTA
POST /cuenta/baja → 200
GET /inquilino/perfil → 401 NO_AUTENTICADO
GET /contratos/:id/estado-cuenta → 200 {}
```
El despacho con el secreto da 0 porque el aviso ya había salido solo, después de vincular: en la base quedó un `EnvioPush` por cada alerta y celular.

## 8. Pruebas existentes modificadas
| Archivo | Antes | Después | Motivo |
|---|---|---|---|
| `test/fotos-perfil.e2e-spec.ts` | Lista exacta de campos del perfil | Suma `requiere_aceptar_politica` | Campo nuevo que pide F5 |
| `src/common/validar-contenido-archivo.spec.ts` | 11 rutas de subida | 12 | Foto de la ficha (F6) |
| `src/common/panel-arrendador.util.spec.ts` | El Panel «todo en cero» sin `ultimos_12_meses` | Con 12 meses en cero | Compara el Panel completo (F8) |
| `test/leer-comprobante.e2e-spec.ts` | «Proveedor ocupado con espera larga» iba en la mitad y hacía una petición | Va de último, hace dos y comprueba que la segunda no llama al proveedor | La pausa que pide el proveedor ahora vale para todos (F8) y frenaba la prueba siguiente |
| `test/hechos.e2e-spec.ts` | Los tipos de hecho del bloque A | Suma `CUENTA_CERRADA` y los 4 de la ficha | Recorre todos los tipos |
| `test/alertas-feed.e2e-spec.ts` | 118 rutas, 132 operaciones, 182 esquemas | 133, 150 y 225 | Cuenta toda la API |
| `test/helpers/limpiar-bd.ts` | — | Borra las tablas nuevas | Claves foráneas |

## 9. Diferencias, decisiones y dudas
El detalle por fase está en `BK1-progreso.md`. Lo que conviene decidir:
1. **El texto de la política de datos es un borrador.** Lo debe revisar una persona experta antes de publicarlo.
2. **Reportar un pago no le avisa al celular a quien arrienda.** No existe esa alerta; hoy solo aparece en la cola de la app. Agregarla necesita un tipo nuevo, que la app publicada vería sin conocerlo. ¿Se agrega cuando salga la app nueva?
3. **Sin proveedor de correo, registrar un correo repetido responde 409** y deja ver que hay una cuenta. Con `CORREO_PROVEEDOR=resend` no pasa.
4. **La medición del asistente es con un modelo simulado.** Dice cuánto se manda, no qué decidiría el modelo real. Conviene probar unas preguntas reales después de desplegar.
5. En F6 escribí el código antes de correr las pruebas nuevas en rojo. En F8 las e2e del gasto sí se vieron en rojo, pero las unitarias se corrieron por primera vez con el código ya escrito. En las dos, lo que respalda las pruebas es la rotura a propósito.
6. El encargo dice `reintentar_en`; se conservó `detalles.reintentar_en_segundos`, que ya usa la app publicada.
7. De noche solo salen un arreglo nuevo de urgencia alta y un desacuerdo, y solo a quien arrienda: el inquilino no tiene grupo URGENTE en el encargo.
8. **`ficha_al_crear` se escapaba en tres respuestas** y lo encontró la corrida completa, no las pruebas de F6. Ya está corregido, con su prueba.
9. `cerrar-sesiones` apaga los avisos en todos los celulares. La app debe registrar otra vez el que sigue abierto.

## 10. Variables de entorno y qué debe hacer Jesús
| Variable | Si falta | Qué hacer |
|---|---|---|
| `RESPONSABLE_DATOS_NOMBRE`, `RESPONSABLE_DATOS_CORREO` | La página de la política no puede nombrar a quien responde por los datos | Ponerlas en Render antes de publicar la política |
| `PUSH_PROVEEDOR` | Avisos apagados; no sale ninguna petición | `expo` cuando la app nueva registre celulares. Un valor inválido, o `falso` en producción, impide arrancar |
| `EXPO_ACCESS_TOKEN` | Se envía sin token | Solo si el proyecto de Expo lo exige |

- Agregar al cron externo `POST /interno/despachar-avisos` a las 7:05 a. m. de Colombia, con el mismo `X-Tareas-Secret`: las tareas de las 00:05 crean avisos que de noche no salen.
- Al desplegar, `prisma migrate deploy` aplica tres migraciones aditivas. No hay que tocar datos.
- Responder los puntos 1 y 2 de la sección 9.
