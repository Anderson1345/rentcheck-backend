# BK4 — Encargo del servidor: pendientes de BK3 y etapa 6

> Lo escribe el chat guía (1/1/2027). Es de solo lectura para la IA de programación.
> Repositorio: `rentcheck-backend`. Base: `claude/bk3-etapa-5` (9f64395), todavía sin fusionar. Rama de entrega: `claude/bk4-etapa-6`.
> Dos agentes a la vez. Una fase = una entrega: sus pruebas y su commit `feat(...): ... (BK4 J<N>)`.
> Si algo de aquí contradice `docs/RentCheck_Contexto_App_Movil.md` o rompe una regla de `AGENTS.md`, para esa parte, dilo en el reporte y sigue con lo demás. Excepción: hacer push está permitido, solo a ramas `claude/bk4-*`.

## 0. Cómo se trabaja

**Siguen valiendo** la sección 0 de `docs/encargos/bk3/BK3-ENCARGO.md` completa (máquina, carriles `p`, `a` y `b`, worktrees, archivos compartidos, reglas y pasos por fase) y sus reglas R15 a R20. Solo cambian los nombres: `claude/bk4-a`, `claude/bk4-b` y `docs/reportes/BK4-progreso.md`.

| Ola | Principal | Agente A | Agente B |
|---|---|---|---|
| 0 | **J0** Cimientos | — | — |
| 1 | revisa y une | **J1** Pendientes de BK3 | **J2** Gastos y resumen del año |
| 2 | revisa y une | **J3** Alguien que te ayude | **J4** Opiniones e historial que se comparte |
| 3 | revisa y une | **J5** Tipo de documento | **J6** Pago en línea de prueba |
| 4 | **J7** Cierre | — | — |

### Reglas nuevas
- **R21. Las cuentas no cambian solas.** Un gasto, una opinión o un permiso nunca cambia lo que alguien debe. Las pruebas de cuenta, deuda, Panel e Ingresos de hoy pasan sin cambios.
- **R22. Cerrado por defecto.** Quien ayuda solo entra a las rutas marcadas a propósito. Una ruta nueva sin marcar le responde 403.
- **R23. Nadie califica con números.** Las opiniones son respuestas cerradas. No hay estrellas, promedios ni puntaje, y no se puede buscar a una persona por su historial.
- **R24. La historia de quien arrienda un lugar es suya.** Solo la ve quien esa persona escoja, por un tiempo, y la puede quitar.
- **R25. Aquí no se mueve plata.** El pago en línea es de prueba y lo dice en todas partes. El servidor se niega a arrancar con una llave de producción de la pasarela.

---

## J0 · Cimientos (principal)
Una sola migración con todo el esquema de la etapa, aditiva. Revísala dos veces.

**Agregados a lo que existe**
- `FacturaServicio.numero_factura_escrito?`. `Conversacion.personas` y `mascota` pasan a admitir `null`.
- `TipoDocumentoIdentidad` (`CC`, `CE`, `PPT`, `PASAPORTE`, `NIT`), opcional en arrendador, inquilino y la copia del contrato. `null` se lee como `CC`.
- `Hecho.ayudante_id?`: quién lo hizo en nombre de quien arrienda.
- `Arrendador.acepta_pago_en_linea` (por defecto `false`). `MedioPago.EN_LINEA`. `Pago.es_de_prueba` (por defecto `false`).

**Tablas nuevas**
| Modelo | Qué guarda |
|---|---|
| `Gasto` | arrendador, inmueble, unidad?, categoría (`PREDIAL`, `ADMINISTRACION`, `SEGURO`, `MEJORA`, `ARREGLO`, `SERVICIOS`, `OTRO`), en qué (80), valor, día, archivo? con su huella, anulado_en?, motivo? |
| `AccesoAyudante` | dueño, cuenta de quien ayuda?, cómo le dice (40), permisos (`PAGOS`, `ARREGLOS`, `CONTRATOS`), huella del código, vence_en, aceptado_en?, quitado_en?, quién lo quitó |
| `Opinion` | contrato, de quién (rol), cinco respuestas (`BIEN`, `REGULAR`, `MAL` o sin responder), enviada_en, publicada_en?, retirada_en?, respuesta? (300) y su fecha. Una por contrato y rol |
| `HistorialCompartido` | inquilino, conversación, desde, hasta, qué incluye, versión del texto que aceptó, quitado_en? |
| `IntentoPagoEnLinea` | contrato, inquilino, qué paga (concepto y sus ids), valor, referencia única, proveedor (`DE_MENTIRA`, `WOMPI_PRUEBAS`), estado (`CREADO`, `EN_PROCESO`, `APROBADO`, `RECHAZADO`, `VENCIDO`), id de la transacción?, vence_en, `pago_id?` |
| `EventoPagoEnLinea` | id del evento (único), huella de lo recibido, resultado, fecha. Sin el cuerpo completo |

También en J0: `TipoHecho` y `TipoAlerta` de todas las fases con sus cuatro mapas, módulos vacíos, tipos que comparten los agentes, `limpiar-bd` y `sembrar` al día.

---

## J1 · Pendientes de BK3 (agente A)
Zona: `src/idempotencia`, `src/inmueble`, `src/foto-inventario`, `src/acuerdo`, `src/servicio`, `src/conversacion`, `src/inquilino-panel`, `src/anuncio`, `src/portal`, `test/idempotencia*`.

1. **Que nada quede dos veces con mala señal.** `Idempotency-Key` opcional en `POST /inmuebles`, `POST /inmuebles/:id/unidades`, `POST /contratos/:id/fotos-inventario` y proponer un acuerdo, desde los dos roles. Misma clave y mismo cuerpo: el mismo registro, sin otro aviso ni otro hecho. Con otro cuerpo, el error de siempre. Sin clave, igual que hoy. En las fotos no queda un archivo huérfano.
2. **Entregas por responder:** solo cuenta la última versión de cada momento. Revisa también los pendientes de quien arrienda.
3. **Número de factura de servicio:** se muestra como se escribió («G-1») y se sigue comparando sin guiones («G1»).
4. **Preguntar por algo que no es vivienda:** «personas» y «mascota» son opcionales, no se guardan y salen en `null`. En vivienda siguen siendo obligatorias.
5. **Abrir la app con menos peticiones.** `GET /inquilino/contratos/:id/inicio` trae en una respuesta lo que hoy dan el detalle, el panel, el estado de cuenta, los pagos y los servicios; cada parte es idéntica a la de su ruta. `GET /inmuebles/:inmuebleId/servicios`, los de todas sus unidades sin una consulta por unidad. Las rutas de hoy se quedan.
6. **Lo que pide el diseño del portal:** el cuerpo público agrega `con_historia` (booleano) y `publicado_en`; cada foto, `espacio` solo si es uno de la lista fija (`SALA`, `COMEDOR`, `COCINA`, `HABITACION`, `BANO`, `TERRAZA`, `FACHADA`, `OTRO`). Un espacio escrito a mano que no se reconoce sale `null`, nunca el texto.
7. `test/idempotencia` falla entre las 7 p. m. y la medianoche de Bogotá con la máquina en UTC. «Ayer» sale de la fecha de Bogotá. Córrela a las 3, 12, 20 y 23.

**Se acepta cuando**
- [ ] En cada ruta del punto 1, dos envíos iguales a la vez y dos seguidos dejan un registro, un aviso y un hecho. La clave de una persona no sirve para lo de otra.
- [ ] La respuesta de «inicio» es igual, parte por parte, a las cinco rutas.

## J2 · Gastos y resumen del año (agente B)
Zona: `src/gasto/**`, `test/gasto*`. Solo lee de Ingresos y arreglos.

- Anotar (con `Idempotency-Key` y foto o PDF de la factura), ver, listar por año con cursor, corregir y anular con motivo. Anulado no suma y sigue visible. De todo un inmueble o de una sola unidad.
- **Los arreglos que paga quien arrienda se suman solos**, sin crear filas: lo que costó, **menos** lo que pagó el inquilino por un cobro aceptado, **menos** lo que se le descontó del arriendo porque él lo pagó (ese valor ya bajó lo recibido). La fecha es cuando quedó resuelto. Un arreglo sin costo no suma y se cuenta aparte: «3 arreglos sin costo anotado».
- Si alguien anota a mano un gasto `ARREGLO` del mismo inmueble, valor y mes que uno que ya se suma solo: 409 `POSIBLE_GASTO_REPETIDO`, salvo `confirmar_repetido`.
- `GET /gastos/resumen?anio=`: recibido (la misma cifra de Ingresos, de la misma función), gastado, lo que quedó, por categoría, por inmueble y por mes.
- **Descargar el año:** PDF y CSV. El PDF dice que es un resumen de lo anotado en RentCheck y que no es una declaración de impuestos. El CSV protege las celdas que empiezan por `=`, `+`, `-` o `@`.

**Se acepta cuando**
- [ ] Recibido − gastado = lo que quedó, en casos generados con cobros, descuentos, perdones y anulaciones. Ningún peso se cuenta dos veces.
- [ ] El total recibido es idéntico al de Ingresos.

## J3 · Alguien que te ayude (agente A)
Zona: `src/ayudante/**`, `src/auth` (lo necesario), y la marca en los controladores de pagos, arreglos y contratos.

**Cómo entra.** Con **su propia cuenta** de arrendador, nunca con la de quien arrienda. El dueño crea la invitación con permisos y cómo le dice a esa persona; el código se muestra una vez, vale 7 días y se guarda su huella. Quien ayuda la abre desde su cuenta, ve de quién es y qué podrá hacer, y acepta. Hasta 5 personas por dueño. Nadie se invita a sí mismo.

**Cómo trabaja.** La app manda el encabezado `X-Ayudo-A: <id del acceso>`. Un solo guardia global comprueba en cada petición que el acceso sea de esa cuenta, esté aceptado y vigente, y que la ruta esté marcada con `@PermiteAyudante(permiso)`. Solo entonces la petición actúa por el dueño. Sin marca: 403 `NO_LO_PUEDES_HACER`. Acceso ajeno, quitado o inventado: el mismo 404.

| Permiso | Puede | No puede |
|---|---|---|
| Siempre | Ver inmuebles, unidades, contratos y pendientes, **sin cédulas, documentos ni avalúo** | |
| `PAGOS` | Ver, anotar, aprobar y no aprobar pagos; recibos y mensajes de cobro | Anular, perdonar, acuerdos, paz y salvo |
| `ARREGLOS` | Ver, anotar, responder, costo y visita | Cobrarle al inquilino o aceptar un descuento |
| `CONTRATOS` | Hacer, corregir, prorrogar, subir el arriendo y avisar | |
| Nunca | | Cuenta, perfil, llave para recibir pagos, baja, mis datos, otros ayudantes, publicar y conversaciones |

- **Queda escrito quién hizo qué:** el hecho lleva `ayudante_id`; la historia y el pago dicen «Lo anotó Paola». El inquilino ve ese nombre, nunca el correo ni el celular. El recibo sale a nombre del dueño y dice quién lo anotó.
- Al quitar un acceso deja de servir en la petición siguiente. Quien ayuda también puede salirse. La baja de cualquiera de los dos lo cierra.
- Las alertas de los permisos que tiene le llegan también a quien ayuda.

**Se acepta cuando**
- [ ] Una prueba recorre **todas** las rutas de arrendador registradas en la aplicación y comprueba una por una si aceptan ayudante; una ruta nueva sin decidir hace fallar la prueba.
- [ ] Con cada permiso, nada de lo que no puede ver sale en ninguna respuesta (recorre llaves y valores).
- [ ] Quitar el acceso a mitad de una operación no deja nada a medias.
- [ ] Sin el encabezado, todo se comporta igual que hoy.

## J4 · Opiniones e historial que se comparte (agente B)
Zona: `src/opinion/**`, `src/historial-compartido/**`, lo mínimo en `src/portal/historia`.

**Opiniones.** Solo con contrato terminado, vivido al menos 3 meses y con el inquilino vinculado. Hasta 60 días después de terminar. Una por persona y contrato.
- Quien vivió ahí responde sobre **el lugar**: agua, humedad, ruido, seguridad y cómo atendieron los arreglos.
- Quien arrienda responde sobre **el arriendo**: cuidó el lugar, avisó los daños, convivencia, entregó como lo recibió y comunicación. **Los pagos no se preguntan:** ya están en los registros.
- Salen juntas: cuando están las dos o a los 14 días de la primera. Antes, cada quien puede cambiar la suya y nadie sabe si el otro ya opinó. Después no se cambia, pero se puede retirar.
- La del lugar es pública en su anuncio (`GET /portal/anuncios/:codigo/opiniones`), sin nombres, fechas ni orden reconocible. Quien arrienda puede responder una vez (300 caracteres, con la misma regla de `TEXTO_CON_DATOS`).
- Antes de enviar, `GET` dice `te_pueden_reconocer: true` si es la única persona que ha vivido ahí.
- La del arriendo **solo la ve esa persona**, y la puede incluir o no al compartir su historial.
- Un desacuerdo abierto no impide opinar. Opinar no cambia ninguna cuenta.

**Historial que se comparte.** `GET /inquilino/historial`: por cada arriendo, tipo de lugar y zona, meses, cuántos pagó a tiempo, tarde y cuántos debe, con la misma función de puntualidad de siempre. Un mes dentro de un acuerdo al día no cuenta como tarde otra vez. Con menos de 3 meses: «Todavía no hay datos».
- Lo comparte dentro de **una conversación del portal**, con 7, 15 o 30 días, escogiendo qué arriendos van, después de leer el texto de autorización y con `{ entiendo: true }`. Lo ve esa persona y nadie más; lo puede quitar cuando quiera; se vence solo y se cierra con la conversación.
- Quien lo recibe ve lo mismo que muestra la vista previa. Sin direcciones, nombres de otros arrendadores, valores ni desacuerdos. No se puede descargar ni pedir desde la app.
- Cada vez que se comparte o se quita queda un hecho, visible solo para quien lo compartió.

**Se acepta cuando**
- [ ] No existe ninguna ruta con la que un arrendador consulte el historial de alguien que no se lo compartió.
- [ ] Por ninguna respuesta se sabe si la otra parte ya opinó antes de que salgan.
- [ ] Vencido, quitado y nunca compartido responden igual.

## J5 · Tipo de documento (G-1) (agente A)
Zona: `src/inquilino`, `src/arrendador`, plantillas y PDF de `src/contrato`, `src/recibo`, `src/expediente`.

- Los cuerpos que hoy reciben cédula aceptan `tipo_documento` opcional; sin él, `CC`. Validación por tipo, en una función pura: números para `CC`, `CE`, `PPT` y `NIT` (con dígito de verificación calculado y comprobado); letras y números para `PASAPORTE`.
- La identidad es **tipo y número**. Un mismo número con otro tipo no es la misma persona. Los registros de hoy, sin tipo, son `CC`. Busca todos los lugares que comparan cédulas (crear, vincular, aceptar desde la conversación, códigos, duplicados) y pega la lista en el reporte.
- Contratos, otrosíes, recibos, paz y salvo, expediente y hoja para la empresa escriben el documento completo: «cédula de extranjería n.º…». Los que ya se emitieron no cambian ni su huella.
- El arrendador puede ser una empresa con `NIT`: la plantilla no dice «mayor de edad» ni supone una persona.
- El tipo no se usa para filtrar, ordenar ni decidir nada, y no sale en el portal ni en las conversaciones.

**Se acepta cuando**
- [ ] Un contrato con cédula de ciudadanía genera **el mismo texto** de hoy, byte por byte en la plantilla.
- [ ] Nadie puede vincularse con el mismo número y otro tipo.

## J6 · Pago en línea de prueba (agente B)
Zona: `src/pagos-en-linea/**` (ya tiene las funciones puras de firma, evento, estado y referencia: úsalas), lo mínimo en `src/pago`.

- `PAGOS_EN_LINEA`: `desactivado` (por defecto), `de_mentira` o `wompi_pruebas`. `GET /auth/capacidades` agrega `pagos_en_linea: { activo, de_prueba: true }`. Con `wompi_pruebas`, las llaves deben empezar por `pub_test_`, `prv_test_`, `test_events_` y `test_integrity_`; con cualquier otra **el servidor no arranca**, sin mostrar la llave.
- Además, cada arrendador lo enciende en su perfil (`acepta_pago_en_linea`, apagado al principio), y la respuesta le explica que es una demostración y que no entra plata de verdad.
- `POST /inquilino/contratos/:id/pago-en-linea` con `Idempotency-Key` y qué paga: un mes, una cuota, un cobro de arreglo o el saldo de antes. **El valor lo pone el servidor** y es exactamente lo que falta; no hay pagos parciales. Devuelve la dirección para pagar. Mismos errores que `POST /pagos` si ese pago no procede. Vence a los 30 minutos.
- **Mientras hay uno en curso**, otro intento o un comprobante para lo mismo: 409 `PAGO_EN_LINEA_EN_CURSO`, con opción de cancelar el intento si no ha empezado.
- **`de_mentira`:** una página propia, `/pago-de-prueba/:referencia`, sin JavaScript, que dice en grande «Pago de prueba. No mueve plata» y deja escoger aprobado o rechazado. La dirección lleva un código al azar de un solo uso.
- **`wompi_pruebas`:** arma la dirección del Web Checkout firmada y recibe `POST /pagos-en-linea/evento` con la firma comprobada, sin importar el orden ni las repeticiones. La verdad es la consulta de la transacción al proveedor, nunca lo que diga la app ni la dirección de regreso. Solo `fetch`, con tiempo límite, y nunca dentro de una transacción.
- **Al aprobarse**, en una transacción: pago `APROBADO` con `medio: EN_LINEA` y `es_de_prueba: true`, sin que nadie lo revise (D-30), con su hecho y su aviso. El recibo sale después y dice **«PAGO DE PRUEBA»** de lado a lado, también en la página de verificación. Lo de prueba cuenta en la cuenta del contrato, pero Ingresos y el resumen de gastos dicen cuánto de lo recibido es de prueba.
- Si al llegar la aprobación ya no se puede aplicar (el mes se pagó por otro lado, el contrato se canceló), no se fuerza: queda `APROBADO` sin pago, los dos lo ven como «por aclarar» y nadie pierde el registro.
- Un reverso del proveedor anula el pago con las reglas de F2. Si lo cubre un paz y salvo, no se anula: queda por aclarar.
- Los intentos vencidos y los que quedaron en proceso se revisan en las tareas diarias y cuando la app consulta `GET /inquilino/pagos-en-linea/:id`.

**Se acepta cuando**
- [ ] El mismo evento diez veces a la vez, mezclado con la consulta de la app, deja un solo pago y un solo recibo.
- [ ] Un evento con firma mala, otro valor, otra moneda u otra referencia no cambia nada y no dice por qué.
- [ ] No hay forma de que alguien apruebe un pago con `PAGOS_EN_LINEA` apagado, o de un arrendador que no lo encendió.
- [ ] Ningún documento de un pago de prueba puede confundirse con uno real.

## J7 · Cierre (principal)
1. **Mis datos, baja, política y limpieza** para todas las tablas nuevas. La baja de quien opinó deja la opinión pública sin dueño; la de quien arrienda quita sus respuestas. Sube la versión de la política y sigue marcada como borrador. Gastos e historial no los ve nadie más.
2. **Asistente:** sin herramientas nuevas. Comprueba que no cuente lo de prueba como plata real ni hable de opiniones o historial de nadie.
3. **Recorridos por HTTP** con el servidor compilado: un año con gastos y arreglos; una persona que ayuda, anota un pago y pierde el acceso; dos opiniones que salen juntas; un historial compartido que se quita; contrato con cédula de extranjería; pago en línea de mentira aprobado, rechazado, vencido y repetido.
4. **Revisión cruzada** entre agentes: datos que se escapan, permisos que faltan, dos peticiones a la vez y plata contada dos veces.
5. **Todas** las pruebas: unitarias, `npm run build`, `npm run lint` y las e2e completas, dos veces.
6. **OpenAPI contra `claude/bk3-etapa-5`:** nada perdido y nada nuevo obligatorio. Guárdalo en `docs/reportes/openapi-bk4.json`.
7. **Memoria y conexiones** como en BK3 H9. Límite, 420 MB. BK3 llegó a 384 en la peor medición: si se pasa, busca la causa antes de terminar.
8. `AGENTS.md`, una viñeta corta por fase. `docs/reportes/BK4-para-la-app.md` con el formato de `BK3-para-la-app.md`. `docs/reportes/BK4.md`.

## Fuera de este encargo
| Qué | Dónde se retoma |
|---|---|
| Las pantallas de la etapa 6 | EA4, en la app |
| Pago en línea con plata real y llaves de cada arrendador | Exige empresa, contrato con la pasarela y revisión legal |
| Leer facturas con IA, subir el tope de $21.474.836 | Sin fecha; se decide aparte |
| Página web y nombre definitivo | Otro repositorio |
