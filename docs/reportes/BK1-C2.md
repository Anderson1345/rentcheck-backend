# BK1-C — Ajustes de BK1 y lo que le falta a la app

Rama `feat/bk1-etapas-1-3`, desde `46c6d29`. Etiqueta `bk1-c`. Sin push ni merge.

## 1. Resumen
1. Los siete puntos están hechos, cada uno con su prueba vista en rojo antes.
2. Lo de una unidad vacía lo asume quien arrienda (por personas no cuenta), y una factura cubierta por un paz y salvo completo ya no se anula.
3. Nuevo: corregir el saldo de antes, avisar a quien arrienda de un pago reportado y los pendientes del inicio de cada rol.
4. El contrato de la API quedó en `_diseno/app/openapi.json`: nada publicado se quitó, cambió de tipo ni pasó a ser obligatorio.
5. Hay 5 dudas en la sección 9; ninguna impide seguir con la app.

## 2. Por punto
| Punto | Commit | Archivos principales |
|---|---|---|
| 1. Unidad vacía | `9488d0d` | `src/servicio/reparto/parte.util.ts`, `reparto.service.ts`, `dto/reparto.dto.ts` |
| 2. Factura cubierta | `f1f4d50` | `src/servicio/factura-cubierta.ts`, `factura-servicio.service.ts` |
| 3. Saldo de antes | `1bdc8e4` | `src/contrato/arriendo-existente.service.ts` y su controlador y DTO, `src/hecho/hecho.tipos.ts`, `src/historia/textos-historia.ts` |
| 4. Pago reportado | `3535470` | `src/pago/pago.service.ts`, `src/alerta/textos-alerta.ts`, `src/push/reglas-aviso.ts` |
| 5. Pendientes | `b294c76` | `src/arrendador/pendientes-panel.ts`, `src/inquilino-panel/pendientes-contrato.ts` y sus DTO, `src/common/pendientes.util.ts` |
| 6. Página del enlace | `2629c7b` | `src/enlace/enlace-html.ts` |
| 7. OpenAPI | Fuera del repositorio | `..\_diseno\app\openapi.json` |

Una sola migración, `20261225000000_bk1c_pago_reportado`: agrega el valor `PAGO_REPORTADO` a `TipoAlerta`. No toca ninguna fila.

Cómo quedó lo que no se ve en la tabla:
- **Punto 2.** Anular bloquea los contratos con parte en la factura, los mismos que bloquea la emisión del paz y salvo. Si los dos llegan a la vez, uno espera al otro. Una factura compartida queda cubierta si el contrato tiene parte en el último reparto o la tenía en el que valía al emitir el documento.
- **Punto 3.** Un saldo de 0 se guarda como «no había». Repetir lo mismo no deja otro hecho. La historia lo cuenta: «El saldo de antes quedó en $500.000. Las cuentas empiezan en noviembre de 2026.».
- **Punto 4.** El texto dice el mes, nunca el valor, la unidad ni la persona: «Reportaron el pago de noviembre de 2026. Revísalo y responde.». En el celular: «Reportaron un pago del arriendo. Ábrelo para revisarlo.».
- **Punto 5.** Del reparto solo cuenta la última versión, y nada de una factura anulada. El número de consultas es fijo: una prueba las cuenta, agrega contratos y pendientes, y las vuelve a contar.

## 3. Rutas nuevas
| Método y ruta | Quién | Códigos |
|---|---|---|
| PATCH `/contratos/:id/saldo-anterior` | Arrendador | 200; 400 `VALIDACION`, `SIN_CAMPOS`, `CUENTAS_DESDE_INVALIDA`; 401; 404; 409 `SALDO_NO_EDITABLE` |

Código nuevo en rutas que ya existían: 409 `FACTURA_CUBIERTA_POR_PAZ_Y_SALVO` en `POST /facturas-servicio/:id/anular` y en la del inquilino.

## 4. Cambios en respuestas que ya existían
Solo se agregaron campos.
- `GET /arrendadores/panel`, dentro de `pendientes`: `desacuerdos_abiertos`, `partes_por_confirmar`, `reclamos_de_partes` y `servicios_por_confirmar`.
- `GET /inquilino/contratos`, en cada contrato: `pendientes`, con `pagos_anotados_sin_responder`, `desacuerdos_abiertos` y `partes_por_dar`. La lista no tenía tipo en Swagger; ahora es `ContratoDeListaInquilinoDto`.
- Cada bloque es `{ cantidad, elementos }`: la cantidad es la de verdad y van hasta 5, primero los más viejos. No llevan nombres de personas.
- `no_participan` de la vista previa y del reparto: `la_asume_quien_arrienda`.
- `TipoAlerta` gana `PAGO_REPORTADO`. La app publicada lo muestra como «Aviso» con el texto del servidor.

Comparación automática:
```
frente a la API publicada (110 operaciones): 0 quitado, 0 nuevo obligatorio, 0 cambio de tipo
frente al bloque C (189 operaciones):        0 quitado, 0 nuevo obligatorio, 0 cambio de tipo, 0 que pueda ser null
```
El archivo tiene 190 operaciones, 168 rutas y 313 esquemas, sin referencias rotas. Trae las 80 operaciones de BK1 y de esta entrega que no están en la API publicada, entre ellas el PATCH del punto 3. Lo comparé con los controladores del código: faltan solo las 7 que se ocultan a propósito (las páginas `/e/…` y `/verificar/…` y las dos de `/interno`).

## 5. Verificación
```
npx prisma generate                 → bien
npx tsc --noEmit                    → 0 errores
npm run lint                        → 0 errores, sin cambios
npx jest --maxWorkers=2             → 124 archivos, 1567 pruebas, todas en verde
npm run build                       → bien
```
Todas las e2e, en grupos de 7 archivos y un solo proceso:
```
Grupo 1: alertas-cron alertas-eventos alertas-feed alertas-retencion app archivo-muy-grande arriendo-existente
  Test Suites: 7 passed, 7 total
  Tests:       114 passed, 114 total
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
Grupo 9: pago-reportado pago pagos-por-periodo panel-arrendador paz-y-salvo-completo paz-y-salvo pendientes-inicio
  Test Suites: 7 passed, 7 total
  Tests:       100 passed, 100 total
Grupo 10: perfil-inquilino por-decidir precio-sugerido puntualidad-panel recaudo-contrato-cerrado recibo recuperacion-contrasena
  Test Suites: 7 passed, 7 total
  Tests:       123 passed, 123 total
Grupo 11: referencia-pago reglas-creacion reparto seguridad servicios solicitud-mantenimiento tareas-diarias
  Test Suites: 7 passed, 7 total
  Tests:       93 passed, 93 total
Grupo 12: terminacion-anticipada tope-canon unidad-bloqueo validar-contenido verificacion-correo verificacion-paz-y-salvo verificacion-publica
  Test Suites: 7 passed, 7 total
  Tests:       71 passed, 71 total
Grupo 13: vinculacion-transaccion vinculacion vista-previa zip-por-flujo
  Test Suites: 4 passed, 4 total
  Tests:       44 passed, 44 total
Total: 88 archivos, 1168 pruebas
```
Ninguna falló y ninguna se repitió.

## 6. Roturas a propósito
| Punto | Qué se rompió | Qué lo detectó |
|---|---|---|
| 1 | No sumarle a quien arrienda lo de la unidad vacía | 3 e2e de `reparto` |
| 1 | Tratar PERSONAS como si lo asumiera quien arrienda | 2 unitarias de `parte.util` |
| 2 | No bloquear los contratos con parte al anular | «compartida: si el paz y salvo se está guardando, anular espera y no pasa» |
| 2 | Mirar solo el último reparto | «compartida: la cubre el de quien tiene una parte, aunque después salga del reparto» |
| 5 (no se pedía) | Contar partes de repartos viejos | «solo vale el último reparto, y una factura anulada no deja nada» |

Todas se revirtieron.

## 7. Prueba manual
Peticiones reales a `localhost:3000`, con la base `rentcheck` de `localhost:5432`, el correo apagado y los canales **falsos** de IA y de avisos. Ids reemplazados.
```
# Preparación
POST /auth/arrendador/registro → 201
POST /inmuebles → 201
POST /inmuebles/:id/unidades → 201
POST /contratos → 201 {"estado":"ACTIVO"}
# Punto 1: una unidad vacía
POST /inmuebles/:id/facturas-servicio → 201 {"estado":"FALTA"}
POST …/reparto/vista-previa PORCENTAJE 50 y 50 → 200 {"partes":["inquilino 5000000","quien arrienda 5000000"],"no_participan":[{"motivo":"SIN_ARRIENDO","la_asume_quien_arrienda":true}]}
POST …/reparto/vista-previa PARTES_IGUALES 1 y 1 → 200 {"partes":["inquilino 5000000","quien arrienda 5000000"],"no_participan":[{"motivo":"SIN_ARRIENDO","la_asume_quien_arrienda":true}]}
POST …/reparto/vista-previa PERSONAS 3 y 4 → 200 {"partes":["inquilino 10000000"],"no_participan":[{"motivo":"SIN_ARRIENDO","la_asume_quien_arrienda":false}]}
POST /facturas-servicio/:id/reparto → 200 {"version":1}
GET /inquilino/contratos/:id/partes → 200 {"valor":5000000,"participantes":[{"quien":"TU","peso":50},{"quien":"QUIEN_ARRIENDA","peso":50}]} ¿nombra la unidad vacía? false
# Punto 5: la parte
  Inquilino: pagos sin responder 0, desacuerdos 0, partes por dar 1
  Panel: desacuerdos 0, partes por confirmar 0, reclamos 0, servicios por confirmar 0
POST /inquilino/contratos/:id/partes/:id/dada → 200 {"estado":"DICE_QUE_DIO"}
  Inquilino: pagos sin responder 0, desacuerdos 0, partes por dar 0
  Panel: desacuerdos 0, partes por confirmar 1, reclamos 0, servicios por confirmar 0
  Panel de otra persona: desacuerdos 0, partes por confirmar 0, reclamos 0, servicios por confirmar 0
  elemento: parte_id, factura_id, servicio, mes, contrato_id, unidad, inmueble, dicho_centavos, dicha_en
POST /inquilino/contratos/:id/partes/:id/reclamo → 200 {"estado":"EN_RECLAMO"}
  Panel: desacuerdos 0, partes por confirmar 0, reclamos 1, servicios por confirmar 0
POST /reclamos-parte/:id/rechazar → 200
POST /partes-factura/:id/recibida → 200
  Panel: desacuerdos 0, partes por confirmar 0, reclamos 0, servicios por confirmar 0
  Inquilino: pagos sin responder 0, desacuerdos 0, partes por dar 0
# Punto 5: un servicio que dice que pagó
POST /inquilino/contratos/:id/facturas-servicio → 201 {"estado":"POR_CONFIRMAR"}
  Panel: desacuerdos 0, partes por confirmar 0, reclamos 0, servicios por confirmar 1
POST /facturas-servicio/:id/pago → 200 {"estado":"PAGADO"}
  Panel: desacuerdos 0, partes por confirmar 0, reclamos 0, servicios por confirmar 0
# Punto 4: reportar un pago
POST /pagos → 201 {"estado":"PENDIENTE"}
POST /pagos → 201 {"estado":"PENDIENTE"}
  avisos PAGO_REPORTADO en /alertas/feed: 1 Reportaron el pago de noviembre de 2026. Revísalo y responde.
  avisos PAGO_REPORTADO en /inquilino/alertas: 0 
PATCH /pagos/:id/aprobar → 200 {"estado":"APROBADO"}
POST /pagos → 201 {"estado":"PENDIENTE"}
  avisos PAGO_REPORTADO en /alertas/feed: 2 Reportaron el pago de diciembre de 2026. Revísalo y responde.
PATCH /pagos/:id/aprobar → 200 {"estado":"APROBADO"}
# Punto 3: corregir el saldo de antes
POST /contratos/existente → 201 {"saldo_anterior":{"inicial":70000000,"pagado":0,"pendiente":70000000,"en_desacuerdo":false},"cuentas_desde":"2026-12-01T00:00:00.000Z"}
PATCH /contratos/:id/saldo-anterior → 200 {"saldo_anterior":{"inicial":50000000,"pagado":0,"pendiente":50000000,"en_desacuerdo":false},"cuentas_desde":"2026-11-01T00:00:00.000Z"}
PATCH /contratos/:id/saldo-anterior → 400 SIN_CAMPOS
PATCH /contratos/:id/saldo-anterior → 400 CUENTAS_DESDE_INVALIDA
PATCH /contratos/:id/saldo-anterior → 404 NO_ENCONTRADO
PATCH /contratos/:id/saldo-anterior → 409 SALDO_NO_EDITABLE
  historia: El saldo de antes quedó en $500.000. Las cuentas empiezan en noviembre de 2026. | Se guardó el arriendo: $800.000 al mes, del 29 de marzo de 2024 al 28 de marzo de 2027.
PATCH /contratos/:id/saldo-anterior → 200
# Punto 5: un pago anotado y un desacuerdo
POST /contratos/:id/pagos → 201 {"estado":"APROBADO"}
  Inquilino: pagos sin responder 1, desacuerdos 0, partes por dar 0
POST /inquilino/pagos/:id/respuesta → 200
  Inquilino: pagos sin responder 0, desacuerdos 1, partes por dar 0
  Panel: desacuerdos 1, partes por confirmar 0, reclamos 0, servicios por confirmar 0
  Panel de otra persona: desacuerdos 0, partes por confirmar 0, reclamos 0, servicios por confirmar 0
POST /pagos/:id/anular → 200
  Inquilino: pagos sin responder 0, desacuerdos 0, partes por dar 0
  Panel: desacuerdos 0, partes por confirmar 0, reclamos 0, servicios por confirmar 0
# Punto 2: anular una factura que cubre un paz y salvo completo
POST /inmuebles/:id/facturas-servicio → 201 {"estado":"FALTA"}
POST /facturas-servicio/:id/anular → 200 {"estado":"FALTA"}
POST /contratos/:id/paz-y-salvo → 201 COMPLETO
POST /facturas-servicio/:id/anular → 409 FACTURA_CUBIERTA_POR_PAZ_Y_SALVO
POST /facturas-servicio/:id/anular → 409 FACTURA_CUBIERTA_POR_PAZ_Y_SALVO
# Punto 6: la página del enlace
POST /pagos/:id/enlaces → 201 
GET /e/:codigo → 200
  ¿trae el aviso junto al PDF? true
```
La corrí tres veces y esta es la última. En las dos primeras el error era de mi script: pedía meses que ese contrato no admitía y creaba el enlace sin propósito. Dejó en la base de desarrollo cuentas de prueba con correo `manual-c2…@ejemplo.invalid`.

## 8. Pruebas existentes modificadas
| Archivo | Antes | Después | Motivo |
|---|---|---|---|
| `test/reparto.e2e-spec.ts` | «una unidad sin arriendo ese mes no participa», por personas | Cinco pruebas: por personas no cuenta, 50 y 50, partes iguales, servicio que no se reparte y reparto viejo con su reclamo. Sigue comprobando que la unidad se puede eliminar | La regla cambió (punto 1) |
| `test/alertas-feed.e2e-spec.ts` | 189 operaciones y 293 esquemas | 190 y 312 | Cuenta toda la API |

## 9. Diferencias, decisiones y dudas
Decisiones:
- Los pendientes del inquilino van en `GET /inquilino/contratos` y no en `/inquilino/contratos/:id/panel`: es lo primero que pide la app al abrir y sirve para todos sus contratos a la vez. El panel responde distinto si el contrato no ha empezado o ya terminó.
- «Servicios por confirmar» son los que el tablero del mes muestra por confirmar: pagados según el inquilino, sin comprobante. Con comprobante ya salen como pagados.
- Una parte en reclamo no le sale al inquilino como «por dar» mientras se responde.
- Una unidad vacía cuyo servicio tampoco se reparte ese mes sale como `SIN_ARRIENDO`, igual que antes, y por eso la asume quien arrienda. `NO_SE_REPARTE` es solo para unidades con arriendo.

Dudas:
1. **Un paz y salvo antes de corregir el saldo.** Un contrato sin pagos puede tener un paz y salvo si no debía nada. Hoy se le puede subir el saldo de antes después, y el documento queda diciendo otra cosa. La orden no lo prohíbe y no lo impedí. ¿Se bloquea?
2. **Cambiar el reparto después de un paz y salvo completo** sigue permitido; solo se bloquea anular la factura. ¿Se bloquea también?
3. **Un paz y salvo completo no se puede anular desde la app.** Una factura mal subida que ya esté cubierta queda así para siempre. ¿Hace falta una salida?
4. **Los pagos anotados antes de que el inquilino entrara** también le salen por responder. Con muchos meses anotados verá una cantidad grande la primera vez. ¿Se deja así?
5. **Pagos anotados en contratos terminados** siguen saliendo como pendientes. ¿Deben dejar de salir pasado un tiempo?

## 10. Variables de entorno y qué debe hacer Jesús
Ninguna variable nueva. Siguen pendientes las del bloque B.
- Al desplegar, `prisma migrate deploy` aplica también `20261225000000_bk1c_pago_reportado`. No hay que tocar datos.
- Usar `..\_diseno\app\openapi.json` para generar los tipos de la app.
