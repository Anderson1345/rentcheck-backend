# BK3 — Encargo del servidor: cabos sueltos y etapa 5 (portal)

> Lo escribe el chat guía (26/12/2026). Es de solo lectura para la IA de programación.
> Repositorio: `rentcheck-backend`. Base: `main` = d981da7. Rama de entrega: `claude/bk3-etapa-5`.
> Se trabaja en la nube, con **dos agentes a la vez**. Una fase = una entrega: sus pruebas y su commit `feat(...): ... (BK3 H<N>)`.
> Si algo de aquí contradice `docs/RentCheck_Contexto_App_Movil.md` o rompe una regla de `AGENTS.md`, para esa parte, dilo en el reporte y sigue con lo demás. Una excepción: `AGENTS.md` prohíbe hacer push; en este encargo está permitido, solo a ramas `claude/bk3-*`.

## 0. Cómo se trabaja

### Preparar la máquina
`bash docs/encargos/bk3/nube/preparar.sh p` deja PostgreSQL, un almacén de archivos de mentira y un `.env.test` con valores inventados. Las pruebas e2e se corren así:

```
bash docs/encargos/bk3/nube/con-nube.sh npm run test:e2e -- --silent <partes del nombre>
```

En esta máquina las 97 e2e pasan en unos 8 minutos con un solo proceso, menos una de `avisos-celular`, que depende de la hora (se arregla en H1). Aquí no hace falta partirlas en grupos de 7. No hay claves reales ni las necesitas: no pidas ninguna.

### Dos agentes
Tú eres el **principal**. Lanza dos agentes, **A** y **B**, en el mismo mensaje y en segundo plano, cada uno en su carpeta:

```
git worktree add ../bk3-a -b claude/bk3-a      # y lo mismo con b
cd ../bk3-a && npm ci && bash docs/encargos/bk3/nube/preparar.sh a
```

Cada carril (`p`, `a`, `b`) tiene su base, su almacén y su puerto: se pueden correr pruebas a la vez. Después de una migración nueva se corre otra vez `preparar.sh`.

- Cada carpeta lleva su propio `npm ci`: no compartas `node_modules`, porque el cliente de Prisma se escribe ahí.
- **Compartidos** (solo los toca el principal): los de la lista de `AGENTS.md` más `src/hecho/**`, `src/push/reglas-aviso.ts`, `src/alerta/textos-alerta.ts` y `src/alerta/alerta-recurso.util.ts`. Un agente que necesite un cambio ahí se lo pide con el texto exacto; no lo hace.
- Un agente no toca la zona del otro. Si las dos partes se necesitan, se acuerda el tipo de TypeScript en H0 y cada una programa contra él.
- Al terminar cada ola: el principal revisa los dos trabajos, los une en `claude/bk3-etapa-5`, corre `npx tsc --noEmit`, `npm run lint`, todas las unitarias y las e2e de las dos zonas, y hace push. Antes de lanzar la ola siguiente, las dos ramas se ponen al día con `git merge --ff-only claude/bk3-etapa-5`.
- Si un agente falla o se queda sin uso, el principal sigue su parte. Dos es el máximo: no lances más.
- Commits pequeños y push cada 20 minutos, para no perder nada si la máquina se apaga.

| Ola | Principal | Agente A | Agente B |
|---|---|---|---|
| 0 | **H0** Cimientos | — | — |
| 1 | revisa y une | **H1** Cabos sueltos | **H2** Publicar |
| 2 | revisa y une | **H3** Página pública, letrero y reportes | **H4** Buscar, comparar y guardar |
| 3 | revisa y une | **H5** Conversaciones y visitas | **H6** Avísame, «dilo con tus palabras» e historia del lugar |
| 4 | revisa y une | **H7** Del anuncio al contrato | **H8** Datos personales, política y limpieza |
| 5 | **H9** Cierre | — | — |

### Reglas que siguen valiendo
- **No romper la app publicada:** los campos nuevos se agregan; nada que exista cambia de nombre, tipo ni significado. Un cuerpo que hoy funciona sigue igual.
- **Migraciones aditivas**, sin mover ni borrar filas. Máximo una por fase. Un valor nuevo de enum no se usa en la misma migración que lo crea. Claves foráneas hacia algo con valor legal: `onDelete: Restrict`.
- **Quién es quién:** el id sale del token. Lo ajeno y lo inexistente dan el mismo 404.
- **Transiciones** con `updateMany` condicionado al estado, dentro de una transacción. Archivos y envíos, fuera.
- **Hechos** nuevos completos: `DatosDeHecho`, `VISIBLE_PARA_INQUILINO`, `GRUPO_DE_HECHO` y `TEXTO_DE_HECHO`. Alertas nuevas: grupo de aviso y texto sin nombres, valores ni direcciones.
- **Textos** en español de Colombia, simples, sin suponer el género de nadie. **Dinero** en centavos. **Swagger** tipado en toda ruta que use la app.
- **Lo que ya cuadra no se mueve:** las pruebas de cuenta, deuda, Panel e Ingresos pasan sin cambios.

### Reglas nuevas
- **R15. El anuncio no guarda copia.** Precio, fotos y datos salen de la ficha de la unidad cada vez que se lee.
- **R16. Lo que nunca es público:** dirección, matrícula inmobiliaria, avalúo, cédula, correo, celular, nombre del inmueble, nombre de la unidad tal como la llama su dueño, y cualquier texto que haya escrito un inquilino. De quien arrienda, solo el primer nombre.
- **R17. Cada dato dice de dónde sale:** `DECLARADO` (lo dijo quien arrienda), `ESTIMADO` o `REGISTRO` (sale de RentCheck).
- **R18. Sin puntajes ni filtros sobre personas.** Los interesados van por orden de llegada. No se pregunta ni se guarda nacionalidad, religión, hijos, embarazo ni estado civil.
- **R19. Buscar no pide cuenta.** Guardar, «Avísame», preguntar y reportar, sí.
- **R20. RentCheck no recibe plata del portal** ni la pide. No hay ningún campo para anticipo o separación.

### Por cada fase
1. Escribe primero las pruebas de la regla central y míralas fallar.
2. Implementa.
3. `npx tsc --noEmit`, eslint de lo cambiado, unitarias y e2e de lo tocado.
4. Una rotura a propósito de la regla central, para ver que una prueba la detecta. Reviértela.
5. Commit y una línea en `docs/reportes/BK3-progreso.md` (ese archivo lo escribe solo el principal, con lo que le reporten).

---

## H0 · Cimientos (principal)

Una migración con todo el esquema de la etapa. Revísala dos veces: los dos agentes dependen de ella.

**Agregados a lo que existe**
- `EstadoCobroArreglo.PERDONADO`; `CobroArreglo.perdonado_en?`, `perdonado_centavos?`.
- `FotoUnidad.miniatura_ruta?`, `sin_ubicacion_en?` (cuándo se le quitaron los datos de ubicación) y `mostrar_habitada_en?`.
- `Unidad.ascensor?` (booleano; **no** entra en `faltan`), `Inmueble.localidad?`, `Arrendador.matricula_arrendador?`.
- `Alerta.anuncio_id?` y `conversacion_id?`.
- `GrupoAviso.MENSAJES`, para los dos roles.

**Tablas nuevas**
| Modelo | Qué guarda |
|---|---|
| `Anuncio` | unidad, arrendador, `codigo` público corto y al azar (único), `titulo?` (60), `descripcion?` (600), estado (`PUBLICADO`, `PAUSADO`, `CERRADO`), `confirmado_en`, `oculto_en?` (por reportes), `cerrado_en?`, `motivo_cierre?` (`SE_ARRENDO`, `LO_QUITO`, `REPORTES`), `contrato_id?`, fechas. Uno sin cerrar por unidad (índice único parcial sobre `cerrado_en IS NULL`) |
| `AnuncioGuardado` | inquilino y anuncio, únicos en pareja |
| `BusquedaGuardada` | inquilino, filtros en columnas, frecuencia (`APENAS_SALGA`, `UNA_VEZ_AL_DIA`), activa |
| `CoincidenciaBusqueda` | búsqueda y anuncio, únicos en pareja: impide avisar dos veces |
| `Conversacion` | anuncio, inquilino (únicos en pareja), presentación (`personas`, `mascota`, `codeudor`, `mudanza_desde`), estado (`ABIERTA`, `CERRADA`), motivo de cierre, `whatsapp_arrendador_en?`, `whatsapp_inquilino_en?`, `leida_arrendador_en?`, `leida_inquilino_en?`, `contrato_id?` |
| `MensajeConversacion` | conversación, autor (rol), texto (1.000), fecha. Solo se agrega |
| `Visita` | conversación, estado (`PROPUESTA`, `CONFIRMADA`, `NINGUNO_SIRVE`, `CANCELADA`, `REEMPLAZADA`, `NO_VINO`), hasta 3 horarios, el escogido, quién recibe, quién canceló, fechas. Una abierta por conversación |
| `ReporteAnuncio` | anuncio, quién reporta, conversación?, motivo, texto?, estado (`POR_REVISAR`, `CONFIRMADO`, `DESCARTADO`), nota de quien revisa. Uno por persona y anuncio |
| `Bloqueo` | arrendador, inquilino, quién bloqueó, fecha |

**También en H0:** los `TipoHecho` y `TipoAlerta` de todas las fases con sus cuatro mapas, los módulos vacíos (`src/anuncio`, `src/portal`, `src/conversacion`) registrados en `app.module.ts`, los tipos que comparten los dos agentes, `limpiar-bd` y `sembrar` al día, y ayudas de prueba para crear una unidad con la ficha completa y un anuncio publicado.

`GET /auth/capacidades` agrega `portal: { activo }`, que sale de `PORTAL_ACTIVO` (activo si falta; `no` lo apaga: las rutas públicas y las del portal responden 404 y no se crea nada).

---

## H1 · Cabos sueltos (agente A)
Zona: `src/pago`, `src/solicitud-mantenimiento` y donde vivan los cobros de arreglo, `src/mi-arriendo`, `src/contrato/arriendo-existente*`, `src/inmueble/inmueble.service.ts`, `test/avisos-celular*` y las e2e nuevas de esto.

1. **Perdonar un cobro de arreglo aceptado.** `POST` del arrendador, con `{ entiendo: true }`. Perdona lo que falte: queda `PERDONADO`, con cuánto. Lo ya pagado se queda pagado, con su recibo. No suma en Ingresos, deja de bloquear el paz y salvo y avisa al inquilino. Con un pago por revisar de ese cobro: 409 `PAGO_POR_REVISAR`. Si está dentro de un acuerdo vigente: 409 `COBRO_EN_ACUERDO`.
2. **`POST /pagos` en Swagger.** El servidor ya acepta `concepto`, `cobro_arreglo_id` y `cuota_id`, pero el esquema escrito a mano no los trae. Documéntalos, con los errores que pueden dar y qué trae `detalles` (`cuota_id` en `MES_EN_ACUERDO` y `CUOTA_ANTERIOR_PENDIENTE`). Agrega una prueba que compare las propiedades del esquema con las de `CrearPagoDto`, para que no se vuelvan a separar.
3. **Anular una invitación ya tomada** le avisa a quien la tomó. Sin nombres.
4. **«Mi arriendo» y arreglos: quitar una fecha.** En los `PATCH` donde hoy no se puede borrar una fecha opcional ya guardada (por ejemplo, cuándo se avisó un daño o cuándo es la visita), `null` la quita. Que no llegue el campo sigue significando «no cambia». Lista en el reporte cuáles cambiaron.
5. **Transacciones con archivos o esperas adentro.** Revisa `inmueble.service.ts` (crear) y `arriendo-existente.service.ts` (`crearEn` y `crearVinculado`): firmar direcciones de archivos y consultar con el cliente de afuera no va dentro de la transacción. Con el grupo de conexiones en 1 no se puede bloquear (hay un ejemplo en el arreglo SV2, commit 4202e10).
6. **`avisos-celular`** debe pasar a cualquier hora. Córrela con el reloj puesto a las 3, 8, 12, 16 y 22 de Bogotá.
7. **Valor máximo.** Un arriendo no puede pasar de $21.474.836 porque se guarda en 32 bits. **No lo cambies.** Mide qué habría que tocar para subirlo (columnas, sumas, tipos) y déjalo escrito, con tu recomendación. Hoy, un valor mayor debe dar un 400 claro y nunca un 500: compruébalo en todos los campos de dinero.

**Se acepta cuando**
- [ ] Perdonar y pagar a la vez: gana uno, y pagado + perdonado = total.
- [ ] La suma de Ingresos es la misma antes y después de perdonar.
- [ ] `avisos-celular` pasa en las cinco horas.

## H2 · Publicar (agente B)
Zona: `src/anuncio/**` (menos `publico/`), `src/inmueble/ficha/**`, `test/anuncio*`.

**Qué hace falta para publicar.** `GET /inmuebles/:inmuebleId/unidades/:unidadId/anuncio` devuelve el anuncio si lo hay y, siempre, `faltan`:
- lo que ya dice `faltanDeFicha`, y el arriendo mayor que cero;
- al menos una foto que se pueda mostrar;
- `matricula_arrendador`, si es vivienda y esta unidad completaría **más de cinco** contratos de vivienda vigentes (Ley 820, art. 28). Se guarda en el perfil del arrendador. El texto dice que la ley la pide desde ahí y que conviene consultarlo en la alcaldía; no que RentCheck la comprobó.

**Cuándo se puede.** La unidad está libre, o su contrato ya tiene fecha de salida segura (terminación confirmada, o aviso de no renovación vigente): entonces el anuncio dice «Libre desde» el día siguiente. Con un contrato activo sin salida, o uno programado: 409 `UNIDAD_OCUPADA`.

**Rutas del arrendador**
- `POST .../anuncio` publica (`titulo?`, `descripcion?`). Con algo pendiente: 409 `ANUNCIO_INCOMPLETO` con `faltan`. Con `Idempotency-Key`.
- `GET /anuncios`: los suyos, con cuántas personas preguntaron y cuántas esperan respuesta.
- `PATCH /anuncios/:id`, `POST /anuncios/:id/pausar`, `/activar`, `/sigue-libre` y `/quitar`.
- `GET .../anuncio/vista-previa`: **el mismo cuerpo que ve quien busca**, aunque todavía no esté publicado.

**El anuncio vive o se esconde solo.** A los 15 días de `confirmado_en` deja de verse hasta que se confirme. Se calcula al leer; no depende de una tarea. Dos días antes llega una alerta, una sola vez. `sigue-libre` lo renueva.
- `situacion`, calculada en el servidor: `VISIBLE`, `PAUSADO`, `POR_CONFIRMAR`, `EN_REVISION`, `CERRADO`.
- Si después de publicar la ficha queda incompleta o la unidad se ocupa, no se ve, y la respuesta dice por qué.

**El cuerpo público** (`AnuncioPublicoDto`), que usan la búsqueda, la página y la vista previa: código, título (el que escribió o uno armado: «Apartamento de 2 habitaciones»), tipo, ciudad, localidad y barrio, fotos, área, habitaciones, baños, piso, ascensor, mascotas, amoblado, parqueadero, respaldo, «libre desde», descripción y **el total al mes**: arriendo + administración si va aparte + servicios si no van incluidos, cada renglón con su origen. En vivienda, `sin_deposito: true`: la ley no deja pedirlo (Ley 820, art. 16). En lo demás no se menciona.
- El título y la descripción los escribe una persona: recházalos si traen un celular, un correo, una dirección web o una dirección de calle (400 `TEXTO_CON_DATOS`), con una función pura y sus pruebas. «Cerca de la calle 80» y «a dos cuadras de la carrera 15» sí se pueden.

**Fotos**
- `POST .../fotos` acepta además `miniatura` (archivo opcional, hasta 100 KB), que hace la app. Sin ella se usa la grande.
- Al subir, al JPEG, PNG o WebP se le quitan los datos de ubicación **sin** perder la orientación y sin volver a comprimir. Función pura sobre los bytes, sin librería nueva. Al publicar, se limpian las fotos viejas que falten: archivo nuevo, se cambia la ruta y se borra el anterior. Si una no se puede limpiar, no sale en el anuncio y se dice cuál.
- **Una foto tomada mientras alguien vivía ahí no sale sola:** muestra sus cosas. Se calcula con las fechas de los contratos. Quien arrienda la puede mostrar una por una (`mostrar_habitada_en`), después de verla.
- Las de inventario, daños, facturas y soportes no se pueden publicar por ningún camino.

**Se acepta cuando**
- [ ] Ninguna respuesta con el cuerpo público trae algo de R16 (prueba que recorre todas las llaves y todos los valores).
- [ ] Cambiar el arriendo en la ficha cambia el anuncio sin tocarlo.
- [ ] Dos publicaciones a la vez dejan un solo anuncio.
- [ ] Una foto con GPS sale sin GPS y con la misma orientación (prueba con un JPEG armado en la prueba).

## H3 · Página pública, letrero y reportes (agente A)
Zona: `src/anuncio/publico/**`, `src/anuncio/letrero/**`, `src/reporte/**`, sus e2e.

**Página `/a/:codigo`**, sin JavaScript, con el estilo y las cabeceras de `verificacion-html.ts`; solo esta página abre `img-src` a lo que necesita.
- El cuerpo público de H2, con fotos, total al mes y de dónde sale cada valor.
- Un botón que abre la app (`rentcheck://anuncio/<codigo>`) y un texto corto para quien no la tiene.
- Cerrado: «Ya se arrendó». Pausado, por confirmar o en revisión: «Ahora no está disponible», sin decir cuál. Un código inventado: 404.
- Etiquetas para la vista previa de WhatsApp: título, zona, total al mes y foto. La imagen sale de `GET /a/:codigo/foto`, que envía el archivo por flujo y prefiere la miniatura, porque una dirección firmada vence.
- `GET` no escribe nada. No se cuentan visitas.

**Letrero:** `GET /anuncios/:id/letrero.pdf?precio=si|no`. Una hoja carta que se lee de lejos y sirve en blanco y negro: «Se arrienda», qué es, el total al mes si se pide, el QR a la página y «Escanéalo para ver fotos y preguntar». Sin celular, nombre ni dirección.

**Reportar y bloquear** (con cuenta)
- `POST /portal/anuncios/:codigo/reportar` con motivo: `PIDE_PLATA_ANTES`, `NO_EXISTE`, `YA_SE_ARRENDO`, `ME_TRATO_MAL`, `OTRO`, y texto opcional. Quien publicó no se entera de quién fue.
- Los graves son los dos primeros. Se oculta solo con **tres reportes graves de cuentas distintas con correo comprobado**. Quien publicó recibe el aviso y puede escribir una vez su explicación.
- Una persona revisa por `GET /interno/reportes` y `POST /interno/reportes/:id/resolver`, con el mismo encabezado secreto de las tareas diarias. `CONFIRMADO` cierra el anuncio; `DESCARTADO` lo devuelve. Con tres descartados, los reportes de esa cuenta dejan de contar para ocultar.
- `POST` y `DELETE` de bloqueo, de cualquiera de los dos lados: no se pueden escribir más y quien fue bloqueado no ve que lo está; solo que ya no puede escribir.

**Se acepta cuando**
- [ ] El HTML no trae nada de R16.
- [ ] Dos reportes graves no ocultan nada; tres de la misma persona tampoco; tres sin correo comprobado tampoco.
- [ ] El QR del letrero lleva a la página correcta (léelo en la prueba).

## H4 · Buscar, comparar y guardar (agente B)
Zona: `src/portal/**` (menos lo de H6), `test/portal*`.

- `GET /portal/anuncios`, **pública**. Filtros: tipo, ciudad, una o varias zonas, máximo **al mes con todo**, mascotas, amoblado, parqueadero, sin codeudor, ascensor, con historia, habitaciones mínimas. Orden: precio, tamaño o nuevos. Con cursor, 20 por página.
  - La zona casa con barrio o localidad, sin importar tildes ni mayúsculas.
  - El total se calcula en la consulta con la misma regla de H2; una prueba compara los dos resultados con cientos de fichas generadas.
  - Solo trae lo `VISIBLE`. Cada anuncio con una sola foto (miniatura).
  - Sin resultados: cuál es el más barato en esa zona y su total, para que la app ofrezca subir el tope; o `null`.
- `GET /portal/zonas?ciudad=`: ciudades, localidades y barrios con anuncios visibles y cuántos. Para Bogotá incluye las 20 localidades como lista fija.
- `GET /portal/anuncios/:codigo`, pública, con todas las fotos. Con cuenta, dice además si está guardado y si ya hay conversación.
- `GET /portal/comparar?a=&b=`: los dos, y cuánto es la diferencia al mes. No dice cuál es mejor.
- `/inquilino/guardados`: guardar, quitar y listar. Uno que ya no se ve sigue en la lista y dice «Ya se arrendó» o «Ahora no está disponible».
- **Archivos firmados en lote:** en las listas, una sola petición al almacenamiento y no una por foto. Con una memoria corta (máximo 500 direcciones, 50 minutos): el plan gratis da 5 GB de descarga al mes.
- Límite de peticiones por dirección en todo lo público. Índices para lo que se filtra: pega el `EXPLAIN` con 5.000 anuncios de mentira.

**Se acepta cuando**
- [ ] La búsqueda sin sesión funciona y no filtra nada de R16.
- [ ] Con 5.000 anuncios responde en menos de 150 ms en la base y no hace una consulta por anuncio.
- [ ] Pasar de página mientras alguien publica no repite ni se salta anuncios.

## H5 · Conversaciones y visitas (agente A)
Zona: `src/conversacion/**`, `test/conversacion*`, `test/visita*`.

**Preguntar:** `POST /portal/anuncios/:codigo/preguntar` con cuenta de inquilino, `Idempotency-Key`, cuántos van a vivir, mascota (`NO`, `GATO`, `PERRO`, `OTRA`), codeudor (`SI`, `NO`, `LO_BUSCO`), desde cuándo y el mensaje. Una conversación por persona y anuncio. Máximo 10 abiertas y 5 nuevas al día por persona (429 con texto claro).

**Las dos partes**, en `/conversaciones` (arrendador) y `/inquilino/conversaciones`:
- Lista con el último mensaje, cuántos sin leer y qué toca hacer. Para quien arrienda, por anuncio y **por orden de llegada**.
- Detalle con mensajes por cursor, y `despues_de` para traer solo lo nuevo sin volver a cargar todo.
- Escribir (con `Idempotency-Key`), marcar leída y cerrar.
- `aviso_no_pagues: true` si algún mensaje habla de anticipo, separar, consignar o una billetera antes de que haya contrato. Función pura, con frases reales de prueba, incluidas las que **no** deben activarlo («¿cómo se paga el arriendo?»).
- **Compartir mi WhatsApp:** cada quien el suyo, solo en esa conversación. Antes, el celular no viene en ninguna respuesta; ni siquiera se dice que existe.
- Un aviso por conversación hasta que se lea, no uno por mensaje. El texto del aviso no trae el mensaje.
- Cerrada, se puede leer pero no escribir.

**Visita**
- El arrendador propone de 1 a 3 horarios (de una hora en adelante y hasta 30 días) y quién recibe. Proponer otra vez reemplaza la anterior.
- Quien busca escoge uno, o dice que ninguno le sirve.
- **Al confirmar, y solo entonces**, ve la dirección, el nombre del lugar y quién lo recibe. Si se cancela, deja de verlos en la app.
- Dos visitas confirmadas del mismo arrendador a la misma hora se permiten, pero la respuesta lo dice.
- Cancelar, cualquiera de los dos. «No vino», solo quien arrienda y después de la hora.
- Recordatorio en la mañana del día, a los dos, con las tareas diarias.

**Se acepta cuando**
- [ ] La dirección no sale en ninguna respuesta, alerta ni hecho antes de confirmar (prueba que recorre todas las rutas).
- [ ] Escoger un horario de una propuesta ya reemplazada da 409.
- [ ] Un arrendador no puede leer conversaciones de otro, y un bloqueado no puede escribir.
- [ ] Doble toque en enviar deja un solo mensaje.

## H6 · Avísame, «dilo con tus palabras» e historia del lugar (agente B)
Zona: `src/portal/avisame/**`, `src/portal/entender/**`, `src/portal/historia/**`, sus e2e.

**Avísame.** `/inquilino/busquedas`: guardar (hasta 5), editar, apagar y borrar.
- `APENAS_SALGA`: después de publicar, activar o bajar el precio, fuera de la transacción. `UNA_VEZ_AL_DIA`: con las tareas diarias, todo en un aviso.
- Un anuncio se avisa una sola vez por búsqueda. Una persona recibe como mucho 5 avisos de estos al día.
- Usa **la misma** función de filtros de H4. Una prueba comprueba que lo avisado siempre sale al buscar con esos filtros.
- `GET /anuncios/:id/demanda`, para quien publicó: cuántas personas buscan algo así. Con menos de 3 dice que todavía no hay datos, para que nadie quede señalado. Sin nombres.

**Dilo con tus palabras.** `POST /portal/entender` `{ texto }` (hasta 300), con cuenta. Devuelve filtros para que la persona los revise; **no busca ni guarda**.
1. Primero, sin IA: una función pura entiende tipo, valores («dos millones», «1.500.000», «800 mil»), mascotas, amoblado, parqueadero, codeudor, habitaciones y las zonas de `GET /portal/zonas`. Prueba con 60 frases, incluidas las mal escritas.
2. Solo si hay IA activa y quedó algo sin entender, una llamada por `IaService` con respuesta en JSON validado. Lo que la IA diga fuera de la lista se descarta.
3. Devuelve qué no entendió. Nunca inventa un valor.

No le agregues herramientas al asistente: cada una gasta del límite en todas las preguntas.

**Historia del lugar:** `GET /portal/anuncios/:codigo/historia`, pública. Sale de los registros y quien arrienda no la puede cambiar.
- Arriendos terminados: mes, cuántos meses duró y si terminó con paz y salvo vigente.
- Arreglos **resueltos**: mes, en cuántos días y **de qué fue** (agua, luz, gas, humedad, puertas, pintura, electrodomésticos, otro). El tema lo saca una función pura del texto; **el texto nunca sale**. Los abiertos y los reabiertos sin resolver no salen.
- De quien arrienda: si su correo está comprobado, cuánto tarda en promedio en resolver (con 3 arreglos o más) y cuántos arriendos terminaron con paz y salvo.
- Sin datos: `sin_datos: true`, nunca ceros. Nada de quién vivió ahí, valores, atrasos ni desacuerdos.

**Se acepta cuando**
- [ ] Un texto de arreglo con nombre, cédula o celular no aparece en la historia de ninguna forma.
- [ ] Guardar una búsqueda no avisa lo que ya estaba publicado.
- [ ] Con la IA apagada, `entender` responde con lo que entendió la función.

## H7 · Del anuncio al contrato (agente A)
Zona: `src/conversacion/contrato/**` y los puntos de creación de contratos en `src/contrato/**` y `src/mi-arriendo/**`.

- `GET /conversaciones/:id/contrato-lleno`: el cuerpo de `POST /contratos` con lo que ya se sabe (unidad, arriendo, nombre y celular **si lo compartió**, plantilla que corresponde) y la lista de lo que falta: siempre la cédula, la forma de pago y las fechas. No crea nada.
- `POST /contratos` acepta `conversacion_id` opcional. Si viene, valida que sea suya, abierta y de esa unidad, y las deja unidas en la misma transacción. Sin ese campo, todo igual que hoy.
- **Quien busca lo acepta desde la conversación, sin escribir el código:** ve el contrato completo (el PDF) y responde `POST /inquilino/conversaciones/:id/aceptar-contrato` con su `cedula` y `{ entiendo: true }`.
  - La cédula debe ser la del contrato. Si no coincide, la misma respuesta de siempre y cuenta como intento fallido (`IntentoCodigo`).
  - Se aplican las reglas de vincular una cuenta libre que ya existen: úsalas, no las copies. El código de acceso queda gastado.
  - «Hay algo mal» no cambia nada: sigue la conversación.
- **Cualquier contrato que se cree en una unidad con anuncio lo cierra** en la misma transacción, por todos los caminos: nuevo, ya existente e invitación tomada. Las demás conversaciones se cierran con «Ya se arrendó» y se avisa a cada persona una vez. Las visitas pendientes se cancelan.
- Si ese contrato se cancela antes de empezar, el anuncio no revive solo: se publica otra vez con un toque.

**Se acepta cuando**
- [ ] Una lista de todos los lugares donde se crea un `Contrato`, y una prueba por cada uno que muestre que el anuncio se cierra.
- [ ] Publicar y crear el contrato a la vez: nunca queda un anuncio visible de una unidad ocupada.
- [ ] Quien no preguntó no puede aceptar, aunque sepa la cédula.

## H8 · Datos personales, política y limpieza (agente B)
Zona: `src/cuenta/**`, `src/legal/**`, `src/alerta/alerta-scheduler*`, `src/alerta/limpieza-tecnica*`, sus e2e.

- **Mis datos** incluye anuncios, guardados, búsquedas, conversaciones, visitas, reportes hechos y bloqueos.
- **Baja de quien busca:** borra guardados, búsquedas, presentación y el texto de sus mensajes (queda «Mensaje borrado», para que la otra parte no pierda el hilo). Cancela sus visitas.
- **Baja de quien arrienda:** cierra sus anuncios antes de seguir. Una conversación que terminó en contrato conserva lo que hace parte del contrato.
- **Política:** las tablas nuevas, qué es público y por cuánto tiempo se guarda. Sube la versión y sigue marcada como borrador.
- **Limpieza diaria:** conversaciones cerradas sin contrato hace más de 12 meses se borran con sus mensajes; coincidencias de anuncios cerrados, a los 30 días; las miniaturas de fotos retiradas.
- **Tareas diarias**, dentro del único punto de entrada: anuncio por confirmar, recordatorio de visita y «Avísame» de una vez al día. Cada una en su `try/catch` y sin repetir.

**Se acepta cuando**
- [ ] Una prueba falla si una tabla nueva con datos de una persona no está en «mis datos» y en la baja.
- [ ] Correr dos veces las tareas del día no repite ningún aviso.

## H9 · Cierre (principal)
1. **Recorridos completos por HTTP** con el servidor compilado: publicar, buscar, preguntar, visita, contrato, aceptar; anuncio que vence y se renueva; reportes que ocultan; búsqueda guardada que avisa; contrato por el camino de «ya existe» que cierra el anuncio.
2. **Revisión cruzada:** A revisa el código de B y B el de A, buscando solo tres cosas: datos de R16 que se escapan, rutas sin comprobar de quién son, y dos peticiones a la vez. Corrige lo que salga.
3. **Todas** las pruebas: unitarias, `npm run build`, `npm run lint` y las e2e completas, dos veces. Pega los totales.
4. **OpenAPI contra `main`:** ninguna ruta ni campo perdido y nada nuevo obligatorio en lo que ya existía. Guarda el JSON en `docs/reportes/openapi-bk3.json`.
5. **Memoria y conexiones** del servidor compilado con `--max-old-space-size=300`: al arrancar y después de 2.000 peticiones variadas, con búsquedas, páginas públicas, letrero y mensajes. Límite, 420 MB. Con el grupo de conexiones que usa Render, ninguna ruta se queda esperando.
6. **`AGENTS.md`:** una viñeta corta por fase.
7. **`docs/reportes/BK3-para-la-app.md`:** cada ruta nueva, para qué pantalla sirve, ejemplo real de respuesta, errores y qué ofrecer en cada uno. De ahí sale el encargo de la app.
8. **`docs/reportes/BK3.md`**, con el formato del prompt.

## Fuera de este encargo
| Qué | Dónde se retoma |
|---|---|
| Las pantallas del portal | EA3, en el repositorio de la app |
| Mapa con punto o distancia | No va por ahora: exige coordenadas y un servicio. La zona es barrio y localidad |
| Opiniones, historial de pagos que comparte el inquilino, gastos, acceso para un familiar, pago en línea | Etapa 6 |
| Proyecto de Supabase aparte para desarrollo | Lo hace Jesús con el chat guía |
| Subir el valor máximo de un arriendo | Después de ver la medición de H1 |
