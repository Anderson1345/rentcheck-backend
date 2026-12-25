# BK1 — Reporte del bloque A (F1 a F4)

Rama `feat/bk1-etapas-1-3`, desde `main` = cdd2135. Sin push ni merge.

## 1. Resumen
- Las cuatro fases están cerradas, cada una con su commit y su etiqueta.
- Queda registro de quién cambió cada cosa y cuándo; los pagos se pueden anotar, responder, discutir y anular.
- Se puede registrar un arriendo que ya existía sin inventarle deuda, y mandarle al inquilino un enlace para ver un recibo y responder.
- Las 110 operaciones de la API publicada siguen iguales: nada quitado y ningún dato obligatorio nuevo.
- Antes de usar «anular» en producción hace falta la app nueva: la pantalla «enviados» de la publicada se cae con un pago anulado.

## 2. Por fase
| Fase | Commit | Migración | Qué hace su SQL |
|---|---|---|---|
| F1 registro de hechos | `1129a37` (`bk1-f1`) | `20261224120000_bk1f1_hechos` | Tabla `Hecho` y disparadores que rechazan cambiarla, borrarla o vaciarla; `Pago.resuelto_en` y `SolicitudMantenimiento.resuelta_en`, opcionales |
| F2 efectivo y desacuerdos | `54f37a7` (`bk1-f2`) | `20261224130000_bk1f2_efectivo_desacuerdos` | Columnas opcionales o con valor por defecto en `Pago`; tablas `Desacuerdo` y `VersionDesacuerdo`; índice de un solo desacuerdo abierto por pago; valores nuevos de enum |
| F3 arriendo que ya existe | `32d9cca` (`bk1-f3`) | `20261224140000_bk1f3_arriendo_existente` | Columnas opcionales o con valor por defecto en `Contrato` y `Pago`; cédula, matrícula y mascotas dejan de ser obligatorias (`DROP NOT NULL`); valores nuevos de enum |
| F4 enlaces privados | `ef0a9ec` (`bk1-f4`) | `20261224150000_bk1f4_enlaces_privados` | Tabla `EnlacePrivado` con dos enums; dos valores de `TipoHecho` |

Archivos principales
- F1: `src/hecho/` (`registrar-hecho.ts`, `hecho.tipos.ts`, `hecho.service.ts`) y las transacciones que ya existían en `src/contrato`, `src/pago`, `src/recibo`, `src/solicitud-mantenimiento` y `src/alerta`.
- F2: `src/pago/desacuerdo/`, `src/pago/pago-anotado.service.ts`, `src/common/estado-cuenta.util.ts`, `src/recibo/`.
- F3: `src/contrato/arriendo-existente.*`, `src/common/saldo-anterior.util.ts`, `src/pago/desacuerdo/saldo-anterior.*`, `src/contrato/vinculacion-contrato.service.ts`, `src/contrato/documento-contrato.service.ts`.
- F4: `src/enlace/`, `src/pago/desacuerdo/responder-pago.ts`.

Al aplicar las cuatro a la base de desarrollo se contaron y resumieron las filas de 9 tablas antes y después: idénticas.

## 3. Rutas nuevas
Todas responden 401 sin sesión del rol y el mismo 404 para lo ajeno y lo inexistente. `VALIDACION` (400) aplica a todo cuerpo.

| Método y ruta | Quién | Otros códigos |
|---|---|---|
| GET `/contratos/:id/hechos` | Arrendador | — |
| GET `/inquilino/contratos/:id/hechos` | Inquilino | — |
| POST `/contratos/:id/pagos` | Arrendador | `FECHA_REPORTADA_ANTERIOR_A_INICIO`, `PERIODO_INVALIDO`, `IDEMPOTENCY_KEY_INVALIDA`; 409 `PAGO_POR_REVISAR`, `POSIBLE_PAGO_DUPLICADO`, `SIN_SALDO_ANTERIOR`, `SUPERA_EL_SALDO`; 422 `IDEMPOTENCY_KEY_REUTILIZADA` |
| POST `/pagos/:id/anular` | Arrendador | `MENSAJE_REQUERIDO`; 409 `PAGO_NO_APROBADO`, `PAGO_CUBIERTO_POR_PAZ_Y_SALVO` |
| POST `/pagos/:id/desacuerdo/versiones` | Arrendador | `VERSION_VACIA`; 409 `SIN_DESACUERDO_ABIERTO`; 413; 415 |
| POST `/pagos/:id/desacuerdo/resolver` | Arrendador | 409 `SIN_DESACUERDO_ABIERTO`, `RESOLUCION_NO_CORRESPONDE` |
| POST `/inquilino/pagos/:id/respuesta` | Inquilino | 409 `PAGO_NO_ADMITE_RESPUESTA`, `PAGO_YA_RESPONDIDO` |
| POST `/inquilino/pagos/:id/desacuerdo` | Inquilino | 409 `PAGO_NO_ADMITE_DESACUERDO`, `DESACUERDO_YA_ABIERTO` |
| POST `/inquilino/pagos/:id/desacuerdo/versiones` y `/resolver` | Inquilino | Los mismos del arrendador |
| POST `/contratos/existente` | Arrendador | `LUGAR_REQUERIDO`, `LUGAR_AMBIGUO`, `INQUILINO_REQUERIDO`, `INQUILINO_AMBIGUO`, `FECHA_INICIO_FUTURA`, `CUENTAS_DESDE_INVALIDA`, `FECHA_FIN_PASADA`, `FECHA_FIN_REQUERIDA`, `ULTIMO_AUMENTO_INVALIDO`, `DEPOSITO_NO_PERMITIDO_VIVIENDA`; 409 `TRASLAPE_DE_CONTRATOS`, `SOLICITUD_EN_PROCESO`; 422 |
| POST `/contratos/:id/contrato-aportado` | Arrendador | `ARCHIVO_REQUERIDO`; 409 `CONTRATO_NO_ADMITE_APORTADO`, `DEMASIADAS_PAGINAS`; 413; 415 |
| GET `/contratos/:id/saldo-anterior` | Arrendador | — |
| POST `/contratos/:id/saldo-anterior/desacuerdo/versiones` y `/resolver` | Arrendador | 409 `SIN_DESACUERDO_ABIERTO`, `SALDO_MENOR_QUE_LO_ABONADO` |
| GET `/inquilino/contratos/:id/saldo-anterior` | Inquilino | — |
| POST `/inquilino/contratos/:id/saldo-anterior/desacuerdo`, `/versiones` y `/resolver` | Inquilino | 409 `DESACUERDO_YA_ABIERTO`, `SIN_DESACUERDO_ABIERTO` |
| POST `/pagos/:id/enlaces` | Arrendador | 409 `PAGO_NO_APROBADO`, `PAGO_NO_ADMITE_RESPUESTA`, `PAGO_YA_RESPONDIDO`, `DEMASIADOS_ENLACES` |
| GET `/enlaces?estado=` | Arrendador | — |
| POST `/enlaces/:id/anular` | Arrendador | — |
| GET `/e/:codigo`, GET `/e/:codigo/recibo.pdf`, POST `/e/:codigo` | Público, con el código | 404 igual para todo lo que no sirve; 429; el POST da 303 o 400 |

## 4. Cambios en respuestas que ya existían
Se comparó el OpenAPI con el que se generó la app (`rentcheck-mobile/docs/api/openapi.json`, 110 operaciones) con el de ahora (132). Quitado: 0. Entradas obligatorias nuevas: 0. Tipos cambiados: 0.
- Campos nuevos: `medio`, `situacion`, `concepto`, `registrado_por`, `respuesta_inquilino`, `respondido_*`, `anulado_en` y `desacuerdo` en los pagos; `origen`, `acuerdo`, `cuentas_desde`, `termino_meses`, `ultimo_aumento_previo` y `saldo_anterior*` en los contratos; `saldo_anterior` en la cuenta; `resuelta_en` en los arreglos.
- Pueden venir en `null`, solo en registros creados con F3: `cedula`, `matricula_inmobiliaria` y `acepta_mascotas`.
- Valores nuevos: `Pago.estado` = ANULADO, `motivo_rechazo` = EFECTIVO_NO_RECIBIDO, cuatro `TipoAlerta` y `CONTRATO_APORTADO`.
- Un inquilino puede reportar un pago sin foto **solo** si dice `medio: EFECTIVO`. Sin `medio`, la foto sigue siendo obligatoria.
- `genera_otrosi: false` sale en aumento, prórroga y regenerar, solo en un arriendo que ya existía.

## 5. Verificación
```
npx prisma generate                 → bien
npx tsc --noEmit                    → 0 errores
npm run lint                        → 0 errores (quitó dos conversiones de tipo que ya sobraban en recibo y paz-y-salvo e2e)
npx jest --maxWorkers=2             → 112 archivos, 1494 pruebas, todas en verde
npm run build                       → bien
```
Todas las e2e, en grupos de 7 archivos y un solo proceso:
```
Grupo 1: alertas-cron alertas-eventos alertas-feed alertas-retencion app archivo-muy-grande arriendo-existente
  Test Suites: 7 passed, 7 total
  Tests:       108 passed, 108 total
Grupo 2: asistente-borradores asistente-herramientas asistente capacidades codigo-correo consistencia-escrituras contrato-correccion-tope
  Test Suites: 7 passed, 7 total
  Tests:       81 passed, 81 total
Grupo 3: contrato-correccion contrato-fecha-fin contrato-pdf contrato-programado contrato-tope-canon contrato datos-app-v5
  Test Suites: 7 passed, 7 total
  Tests:       86 passed, 86 total
Grupo 4: documentos-contrato efectivo-desacuerdos enlaces-privados estado-pago-plantilla fechas-helper firma-tolerante foto-inventario
  Test Suites: 7 passed, 7 total
  Tests:       74 passed, 74 total
Grupo 5: fotos-perfil hechos ia-cuota-conteo ia idempotencia-subida-fallida idempotencia incremento-prorroga
  Test Suites: 7 passed, 7 total
  Tests:       85 passed, 85 total
Grupo 6: inmueble-avaluo inmueble-documentos inmueble-foto-portada inquilino-contratos inquilino-identidad leer-comprobante limpieza-fotos
  Test Suites: 7 passed, 7 total
  Tests:       68 passed, 68 total
Grupo 7: listas-rediseno llave-breb mantenimiento-app migracion-alerta-leida-en migracion-fotos-data no-renovacion pago-concurrencia
  Test Suites: 7 passed, 7 total
  Tests:       76 passed, 76 total
Grupo 8: pago-motivo-rechazo pago-periodo-cuenta pago pagos-por-periodo panel-arrendador paz-y-salvo perfil-inquilino
  Test Suites: 7 passed, 7 total
  Tests:       136 passed, 136 total
Grupo 9: precio-sugerido puntualidad-panel recaudo-contrato-cerrado recibo recuperacion-contrasena referencia-pago reglas-creacion
  Test Suites: 7 passed, 7 total
  Tests:       131 passed, 131 total
Grupo 10: seguridad solicitud-mantenimiento tareas-diarias terminacion-anticipada tope-canon unidad-bloqueo validar-contenido
  Test Suites: 7 passed, 7 total
  Tests:       68 passed, 68 total
Grupo 11: verificacion-correo verificacion-paz-y-salvo verificacion-publica vinculacion-transaccion vinculacion vista-previa zip-por-flujo
  Test Suites: 7 passed, 7 total
  Tests:       80 passed, 80 total
Total: 77 archivos, 993 pruebas
```
La primera corrida completa dio dos rojos; los números de arriba son los de los grupos 1 y 4 repetidos tras el arreglo:
- Grupo 1, `alertas-feed`: la prueba que cuenta toda la API no se había actualizado con las rutas nuevas (sección 8). Es un error mío: debí correrla en cada fase.
- Grupo 4, `efectivo-desacuerdos`: el recibo estaba bien; el ayudante de pruebas que lee el PDF fallaba 1 de cada 256 veces. Se comprobó con 64 casos: los 64 fallaban antes y ninguno después.

## 6. Roturas a propósito
| Fase | Qué se rompió | Qué lo detectó |
|---|---|---|
| F1 | Registrar el vencimiento aunque otra corrida ya lo hubiera aplicado | `hechos`: «dos corridas a la vez dejan un solo hecho por cambio» |
| F2 | Que un efectivo por confirmar pusiera el mes en revisión | `efectivo-desacuerdos`: «sin foto queda por confirmar y no cambia la cuenta…» |
| F3 | Quitar el corte de `cuentas_desde` en la cuenta | 3 unitarias de `estado-cuenta.util` y 5 e2e de `arriendo-existente` |
| F4 | Aceptar enlaces anulados y dejar que un enlace pise otra respuesta | 3 e2e de `enlaces-privados` |

Todas se revirtieron y la suite volvió a verde.

## 7. Prueba manual
`npx prisma migrate status` mostró la base `rentcheck` en `localhost:5432`. Servidor en el puerto 3000, con correo e IA apagados por variable de entorno. Ids y códigos reemplazados. Dejó en la base de desarrollo cuentas de prueba con correo `manual-…@ejemplo.invalid`.
```
# Lo que ya hace la app publicada
POST /auth/arrendador/registro → 201
PATCH /arrendadores/perfil → 200
POST /inmuebles → 201
POST /contratos → 201 {"estado":"ACTIVO","origen":"CREADO_EN_RENTCHECK","cuentas_desde":null}
POST /auth/inquilino/completar-registro → 200
POST /pagos → 201 {"estado":"PENDIENTE","medio":null,"situacion":"POR_CONFIRMAR","concepto":"CANON"}
PATCH /pagos/:id/aprobar → 200 {"estado":"APROBADO","situacion":"CONFIRMADO"}
GET /contratos/:id/estado-cuenta → 200 {"saldo_anterior":null}
GET /arrendadores/panel → 200 {"ingresos_mes_centavos":100000000,"mora.total_centavos":0}
# F2: anular y desacuerdo
POST /pagos/:id/anular → 200 {"estado":"ANULADO","situacion":"ANULADO"}
POST /inquilino/pagos/:id/desacuerdo → 201 {"situacion":"EN_DESACUERDO","desacuerdo.tipo":"NO_DEBIO_ANULARSE","desacuerdo.abierto_por":"INQUILINO"}
POST /pagos → 201 {"estado":"PENDIENTE","medio":"EFECTIVO","situacion":"POR_CONFIRMAR"}
PATCH /pagos/:id/rechazar → 200 {"estado":"RECHAZADO","situacion":"EN_DESACUERDO","desacuerdo.tipo":"NO_LO_RECIBI"}
POST /contratos/:id/paz-y-salvo → 409 PAZ_Y_SALVO_NO_PROCEDE
# F3: arriendo que ya existe
POST /contratos/existente → 201 {"estado":"ACTIVO","origen":"YA_EXISTIA","termino_meses":12,"cuentas_desde":"2026-12-01T00:00:00.000Z","fecha_fin":"2027-02-28T00:00:00.000Z","saldo_anterior":{"inicial":50000000,"pagado":0,"pendiente":50000000,"en_desacuerdo":false},"supera_tope":false,"pdf_contrato_url":null}
POST /contratos/existente → 201 {"origen":"YA_EXISTIA"}
  misma clave: mismo contrato = true | Idempotent-Replayed = true
GET /contratos/:id/estado-cuenta → 200 {"saldo_anterior":{"inicial":50000000,"pagado":0,"pendiente":50000000,"en_desacuerdo":false}}
  meses en la cuenta: 2026-12 VENCIDO, 2027-01 PENDIENTE … total 2
POST /contratos/:id/contrato-aportado → 201 {"tipo":"CONTRATO_APORTADO","version":1}
POST /contratos/:id/contrato-aportado → 200 {"tipo":"CONTRATO_APORTADO","version":1}
POST /contratos/:id/pagos → 409 SUPERA_EL_SALDO
POST /contratos/:id/pagos → 201 {"estado":"APROBADO","concepto":"SALDO_ANTERIOR","situacion":"CONFIRMADO"}
GET /contratos/:id → 200 {"saldo_anterior":{"inicial":50000000,"pagado":20000000,"pendiente":30000000,"en_desacuerdo":false},"estado_pago":"EN_MORA"}
# F4: enlaces privados
POST /contratos/:id/pagos → 201 {"estado":"APROBADO","situacion":"CONFIRMADO"}
POST /pagos/:id/enlaces → 201 {"proposito":"RESPONDER_PAGO","estado":"VIGENTE"}
GET /e/:codigo → 200
  tiene formulario: true | apellidos, dirección o teléfono: false | default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'
GET /e/:codigo/recibo.pdf → 200
  PDF: application/pdf %PDF-
POST /e/:codigo → 303
GET /e/:codigo → 200
  después: Se respondió desde el enlace: «No fue así» | formulario: false
GET /pagos/:id → 200 {"estado":"APROBADO","situacion":"EN_DESACUERDO","respuesta_inquilino":"NO_FUE_ASI","respondido_medio":"ENLACE"}
GET /enlaces?estado=RESPONDIDO → 200 {"0.estado":"RESPONDIDO","0.respuesta":"NO_FUE_ASI"}
POST /enlaces/:id/anular → 200 {"estado":"ANULADO"}
GET /e/:codigo → 404
GET /e/:codigo → 404
  anulado igual a inventado: true
# F1: hechos del arriendo existente
GET /contratos/:id/hechos?limite=50 → 200
   CONTRATO_CREADO ARRENDADOR APP
   CONTRATO_APORTADO ARRENDADOR APP
   PAGO_ANOTADO ARRENDADOR APP
   RECIBO_EMITIDO SISTEMA SISTEMA
   PAGO_ANOTADO ARRENDADOR APP
   RECIBO_EMITIDO SISTEMA SISTEMA
   ENLACE_CREADO ARRENDADOR APP
   PAGO_RESPONDIDO INQUILINO ENLACE
   DESACUERDO_ABIERTO INQUILINO ENLACE
   ENLACE_ANULADO ARRENDADOR APP
```
Con `LOG_IP_DIAGNOSTICO=true`, el código del enlace apareció 0 veces en el registro del servidor.

## 8. Pruebas existentes modificadas
| Archivo | Antes | Después | Motivo |
|---|---|---|---|
| `src/common/validar-contenido-archivo.spec.ts` | 9 rutas de subida | 11 | Foto de un desacuerdo (F2) y contrato aportado (F3) |
| `test/alertas-feed.e2e-spec.ts` | 96 rutas, 110 operaciones, 140 esquemas | 118, 132 y 182 | Cuenta toda la API: suma lo nuevo, como en cada entrega anterior |
| `test/datos-app-v5.e2e-spec.ts` | La fila de un recibo no traía `concepto` | Lo trae | Campo nuevo (F3) |
| `src/alerta/textos-alerta.spec.ts` | Las funciones recibían el mes | Reciben el pago | Un abono al saldo no tiene mes. Los textos esperados son los mismos |
| `estado-cuenta.util`, `deuda-contrato.util`, `periodos-fin-contrato`, `panel-arrendador.util`, `panel-arrendador-v2.util`, `precarga`, `morosos-del-panel`, `recibo-pdf`, `verificacion-html` (spec) | Datos de ejemplo sin los campos nuevos | Con `medio`, `concepto` y `cuentas_desde` | Son obligatorios en el tipo. Ningún resultado esperado cambió |
| `test/alertas-cron`, `alertas-retencion`, `precio-sugerido` (e2e) y `test/helpers/limpiar-bd.ts` | Borraban contratos directo | Borran antes hechos, desacuerdos y enlaces | Claves foráneas `RESTRICT` |
| `test/helpers/texto-pdf.helper.ts` | Quitaba un `\r` antes de `endstream` | No lo quita | Ese `\r` puede ser el último byte comprimido: 1 de cada 256 PDF no se podía leer y la prueba fallaba al azar |
| `test/recibo`, `test/paz-y-salvo` (e2e) | Una conversión de tipo | Sin ella | La quitó `npm run lint` |

## 9. Diferencias, decisiones y dudas
El detalle por fase está en `BK1-progreso.md`. Lo que conviene decidir:
1. **La app publicada se cae con un pago anulado.** `app/(inquilino)/enviados.tsx:69` no conoce `ANULADO`. Solo pasa si alguien anula un pago, y la app publicada no tiene ese botón. Hay que publicar la app nueva para inquilinos antes de ofrecer «anular».
2. **El PDF del enlace trae nombres completos y la dirección.** La página no los muestra, como pide el encargo, pero el recibo que se descarga es el de siempre. ¿Está bien, o se quiere un PDF resumido?
3. **Un desacuerdo sobre un pago que anotó el arrendador no lo quita de la cuenta.** Así lo dice F2, aunque la orden general diga que lo que está en desacuerdo nunca cuenta como pagado. Se quita anulándolo. ¿Se confirma?
4. **El saldo de antes solo se corrige cerrando un desacuerdo del inquilino.** Si el arrendador lo escribió mal y el inquilino no usa la app, no hay cómo corregirlo. ¿Se agrega una corrección directa mientras el contrato no esté vinculado?
5. Rutas y códigos que el encargo no nombra (los del desacuerdo, `CONTRATO_NO_ADMITE_APORTADO`, `DEMASIADOS_ENLACES` y otros de la tabla 3) son propuesta.
6. Un arriendo existente con más de 12 meses entre inicio y fin se prorroga de a 12, salvo que se envíe `termino_meses`.
7. `LOG_IP_DIAGNOSTICO` escribía direcciones completas; ahora tapa el código de los enlaces.

## 10. Variables de entorno y qué debe hacer Jesús
- **Ninguna variable nueva es obligatoria.** `URL_PUBLICA_BACKEND` (ya existía) también forma la dirección de los enlaces; si falta, se usa la de producción en Render.
- Al desplegar, `prisma migrate deploy` aplica cuatro migraciones aditivas. No hay que tocar datos.
- No ofrecer «anular un pago» hasta publicar la app que conoce `ANULADO`.
- Responder los puntos 2, 3 y 4 de la sección 9.
