# BK2 — Servidor, etapa 4: arreglos, entrega, acuerdo de pago, expediente y «Mi arriendo»

Rama `feat/bk2-etapa-4`, creada desde `main` en `cb8fe70`. Etiquetas `bk2-g1` a `bk2-g8`. Sin push ni merge.
El detalle por fase (planes, decisiones y lista de lugares revisados) está en [BK2-progreso.md](BK2-progreso.md).

## 1. Resumen
1. Las ocho fases están hechas, en orden, con siete migraciones que solo agregan.
2. Un arreglo tiene visita, costo, seguimientos y respuesta. Quién lo paga se decide entre los dos: como cobro aparte o como descuento del canon.
3. La entrega y la devolución se aceptan entre los dos, por versiones que no cambian, y se comparan por zona.
4. Una deuda se puede pagar en cuotas sin intereses. Mientras las cuotas vayan al día, el contrato no está en mora.
5. Hay expediente en PDF y ZIP para los dos roles, soportes y registro de avisos de cobro.
6. Quien vive ahí puede llevar «Mi arriendo» sin que nadie más use la app, y pasarlo a contrato cuando los dos quieran.
7. Un contrato que no usa nada nuevo da la misma cuenta que en main, y un cierre ya aceptado conserva su huella.
8. En la última corrida fallaron 2 de 1.259 pruebas e2e: una falla de noche también en main y la otra no se repitió en cinco intentos. Hay seis dudas en la sección 9.

## 2. Por fase
| Fase | Commit | Migración | Operaciones nuevas | Cambios |
|---|---|---|---|---|
| G1 Pendientes de BK1 y de la app | `6a032c4` | `20261226000000_bk2g1_anulacion_paz_y_salvo` | 7 | 75 archivos, +2.534 −115 |
| G2 Arreglos completos | `a670162` | `20261227000000_bk2g2_arreglos_completos` | 5 | 37 archivos, +2.362 −114 |
| G3 Quién paga el arreglo | `1ba28b2` | `20261228000000_bk2g3_cobros_arreglo` | 11 | 68 archivos, +3.168 −168 |
| G4 Entrega aceptada | `84b82a5` | `20261229000000_bk2g4_entrega_aceptada` | 12 | 40 archivos, +2.611 −37 |
| G5 Acuerdo de pago | `715ad67` | `20261230000000_bk2g5_acuerdo_pago` | 18 | 74 archivos, +4.225 −123 |
| G6 Expediente y soportes | `df2a4db` | `20261231000000_bk2g6_expediente` | 14 | 34 archivos, +3.228 −20 |
| G7 «Mi arriendo» | `aa60578` | `20270101000000_bk2g7_mi_arriendo` | 23 | 35 archivos, +5.104 −82 |
| G8 Cierre | `33bf61f` | No hizo falta | 0 | 28 archivos, +1.446 −24 |

En total, 90 operaciones nuevas en Swagger. Por fuera de Swagger hay dos páginas públicas: `GET /verificar/acuerdo-de-pago/:codigo`, y `GET` y `POST /i/:codigo`.
Las migraciones no tienen `UPDATE`, `DELETE`, `INSERT`, `DROP` ni `ALTER COLUMN`.
El `git diff --stat` completo está en el anexo.

## 3. Verificación
**Cierre del bloque C, el último**
```
npx tsc --noEmit            sin errores
npm run lint                sin errores
npm run build               > nest build   (sin errores)
npx jest --maxWorkers=2     Test Suites: 129 passed, 129 total
                            Tests:       1599 passed, 1599 total
```
Todas las e2e, en grupos de 7 archivos y un solo proceso:
```
Grupo 1: acuerdo-pago alertas-cron alertas-eventos alertas-feed alertas-retencion anulacion-paz-y-salvo app
   80 passed, 80 total
Grupo 2: archivo-muy-grande arreglos-completos arriendo-existente asistente-borradores asistente-gasto asistente-herramientas asistente
   111 passed, 111 total
Grupo 3: avisos-celular capacidades cierre-etapa-4 codigo-correo consistencia-escrituras contrato-correccion-tope contrato-correccion
   1 failed, 88 passed, 89 total
  ● Avisos al celular (BK1 F7) › Después de una petición › una consulta o una petición que falla no despachan
Grupo 4: contrato-fecha-fin contrato-pdf contrato-programado contrato-tope-canon contrato cuenta datos-app-v5
   92 passed, 92 total
Grupo 5: documentos-contrato efectivo-desacuerdos enlaces-privados entrega-aceptada estado-pago-plantilla expediente fechas-helper
   78 passed, 78 total
Grupo 6: ficha-unidad firma-tolerante foto-inventario fotos-perfil hechos historia ia-cuota-conteo
   95 passed, 95 total
Grupo 7: ia idempotencia-subida-fallida idempotencia incremento-prorroga inmueble-avaluo inmueble-documentos inmueble-foto-portada
   59 passed, 59 total
Grupo 8: inquilino-contratos inquilino-identidad leer-comprobante limpieza-fotos listas-rediseno llave-breb mantenimiento-app
   98 passed, 98 total
Grupo 9: mi-arriendo migracion-alerta-leida-en migracion-fotos-data no-renovacion pago-concurrencia pago-motivo-rechazo pago-periodo-cuenta
   107 passed, 107 total
Grupo 10: pago-reportado pago pagos-por-periodo panel-arrendador paz-y-salvo-completo paz-y-salvo pendientes-bk1
   103 passed, 103 total
Grupo 11: pendientes-inicio perfil-inquilino por-decidir precio-sugerido puntualidad-panel quien-paga-arreglo recaudo-contrato-cerrado
   102 passed, 102 total
Grupo 12: recibo recuperacion-contrasena referencia-pago reglas-creacion reparto seguridad servicios
   108 passed, 108 total
Grupo 13: solicitud-mantenimiento tareas-diarias terminacion-anticipada tope-canon unidad-bloqueo validar-contenido verificacion-correo
   1 failed, 74 passed, 75 total
  ● SolicitudMantenimiento (e2e) › no permite a otro arrendador ver, modificar ni listar solicitudes ajenas
Grupo 14: verificacion-paz-y-salvo verificacion-publica vinculacion-transaccion vinculacion vista-previa zip-por-flujo
   62 passed, 62 total
```
Total: 97 archivos en 14 grupos, 1.257 pruebas pasan y 2 fallan.
- **`avisos-celular`:** la falla de noche que también da main; se explica abajo.
- **`solicitud-mantenimiento` › «no permite a otro arrendador ver, modificar ni listar solicitudes ajenas»:** falla intermitente. Crear el inmueble de prueba dio 500 porque la base no entregó una conexión en los 2 segundos que espera Prisma (`Unable to start a transaction in the given time`). La prueba no alcanzó a llegar a lo que comprueba. La repetí 3 veces sola y 2 veces con su grupo completo (91 de 91 cada vez) y no volvió a fallar. No vi relación con BK2: crear un inmueble no cambió. Lo más probable es una pausa del computador, pero no lo pude comprobar.

| Cierre | Unitarias | e2e | OpenAPI (rutas / operaciones / esquemas) |
|---|---|---|---|
| Main, línea base | 124 suites, 1.567 | No se corrieron todas | 168 / 190 / 312 |
| Bloque A | 127 suites, 1.582 | 1.214 pasan, 1 falla | 202 / 225 / 361 |
| Bloque B | 129 suites, 1.595 | 1.231 pasan, 1 falla | 229 / 257 / 392 |
| Bloque C | 129 suites, 1.599 | 1.257 pasan, 2 fallan (una, intermitente) | 248 / 280 / 456 |

**La falla conocida** es de `avisos-celular`, y solo entre las 9 p. m. y las 7 a. m. de Bogotá. De noche no se envían avisos, y una promesa rechazada de la prueba anterior queda sin dueño. Puede salir en «una consulta o una petición que falla no despachan» o en «la respuesta no espera el envío ni se daña si el proveedor falla». Falla igual en main (`cb8fe70`). No la cambié porque no es de este encargo.

**OpenAPI contra main.** No se pierde ninguna ruta ni campo, y nada de lo que ya existía pide datos nuevos obligatorios. Hay cuatro diferencias, todas a propósito:
| Dónde | Qué cambió |
|---|---|
| `GET /solicitudes-mantenimiento/{id}` y `GET /inquilino/solicitudes/{id}` | Apuntan a otro esquema, que trae todo lo de antes y además seguimientos, cobros y normas |
| `PATCH /solicitudes-mantenimiento/{id}/estado` | El cuerpo acepta además costo y quién lo arregló, opcionales |
| `EnlaceCreadoDto.url` | Pasa de texto a «texto o null». Lo pide el encargo. El `null` solo llega a quien mande `Idempotency-Key`, y la app publicada no la manda ahí |

**Memoria**
| Documento | Archivos enviados | Memoria adicional | Límite |
|---|---|---|---|
| Acta con 40 fotos | 256 MB | 113 a 115 MB | 150 MB |
| Expediente en PDF, 24 meses y 60 fotos | 360 MB | 94 a 111 MB | 200 MB |
| Expediente en ZIP, lo mismo | 864 MB | 65 a 69 MB | 200 MB |

En G5 la prueba del acta falló a veces con la máquina ocupada (174 MB), porque medía memoria ya liberada pero sin recoger. Ahora recoge antes de medir y da 48 MB en uso; los 113 a 115 MB son de la forma anterior de medir.

## 4. Casillas del encargo
| Fase | Casilla | Estado | Prueba |
|---|---|---|---|
| G1 | Quien arrienda no puede anular solo un paz y salvo | Cumplida | `anulacion-paz-y-salvo` › «el arrendador no puede anularlo solo por ningún camino» |
| G1 | Dos respuestas a la vez: gana una | Cumplida | `anulacion-paz-y-salvo` › «dos respuestas a la vez: gana una» |
| G1 | El recibo original anulado conserva su huella | Cumplida | `pendientes-bk1` › «sale marcado… y no toca el original» |
| G1 | Con un cuerpo y una respuesta de hoy, todo sigue igual | Cumplida | `pendientes-bk1` › «sin los campos, todo igual», y las e2e de antes |
| G2 | El inquilino no ve costo, factura ni quién lo arregló | Cumplida | `arreglos-completos` › «el inquilino no ve el costo, la factura ni quién lo arregló, en ninguna parte» |
| G2 | Reabrir y resolver a la vez: gana una | Cumplida | `arreglos-completos` › «reabrir y resolver al mismo tiempo: gana una sola» |
| G2 | Un arreglo viejo se ve igual | Cumplida | `arreglos-completos` › «un arreglo de antes se ve como siempre…» |
| G3 | Un cobro sin aceptar no entra en ninguna suma | Cumplida | `quien-paga-arreglo` › «…no es deuda hasta que el inquilino lo acepta desde su cuenta» |
| G3 | Los descuentos suman exacto | Cumplida | `descuento-canon.util.spec`, con casos generados |
| G3 | El mes queda pagado con canon menos descuento e Ingresos suma lo recibido | Cumplida | `quien-paga-arreglo` › «un descuento aceptado se reparte exacto…» |
| G3 | Un aumento no cambia los descuentos de meses pasados | Cumplida | `quien-paga-arreglo` › «un aumento a mitad de los descuentos…» |
| G4 | Aceptar una versión vieja da 409 `ENTREGA_CAMBIO` | Cumplida | `entrega-aceptada` › «lo enviado no cambia…» y «enviar otra versión y aceptar la de antes al mismo tiempo…» |
| G4 | Lo enviado no se cambia ni se borra | Cumplida | `entrega-aceptada` › «lo enviado no cambia…» |
| G4 | PDF de 40 fotos en menos de 150 MB | Cumplida | `pdf-con-fotos.spec` |
| G4 | Acta «con fotos reducidas» | **Distinto** | Se ven reducidas en la página, pero no pesan menos: hace falta una librería de imágenes y no se podían agregar |
| G5 | Cubierto = total = suma de cuotas, y pagado + pendiente = total | Cumplida | `plan-acuerdo.spec`, con casos generados, y `acuerdo-pago` › «las cuotas se pagan en orden y por partes…» |
| G5 | Acuerdo y mes al día: `AL_DIA` | Cumplida | `acuerdo-pago` › «lo propone cualquiera… queda al día…» |
| G5 | Aceptar y retirar, o dos aceptaciones: gana una | Cumplida | `acuerdo-pago` › «dos a la vez…» |
| G5 | Ingresos cuadra al peso | Cumplida | `acuerdo-pago` › «…todo suma lo mismo hasta cumplirlo» |
| G6 | El del inquilino no trae avalúo, tope, costo no propuesto ni quién arregló | Cumplida | `expediente` › «el del inquilino no trae el costo, quién lo arregló, el avalúo ni el tope» |
| G6 | 24 meses y 60 fotos en menos de 200 MB | Cumplida | `expediente-pdf.spec` |
| G6 | Una sección vacía lo dice | Cumplida | `expediente` › «…y lo vacío lo dice» |
| G7 | El inquilino, solo, no llega a un pago aprobado ni a un «confirmado» | Cumplida | `mi-arriendo` › «quien vive ahí, solo, no llega a un pago aprobado por ningún camino» y «la página… nunca dice confirmado ni quién arrienda» |
| G7 | Sin invitación no se ve nada; con ella, solo lo compartido | Cumplida | `mi-arriendo` › «sin invitación quien arrienda no ve nada; con ella, solo lo que se compartió» |
| G7 | Si el paso 4 falla a mitad, no queda nada | Cumplida | `mi-arriendo` › «si falla a mitad no queda contrato, pagos ni vínculo…» |
| G7 | La cuenta del contrato cuadra con los pagos aceptados | Cumplida | `mi-arriendo` › «tomarla no crea nada; con el sí nace el contrato, y su cuenta es la que se vio» |
| G8 | Pendientes de los dos inicios, sin una consulta por contrato | Cumplida | `cierre-etapa-4` › «el número de consultas no crece…» y las otras 3 de pendientes |
| G8 | Invitación tomada en los pendientes | **Distinto** | Se ve en `GET /inquilino/mi-arriendo`, porque todavía no hay contrato donde mostrarla |
| G8 | Un cierre aceptado conserva su huella | Cumplida | `cierre-etapa-4` › «un mes sin nada nuevo tiene la misma huella que con el código de main», y la prueba con el código real de main (sección 7) |
| G8 | Lectores de pagos | Cumplida | Lista de la sección 8 y prueba estructural en `descuento-canon.util.spec` |
| G8 | Asistente: un acuerdo al día no es mora y no se nombra a quien arregló | Cumplida | `precarga.spec`, `respuestas-directas.spec` y `herramientas.registro.spec` |
| G8 | Mis datos, baja y política con todas las tablas | Cumplida | `politica-html.spec` (toda tabla está descrita) y `mi-arriendo` › «sale en mis datos y la baja borra todo…» |
| G8 | Cinco caminos por HTTP | Cumplida | Sección 7 |
| G8 | `AGENTS.md` | Cumplida | Una viñeta por fase, y corregidas las de historia y pendientes |

**Contrato sin nada nuevo.** Las pruebas de cuenta, deuda, saldo, Panel e Ingresos pasan sin modificarse. `pendientes-inicio`, que mira otro bloque de la misma respuesta del Panel y del inicio, sí cambió: ver sección 6.

## 5. Roturas a propósito
| Fase | Qué se dañó | Qué lo detectó |
|---|---|---|
| G1 | Pedir la anulación anulaba de una vez, y responder no miraba el estado | 5 de 7 de `anulacion-paz-y-salvo` |
| G2 | Mostrarle al inquilino el costo y la factura | `arreglos-completos` › «el inquilino no ve el costo…» |
| G2 | No comparar con el estado visto antes de esperar | `arreglos-completos` › «reabrir y resolver al mismo tiempo…» |
| G3 | Quien propone se acepta a sí mismo | `quien-paga-arreglo` › «…desde su cuenta» |
| G3 | Contar como deuda un cobro sin aceptar | 3 de `quien-paga-arreglo` |
| G4 | Aceptar sin mirar si hay una versión más nueva | 2 de `entrega-aceptada` |
| G4 | Dejar editar un acta enviada | 3 de `entrega-aceptada` |
| G5 | Quien propuso el acuerdo lo acepta | 2 de `acuerdo-pago` |
| G5 | No mirar la cuota vencida al decidir la mora | 1 de `acuerdo-pago` |
| G6 | El inquilino ve el costo en el expediente | 1 de `expediente` |
| G6 | La otra parte ve quién pidió el expediente | 1 de `expediente` |
| G7 | Tomar la invitación deja creado el contrato | 10 de `mi-arriendo` |
| G7 | Aceptar sin mirar la huella | 2 de `mi-arriendo` |
| G7 | Mostrar daños que no se compartieron | 1 de `mi-arriendo` |
| G8 | Contar en la huella los campos nuevos de las facturas | `cierre-etapa-4` › «un mes sin nada nuevo…» |
| G8 | Meter en la huella las listas vacías | La misma |
| G8 | Ver como pendiente lo que uno mismo propuso | 4 de `cierre-etapa-4` |
| G8 | «Al día» sin lo que pagaron las cuotas | `cierre-etapa-4` › «un mes que se paga por cuotas…» |

Todas se devolvieron antes del commit.

## 6. Pruebas existentes modificadas
| Archivo | Antes | Después | Motivo |
|---|---|---|---|
| `test/alertas-feed.e2e-spec.ts` | 168 rutas, 190 operaciones, 312 esquemas; una alerta con 6 llaves | 248, 280 y 456; una llave más, `factura_id` | Fija los totales de la API. G1 pide `factura_id` |
| `test/mantenimiento-app.e2e-spec.ts` | El detalle apunta a `SolicitudInquilinoDto` y `SolicitudArrendadorDto` | A `DetalleSolicitudInquilinoDto` y `DetalleSolicitudArrendadorDto` | El detalle trae más que la lista |
| `test/tareas-diarias.e2e-spec.ts` | 9 tareas | 11: `entrega_sin_responder` y `cuotas_de_acuerdos` | Avisos de G4 y G5 |
| `test/pendientes-inicio.e2e-spec.ts` | Lista exacta de bloques vacíos | Seis bloques más, vacíos | Pendientes de G8 |
| `test/hechos.e2e-spec.ts` | Todos los tipos de hecho de main | Un caso más por fase, y las llaves nuevas permitidas | Exige que todo tipo tenga su caso |
| `src/common/validar-contenido-archivo.spec.ts` | 13 rutas de subida | 19 | Seis rutas nuevas, todas con validador |
| `precarga.spec`, `respuestas-directas.spec` y `herramientas.registro.spec` (asistente) | — | Solo casos nuevos | G8 |
| `test/helpers/limpiar-bd.ts` | Tablas de main | Más las 16 nuevas | Limpieza entre pruebas |

## 7. Prueba manual por HTTP
Contra el servidor compilado y la base `rentcheck` en `localhost:5432`, comprobada con `npx prisma migrate status`. Fueron 90 pasos y todos respondieron lo esperado. `ok` quiere decir que el código HTTP fue el esperado. Los nombres son inventados. En el camino 4, «dos días después» es el mismo servidor con el reloj adelantado.

```
== Camino 1: arreglo con una parte aceptada y pagada
ok  200 PATCH /solicitudes-mantenimiento/:id
      anotar el costo
ok  201 POST  /solicitudes-mantenimiento/:id/cobros
      proponerle la mitad → PROPUESTO $100.000
ok  409 POST  /contratos/:id/pagos
      sin aceptar no se puede pagar → SIN_COBRO_POR_PAGAR
ok  409 POST  /solicitudes-mantenimiento/:id/cobros/:id/respuesta
      quien arrienda no se acepta a sí mismo → RESPONDE_LA_OTRA_PARTE
ok  200 POST  /inquilino/solicitudes/:id/cobros/:id/respuesta
      quien vive ahí acepta → ACEPTADO
ok  409 POST  /contratos/:id/pagos
      pagar de más → SUPERA_EL_COBRO
ok  201 POST  /pagos
      quien vive ahí reporta el pago → ARREGLO PENDIENTE
ok  200 PATCH /pagos/:id/aprobar
      quien arrienda lo aprueba → APROBADO
ok  200 GET   /contratos/:id/estado-cuenta
      la cuenta → {"meses":["2026-12 VENCIDO canon $1.000.000 descuento $0 a pagar $1.000.000 pagado $0","2027-01 PENDIENTE canon $1.000.000 descuento $0 a pagar $1.000.000 pagado $0"],"otros":["total $100.000 pagado $100.000 pendiente $0"],"por_venir":[]}

== Camino 2: lo pagó quien vive ahí y se descuenta en dos meses
ok  200 GET   /inquilino/solicitudes/:id/cobros/vista-previa?valor_centavos=50000000
      vista previa → 2026-12 $300.000, 2027-01 $200.000 · ley820-art27-descuento-reparaciones
ok  201 POST  /inquilino/solicitudes/:id/cobros
      pedir el descuento con su factura → PROPUESTO
ok  200 POST  /solicitudes-mantenimiento/:id/cobros/:id/respuesta
      quien arrienda acepta → ACEPTADO
ok  201 POST  /contratos/:id/pagos
      se paga el mes con lo que queda → APROBADO periodo PAGADO descuento $300.000
ok  200 GET   /inquilino/contratos/:id/estado-cuenta
      la cuenta → {"meses":["2026-12 PAGADO canon $1.000.000 descuento $300.000 a pagar $700.000 pagado $700.000","2027-01 PENDIENTE canon $1.000.000 descuento $200.000 a pagar $800.000 pagado $0"],"otros":[],"por_venir":[]}
ok  200 GET   /arrendadores/panel
      Ingresos suma solo lo recibido (100.000 + 700.000) → $800.000

== Camino 3: entrega con notas, devolución y comparación
ok  201 POST  /contratos/:id/fotos-inventario
      foto ENTREGA Cocina
ok  201 POST  /contratos/:id/fotos-inventario
      foto ENTREGA Sala
ok  200 PATCH /contratos/:id/entrega/ENTREGA
      llaves y lecturas → EN_ARMADO v1
ok  200 POST  /contratos/:id/entrega/ENTREGA/enviar
      enviar → ENVIADA v1 con 2 fotos
ok  201 POST  /contratos/:id/fotos-inventario
      foto ENTREGA Baño
ok  200 POST  /contratos/:id/entrega/ENTREGA/enviar
      enviar otra versión → v2 con 3 fotos
ok  409 POST  /inquilino/contratos/:id/entrega/actas/:id/aceptar
      aceptar la que ya no es la última → ENTREGA_CAMBIO
ok  201 POST  /inquilino/contratos/:id/entrega/actas/:id/fotos
      quien vive ahí agrega su foto → 1 suya
ok  200 POST  /inquilino/contratos/:id/entrega/actas/:id/aceptar
      aceptar con una nota → ACEPTADA_CON_NOTAS: Baño «Sin comentarios», Cocina «El mesón tiene una grieta», Sala «Sin comentarios»
ok  201 POST  /contratos/:id/fotos-inventario
      foto DEVOLUCION Cocina
ok  200 PATCH /contratos/:id/entrega/DEVOLUCION
      llaves de la devolución → EN_ARMADO
ok  200 POST  /contratos/:id/entrega/DEVOLUCION/enviar
      enviar la devolución → ENVIADA
ok  200 GET   /inquilino/contratos/:id/entrega/comparar
      comparar → Baño 1/0, Cocina 2/1, Sala 1/0
ok  200 GET   /contratos/:id/paz-y-salvo/vista-previa
      el paz y salvo propone las llaves → llaves 2
ok  200 GET   /contratos/:id/entrega/actas/:id/pdf
      acta en PDF → application/pdf 4462 bytes %PDF-…%%EOF

== Camino 4: deuda de tres meses, acuerdo, cuota vencida, cambio y cumplimiento
ok  200 GET   /contratos/:id/estado-cuenta
      la cuenta antes → en_mora · 2026-10 VENCIDO EN MORA pagado $0, 2026-11 VENCIDO EN MORA pagado $0, 2026-12 VENCIDO EN MORA pagado $0, 2027-01 PENDIENTE pagado $0
ok  200 GET   /inquilino/contratos/:id/acuerdos
      lo que se puede meter → 2026-10 $1.000.000, 2026-11 $1.000.000, 2026-12 $1.000.000
ok  200 POST  /inquilino/contratos/:id/acuerdos/vista-previa
      vista previa en 3 cuotas → $3.000.000 = $1.000.000 + $1.000.000 + $1.000.000; cada mes con el arriendo: $2.000.000, $2.000.000, $2.000.000
ok  201 POST  /inquilino/contratos/:id/acuerdos
      quien vive ahí lo propone → PROPUESTO
ok  409 POST  /inquilino/contratos/:id/acuerdos/:id/aceptar
      no lo puede aceptar por el otro → RESPONDE_LA_OTRA_PARTE
ok  200 POST  /contratos/:id/acuerdos/:id/aceptar
      quien arrienda acepta → VIGENTE total $3.000.000 falta $3.000.000 · 1) $1.000.000 vence 2026-12-25 PENDIENTE, 2) $1.000.000 vence 2027-01-25 PENDIENTE, 3) $1.000.000 vence 2027-02-25 PENDIENTE
ok  200 GET   /contratos/:id/estado-cuenta
      la cuenta queda al día → al_dia · 2026-10 VENCIDO en acuerdo pagado $0, 2026-11 VENCIDO en acuerdo pagado $0, 2026-12 VENCIDO en acuerdo pagado $0, 2027-01 PENDIENTE pagado $0
ok  409 POST  /contratos/:id/pagos
      pagar directo un mes cubierto → MES_EN_ACUERDO

== Expediente
ok  200 PATCH /solicitudes-mantenimiento/:id
      costo y quién arregló
ok  201 POST  /pagos
      reporta el mes → PENDIENTE
ok  200 PATCH /pagos/:id/aprobar
      se aprueba → APROBADO
ok  201 POST  /contratos/:id/fotos-inventario
      foto Cocina
ok  201 POST  /contratos/:id/fotos-inventario
      foto Sala
ok  201 POST  /contratos/:id/fotos-inventario
      foto Baño
ok  200 POST  /contratos/:id/entrega/ENTREGA/enviar
      enviar la entrega → ENVIADA
ok  200 POST  /inquilino/contratos/:id/entrega/actas/:id/aceptar
      aceptarla → ACEPTADA_CON_NOTAS
ok  201 POST  /contratos/:id/avisos-cobro
      abrir el mensaje de cobro → WHATSAPP hoy=true, LLAMADA hoy=false
ok  201 POST  /contratos/:id/soportes
      guardar la respuesta de la empresa → RESPUESTA_EMPRESA huella cfa3181c1ee3…
ok  200 GET   /contratos/:id/expediente/vista-previa
      vista previa del expediente → CONTRATO 2/0/0, PAGOS 3/0/2, AVISOS_COBRO 1/0/0, SERVICIOS 0/0/0, ARREGLOS 1/0/0, ENTREGA 2/3/3, DESACUERDOS 0/0/0, ACUERDOS 0/0/0, SOPORTES 1/0/1 · 3 páginas · quedan 5
ok  200 GET   /contratos/:id/expediente/pdf
      para quien arrienda → application/pdf 6536 bytes
ok  200 GET   /contratos/:id/expediente/zip
      para quien arrienda → application/zip 10773 bytes
ok  200 GET   /inquilino/contratos/:id/expediente/pdf
      para quien vive → application/pdf 6473 bytes
ok  200 GET   /inquilino/contratos/:id/expediente/zip
      para quien vive → application/zip 10714 bytes
ok  429 GET   /contratos/:id/expediente/pdf
      el sexto en la misma hora → DEMASIADOS_EXPEDIENTES

== Camino 4, dos días después (servidor con el reloj adelantado)
ok  200 GET   /contratos/:id/acuerdos
      la primera cuota está vencida → VIGENTE total $3.000.000 falta $3.000.000 · 1) $1.000.000 vence 2026-12-25 VENCIDO, 2) $1.000.000 vence 2027-01-25 PENDIENTE, 3) $1.000.000 vence 2027-02-25 PENDIENTE
ok  200 GET   /contratos/:id/estado-cuenta
      vuelve la mora → en_mora · 2026-10 VENCIDO en acuerdo EN MORA pagado $0, 2026-11 VENCIDO en acuerdo EN MORA pagado $0, 2026-12 VENCIDO en acuerdo EN MORA pagado $0, 2027-01 PENDIENTE pagado $0
ok  201 POST  /contratos/:id/acuerdos
      quien arrienda propone cambiarlo a dos cuotas → PROPUESTO total $3.000.000 falta $3.000.000 · 1) $1.500.000 vence 2026-12-28 PENDIENTE, 2) $1.500.000 vence 2027-01-28 PENDIENTE
ok  200 POST  /inquilino/contratos/:id/acuerdos/:id/aceptar
      quien vive ahí acepta → VIGENTE total $3.000.000 falta $3.000.000 · 1) $1.500.000 vence 2026-12-28 PENDIENTE, 2) $1.500.000 vence 2027-01-28 PENDIENTE
ok  200 GET   /contratos/:id/acuerdos
      el anterior → VIGENTE, REEMPLAZADO
ok  409 POST  /contratos/:id/pagos
      no se salta la primera → CUOTA_ANTERIOR_PENDIENTE
ok  201 POST  /contratos/:id/pagos
      pagar la cuota 1 → CUOTA_ACUERDO APROBADO
ok  201 POST  /contratos/:id/pagos
      pagar la cuota 2 → CUOTA_ACUERDO APROBADO
ok  200 GET   /inquilino/contratos/:id/acuerdos
      se cumplió → CUMPLIDO total $3.000.000 falta $0 · 1) $1.500.000 vence 2026-12-28 PAGADO, 2) $1.500.000 vence 2027-01-28 PAGADO
ok  200 GET   /inquilino/contratos/:id/estado-cuenta
      la cuenta → al_dia · 2026-10 PAGADO pagado $1.000.000, 2026-11 PAGADO pagado $1.000.000, 2026-12 PAGADO pagado $1.000.000, 2027-01 PENDIENTE pagado $0
ok  200 GET   /arrendadores/panel
      Ingresos: 3 meses una sola vez, más el mes del otro arriendo → $4.000.000
ok  200 GET   /inquilino/contratos/:id/acuerdos/:id/documento
      documento del acuerdo → AP-000002
ok  200 GET   /verificar/acuerdo-de-pago/<código>
      página pública → Acuerdo de pago auténtico RentCheck Acuerdo de pago auténtico Cumplido Las dos partes lo aceptaron desde su cuenta de RentCheck. Número de documento AP-000002 Fecha en que se aceptó 27 de diciembre de 2026 Total $3.000.000 en 2 cuotas, sin intereses Huella SHA

== Camino 5: «Mi arriendo» hasta contrato
ok  201 POST  /inquilino/mi-arriendo
      crear su arriendo, sin nadie más → ACTIVO
ok  201 POST  /inquilino/mi-arriendo/:id/pagos
      anotar el pago de 2026-10 → 2026-10
ok  201 POST  /inquilino/mi-arriendo/:id/pagos
      anotar el pago de 2026-11 → 2026-11
ok  400 POST  /inquilino/mi-arriendo/:id/pagos
      un mes de más adelante → MES_FUERA_DEL_ARRIENDO
ok  201 POST  /inquilino/mi-arriendo/:id/fotos
      foto del lugar
ok  201 POST  /inquilino/mi-arriendo/:id/danos
      un daño
ok  200 GET   /inquilino/mi-arriendo/:id/pdf
      su PDF → application/pdf 2782 bytes
ok  200 GET   /invitaciones-arriendo
      quien arrienda todavía no ve nada → 0 invitaciones
ok  201 POST  /inquilino/mi-arriendo/:id/invitaciones
      invitar, sin fotos ni daños
ok  200 GET   /i/:codigo
      la página → 2 casillas; muestra el apodo: false; muestra la nota: false; dice «confirmado»: false
ok  303 POST  /i/:codigo
      marcar uno desde el enlace
ok  200 GET   /inquilino/mi-arriendo/:id
      lo que marcó → 2026-11 SIN_MARCAR, 2026-10 MARCADO · ACTIVO
ok  200 POST  /invitaciones-arriendo/abrir
      quien arrienda la abre con su cuenta → 2 pagos, fotos null, daños null
ok  200 POST  /invitaciones-arriendo/:id/tomar
      la toma y acepta un pago → TOMADA
ok  200 GET   /contratos
      todavía no hay contrato → 0 contratos
ok  200 GET   /inquilino/mi-arriendo/:id/invitaciones/:id
      quien vive ahí ve la propuesta → TOMADA: 2026-10 PAGADO, 2026-11 SIN_PAGAR, 2026-12 SIN_PAGAR, 2027-01 POR_VENIR · sin pagar $2.000.000
ok  409 POST  /inquilino/mi-arriendo/:id/invitaciones/:id/respuesta
      con otra huella no sirve → PROPUESTA_CAMBIO
ok  200 POST  /inquilino/mi-arriendo/:id/invitaciones/:id/respuesta
      dice que sí → ACEPTADA
ok  200 GET   /inquilino/mi-arriendo/:id
      pasó a contrato → PASO_A_CONTRATO
ok  200 GET   /contratos/:id/estado-cuenta
      la cuenta que ve quien arrienda → en_mora · 2026-10 PAGADO pagado $1.000.000, 2026-11 VENCIDO pagado $0, 2026-12 VENCIDO pagado $0, 2027-01 PENDIENTE pagado $0
ok  200 GET   /inquilino/contratos/:id/estado-cuenta
      la que ve quien vive ahí → en_mora · 2026-10 PAGADO pagado $1.000.000, 2026-11 VENCIDO pagado $0, 2026-12 VENCIDO pagado $0, 2027-01 PENDIENTE pagado $0
ok  409 POST  /inquilino/mi-arriendo/:id/pagos
      ya no se anota aquí → ARRIENDO_CERRADO
ok  404 GET   /i/:codigo
      el enlace ya no abre
```

**Un cierre de main, leído con el código nuevo.** Se compiló main (`cb8fe70`), los dos aceptaron un cierre con ese servidor y después se leyó con el de esta rama:
```
== Con el código de main, en 2026-11
ok  200 POST  /inmuebles/:id/unidades/:id/servicios
      la luz la paga quien vive ahí
ok  201 POST  /contratos/:id/facturas-servicio
      factura de la luz
ok  201 POST  /contratos/:id/pagos
      pago del mes → APROBADO
ok  201 POST  /solicitudes-mantenimiento
      un arreglo

== Con el código de main, hoy: los dos aceptan el cierre
ok  200 GET   /contratos/:id/meses/2026-11/cierre
      el cierre → 1 pago, 1 factura, 1 arreglo
ok  200 POST  /contratos/:id/meses/2026-11/cierre/conforme
      acepta quien arrienda → VIGENTE
ok  200 POST  /inquilino/contratos/:id/meses/2026-11/cierre/conforme
      acepta quien vive ahí → VIGENTE

== El mismo cierre, con el código de BK2
ok  200 GET   /contratos/:id/meses/2026-11/cierre
      sigue aceptado por los dos → VIGENTE / VIGENTE, misma huella: true, aviso: null
```

## 8. Lugares que suman o filtran pagos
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

Un pago de `ARREGLO` se guarda con el mes anterior al inicio de la cuenta, como ya se hacía con el saldo de antes. Así la app publicada no lo toma por el arriendo de un mes. La lista de los lugares que llaman la cuenta, hecha antes de tocarla, está en `BK2-progreso.md`, en G3 y G5.

## 9. Diferencias, decisiones y dudas
**Diferencias con el encargo**
- **Recibo anulado:** tiene rutas propias (`…/recibo/anulado/pdf`). `GET /pagos/:id/recibo` sigue en 409 para un pago anulado, porque la app publicada lo usa.
- **Total comparable de los 12 meses:** va en `comparacion_12_meses`, porque `ultimos_12_meses` es una lista.
- **Rutas de arreglos del inquilino:** van en `/inquilino/solicitudes/:id/…`, que ya existía, y no en `/inquilino/solicitudes-mantenimiento/:id/…`.
- **Fotos del acta:** ver la casilla de G4.
- **Invitación tomada:** ver la casilla de G8.
- **De más:** `GET /contratos/:id/avisos-cobro`, avisos de visita y de seguimiento, y `anotada_por`, para que siempre se vea quién escribió un arreglo «pedido» por la otra parte.

**Decisiones que conviene conocer**
- Un acuerdo con una cuota vencida devuelve la mora a los meses que cubre. El saldo de antes y los arreglos cubiertos no la crean por sí solos.
- Un descuento de más de 120 meses no se admite: casi siempre es un valor mal escrito.
- Tomar una invitación ensaya la creación completa del contrato y la deshace. Si algo no se puede crear, lo sabe quien arrienda en ese momento.
- La foto y la nota de un pago de «Mi arriendo» nunca se comparten, ni escogiendo compartir fotos.
- El expediente no dice quién hizo un arreglo, tampoco en el de quien arrienda: es otra persona.
- El límite de 5 expedientes por hora suma PDF y ZIP de todos los arriendos de la persona.

**Errores encontrados y corregidos en el camino**
- Los campos que G1 agregó a las facturas cambiaban la huella de cierres ya aceptados.
- El tablero «al día» no sumaba lo que las cuotas pagaban de un mes.
- En el expediente, lo de un mismo día salía en orden contrario.

**Dudas para decidir**
1. **Perdonar un cobro de arreglo ya aceptado.** El encargo no lo pide. Hoy solo se puede anotar como pagado, y eso suma en Ingresos.
2. **Canon completo en un mes con descuento.** Lo de más se ve en la cuenta, pero no se pasa a otro mes.
3. **Anular una invitación ya tomada.** No le avisa a quien la tomó.
4. **Peso de las fotos en los PDF.** Bajarlo exige una librería de imágenes.
5. **`avisos-celular` de noche.** Conviene arreglar la prueba, que ya falla en main.
6. **Política de datos.** Sigue como borrador; una persona que sepa de leyes debe revisar las tablas nuevas, sobre todo el nombre y el teléfono de quien arregla.

## 10. Variables y qué debe hacer Jesús
No hay variables de entorno nuevas ni dependencias nuevas.
1. Revisar la rama y las dudas de la sección 9.
2. Hacer el merge. Al desplegar, Render aplica las siete migraciones sin cambiar filas existentes.
3. Comprobar que siga activo el disparo diario de `POST /interno/tareas-diarias`: los recordatorios de entrega y de cuotas salen de ahí.
4. La política pasa a la versión `2026-12-25`. Haber aceptado la anterior no cuenta como aceptar esta: la app debe pedirla de nuevo.
5. En la base de desarrollo quedaron cuentas y contratos de prueba con correos `@ejemplo.com`. No se borró nada.

## 11. Lo que la app debe saber para EA2
El contrato nuevo está en `..\_diseno\app\openapi-bk2.json`. `openapi.json` no se tocó.

**Rutas nuevas**
```
POST /inquilino/contratos/{id}/pagos/responder-varios
GET /pagos/{id}/recibo/anulado/pdf
GET /inquilino/contratos/{id}/pagos/{pagoId}/recibo/anulado/pdf
POST /contratos/{id}/paz-y-salvo/{documentoId}/pedir-anulacion
POST /contratos/{id}/paz-y-salvo/{documentoId}/retirar-anulacion
POST /inquilino/contratos/{id}/paz-y-salvo/{documentoId}/responder-anulacion
GET, POST /contratos/{id}/acuerdos
POST /contratos/{id}/acuerdos/vista-previa
POST /contratos/{id}/acuerdos/{acuerdoId}/aceptar
POST /contratos/{id}/acuerdos/{acuerdoId}/no-aceptar
POST /contratos/{id}/acuerdos/{acuerdoId}/retirar
POST /contratos/{id}/acuerdos/{acuerdoId}/terminar
POST /contratos/{id}/acuerdos/{acuerdoId}/terminar/respuesta
GET /contratos/{id}/acuerdos/{acuerdoId}/documento
GET, POST /inquilino/contratos/{id}/acuerdos
POST /inquilino/contratos/{id}/acuerdos/vista-previa
POST /inquilino/contratos/{id}/acuerdos/{acuerdoId}/aceptar
POST /inquilino/contratos/{id}/acuerdos/{acuerdoId}/no-aceptar
POST /inquilino/contratos/{id}/acuerdos/{acuerdoId}/retirar
POST /inquilino/contratos/{id}/acuerdos/{acuerdoId}/terminar
POST /inquilino/contratos/{id}/acuerdos/{acuerdoId}/terminar/respuesta
GET /inquilino/contratos/{id}/acuerdos/{acuerdoId}/documento
GET /inmuebles/{inmuebleId}/unidades/{unidadId}/historia
GET /contratos/{id}/entrega
GET /contratos/{id}/entrega/comparar
GET /contratos/{id}/entrega/actas/{actaId}
GET /contratos/{id}/entrega/actas/{actaId}/pdf
PATCH /contratos/{id}/entrega/{momento}
POST /contratos/{id}/entrega/{momento}/enviar
GET /inquilino/contratos/{id}/entrega
GET /inquilino/contratos/{id}/entrega/comparar
GET /inquilino/contratos/{id}/entrega/actas/{actaId}
GET /inquilino/contratos/{id}/entrega/actas/{actaId}/pdf
POST /inquilino/contratos/{id}/entrega/actas/{actaId}/fotos
POST /inquilino/contratos/{id}/entrega/actas/{actaId}/aceptar
GET, POST /contratos/{id}/avisos-cobro
GET, POST /contratos/{id}/soportes
POST /contratos/{id}/soportes/{soporteId}/retirar
GET, POST /inquilino/contratos/{id}/soportes
POST /inquilino/contratos/{id}/soportes/{soporteId}/retirar
GET /contratos/{id}/expediente/vista-previa
GET /contratos/{id}/expediente/pdf
GET /contratos/{id}/expediente/zip
GET /inquilino/contratos/{id}/expediente/vista-previa
GET /inquilino/contratos/{id}/expediente/pdf
GET /inquilino/contratos/{id}/expediente/zip
GET, POST /inquilino/mi-arriendo
GET, PATCH /inquilino/mi-arriendo/{id}
POST /inquilino/mi-arriendo/{id}/terminar
GET /inquilino/mi-arriendo/{id}/pdf
POST /inquilino/mi-arriendo/{id}/pagos
POST /inquilino/mi-arriendo/{id}/pagos/{pagoId}/anular
GET /inquilino/mi-arriendo/{id}/pagos/{pagoId}/foto
GET, POST /inquilino/mi-arriendo/{id}/danos
PATCH /inquilino/mi-arriendo/{id}/danos/{danoId}
POST /inquilino/mi-arriendo/{id}/danos/{danoId}/fotos
GET, POST /inquilino/mi-arriendo/{id}/fotos
DELETE /inquilino/mi-arriendo/{id}/fotos/{fotoId}
POST /inquilino/mi-arriendo/{id}/invitaciones
GET /inquilino/mi-arriendo/{id}/invitaciones/{invitacionId}
POST /inquilino/mi-arriendo/{id}/invitaciones/{invitacionId}/anular
POST /inquilino/mi-arriendo/{id}/invitaciones/{invitacionId}/respuesta
GET /invitaciones-arriendo
POST /invitaciones-arriendo/abrir
POST /invitaciones-arriendo/{id}/tomar
PATCH /solicitudes-mantenimiento/{id}
POST /contratos/{id}/arreglos
POST /solicitudes-mantenimiento/{id}/seguimientos
POST /inquilino/solicitudes/{id}/seguimientos
POST /inquilino/solicitudes/{id}/respuesta
POST /solicitudes-mantenimiento/{id}/cobros
POST /solicitudes-mantenimiento/{id}/cobros/{cobroId}/respuesta
POST /solicitudes-mantenimiento/{id}/cobros/{cobroId}/retirar
POST /solicitudes-mantenimiento/{id}/cobros/{cobroId}/quitar-descuento
POST /solicitudes-mantenimiento/{id}/cobros/{cobroId}/quitar-descuento/respuesta
GET /inquilino/solicitudes/{id}/cobros/vista-previa
POST /inquilino/solicitudes/{id}/cobros
POST /inquilino/solicitudes/{id}/cobros/{cobroId}/respuesta
POST /inquilino/solicitudes/{id}/cobros/{cobroId}/retirar
POST /inquilino/solicitudes/{id}/cobros/{cobroId}/quitar-descuento
POST /inquilino/solicitudes/{id}/cobros/{cobroId}/quitar-descuento/respuesta
```

**Códigos de error que piden algo especial**
| Código | Cuándo | Qué hacer |
|---|---|---|
| 409 `RESPONDE_LA_OTRA_PARTE` | Alguien intenta aceptar lo que propuso | No mostrar el botón a quien propuso |
| 409 `INQUILINO_SIN_CUENTA` | Acuerdo o anulación sin inquilino vinculado | Ofrecer el código de acceso |
| 409 `DEUDA_CAMBIO` | La deuda cambió desde la propuesta; trae la cuenta nueva | Mostrarla y proponer otra vez |
| 409 `PAGO_POR_REVISAR` | Hay un pago sin responder de lo que se quiere cubrir | Llevar a ese pago |
| 409 `PRIMERA_CUOTA_VENCIDA` | La primera cuota ya pasó al aceptar | Pedir otra propuesta |
| 409 `MES_EN_ACUERDO` | Se paga directo un mes cubierto; trae la cuota que toca | Llevar a esa cuota |
| 409 `CUOTA_ANTERIOR_PENDIENTE` | Falta una cuota anterior | Llevar a la anterior |
| 409 `SUPERA_EL_COBRO`, `SUPERA_LA_CUOTA`, `SUPERA_EL_COSTO` | El valor pasa de lo que falta | Proponer lo pendiente |
| 409 `ENTREGA_CAMBIO` | Hay una versión más nueva del acta | Volver a cargarla antes de aceptar |
| 409 `PROPUESTA_CAMBIO` | Cambió lo que se va a aceptar en «Mi arriendo» | Volver a mostrar la propuesta |
| 409 `NADA_POR_QUITAR` | Lo descontado es de un mes pagado o vencido | Explicar que ya no se quita |
| 409 `SALDO_CUBIERTO_POR_PAZ_Y_SALVO`, `FACTURA_CUBIERTA_POR_PAZ_Y_SALVO` | Un paz y salvo vigente lo impide | Ofrecer pedir la anulación |
| 409 `PAZ_Y_SALVO_NO_PROCEDE` | Motivos nuevos: `OTROS_COBROS_PENDIENTES` y `ACUERDO_VIGENTE` | Decir el motivo |
| 429 `DEMASIADOS_EXPEDIENTES` | Más de 5 en una hora | La vista previa dice cuántos quedan |

**Casos especiales**
- **Mora:** leer `en_mora` de cada mes, no `estado`. Un mes en acuerdo sigue en `VENCIDO`, con `en_acuerdo: true`.
- **Cuánto pagar:** usar `aPagarCentavos`, que es canon menos `descuentoCentavos`. Con el canon completo se paga de más.
- **Conceptos de un pago:** `ARREGLO` va con `cobro_arreglo_id` y `CUOTA_ACUERDO` con `cuota_id`. No mostrar `periodo` en ellos: no es el mes que pagan.
- **Aceptar un acuerdo:** pide `{ "entiendo": true }`.
- **Aceptar «Mi arriendo»:** pide la `huella` de la propuesta que se vio.
- **`Idempotency-Key`:** la aceptan los enlaces de pago, las fotos de la ficha, los arreglos anotados, los soportes y lo que se anota en «Mi arriendo». Un enlace repetido vuelve con `url: null`: ofrecer anularlo y crear otro.
- **Proponer un acuerdo:** no usa esa clave. Repetirlo da 409, porque solo cabe uno propuesto.
- **Direcciones que se muestran una vez:** la de una invitación, igual que la de un enlace.
- **Avisos de cobro:** decir «abriste el mensaje», nunca «lo enviaste».
- **«Mi arriendo»:** un mes sin anotar es `SIN_ANOTAR`. No escribir «debes» ni «confirmado».
- **Quien arrienda y el arreglo:** nombre y teléfono de quien arregló solo llegan a quien arrienda.
- **Pendientes:** `que` dice qué se espera (`PROPUESTA`, `QUITAR_DESCUENTO` o `TERMINAR`). Una invitación tomada se busca en `GET /inquilino/mi-arriendo`.
- **26 avisos nuevos** en `TipoAlerta`: la app necesita a dónde lleva cada uno.
- **Política al registrarse:** `acepta_politica` y `politica_version` son opcionales y van juntos.

## Anexo. `git diff --stat` contra main
```
AGENTS.md                                                                        |  15 +-
 docs/reportes/BK2-progreso.md                                                    | 308 ++++++++++++++++++
 prisma/migrations/20261226000000_bk2g1_anulacion_paz_y_salvo/migration.sql       |  64 ++++
 prisma/migrations/20261227000000_bk2g2_arreglos_completos/migration.sql          |  77 +++++
 prisma/migrations/20261228000000_bk2g3_cobros_arreglo/migration.sql              | 104 ++++++
 prisma/migrations/20261229000000_bk2g4_entrega_aceptada/migration.sql            | 112 +++++++
 prisma/migrations/20261230000000_bk2g5_acuerdo_pago/migration.sql                | 132 ++++++++
 prisma/migrations/20261231000000_bk2g6_expediente/migration.sql                  |  39 +++
 prisma/migrations/20270101000000_bk2g7_mi_arriendo/migration.sql                 | 156 +++++++++
 prisma/schema.prisma                                                             | 526 ++++++++++++++++++++++++++++++
 scripts/sembrar-datos-prueba.js                                                  |  20 ++
 src/acuerdo/acuerdo-html.ts                                                      |  47 +++
 src/acuerdo/acuerdo-pdf.ts                                                       | 127 ++++++++
 src/acuerdo/acuerdo.controller.ts                                                | 362 +++++++++++++++++++++
 src/acuerdo/acuerdo.module.ts                                                    |  23 ++
 src/acuerdo/acuerdo.service.ts                                                   | 537 +++++++++++++++++++++++++++++++
 src/acuerdo/avisar-cuotas.ts                                                     |  78 +++++
 src/acuerdo/deuda-del-contrato.ts                                                |  98 ++++++
 src/acuerdo/documento-acuerdo.service.ts                                         | 186 +++++++++++
 src/acuerdo/dto/acuerdo.dto.ts                                                   | 293 +++++++++++++++++
 src/acuerdo/plan-acuerdo.spec.ts                                                 | 316 ++++++++++++++++++
 src/acuerdo/plan-acuerdo.ts                                                      | 162 ++++++++++
 src/acuerdo/revisar-acuerdo.ts                                                   | 126 ++++++++
 src/acuerdo/vista-acuerdo.ts                                                     |  41 +++
 src/alerta/alerta-scheduler.service.ts                                           |  22 +-
 src/alerta/alerta.service.ts                                                     |   3 +
 src/alerta/crear-alerta.ts                                                       |  10 +-
 src/alerta/dto/alerta-respuesta.dto.ts                                           |   4 +
 src/alerta/textos-alerta.ts                                                      |  12 +-
 src/app.module.ts                                                                |   8 +
 src/arrendador/dto/panel-arrendador.dto.ts                                       |  38 +++
 src/arrendador/dto/pendientes-panel.dto.ts                                       |  46 ++-
 src/arrendador/panel-arrendador.service.ts                                       |  14 +-
 src/arrendador/pendientes-panel.ts                                               |  36 ++-
 src/asistente/herramientas/herramientas.registro.spec.ts                         |  41 +++
 src/asistente/herramientas/herramientas.registro.ts                              |  29 +-
 src/asistente/precarga.spec.ts                                                   |  45 +++
 src/asistente/precarga.ts                                                        |  31 +-
 src/asistente/respuestas-directas.spec.ts                                        |  23 ++
 src/asistente/respuestas-directas.ts                                             |   6 +
 src/asistente/tarjetas.ts                                                        |   1 +
 src/auth/auth.controller.ts                                                      |   2 +-
 src/auth/auth.service.ts                                                         |  46 ++-
 src/auth/dto/acepta-politica.dto.ts                                              |  27 ++
 src/auth/dto/completar-registro-inquilino.dto.ts                                 |   3 +-
 src/auth/dto/registro-arrendador.dto.ts                                          |   3 +-
 src/auth/inquilino-auth.controller.ts                                            |   2 +-
 src/common/acuerdo-cuenta.util.ts                                                | 235 ++++++++++++++
 src/common/comparar-meses.spec.ts                                                |  51 +++
 src/common/con-archivo-subido.ts                                                 |  30 ++
 src/common/contrato-del-arrendador.ts                                            |   4 +-
 src/common/descuento-canon.util.spec.ts                                          | 253 +++++++++++++++
 src/common/descuento-canon.util.ts                                               | 122 +++++++
 src/common/deuda-contrato.util.ts                                                |  47 ++-
 src/common/dto-acuerdo-vigente.ts                                                |  57 ++++
 src/common/dto-estado-cuenta.ts                                                  |  39 +++
 src/common/dto-otros-cobros.ts                                                   |  39 +++
 src/common/dto-por-responder.ts                                                  |  59 ++++
 src/common/dto-respuesta-parte.ts                                                |  12 +
 src/common/estado-cuenta.util.ts                                                 | 141 ++++++--
 src/common/estado-de-pago.util.ts                                                |  22 ++
 src/common/huella-idempotencia.util.ts                                           |   8 +
 src/common/inquilino-con-cuenta.ts                                               |  23 ++
 src/common/meses-en-desacuerdo.ts                                                |  37 +++
 src/common/otros-cobros.util.ts                                                  | 144 +++++++++
 src/common/panel-arrendador.util.ts                                              |  76 ++++-
 src/common/por-responder.ts                                                      | 159 +++++++++
 src/common/puntualidad.util.ts                                                   |   5 +-
 src/common/quien-mira.ts                                                         |  31 ++
 src/common/recalcular-estado-pago.ts                                             |   9 +-
 src/common/saldo-anterior.util.ts                                                |  22 +-
 src/common/sumar.ts                                                              |   2 +
 src/common/validar-contenido-archivo.spec.ts                                     |   4 +-
 src/common/valor-del-mes.util.ts                                                 |  15 +
 src/common/zip-por-flujo.ts                                                      |  71 +++++
 src/configurar-app.ts                                                            |   4 +-
 src/contrato/arriendo-existente.service.ts                                       | 192 +++++++----
 src/contrato/contrato.module.ts                                                  |   6 +-
 src/contrato/contrato.service.ts                                                 |  25 +-
 src/contrato/correccion-contrato.service.ts                                      |   2 +
 src/contrato/plantilla-unidad.ts                                                 |   4 +
 src/contrato/por-decidir/por-decidir.dto.ts                                      |  31 ++
 src/contrato/por-decidir/por-decidir.service.ts                                  |  77 ++++-
 src/contrato/reglas-contrato.ts                                                  |  12 +
 src/contrato/vinculacion-contrato.service.ts                                     |   6 +-
 src/cuenta/baja.service.ts                                                       |  89 +++++-
 src/cuenta/cuenta.module.ts                                                      |   2 +
 src/cuenta/dto/mis-datos.dto.ts                                                  | 202 +++++++++++-
 src/cuenta/mis-datos.service.ts                                                  | 191 ++++++++++-
 src/enlace/enlace-html.ts                                                        |   9 +-
 src/enlace/enlace.controller.ts                                                  |  20 +-
 src/enlace/enlace.dto.ts                                                         |   9 +-
 src/enlace/enlace.module.ts                                                      |   3 +-
 src/enlace/enlace.service.ts                                                     |  43 ++-
 src/entrega/acta-entrega-pdf.ts                                                  | 148 +++++++++
 src/entrega/dto/entrega.dto.ts                                                   | 244 ++++++++++++++
 src/entrega/entrega.controller.ts                                                | 320 +++++++++++++++++++
 src/entrega/entrega.module.ts                                                    |  17 +
 src/entrega/entrega.service.ts                                                   | 630 ++++++++++++++++++++++++++++++++++++
 src/entrega/recordar-entregas.ts                                                 |  58 ++++
 src/entrega/vista-entrega.ts                                                     | 104 ++++++
 src/expediente/aviso-cobro.service.ts                                            |  92 ++++++
 src/expediente/dto/expediente.dto.ts                                             | 226 +++++++++++++
 src/expediente/expediente-pdf.spec.ts                                            | 192 +++++++++++
 src/expediente/expediente-pdf.ts                                                 | 231 ++++++++++++++
 src/expediente/expediente-zip.ts                                                 |  92 ++++++
 src/expediente/expediente.controller.ts                                          | 382 ++++++++++++++++++++++
 src/expediente/expediente.module.ts                                              |  39 +++
 src/expediente/expediente.service.ts                                             | 192 +++++++++++
 src/expediente/leer-expediente.ts                                                | 694 ++++++++++++++++++++++++++++++++++++++++
 src/expediente/secciones.ts                                                      |  63 ++++
 src/expediente/soporte.service.ts                                                | 230 +++++++++++++
 src/foto-inventario/dto/fotos-desde-ficha.dto.ts                                 |  10 +-
 src/hecho/hecho.service.ts                                                       |  11 +-
 src/hecho/hecho.tipos.ts                                                         | 123 +++++++
 src/historia/cierre-de-bk2.ts                                                    | 131 ++++++++
 src/historia/cierre.service.ts                                                   |  21 +-
 src/historia/dto/historia.dto.ts                                                 | 111 ++++++-
 src/historia/grupos-historia.ts                                                  |  25 ++
 src/historia/historia.controller.ts                                              |  27 ++
 src/historia/historia.module.ts                                                  |   8 +-
 src/historia/historia.service.ts                                                 | 199 +++++++++---
 src/historia/reconstruir.util.ts                                                 |   2 +
 src/historia/textos-historia.ts                                                  | 111 ++++++-
 src/idempotencia/idempotencia.service.ts                                         |  52 ++-
 src/inmueble/ficha/ficha.controller.ts                                           |  14 +-
 src/inmueble/ficha/ficha.service.ts                                              |  48 ++-
 src/inmueble/inmueble.module.ts                                                  |   3 +-
 src/inmueble/inmueble.service.ts                                                 |  16 +-
 src/inquilino-panel/dto/contrato-inquilino-respuesta.dto.ts                      |  12 +
 src/inquilino-panel/dto/contrato-lista-inquilino.dto.ts                          | 111 +++++++
 src/inquilino-panel/inquilino-panel.service.ts                                   |  61 +++-
 src/inquilino-panel/pendientes-contrato.ts                                       |  33 ++
 src/legal/politica.ts                                                            |  89 +++++-
 src/mi-arriendo/bloquear-arriendo-propio.ts                                      |  44 +++
 src/mi-arriendo/dto/invitacion.dto.ts                                            | 277 ++++++++++++++++
 src/mi-arriendo/dto/mi-arriendo.dto.ts                                           | 352 ++++++++++++++++++++
 src/mi-arriendo/invitacion-html.ts                                               | 101 ++++++
 src/mi-arriendo/invitacion.controller.ts                                         | 102 ++++++
 src/mi-arriendo/invitacion.service.ts                                            | 652 +++++++++++++++++++++++++++++++++++++
 src/mi-arriendo/mi-arriendo-pdf.ts                                               | 157 +++++++++
 src/mi-arriendo/mi-arriendo.controller.ts                                        | 496 ++++++++++++++++++++++++++++
 src/mi-arriendo/mi-arriendo.module.ts                                            |  36 +++
 src/mi-arriendo/mi-arriendo.service.ts                                           | 665 ++++++++++++++++++++++++++++++++++++++
 src/mi-arriendo/pagina-invitacion.controller.ts                                  |  62 ++++
 src/mi-arriendo/pagina-invitacion.service.ts                                     | 135 ++++++++
 src/mi-arriendo/pasar-a-contrato.ts                                              | 134 ++++++++
 src/mi-arriendo/propuesta.ts                                                     | 112 +++++++
 src/mi-arriendo/vista-mi-arriendo.ts                                             | 147 +++++++++
 src/pago/abono-saldo.ts                                                          |  56 +++-
 src/pago/desacuerdo/dto.ts                                                       |  44 ++-
 src/pago/desacuerdo/pago-desacuerdo.controller.ts                                |  30 +-
 src/pago/desacuerdo/pago-desacuerdo.service.ts                                   |  45 +++
 src/pago/desacuerdo/saldo-anterior.service.ts                                    |  24 ++
 src/pago/dto/anotar-pago.dto.ts                                                  |  12 +-
 src/pago/dto/concepto-de-pago.ts                                                 |  44 +++
 src/pago/dto/crear-pago.dto.ts                                                   |  13 +-
 src/pago/dto/pago-respuesta.dto.ts                                               |  14 +-
 src/pago/lector-comprobante/lector-comprobante.service.ts                        |   6 +-
 src/pago/pago-anotado.service.ts                                                 |  35 +-
 src/pago/pago.module.ts                                                          |   2 +
 src/pago/pago.service.ts                                                         |  42 +--
 src/pago/periodo-cuenta.util.ts                                                  |  11 +
 src/pago/resolver-periodo-pago.ts                                                | 155 ++++++++-
 src/push/reglas-aviso.ts                                                         | 104 ++++++
 src/recibo/anulacion-paz-y-salvo.service.ts                                      | 219 +++++++++++++
 src/recibo/completo/completo-pdf.ts                                              |   2 +
 src/recibo/completo/completo.dto.ts                                              |  22 ++
 src/recibo/completo/grupos.util.ts                                               |  31 +-
 src/recibo/completo/leer-completo.ts                                             |  13 +
 src/recibo/dto/anulacion-paz-y-salvo.dto.ts                                      |  59 ++++
 src/recibo/dto/paz-y-salvo-respuesta.dto.ts                                      |   8 +
 src/recibo/emision-numerada.ts                                                   |   2 +-
 src/recibo/formato-recibo.ts                                                     |  14 +-
 src/recibo/paz-y-salvo-vigente.ts                                                |  27 ++
 src/recibo/paz-y-salvo.controller.ts                                             |  96 +++++-
 src/recibo/paz-y-salvo.service.ts                                                |  47 ++-
 src/recibo/pdf-comun.ts                                                          |  28 +-
 src/recibo/pdf-con-fotos.spec.ts                                                 | 136 ++++++++
 src/recibo/pdf-con-fotos.ts                                                      | 161 ++++++++++
 src/recibo/procedencia-paz-y-salvo.ts                                            |  42 ++-
 src/recibo/recibo-pdf.ts                                                         |  47 ++-
 src/recibo/recibo.controller.ts                                                  |  45 ++-
 src/recibo/recibo.module.ts                                                      |   2 +
 src/recibo/recibo.service.ts                                                     | 100 +++++-
 src/recibo/recibo.util.ts                                                        |  21 +-
 src/servicio/al-dia.service.ts                                                   |   5 +
 src/servicio/al-dia.util.ts                                                      |  22 +-
 src/servicio/dto/servicio.dto.ts                                                 |  28 ++
 src/servicio/factura-cubierta.ts                                                 |  11 +-
 src/servicio/factura-servicio.service.ts                                         |   7 +-
 src/servicio/reparto/dto/reparto.dto.ts                                          |   7 +
 src/servicio/reparto/reparto.service.ts                                          |  21 ++
 src/solicitud-mantenimiento/arreglo.controller.ts                                | 259 +++++++++++++++
 src/solicitud-mantenimiento/arreglo.service.ts                                   | 572 +++++++++++++++++++++++++++++++++
 src/solicitud-mantenimiento/bloquear-arreglo.ts                                  |  58 ++++
 src/solicitud-mantenimiento/cobro-arreglo.controller.ts                          | 290 +++++++++++++++++
 src/solicitud-mantenimiento/cobro-arreglo.service.ts                             | 561 ++++++++++++++++++++++++++++++++
 src/solicitud-mantenimiento/costo-y-cobro.ts                                     |  37 +++
 src/solicitud-mantenimiento/dto/actualizar-estado-solicitud-mantenimiento.dto.ts |   4 +-
 src/solicitud-mantenimiento/dto/arreglo.dto.ts                                   | 175 ++++++++++
 src/solicitud-mantenimiento/dto/cobro-arreglo.dto.ts                             | 127 ++++++++
 src/solicitud-mantenimiento/dto/solicitud-respuesta.dto.ts                       | 118 +++++++
 src/solicitud-mantenimiento/inquilino-solicitudes.controller.ts                  |   7 +-
 src/solicitud-mantenimiento/reparto-descuento.ts                                 |  96 ++++++
 src/solicitud-mantenimiento/solicitud-mantenimiento-arrendador.controller.ts     |  17 +-
 src/solicitud-mantenimiento/solicitud-mantenimiento.module.ts                    |  23 +-
 src/solicitud-mantenimiento/solicitud-mantenimiento.service.ts                   | 211 ++++++------
 src/solicitud-mantenimiento/vista-arreglo.ts                                     | 151 +++++++++
 src/solicitud-mantenimiento/vista-cobro.ts                                       |  99 ++++++
 test/acuerdo-pago.e2e-spec.ts                                                    | 556 ++++++++++++++++++++++++++++++++
 test/alertas-feed.e2e-spec.ts                                                    |  17 +-
 test/anulacion-paz-y-salvo.e2e-spec.ts                                           | 220 +++++++++++++
 test/arreglos-completos.e2e-spec.ts                                              | 468 +++++++++++++++++++++++++++
 test/cierre-etapa-4.e2e-spec.ts                                                  | 491 ++++++++++++++++++++++++++++
 test/entrega-aceptada.e2e-spec.ts                                                | 354 ++++++++++++++++++++
 test/expediente.e2e-spec.ts                                                      | 458 ++++++++++++++++++++++++++
 test/hechos.e2e-spec.ts                                                          | 233 ++++++++++++++
 test/helpers/limpiar-bd.ts                                                       |  17 +
 test/mantenimiento-app.e2e-spec.ts                                               |   5 +-
 test/mi-arriendo.e2e-spec.ts                                                     | 886 +++++++++++++++++++++++++++++++++++++++++++++++++++
 test/pendientes-bk1.e2e-spec.ts                                                  | 514 ++++++++++++++++++++++++++++++
 test/pendientes-inicio.e2e-spec.ts                                               |   7 +
 test/quien-paga-arreglo.e2e-spec.ts                                              | 497 +++++++++++++++++++++++++++++
 test/tareas-diarias.e2e-spec.ts                                                  |   4 +-
 225 files changed, 24538 insertions(+), 543 deletions(-)
```
