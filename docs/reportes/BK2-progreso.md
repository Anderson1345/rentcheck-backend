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
| G3 | cerrada | etiqueta `bk2-g3` | `20261228000000_bk2g3_cobros_arreglo` |
| G4 | cerrada | etiqueta `bk2-g4` | `20261229000000_bk2g4_entrega_aceptada` |
| G5 | cerrada | etiqueta `bk2-g5` | `20261230000000_bk2g5_acuerdo_pago` |
| G6 | cerrada | etiqueta `bk2-g6` | `20261231000000_bk2g6_expediente` |
| G7 | cerrada | etiqueta `bk2-g7` | `20270101000000_bk2g7_mi_arriendo` |
| G8 | cerrada | etiqueta `bk2-g8` | no hizo falta |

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

## G3 · Quién paga el arreglo

**Lugares que llaman la cuenta (lista hecha antes de tocarla; vale también para G5)**
- `calcularEstadoCuenta` directo: `alerta-scheduler` (recordatorio), `deuda-contrato.util` (`periodosDeContrato`), `panel-arrendador.util` (`periodosDe`), `recalcular-estado-pago` (`periodosDelContrato`), `contrato.service` (vista previa del primer cobro y estado de cuenta del arrendador).
- `periodosDeContrato` / `resumirDeuda`: precarga y lecturas del asistente, `por-decidir`, `vinculacion-contrato`, `inquilino-panel` (lista, panel, cuenta y recaudo), `paz-y-salvo`, `procedencia-paz-y-salvo`, próximo pago.
- `recalcularEstadoPagoContrato`: tareas diarias (4), prórroga, arriendo existente, contrato, corrección, terminación, desacuerdos (2), pago anotado, pago (reportar y aprobar o rechazar).
- Leen el canon del mes para saber cuánto falta: puntualidad, lector de comprobantes, tablero «al día», `periodo_cuenta` de un pago, `mapearEstadoCuenta` del asistente, precarga, por decidir, historia.
- Distinguen el concepto de un pago: `crear-alerta`, `textos-alerta`, `precarga`, `herramientas.registro`, `saldo-anterior`, `abono-saldo`, `resolver-periodo-pago`, `pago.service`, `pago-anotado`, `formato-recibo`, `textos-historia`, `hecho.tipos`, `pendientes-contrato`, `al-dia`, `cierre`, `historia`, `por-decidir`, `inquilino-panel`, huella de idempotencia.
- Suman ingresos sin mirar el concepto (caja real, por `fecha_reportada`): mes, tendencia, año, por inmueble y últimos 12 meses, en `panel-arrendador.util`.

**Plan**
1. `CobroArreglo` y `DescuentoCanon` (una fila por mes, nunca se borra: se marca `quitado_en`), `ConceptoPago.ARREGLO` y `Pago.cobro_arreglo_id`. Un índice único parcial deja un solo cobro propuesto o aceptado por arreglo y sentido.
2. `repartirDescuento`, función pura: 30 % del canon por mes, contando otros descuentos, hasta el valor exacto.
3. `calcularCuenta` recibe los descuentos en un parámetro obligatorio. `calcularEstadoCuenta` queda igual para quien no los tiene, y las pruebas de siempre no cambian. `aPagarDelMes` y `faltaDelMes` reemplazan cada resta de canon menos pagado.
4. `CobroArregloService`: proponer, responder, retirar y quitar un descuento. Siempre contrato y después arreglo, y responde solo la otra parte desde su cuenta.
5. Pagos con `ARREGLO` por los dos caminos, como los abonos al saldo de antes.
6. `otros_cobros`, descuentos y saldo a favor en la cuenta; el recibo del mes lo menciona; paz y salvo.
7. Hechos, alertas, avisos, historia, mis datos, política y siembra.

**Hecho**
- Pruebas nuevas: `quien-paga-arreglo` (7), `descuento-canon.util.spec` (9, con casos generados y una prueba estructural: nadie calcula la cuenta de un contrato sin sus descuentos) y un caso en `hechos`.
- e2e: 7 archivos y 139 pruebas; 8 y 145; 7 y 87; 7 y 119; 5 y 92 (repetidas tras el último cambio). Unitarias completas: 126 archivos, 1.579 pruebas.
- Las pruebas de cuenta, deuda, saldo, Panel, Ingresos y `periodo_cuenta` pasan sin modificarse.
- Rutas nuevas: 11. OpenAPI: 190 rutas, 213 operaciones, 346 esquemas.
- Roturas a propósito: (a) dejar que quien propone se acepte a sí mismo; la detectó «no es deuda hasta que el inquilino lo acepta desde su cuenta». (b) Leer cobros sin aceptar como deuda; fallaron 3 pruebas de `quien-paga-arreglo`.
- Pruebas existentes modificadas: `alertas-feed` (totales), `hechos` (un caso y dos llaves permitidas: `sentido`, `quitado`) y `validar-contenido-archivo.spec` (15→16 rutas de subida).

## G4 · Entrega aceptada por los dos

**Plan**
1. `ActaEntrega` (una por contrato, momento y versión), `FotoDeActa` (qué fotos llevaba cada versión, en orden) y `NotaEntrega`. `FotoInventario` gana quién la subió y, si es de quien vive ahí, en qué acta la puso.
2. Guardar crea o cambia solo la versión EN_ARMADO; enviar la congela con sus fotos y su huella. Todo con el contrato bloqueado.
3. Aceptar o agregar una foto exige que esa versión sea la última enviada (`ENTREGA_CAMBIO`) y que esté sin responder.
4. Comparar entrega y devolución por zona, para los dos roles, sin concluir.
5. PDF por flujo: una foto a la vez, y se espera a que la anterior salga antes de bajar otra.
6. Recordatorio único a los 3 días. Las llaves de la devolución se proponen en el paz y salvo completo.
7. Hechos, alertas, avisos, historia, mis datos, política, limpieza y siembra.

**Hecho**
- 12 rutas nuevas (guardar, enviar, listar, ver, acta en PDF y comparar para quien arrienda; ver, foto, aceptar, PDF y comparar para quien vive ahí). Hechos `ENTREGA_ENVIADA` y `ENTREGA_RESPONDIDA`. Tarea diaria `entrega_sin_responder`.
- Pruebas nuevas: `entrega-aceptada.e2e-spec.ts` (7) y `pdf-con-fotos.spec.ts` (3).
- Memoria del acta con 40 fotos: 256 MB enviados con 113 a 115 MB de memoria adicional (límite 150).
- Roturas a propósito: (a) quitar «hay una versión más nueva» al aceptar; la detectaron 2 pruebas. (b) Dejar editar un acta enviada; la detectaron 3.
- Pruebas existentes modificadas: `alertas-feed` (totales), `hechos` (un caso y las llaves `fotos`, `notas`), `tareas-diarias` (9→10 tareas) y `validar-contenido-archivo.spec` (16→17 rutas de subida).

**Cierre del bloque A**
- `npx tsc --noEmit`: sin errores. `npm run lint`: sin errores y sin archivos cambiados. `npm run build`: bien.
- `npx jest --maxWorkers=2`: 127 suites, 1.582 pruebas, todas pasan.
- e2e, 93 archivos en 14 grupos: 81, 119 de 120, 74, 115, 68, 85, 81, 80, 107, 107, 111, 99, 53 y 34. Total: 1.214 pasan y 1 falla. La que falla es la de noche de `avisos-celular`, que también falla en main (ver decisiones).
- OpenAPI: 202 rutas, 225 operaciones y 361 esquemas. 35 operaciones nuevas y ninguna perdida.
- Prueba manual por HTTP de los caminos 1 a 3 contra `rentcheck` en `localhost:5432`: todos los pasos dieron lo esperado.

## G5 · Acuerdo de pago por cuotas

**Plan**
1. `AcuerdoPago`, `CubiertoPorAcuerdo` y `CuotaAcuerdo`; `Pago.cuota_id` y el concepto `CUOTA_ACUERDO`. Uno abierto (propuesto) y uno vigente por contrato, con índices únicos parciales.
2. Una sola función pura (`loQueCubrio`) reparte lo pagado en cuotas entre lo cubierto, de lo más viejo a lo más nuevo. La cuenta, el saldo y los cobros de arreglo leen de ahí.
3. Los meses cubiertos dicen `en_acuerdo` y no ponen en mora mientras no haya una cuota vencida. Sin acuerdo, la cuenta es la misma de main: los acuerdos son obligatorios en el tipo y van vacíos.
4. Proponer con vista previa y huella de la deuda; aceptar solo el otro, desde su cuenta, con la deuda leída otra vez y el contrato bloqueado.
5. La cuota se paga por los dos caminos de siempre. Un mes cubierto no se paga directo (`MES_EN_ACUERDO`).
6. Terminar, cambiar y cumplir pasan por una sola transición; anular el pago de una cuota recalcula todo.
7. Documento `AP-` numerado, con página pública sin nombres ni valores de cada mes.
8. Avisos, hechos, historia, mis datos, política, baja, paz y salvo, limpieza y siembra.

**Lugares que usan la cuenta del contrato, revisados antes de cambiarla**

| Lugar | Qué hace con un mes en acuerdo |
|---|---|
| `common/estado-cuenta.util` | Lo marca `en_acuerdo` y suma lo cubierto por cuotas |
| `common/recalcular-estado-pago` | Lee los acuerdos; `estado_pago` sale de `estaEnMora` |
| `common/deuda-contrato.util` | Sigue siendo deuda; «el próximo mes por pagar» salta los cubiertos |
| `common/saldo-anterior.util`, `pago/abono-saldo`, `pago/desacuerdo/saldo-anterior.service` | El saldo cubierto baja con las cuotas; no se abona ni se corrige directo |
| `common/descuento-canon.util`, `solicitud-mantenimiento/reparto-descuento` | Un descuento nuevo no cae en un mes cubierto |
| `common/puntualidad.util` | Sin cambio: mira cuándo se pagó cada mes |
| `alerta/alerta-scheduler.service` | Mora: no avisa por un mes cubierto al día. Recalcula también los contratos cerrados con acuerdo |
| `arrendador/panel-arrendador` | Mora y vencidos con `estaEnMora`; ingresos cuentan la cuota una vez |
| `contrato/contrato.service` | Detalle y estado de cuenta traen `acuerdo_vigente` |
| `contrato/vinculacion`, `inquilino-panel` | Lo vencido y el próximo pago, sin los meses en acuerdo |
| `contrato/por-decidir.service` | Estado `EN_ACUERDO` en cómo se paga |
| `pago/pago.service`, `pago/pago-anotado.service`, `pago/resolver-periodo-pago`, `pago/periodo-cuenta.util`, `pago/desacuerdo` | Pagar un mes cubierto se rechaza; la cuota tiene su propio camino |
| `recibo/recibo.service` | El recibo dice de qué cuota es |
| `recibo/paz-y-salvo.service`, `recibo/completo/leer-completo` | No procede con un acuerdo vigente |
| `historia/historia.service`, `historia/cierre.service` | Los meses pagados a tiempo no cambian; el cierre se revisa en G8 |
| `asistente/precarga`, `asistente/herramientas` | Se revisa en G8 |

**Hecho**
- 18 rutas con sesión (las mismas para los dos roles) y la página pública `GET /verificar/acuerdo-de-pago/:codigo`.
- `test/acuerdo-pago.e2e-spec.ts` (8 pruebas) y `src/acuerdo/plan-acuerdo.spec.ts` (casos generados: la suma de las cuotas y lo que cubren da exacto).
- e2e que tocan la cuenta, sin cambiar lo que esperaban: 7 archivos, 177; 9 archivos, 110; 10 archivos, 152. Todas pasan.
- Unitarias: 128 suites, 1.590 pasan. tsc, eslint y build en orden. OpenAPI: 218 rutas y 243 operaciones; las mismas 4 diferencias conocidas con main.
- Rotura 1: dejar que quien propuso acepte. La detectan 2 pruebas. Rotura 2: no mirar la cuota vencida al decidir la mora. La detecta 1 prueba.
- La prueba de memoria del acta fallaba a veces con la máquina ocupada (174 MB contra 150) porque medía basura sin recoger. Ahora recoge antes de medir: 48 MB en uso.

## G6 · Expediente, soportes y avisos de cobro

**Plan**
1. Una migración: tabla `SoporteContrato` y cuatro tipos de hecho. Los avisos de cobro no llevan tabla: son hechos.
2. Avisos de cobro: el texto dice «abrió», nunca «envió». Dos toques en un minuto son uno. `GET` y `POST` devuelven el último de cada medio.
3. Soportes de los dos roles, hasta 50 sin retirar, con la huella del archivo y `Idempotency-Key`. Retira solo quien lo subió, con motivo.
4. `leerExpediente` arma las nueve secciones una sola vez, filtradas por rol. El PDF, el ZIP y la vista previa leen de ahí, para que no digan cosas distintas.
5. PDF por flujo, de a una foto, con el índice escrito al final. ZIP con el PDF, los originales e `INDICE.csv`.
6. Límite de 5 por hora por persona contando los hechos `EXPEDIENTE_PEDIDO`, con la cuenta bloqueada. Ese hecho lo ve solo quien lo pidió.
7. Mis datos, política, limpieza y siembra. Prueba de memoria con 24 meses y 60 fotos.

**Hecho**
- 14 operaciones: avisos de cobro (quien arrienda), soportes y expediente (vista previa, PDF y ZIP) para los dos roles.
- `test/expediente.e2e-spec.ts` (7 pruebas), `src/expediente/expediente-pdf.spec.ts` y 4 casos en `hechos`.
- Memoria, con 24 meses y 60 fotos de 6 MB: el PDF manda 360 MB con un pico de 94 a 111 MB de más; el ZIP manda 864 MB con un pico de 65 a 69 MB.
- Rotura 1: dejar que el inquilino vea el costo. La detecta 1 prueba. Rotura 2: mostrar a la otra parte quién pidió el expediente. La detecta 1 prueba.
- La prueba manual mostró que lo de un mismo día salía al revés en el PDF. Se corrigió, con su prueba.
- Pruebas existentes modificadas: `alertas-feed` (totales), `hechos` (4 casos) y `validar-contenido-archivo.spec` (una ruta de subida más).

**Cierre del bloque B**
- Unitarias: 129 suites, 1.595 pasan. tsc, eslint, build y lint en orden. OpenAPI: 229 rutas, 257 operaciones, 392 esquemas; las mismas 4 diferencias conocidas con main.
- e2e en 14 grupos: 80, 111, 89 (y 1 falla), 95, 87, 86, 56, 91, 98, 108, 122, 93, 71, 44. En total 1.231 pasan y 1 falla: `avisos-celular` › «una consulta o una petición que falla no despachan», que también falla en main entre las 9 p. m. y las 7 a. m. de Bogotá.
- Después de esa corrida solo cambió el orden dentro de un día en el expediente; se repitieron `expediente`, `hechos` e `historia`: 44 pasan.
- Prueba manual por HTTP: camino 4 completo (deuda, acuerdo, cuota vencida, cambio y cumplimiento) y expediente de los dos roles. Todo respondió lo esperado.

## G7 · «Mi arriendo»

**Plan**
1. Cinco tablas de quien vive ahí: `ArriendoPropio`, sus pagos, fotos y daños, e `InvitacionArriendo`. Una sola invitación abierta o tomada por arriendo, con índice único parcial.
2. Anotar, anular, fotos, daños y PDF. Todo dice que son notas suyas: nunca «confirmado», «al día» ni «debe».
3. Invitar: enlace de 14 días. Se guarda la huella del código. La página `/i/:codigo` solo marca «sí recibí estos» y un `GET` no escribe nada.
4. Con cuenta, quien arrienda abre el código, llena los datos del arriendo y escoge qué pagos recibió. Tomarla ensaya la creación completa y la deshace: solo queda la propuesta.
5. El contrato nace cuando quien vive ahí acepta con la huella de lo que vio, en una sola transacción y con el mismo código de «arriendo que ya existía» (`ArriendoExistenteService`).
6. Lo no aceptado se queda en sus notas: no pasa a desacuerdo ni a deuda.
7. Tres avisos, mis datos, baja de los dos roles, política, limpieza y siembra.

**Hecho**
- 23 operaciones con sesión: 20 de quien vive ahí y 3 de quien arrienda. Además, la página pública `/i/:codigo`, fuera de Swagger.
- `test/mi-arriendo.e2e-spec.ts` (20 pruebas).
- e2e existentes que tocan lo cambiado: `alertas-feed`, `cuenta`, `arriendo-existente`, `enlaces-privados`, `contrato-correccion`, `hechos`, `ficha`, `datos-app-v5` y `pago-periodo-cuenta`, en verde. `avisos-celular` tiene la falla de noche conocida.
- OpenAPI: 248 rutas, 280 operaciones, 432 esquemas; las mismas 4 diferencias conocidas con main.
- Rotura 1: tomar la invitación deja creado el contrato sin esperar el sí. La detectan 10 pruebas. Rotura 2: aceptar sin mirar la huella. La detectan 2. Rotura 3: mostrar los daños sin haberlos compartido. La detecta 1.
- Pruebas existentes modificadas: `alertas-feed` (totales) y `validar-contenido-archivo.spec` (una ruta de subida más).

## G8 · Cierre de la etapa

**Plan**
1. Pendientes: `porResponder` lee lo mismo para los dos roles (cobros, acuerdos y cuotas vencidas), una consulta por bloque. Lo que solo espera a quien vive ahí va dentro de la lectura de sus contratos. Sin migración.
2. Cierre del mes: descuentos, cobros, cuotas y entregas. Entran en la huella solo si ese mes los tiene.
3. Los campos que G1 agregó a las facturas cambian la huella de cierres ya aceptados: se dejan por fuera de ella.
4. El tablero «al día» cuenta lo que las cuotas le abonaron a un mes.
5. Revisar todos los lectores de pagos y escribir qué hacen con `ARREGLO` y `CUOTA_ACUERDO`.
6. Asistente: qué cuota sigue, sin contar como mora lo que está en un acuerdo al día. Sin herramientas nuevas.
7. Un cierre aceptado con el código de main y leído con el de ahora; los cinco caminos por HTTP; `AGENTS.md`.

**Hecho**
- Pendientes: seis bloques nuevos en el inicio de quien vive ahí y tres en el Panel. `porResponder` es la misma lectura para los dos.
- Cierre del mes con descuentos, cobros, cuotas y entregas. La historia ya los traía desde cada fase.
- Dos errores encontrados y corregidos: los campos que G1 agregó a las facturas cambiaban la huella de cierres viejos, y «al día» no sumaba lo pagado con cuotas.
- Asistente: sabe qué cuota sigue y no cuenta como mora lo que está en un acuerdo al día. Sin herramientas nuevas.
- Pruebas nuevas: `cierre-etapa-4` (7) y 4 casos unitarios del asistente. Existentes modificadas: `pendientes-inicio` (las seis llaves nuevas, vacías) y `alertas-feed` (totales).
- Roturas: (1) contar los campos nuevos de la factura en la huella, la detecta 1 prueba; (2) meter en la huella las listas vacías, 1; (3) ver como pendiente lo que uno mismo propuso, 4; (4) «al día» sin las cuotas, 1.
- Sin migración. Sin rutas nuevas.

**Qué hace cada lector de pagos con lo nuevo**

| Lugar | Qué hace con `ARREGLO` | Qué hace con `CUOTA_ACUERDO` |
|---|---|---|
| Cuenta del contrato (`calcularCuenta`) | No paga ningún mes: solo baja lo pendiente de su cobro | Se reparte con `loQueCubrio` entre lo cubierto, de lo más viejo a lo más nuevo |
| `estado_pago` y mora (`estaEnMora`) | No cuenta: un cobro de arreglo nunca pone en mora | Un mes cubierto solo está en mora si hay una cuota vencida |
| Panel: ingresos del mes, tendencia, año, por inmueble y 12 meses | Suma una vez, el día en que se recibió | Igual |
| Panel: recaudo del mes | No suma: solo mira el arriendo | No suma |
| Panel: comprobantes por validar | Cuenta | Cuenta |
| Puntualidad, historia y «a tiempo» | No cuenta | Un mes pagado con cuotas no sale como «a tiempo» |
| Por decidir | No cuenta | El mes sale como `EN_ACUERDO` |
| Saldo de antes | No cuenta | Baja con lo que las cuotas le cubrieron |
| Tablero «al día» | No cuenta | Suma lo que cubrió de ese mes (corregido en G8) |
| Cierre del mes | Sale en `cobros` | Sale en `cuotas` y en lo pagado del mes que cubrió |
| Desacuerdos por mes | Solo el arriendo | Solo el arriendo |
| Asistente: último pago y mora | No sale como arriendo; se nombra su concepto | Igual; la mora sale de `estaEnMora` y dice qué cuota sigue |
| Recibos, avisos e historia | Dicen que es de un arreglo | Dicen de qué cuota es |
| ZIP del inmueble | Va si está aprobado, como `arreglo-…` | Va si está aprobado, como `cuota-de-acuerdo-…` |
| Precio sugerido | No lee pagos | No lee pagos |
| Paz y salvo de cánones y completo | No procede con un cobro aceptado pendiente | No procede con un acuerdo vigente |
| Expediente, mis datos y baja | Salen todos, con su concepto | Igual |

**Cierre del bloque C**
- `npx tsc --noEmit`, `npm run lint` y `npm run build`: sin errores.
- `npx jest --maxWorkers=2`: 129 suites, 1.599 pruebas, todas pasan.
- e2e, 97 archivos en 14 grupos: 80, 111, 88 (y 1 falla), 92, 78, 95, 59, 98, 107, 103, 102, 108, 74 (y 1 falla) y 62. Total: 1.257 pasan y 2 fallan. Una es la de noche de `avisos-celular`. La otra, de `solicitud-mantenimiento`, fue un 500 al crear el inmueble de prueba porque la base tardó más de 2 segundos en dar una conexión; repetida 3 veces sola y 2 con su grupo completo, pasa.
- OpenAPI: 248 rutas, 280 operaciones, 456 esquemas; las mismas 4 diferencias conocidas con main.
- Prueba manual por HTTP: los cinco caminos y el expediente, 90 pasos, todos con lo esperado. Un cierre aceptado por los dos con el código de main sigue aceptado, con la misma huella, leído con el código de esta rama.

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
- **G3.** `calcularCuenta` exige los descuentos en el tipo; `calcularEstadoCuenta` queda para quien no tiene contrato en la base (la vista previa del primer cobro) y para que las pruebas de siempre no cambien. Una prueba estructural impide usarla en otro lado.
- **G3.** Un pago de ARREGLO se guarda con el mes anterior al inicio de la cuenta, como un abono al saldo de antes: así la app publicada no lo toma por el arriendo de un mes.
- **G3.** El 30 % se redondea hacia abajo a pesos enteros, cuenta los otros descuentos del mes y no pasa de lo que falta por pagar de ese mes.
- **G3.** «Quitar un descuento» se pide para todo lo que falte del cobro, no mes por mes. Se queda lo de un mes pagado, vencido o con un pago por revisar. Si no se había descontado nada, el cobro queda RETIRADO.
- **G3.** Un descuento que tardaría más de 120 meses no se admite (`DESCUENTO_MUY_LARGO`): casi siempre es un valor mal escrito.
- **G3.** El descuento del mes de un pago va en `descuento_del_mes_centavos`, al lado de `periodo_cuenta` y no dentro: una prueba existente fija los campos de ese bloque.
- **G3.** El pago de un cobro de arreglo sí suma en Ingresos: es plata recibida, igual que un abono al saldo de antes. No entra en el recaudo del mes, que solo mira el arriendo.
- **G3 (duda).** Un cobro ya aceptado por el inquilino no se puede perdonar: el encargo no lo pide. Hoy habría que anotarlo como pagado.
- **G3 (duda).** Si alguien paga el canon completo en un mes con descuento, lo de más no se compensa: se ve en la cuenta.
- **G4.** Las fotos del PDF no se reducen en bytes: no hay librería de imágenes y no se pueden agregar dependencias. Se bajan y se escriben de a una, a tamaño de media página.
- **G4.** Un PNG dañado o con transparencia de más de 4 megapíxeles no se incluye en el PDF; en su lugar sale un aviso y las demás fotos siguen.
- **G4.** Una versión nueva parte de los datos de la anterior. Las fotos que agregó el inquilino no pasan a la versión siguiente: quedan con su acta y se ven al comparar.
- **G4.** El acta se puede enviar aunque el inquilino todavía no tenga cuenta. El recordatorio de los 3 días cuenta desde que la tiene.
- **G4.** La entrega se arma con el contrato PROGRAMADO o ACTIVO; la devolución, con el contrato ACTIVO, VENCIDO o terminado antes.
- **G4.** Topes: 40 fotos y 100 notas del inquilino por acta.
- G5: el saldo de antes o un arreglo cubiertos por un acuerdo con una cuota vencida no crean mora por sí solos; un mes cubierto sí la recupera.
- G5: proponer un acuerdo no recibe `Idempotency-Key`: solo cabe uno propuesto, así que repetirlo da 409 y no otro.
- G5: aprobar el pago de una cuota no exige el orden de las cuotas, porque la plata ya se entregó. Reportarlo sí.
- G5: un pago de un mes cubierto se rechaza con `MES_EN_ACUERDO`, también si se había rechazado antes: se anota como cuota.
- G5: con un acuerdo vigente, uno nuevo incluye todo lo que falta del vigente y lo reemplaza al aceptarse.
- G5: mientras el saldo de antes esté cubierto no se corrige (`ACUERDO_VIGENTE`). Los descuentos se saltan los meses cubiertos.
- G5: anular el pago de una cuota devuelve un acuerdo cumplido a vigente, o a terminado si ya hay otro vigente.
- G5: si la primera cuota ya pasó al aceptar, responde `PRIMERA_CUOTA_VENCIDA`.
- G5: el total del acuerdo no se guarda: es la suma de sus cuotas.
- G5: la baja emite los documentos de acuerdo que falten antes de anonimizar.
- G6: abrir un mensaje de cobro queda solo como hecho, sin tabla. Repetir el mismo medio en 60 segundos no agrega otro. Hay además un `GET` que el encargo no pedía, para que la app muestre el último.
- G6: el archivo de un soporte retirado solo lo abre quien lo subió, y solo va en su propio ZIP. El tope de soportes cuenta los no retirados.
- G6: el expediente nunca dice quién arregló, tampoco en el de quien arrienda: es una tercera persona.
- G6: el inquilino ve el costo de un arreglo solo si se le propuso pagar una parte.
- G6: el tope de 5 por hora suma PDF y ZIP de todos los arriendos de la persona. La vista previa no gasta cupo.
- G6: `INDICE.csv` va con punto y coma y marca de UTF-8, para que Excel lo abra bien, y protegido contra fórmulas.
- G7: en la página del enlace cada casilla tiene su propio nombre, y va escondido qué pagos se mostraron. Así un pago anotado después de abrirla no queda como «sin marcar».
- G7: tomar una invitación ensaya la creación completa y la deshace. Si algo no se puede crear, lo sabe quien arrienda en ese momento y no quien vive ahí al aceptar.
- G7: la foto y la nota de un pago nunca se comparten, ni con `con_fotos`. Esa opción es para las fotos del lugar.
- G7: la respuesta de tomar no trae el tope legal: se consulta con `GET /unidades/:id/tope-canon`, que ya existe. Pasarse del tope pide la misma confirmación de siempre.
- G7: anular una invitación ya tomada no le avisa a quien la tomó; deja de poder aceptarse.
- G7: una invitación tomada que espera respuesta se ve en `GET /inquilino/mi-arriendo` (`invitacion.estado` = `TOMADA`) y no en `GET /inquilino/contratos`: todavía no hay contrato.
- G7: la baja de quien vive ahí borra estas notas con sus archivos, porque no son de nadie más. El contrato que haya nacido de ellas se conserva.
- `avisos-celular`, de noche: la falla puede salir en «una consulta o una petición que falla no despachan» o en la anterior. Es la misma promesa rechazada sin dueño.
- G8: la anulación de un paz y salvo solo la pide quien arrienda, así que solo espera a quien vive ahí.
- G8: un arreglo resuelto antes de BK2 no pide respuesta: no tiene `contrato_id`.
- G8: los pendientes no llevan nombres ni textos escritos por personas. `que` dice qué se espera: `PROPUESTA`, `QUITAR_DESCUENTO` o `TERMINAR`.
- G8: una invitación tomada espera en `GET /inquilino/mi-arriendo`, porque todavía no hay contrato donde mostrarla.
- G8: en el cierre, un cobro va en el mes en que se aceptó y una entrega en el mes en que se envió. De un acuerdo que ya no vale solo salen las cuotas con algo pagado.
- G8: el Panel hace una consulta más solo cuando hay algo por responder; el número no crece con los contratos.
