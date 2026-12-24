# BK1 — Reporte del bloque C (F9 a F13) y cierre

Rama `feat/bk1-etapas-1-3`, después de los bloques A y B. Sin push ni merge.

## 1. Resumen
- Las cinco fases están cerradas, cada una con su commit y su etiqueta. Con esto terminan las 13 fases del encargo.
- Ya se sabe quién paga cada servicio cada mes, y un recibo compartido se reparte sin que falte ni sobre un peso.
- Cada arriendo tiene su historia y el cierre de cada mes, también los de antes de este encargo.
- Quien arrienda ve qué contratos debe decidir, y puede emitir un paz y salvo que separa lo comprobado de lo que solo se dice.
- Todo está en verde y no se quitó ni cambió nada de lo que usa la app publicada.

## 2. Por fase
| Fase | Commit | Migración | Qué hace su SQL |
|---|---|---|---|
| F9 servicios | `f34f421` (`bk1-f9`) | `20261224190000_bk1f9_servicios` | Tablas `ServicioUnidad` y `FacturaServicio` con sus enums; índice que impide repetir una factura; valores nuevos en `TipoHecho` |
| F10 recibo repartido | `fc70bbb` (`bk1-f10`) | `20261224200000_bk1f10_reparto` | Tablas `ReglaReparto`, `ParticipanteReparto`, `RepartoFactura`, `ParteFactura` y `ReclamoParte`, con índices únicos y comprobaciones; valores nuevos en los dos enums |
| F11 historia y cierre | `826e994` (`bk1-f11`) y arreglo `296a795` | `20261224210000_bk1f11_historia` | Un valor nuevo en `TipoHecho` |
| F12 por decidir | `c1a25fe` (`bk1-f12`) | `20261224220000_bk1f12_por_decidir` | Un valor nuevo en `TipoAlerta` |
| F13 paz y salvo completo | `2c224ab` (`bk1-f13`) | `20261224230000_bk1f13_paz_y_salvo_completo` | `DocumentoEmitido` gana `alcance` y `contenido`, opcionales, y una comprobación |

Archivos principales
- F9: `src/servicio/`, `src/common/interceptor-archivos.ts`.
- F10: `src/servicio/reparto/`.
- F11: `src/historia/`, `src/common/puntualidad.util.ts`, `src/recibo/pdf-comun.ts`.
- F12: `src/contrato/por-decidir/`, `src/common/por-decidir.util.ts`, `src/alerta/alerta-scheduler.service.ts`, `src/arrendador/panel-arrendador.service.ts`.
- F13: `src/recibo/completo/`, `src/recibo/hoja-empresa*.ts`, `src/recibo/paz-y-salvo.service.ts`.

Ninguna migración tiene `UPDATE`, `DELETE`, `INSERT` ni `DROP`. **El conteo de filas de «antes» de aplicarlas me falló** (el script corrió sin un argumento) y lo noté cuando ya estaban aplicadas. Lo comprobé de otra forma: las filas de 9 tablas, sin las que creó la prueba manual del bloque B, dan el mismo conteo y el mismo resumen que el guardado al terminar las migraciones de ese bloque.

## 3. Rutas nuevas
401 sin sesión del rol y el mismo 404 para lo ajeno y lo inexistente. `VALIDACION` (400) aplica a todo cuerpo. «Los dos» son la ruta del arrendador y la misma bajo `/inquilino/contratos/:id`.

| Método y ruta | Quién | Otros códigos |
|---|---|---|
| GET y POST `/inmuebles/:id/unidades/:id/servicios` | Arrendador | `MES_PASADO`, `ADMINISTRACION_NO_SE_REPARTE` |
| GET `/inquilino/contratos/:id/servicios` | Inquilino | — |
| GET `/contratos/:id/al-dia` | Los dos | `MES_FUERA_DEL_CONTRATO`, `MES_FUTURO` |
| POST `/contratos/:id/facturas-servicio` | Los dos | Los de meses; `CONSUMO_INVALIDO`, `FECHA_DE_PAGO_REQUERIDA`; 409 `SERVICIO_NO_CORRESPONDE`, `FACTURA_REPETIDA`, `POSIBLE_FACTURA_REPETIDA`; 413; 415; 422 `IDEMPOTENCY_KEY_REUTILIZADA` |
| GET y POST `/inmuebles/:id/facturas-servicio` | Arrendador | Los mismos |
| POST `/facturas-servicio/:id/pago` (inquilino: `…/contratos/:id/facturas-servicio/:id/pago`) | Los dos | 409 `FACTURA_YA_PAGADA`, `FACTURA_ANULADA`, `FACTURA_CAMBIO` |
| POST `/facturas-servicio/:id/anular` (y la del inquilino) | Los dos | `MENSAJE_REQUERIDO`; 409 `FACTURA_NO_SE_PUEDE_ANULAR` |
| GET y POST `/inmuebles/:id/reglas-reparto` | Arrendador | `PORCENTAJES_NO_SUMAN_100`, `PERSONAS_INVALIDAS`, `SIN_UNIDADES`, `MES_PASADO`; 409 `SERVICIO_NO_CORRESPONDE` |
| POST `/facturas-servicio/:id/reparto/vista-previa` | Arrendador | `AJUSTE_INCOMPLETO`; 409 `SIN_REGLA`, `SIN_PARTICIPANTES`, `FACTURA_ANULADA` |
| GET y POST `/facturas-servicio/:id/reparto` | Arrendador | Los mismos y 409 `REPARTO_CAMBIO` |
| POST `/partes-factura/:id/recibida` | Arrendador | 409 `PARTE_YA_RECIBIDA`, `PARTE_EN_RECLAMO`, `FACTURA_ANULADA`, `REPARTO_CAMBIO` |
| POST `/partes-factura/:id/no-recibida` | Arrendador | 409 `PARTE_SIN_CONFIRMAR` y los tres últimos de arriba |
| POST `/reclamos-parte/:id/aceptar` | Arrendador | 409 `RECLAMO_YA_RESUELTO`, `REPARTO_SIN_CAMBIOS` y los de repartir |
| POST `/reclamos-parte/:id/rechazar` | Arrendador | `EXPLICACION_REQUERIDA`; 409 `RECLAMO_YA_RESUELTO`, `FACTURA_ANULADA` |
| GET `/inquilino/contratos/:id/reglas-reparto` y `/partes` | Inquilino | — |
| POST `…/partes/:id/dada` | Inquilino | 409 `PARTE_NO_ESTA_POR_DAR`, `FACTURA_ANULADA`, `REPARTO_CAMBIO` |
| POST `…/partes/:id/reclamo` | Inquilino | `MENSAJE_REQUERIDO`; 409 `PARTE_EN_RECLAMO`, `FACTURA_ANULADA`, `REPARTO_CAMBIO`; 413; 415 |
| GET `/contratos/:id/historia` y `/historia/pdf` | Los dos | 400 si el cursor no sirve |
| GET `/contratos/:id/meses/:mes/cierre` y `/cierre/pdf` | Los dos | `MES_SIN_TERMINAR`, `MES_FUERA_DEL_CONTRATO` |
| POST `/contratos/:id/meses/:mes/cierre/conforme` | Los dos | 409 `CIERRE_CAMBIO` |
| GET `/contratos/por-decidir` | Arrendador | — |
| GET `/contratos/:id/paz-y-salvo/vista-previa` | Arrendador | — |
| GET `/contratos/:id/hoja-empresa/pdf` | Arrendador | 409 `SOLO_VIVIENDA` |

`POST /contratos/:id/paz-y-salvo` ya existía: ahora acepta un cuerpo opcional. Motivo nuevo en el 409: `PARTES_SIN_DAR`. Código nuevo: 409 `PAZ_Y_SALVO_CAMBIO`.

## 4. Cambios en respuestas que ya existían
Se comparó el OpenAPI con el que se generó la app (110 operaciones) con el de ahora (189). Quitado: 0. Entradas obligatorias nuevas: 0. Tipos cambiados: 0. Frente al bloque B, ningún campo pasó a poder ser nulo.
- Campos nuevos: `pendientes.contratos_por_decidir` en el Panel; `alcance` y `grupos` en el paz y salvo; servicios, facturas, partes, reclamos y paz y salvos en «Mis datos».
- Valores nuevos: 8 en `TipoAlerta` (los de reparto y `CONTRATO_POR_DECIDIR`) y 14 en `TipoHecho`.
- `POST /contratos/:id/paz-y-salvo` sin cuerpo, como lo manda la app, emite lo mismo que antes; la respuesta solo suma los dos campos.
- Lo que ya se listó en los bloques A y B sigue igual.

## 5. Verificación
```
npx prisma generate                 → bien
npx tsc --noEmit                    → 0 errores
npm run lint                        → 0 errores, sin cambios
npx jest --maxWorkers=2             → 124 archivos, 1563 pruebas, todas en verde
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
Grupo 5: fechas-helper ficha-unidad firma-tolerante foto-inventario fotos-perfil hechos historia
  Test Suites: 7 passed, 7 total
  Tests:       91 passed, 91 total
Grupo 6: ia-cuota-conteo ia idempotencia-subida-fallida idempotencia incremento-prorroga inmueble-avaluo inmueble-documentos
  Test Suites: 7 passed, 7 total
  Tests:       59 passed, 59 total
Grupo 7: inmueble-foto-portada inquilino-contratos inquilino-identidad leer-comprobante limpieza-fotos listas-rediseno llave-breb
  Test Suites: 7 passed, 7 total
  Tests:       83 passed, 83 total
Grupo 8: mantenimiento-app migracion-alerta-leida-en migracion-fotos-data no-renovacion pago-concurrencia pago-motivo-rechazo pago-periodo-cuenta
  Test Suites: 7 passed, 7 total
  Tests:       105 passed, 105 total
Grupo 9: pago pagos-por-periodo panel-arrendador paz-y-salvo-completo paz-y-salvo perfil-inquilino por-decidir
  Test Suites: 7 passed, 7 total
  Tests:       93 passed, 93 total
Grupo 10: precio-sugerido puntualidad-panel recaudo-contrato-cerrado recibo recuperacion-contrasena referencia-pago reglas-creacion
  Test Suites: 7 passed, 7 total
  Tests:       131 passed, 131 total
Grupo 11: reparto seguridad servicios solicitud-mantenimiento tareas-diarias terminacion-anticipada tope-canon
  Test Suites: 7 passed, 7 total
  Tests:       95 passed, 95 total
Grupo 12: unidad-bloqueo validar-contenido verificacion-correo verificacion-paz-y-salvo verificacion-publica vinculacion-transaccion vinculacion
  Test Suites: 7 passed, 7 total
  Tests:       53 passed, 53 total
Grupo 13: vista-previa zip-por-flujo
  Test Suites: 2 passed, 2 total
  Tests:       34 passed, 34 total
Total: 86 archivos, 1137 pruebas
```
Ninguna falla. Después de esa corrida, la prueba manual mostró un defecto de redacción («de el agua»). Se corrigió en `296a795`, con una prueba que primero falló, y se repitieron `tsc`, lint, unitarias, compilación y las e2e que lo tocan; el resto de las e2e no se repitió:
```
reparto, historia, servicios, paz-y-salvo-completo, hechos        → 5 archivos, 74 pruebas, en verde
```

## 6. Roturas a propósito
| Fase | Qué se rompió | Qué lo detectó |
|---|---|---|
| F9 | «Sin recibo» contado como «falta», y cambiar quién paga afectaba los meses pasados | 2 unitarias de `al-dia.util` y 5 e2e de `servicios` |
| F10 | Redondear cada parte por su lado, y mandar aunque la huella fuera la misma | 2 unitarias de `repartir` y 3 e2e de `reparto` |
| F11 | Dar por vigente el conforme sin mirar la huella | «anular un pago después de aceptarlo hace visible el cambio» |
| F11 | Reconstruir un pago que ya tiene su hecho | **Ninguna, la primera vez.** Se agregó «un arriendo con todos sus hechos no reconstruye nada» y ya la detecta |
| F12 | Un aviso cancelado sacaba el contrato, y lo no vencido contaba como pagado | 2 e2e de `por-decidir` |
| F13 | Dar respaldo sin mirar el comprobante | 1 unitaria de `grupos.util` y 2 e2e de `paz-y-salvo-completo` |

Todas se revirtieron y la suite volvió a verde.

## 7. Prueba manual
`npx prisma migrate status` mostró la base `rentcheck` en `localhost:5432`. Servidor en el puerto 3000, con el correo apagado y con los canales **falsos** de IA y de avisos. Ids reemplazados. Dejó en la base de desarrollo cuentas de prueba con correo `manual-…@ejemplo.invalid`.
```
# Lo que ya hace la app publicada
POST /auth/arrendador/registro → 201
POST /inmuebles → 201
POST /inmuebles/:id/unidades → 201
POST /contratos → 201 {"estado":"ACTIVO"}
POST /contratos → 201 {"estado":"ACTIVO"}
# F9: servicios
POST /inmuebles/:id/unidades/:id/servicios → 200
POST /inmuebles/:id/unidades/:id/servicios → 200
POST /inmuebles/:id/unidades/:id/servicios → 400 MES_PASADO
GET /contratos/:id/al-dia → 200 {"arriendo":"FALTA","servicios":["AGUA SIN_RECIBO","LUZ SIN_RECIBO"]}
POST /inquilino/contratos/:id/facturas-servicio → 201 {"estado":"FALTA"}
POST /inquilino/contratos/:id/facturas-servicio/:id/pago → 200 {"estado":"POR_CONFIRMAR"}
GET /inquilino/contratos/:id/al-dia → 200 {"arriendo":"FALTA","servicios":["AGUA SIN_RECIBO","LUZ POR_CONFIRMAR"]}
POST /facturas-servicio/:id/pago → 200 {"estado":"PAGADO"}
GET /contratos/:id/facturas-servicio → 404 NO_ENCONTRADO
GET /inquilino/contratos/:id/al-dia → 404 NO_ENCONTRADO
# F10: el recibo que se reparte
POST /inmuebles/:id/reglas-reparto → 200
POST /inmuebles/:id/facturas-servicio → 201 {"estado":"FALTA"}
POST /facturas-servicio/:id/reparto/vista-previa → 200 {"metodo":"PERSONAS","cambia":true}
  partes: 4285700 + 5714300 = 10000000
POST /facturas-servicio/:id/reparto → 200 {"version":1}
POST /facturas-servicio/:id/reparto → 200 {"version":1}
POST /facturas-servicio/:id/reparto → 409 REPARTO_CAMBIO
GET /inquilino/contratos/:id/partes → 200 cuántas: 1 {"valor":5714300,"participantes":[{"quien":"TU","peso":4},{"quien":"OTRA_UNIDAD","peso":3}],"calculo":"4 de 7 personas de $100.000 son $57.143."}
  ¿trae algo de la otra persona o unidad? false
POST /inquilino/contratos/:id/partes/:id/dada → 200 {"estado":"DICE_QUE_DIO"}
POST /inquilino/contratos/:id/partes/:id/reclamo → 200 {"estado":"EN_RECLAMO"}
GET /facturas-servicio/:id/reparto → 200 {"version":1}
POST /reclamos-parte/:id/rechazar → 200 
# F11: historia y cierre
POST /pagos → 201 {"estado":"PENDIENTE"}
PATCH /pagos/:id/aprobar → 200 {"estado":"APROBADO"}
GET /contratos/:id/historia?grupo=PAGOS → 200
   2026-12-24 Salió el recibo número 1.
   2026-12-24 Se aprobó el pago de $1.000.000 de noviembre de 2026.
   2026-12-24 Se reportó un pago de $1.000.000 de noviembre de 2026.
GET /inquilino/contratos/:id/historia?grupo=SERVICIOS → 200
   2026-12-24 Se respondió el reclamo del agua de diciembre de 2026: la parte queda igual.
   2026-12-24 Hubo un reclamo por la parte del agua de diciembre de 2026.
   2026-12-24 Se dijo que ya se dio la parte del agua de diciembre de 2026. Falta confirmar.
   2026-12-24 La parte del agua de diciembre de 2026 es $57.143.
   2026-12-24 Cambió cómo se reparte el agua desde diciembre de 2026.
   2026-12-24 Desde diciembre de 2026, el agua: se reparte.
GET /contratos/:id/meses/2026-12/cierre → 400 MES_SIN_TERMINAR
GET /contratos/:id/meses/2026-11/cierre → 200 {"arriendo.estado":"PAGADO","aviso":null}
POST /contratos/:id/meses/2026-11/cierre/conforme → 200 {"conformes.arrendador.estado":"VIGENTE","conformes.inquilino.estado":"SIN_RESPONDER"}
POST /pagos/:id/anular → 200 
GET /contratos/:id/meses/2026-11/cierre → 200 {"arriendo.estado":"FALTA","conformes.arrendador.estado":"CAMBIO","aviso":"Cambió después de que lo aceptaron."}
GET …/historia/pdf → 200 PDF válido: true
GET …/meses/2026-11/cierre/pdf → 200 PDF válido: true
# F12: contratos por decidir
GET /contratos/por-decidir → 200 {"tipo_plantilla":"VIVIENDA_URBANA_LEY_820","fecha_fin":"2027-04-03","fecha_limite":"2027-01-03","limite_vencido":false,"nota":"Es el último día para avisar por escrito que no sigue. Avisar a tiempo no basta: la ley pide una causal y otras condiciones.","base_legal":["ley820-art22-num1-6-causales-arrendador","ley820-art22-num7-terminacion-prorroga","ley820-art22-num8-terminacion-vencimiento","ley820-art23-requisitos-preaviso-arrendador"],"pagos":{"a_tiempo":0,"tarde":0,"debe":2,"por_confirmar":0,"deuda_centavos":200000000},"aumento":null,"sin_aumento_por":"INCREMENTO_ANTES_DE_12_MESES","arreglos_abiertos":0,"desacuerdos_abiertos":0}
GET /arrendadores/panel → 200 {"cantidad":1,"fecha_limite_mas_cercana":"2027-01-03"}
# F13: paz y salvo completo y hoja para la empresa
GET /contratos/:id/paz-y-salvo/vista-previa → 200 {"procede":false,"motivo":"PARTES_SIN_DAR"}
POST /contratos/:id/paz-y-salvo → 409 PAZ_Y_SALVO_NO_PROCEDE
POST /contratos/:id/paz-y-salvo → 201 {"alcance":"CANONES"}
POST /partes-factura/:id/recibida → 200
POST /contratos/:id/paz-y-salvo → 400 VALIDACION
POST /contratos/:id/paz-y-salvo → 201 {"alcance":"COMPLETO"}
POST /contratos/:id/paz-y-salvo → 200 {"alcance":"COMPLETO"}
   con_respaldo: []
   sin_comprobar: ["Agua: diciembre de 2026.","Deudas ante las empresas de servicios: solo cada empresa puede certificarlas.","Depósitos o garantías, y cualquier otra cosa no nombrada aquí."]
   dice_arrendador: {"estado_del_lugar":"Todo en buen estado","llaves_devueltas":true}
GET /verificar/paz-y-salvo/:codigo → 200 títulos: ["Con respaldo en RentCheck","Lo dice quien arrienda","Sin comprobar"] ¿texto libre o nombres? false
GET /contratos/:id/hoja-empresa/pdf → 200 PDF válido: true
GET /contratos/:id/hoja-empresa/pdf → 401 NO_AUTENTICADO
```
Es la segunda corrida, ya con la redacción corregida.

## 8. Pruebas existentes modificadas
| Archivo | Antes | Después | Motivo |
|---|---|---|---|
| `test/hechos.e2e-spec.ts` | Los tipos de hecho de los bloques A y B | Suma los 5 de F9, los 8 de F10 y `CIERRE_ACEPTADO`, y las claves nuevas que pueden llevar | Recorre todos los tipos |
| `test/alertas-feed.e2e-spec.ts` | 133 rutas, 150 operaciones, 225 esquemas | 168, 189 y 293 | Cuenta toda la API |
| `src/common/validar-contenido-archivo.spec.ts` | Reconoce dos interceptores; 12 rutas de subida | Reconoce también `interceptorArchivosValidados`; 13 rutas | Rutas con varios archivos (F9) y foto del reclamo (F10) |
| `test/avisos-celular.e2e-spec.ts` | Registraba el celular y seguía de una vez | Espera a que termine el despacho en segundo plano | Después de las 3 p. m. la hora real se cruzaba con la simulada y fallaba. No cambió lo que comprueba |
| `test/tareas-diarias.e2e-spec.ts` | 10 tareas; con dos fallas, 8 terminan bien | 11 y 9 | Tarea nueva de F12 |
| `test/helpers/limpiar-bd.ts` | — | Borra las tablas nuevas | Claves foráneas |

## 9. Diferencias, decisiones y dudas
El detalle por fase está en `BK1-progreso.md`. Lo que conviene decidir:
1. **Unidad vacía en un reparto.** No participa, como dice el encargo, y su peso lo cubren los demás: con 50 % y 50 %, si una está vacía, la otra paga el 100 %. Para que lo asuma quien arrienda, hoy tiene que agregarse como participante. ¿Se deja así o lo de la unidad vacía va siempre a quien arrienda?
2. **Anular una factura después de un paz y salvo completo** se permite y no cambia el documento. ¿Se impide, se avisa o se deja?
3. **Un recibo propio sin pagar no frena el paz y salvo completo**: va en «Sin comprobar». El encargo solo nombra las partes de recibos compartidos.
4. **La fecha para avisar en vivienda** quedó un día más segura en los fines de mes: un contrato que termina el 30 de junio tiene hasta el 30 de marzo, no el 31. Corrige lo hecho en F8, que no está publicado.
5. **Un pago en desacuerdo** sale «por confirmar» en el tablero y en el cierre, pero el estado de cuenta lo sigue sumando hasta que se anule (así quedó en F2).
6. Lo que el inquilino dice que pagó a la empresa, sin comprobante, queda por confirmar hasta que quien arrienda lo confirme.
7. La hoja para la empresa cita el Decreto 1077 de 2015 y la Ley 820 como los da el encargo. Conviene que una persona experta la lea antes de publicarla.
8. **Las alertas nuevas llegan también a la app publicada**, que las muestra como «Aviso» con el texto del servidor (`presentacionDeAlerta`, en la app). La de contratos por decidir sale sola; las de reparto, solo si alguien usa el reparto. Por lo mismo, la duda 2 del bloque B (avisar a quien arrienda cuando le reportan un pago) no tiene ese impedimento.
9. En F12 el código ya estaba conectado cuando corrí las pruebas: el rojo se vio quitando la ruta. En las otras cuatro fases, las e2e fallaron antes de poner el código.
10. En F13, la prueba nueva encontró un error de mi borrador antes del commit: los meses de servicios salían de los períodos del arriendo, y aparecía un mes que no había llegado.

## 10. Variables de entorno y qué debe hacer Jesús
Este bloque no agrega variables. Siguen pendientes las del bloque B (`RESPONSABLE_DATOS_NOMBRE`, `RESPONSABLE_DATOS_CORREO`, `PUSH_PROVEEDOR` y, si hace falta, `EXPO_ACCESS_TOKEN`).
- Al desplegar, `prisma migrate deploy` aplica todas las migraciones del encargo, las cinco de este bloque incluidas. Todas son aditivas y no hay que tocar datos.
- La tarea de las 00:05 ahora también avisa de los contratos por decidir. No hay que cambiar el cron.
- Responder los puntos 1 y 2 de la sección 9.
