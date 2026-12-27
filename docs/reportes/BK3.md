# BK3 — Servidor: cabos sueltos y etapa 5 (portal)

Rama `claude/bk3-etapa-5`, desde `main` en `d981da7`. No está fusionada. El encargo es `docs/encargos/bk3/BK3-ENCARGO.md`.

**En corto**
1. Las diez fases (H0 a H9) están hechas, con dos migraciones que solo agregan.
2. La app publicada no pierde nada: ninguna ruta ni campo desaparece y nada de lo que ya existía se vuelve obligatorio.
3. Las e2e completas pasan dos veces seguidas sobre la versión final.
4. El cierre encontró un error que ya estaba en `main`: dos peticiones a la vez podían hacer dos «originales» del mismo contrato. Está arreglado.
5. Hay cinco dudas para decidir en la sección h.

## a) Qué quedó por fase

| Fase | Commits | Migración | Pruebas nuevas |
|---|---|---|---|
| H0 Cimientos | `23c124d` `593219d` | `20270102000000_bk3h0_portal` | `portal-cimientos` |
| H1 Cabos sueltos | `708e36b` `8522267` `7acc9e0` `c56a344` `0a4148e` `8e7bfe5` `25805ad` | — | `perdonar-cobro`, `una-conexion`, `valor-maximo`, `quitar-fechas`, `invitacion-anulada`; unitaria `pago-swagger` |
| H2 Publicar | `7a1ae00` `11a46f1` `aac63b6` `2fa4539` `eb08dfa` `74f8492` | — | `anuncio`, `anuncio-fotos`, `anuncio-cierre`; unitarias de `src/anuncio` y `quitar-ubicacion` |
| H3 Página, letrero y reportes | `1f503b6` `69803e8` `e56a084` | — | `pagina-anuncio`, `letrero`, `reporte`, `bloqueo` |
| H4 Buscar, comparar y guardar | `d87fc84` `b7a9a26` `3df2bb9` | `20270103000000_bk3h4_indices` | `portal-buscar`, `portal-reglas`, `portal-rendimiento`, `portal-guardados` |
| H5 Conversaciones y visitas | `c49f0da` `1a8d28f` `08cc6ec` | — | `conversacion`, `conversacion-privacidad`, `conversacion-una-conexion`, `visita` |
| H6 Avísame, entender e historia | `14f6f7f` `fcffaeb` `99bbd69` `420edb9` | — | `avisame`, `avisame-regla`, `entender`, `historia-lugar`; unitarias `entender-texto`, `con-ia`, `tema-arreglo` |
| H7 Del anuncio al contrato | `0252e79` `92db232` | — | `conversacion-contrato`, `conversacion-contrato-una-conexion`, `anuncio-contrato`; unitaria `cerrar-al-crear` |
| H8 Datos, política y limpieza | `a6595fd` `68a58b4` `6eaa4ed` `d87e629` `17fa409` `d9d4adc` | — | `cuenta-portal`, `-carreras`, `-bloqueos`, `-una-conexion`, `tareas-portal`, `limpieza-portal`; unitaria `tablas-de-la-persona` |
| H9 Cierre | `1ae8b73` `c9a17c6` `916afca` `3e98f70` `63cc3e1` y los de documentos | — | `cruces-portal`, `cruce-contrato`, `cuenta-cerrada-en-camino`, `portal-hechos`, `documentos-a-la-vez` |

Las migraciones no traen `UPDATE`, `DELETE`, `DROP` ni `ALTER COLUMN`. Lo que apunta a algo con valor legal usa `RESTRICT`.

## b) Salida de las comprobaciones

```
npx prisma generate      sin errores        2 s
npx tsc --noEmit         sin errores       20 s
npm run lint             sin errores       51 s
npm run build            sin errores       17 s
npx jest                 Test Suites: 150 passed, 150 total
                         Tests:       2027 passed, 2027 total
                         Time:        55.166 s
```

Las e2e se corrieron en tres partes a la vez (`--shard`), cada una en su carpeta, con su propia base y su propio almacén. Entre corridas se cambió qué parte iba en cada carpeta.

```
Corrida 1 (4,1 minutos)
  Parte 1   Test Suites: 46 passed, 46 total   Tests: 554 passed, 554 total   240.141 s
  Parte 2   Test Suites: 45 passed, 45 total   Tests: 558 passed, 558 total   242.965 s
  Parte 3   Test Suites: 45 passed, 45 total   Tests: 568 passed, 568 total   235.654 s
  Total     136 archivos, 1.680 pruebas, 0 fallos

Corrida 2 (4,5 minutos)
  Parte 1   Test Suites: 46 passed, 46 total   Tests: 554 passed, 554 total   267.263 s
  Parte 2   Test Suites: 45 passed, 45 total   Tests: 558 passed, 558 total   262.553 s
  Parte 3   Test Suites: 45 passed, 45 total   Tests: 568 passed, 568 total   258.862 s
  Total     136 archivos, 1.680 pruebas, 0 fallos
```

Hubo antes otras dos corridas, sobre versiones anteriores del código:
- Una con 1.676 pruebas, todas bien.
- Otra con 1 fallo de 1.679: `documentos-contrato › regenerar en paralelo no duplica documentos`. Era un error real (sección g, punto 1). Por eso las dos de arriba se hicieron después de arreglarlo.

**`avisos-celular` a cinco horas de Bogotá**, con el reloj puesto por `RELOJ_SIMULADO`: a las 3, 8, 12, 16 y 22, 18 de 18 cada vez.

**Roturas a propósito.** Se dañó la regla central de cada fase, una por una, y se revirtió. Todas las detecta una prueba:

| Fase | Qué se dañó | Fallan |
|---|---|---|
| H1 | Perdonar el valor completo y no lo que falta | 4 de 9 en `perdonar-cobro` |
| H2 | El barrio sale sin revisar si trae un celular o una dirección | 1 de 28 en `anuncio` |
| H3 | Ocultar con dos reportes y no con tres | 7 de 22 en `reporte` |
| H4 | La búsqueda da un poco más de 15 días que la regla | 29 de 35 en `portal-reglas` |
| H5 | El lugar se ve sin la visita confirmada | 12 de 38 en `conversacion-privacidad` y `visita` |
| H6 | Avisar también lo que ya estaba publicado | 1 de 19 en `avisame` |
| H7 | Un arriendo que ya existía no cierra el anuncio | 4 de 16 en `anuncio-contrato` |
| H8 | La baja no borra las búsquedas | 2 de 15 en `cuenta-portal` |
| H9 | Quien preguntó ve un contrato que no es para su cuenta | 2 de 6 en `cruce-contrato` |

## c) Casillas de «se acepta cuando»

| Fase | Casilla | | Prueba que la demuestra |
|---|---|---|---|
| H1 | Perdonar y pagar a la vez: gana uno, y pagado + perdonado = total | ✔ | `perdonar-cobro` › «perdonar y pagar a la vez: gana uno…» |
| H1 | Ingresos no cambia al perdonar | ✔ | `perdonar-cobro` › «perdona lo que falta: … Ingresos no cambia» |
| H1 | `avisos-celular` pasa en las cinco horas | ✔ | Sección b |
| H2 | Nada de R16 en el cuerpo público | ✔ | `anuncio` › «ni en las llaves ni en los valores, publicado o sin publicar» |
| H2 | Cambiar el arriendo cambia el anuncio | ✔ | `anuncio` › «cambiar el arriendo cambia el anuncio sin tocarlo» |
| H2 | Dos publicaciones a la vez dejan una | ✔ | `anuncio` › «dos publicaciones a la vez dejan uno» |
| H2 | Una foto con GPS sale sin GPS y con su orientación | ✔ | `anuncio-fotos` › «una foto con GPS queda sin GPS…»; unitaria `quitar-ubicacion` |
| H3 | El HTML no trae nada de R16 | ✔ | `pagina-anuncio` › «no trae nada privado…» |
| H3 | Dos graves no ocultan; tres de la misma persona o sin correo comprobado tampoco | ✔ | `reporte` › los tres primeros de «cuándo se oculta solo» |
| H3 | El QR lleva a la página correcta | ✔ | `letrero` › «el QR se lee y abre la página de ese anuncio» |
| H4 | Buscar sin sesión y sin nada de R16 | ✔ | `portal-buscar` › «sin sesión: busca, abre y compara…» |
| H4 | 5.000 anuncios en menos de 150 ms, sin una consulta por anuncio | ✔ | `portal-rendimiento`; `portal-buscar` › «no hace más consultas con 20 anuncios que con dos» |
| H4 | Pasar de página mientras alguien publica | ✔ | `portal-buscar` › «por … mientras alguien publica: nada se repite ni se salta» |
| H5 | La dirección no sale antes de confirmar | ✔ | `conversacion-privacidad` › «quien busca ve el lugar solo mientras la visita está confirmada, en todas las rutas, alertas y hechos» |
| H5 | Escoger de una propuesta reemplazada da 409 | ✔ | `visita` › «escoger y reemplazar a la vez…»; recorrido 1 |
| H5 | Lo ajeno no se lee y un bloqueado no escribe | ✔ | `conversacion` › «lo ajeno, lo inexistente y lo del otro lado…» y «bloqueos» |
| H5 | Doble toque deja un mensaje | ✔ | `conversacion` › «doble toque en enviar deja un solo mensaje…» |
| H6 | El texto de un arreglo no aparece en la historia | ✔ | `historia-lugar` › «un texto con nombre, cédula o celular no aparece de ninguna forma…» |
| H6 | Guardar no avisa lo que ya estaba | ✔ | `avisame` › «guardar una búsqueda no avisa lo que ya estaba publicado…» |
| H6 | Con la IA apagada, `entender` responde | ✔ | `entender` › «responde con lo que entendió la función…» |
| H7 | Todos los lugares donde nace un contrato cierran el anuncio | ✔ | Unitaria `cerrar-al-crear` y `anuncio-contrato` (lista abajo) |
| H7 | Publicar y crear el contrato a la vez | ✔ | `anuncio-contrato` › «a la vez» (los dos órdenes) |
| H7 | Quien no preguntó no puede aceptar | ✔ | `conversacion-contrato` › «quien no preguntó no puede aceptar, aunque sepa la cédula…» |
| H8 | Falla si una tabla nueva no está en «mis datos» y en la baja | ✔ | `tablas-de-la-persona.spec` y `cuenta-portal` › «lo que promete el mapa es cierto en cada tabla» |
| H8 | Correr dos veces las tareas no repite avisos | ✔ | `tareas-portal` › «… correrlas dos veces, o al día siguiente, no repite ningún aviso» |

**Dónde se crea un `Contrato`:** solo en dos archivos, y los dos llaman a `alCrearContrato`. La unitaria falla si aparece otro.
1. `src/contrato/contrato.service.ts`: `POST /contratos`.
2. `src/contrato/arriendo-existente.service.ts`: `POST /contratos/existente` y la invitación de «Mi arriendo» que se acepta.

**`EXPLAIN ANALYZE` con 5.000 anuncios de mentira** (líneas largas cortadas):

Todos, los más nuevos: **34.911 ms**.
```
Sort (actual time=34.797..34.802 rows=21 loops=1)
  Sort Key: encontrados_1.llave DESC, encontrados_1.id
  Sort Method: quicksort  Memory: 26kB
  CTE encontrados
    ->  Nested Loop Anti Join (actual time=3.193..33.159 rows=5000 loops=1)
          ->  Nested Loop (actual time=3.191..28.482 rows=5000 loops=1)
                ->  Hash Semi Join (actual time=3.183..22.934 rows=5000 loops=1)
                      Hash Cond: (u.id = f.unidad_id)
                      Join Filter: (starts_with(f.ruta, (((('inmuebles/'::text || ("Inmueble".id)::text) || '/unidades/'::text) || (u.id)::text) || '/…
                      Rows Removed by Join Filter: 365
                      ->  Nested Loop (actual time=0.014..6.845 rows=5000 loops=1)
                            ->  Seq Scan on "Unidad" u (actual time=0.007..1.325 rows=5000 loops=1)
                                  Filter: ((metros_cuadrados IS NOT NULL) AND (administracion IS NOT NULL) AND (respaldo_pedido IS NOT NULL) AND (disp…
                            ->  Index Only Scan using "Inmueble_pkey" on "Inmueble" (actual time=0.001..0.001 rows=1 loops=5000)
                                  Index Cond: (id = u.inmueble_id)
                                  Heap Fetches: 5000
                      ->  Hash (actual time=3.143..3.143 rows=9960 loops=1)
                            Buckets: 16384  Batches: 1  Memory Usage: 1767kB
                            ->  Seq Scan on "FotoUnidad" f (actual time=0.006..1.864 rows=9960 loops=1)
                                  Filter: ((retirada_en IS NULL) AND visible AND (sin_ubicacion_en IS NOT NULL))
                      SubPlan 3
                        ->  Bitmap Heap Scan on "Contrato" h (actual time=0.001..0.001 rows=0 loops=4998)
                              Recheck Cond: (unidad_id = u.id)
                              Filter: ((estado <> ALL ('{PROGRAMADO,CANCELADO}'::"EstadoContrato"[])) AND (fecha_inicio <= ((f.tomada_en AT TIME ZONE …
                              Rows Removed by Filter: 1
                              Heap Blocks: exact=3417
                              ->  Bitmap Index Scan on "Contrato_unidad_id_estado_idx" (actual time=0.001..0.001 rows=1 loops=4998)
                                    Index Cond: (unidad_id = u.id)
                ->  Index Scan using "Anuncio_unidad_id_idx" on "Anuncio" a (actual time=0.001..0.001 rows=1 loops=5000)
                      Index Cond: (unidad_id = u.id)
                      Filter: ((oculto_en IS NULL) AND (confirmado_en > '2026-12-12 05:59:40.514+00'::timestamp with time zone) AND (estado = 'PUBLICA…
          ->  Index Scan using "Contrato_unidad_id_estado_idx" on "Contrato" c (actual time=0.001..0.001 rows=0 loops=5000)
                Index Cond: (unidad_id = u.id)
                Filter: ((estado = 'PROGRAMADO'::"EstadoContrato") OR ((estado = 'ACTIVO'::"EstadoContrato") AND ("terminacionAnticipadaConfirmadaEn" …
                Rows Removed by Filter: 1
                SubPlan 1
                  ->  Index Scan using "AvisoNoRenovacion_contrato_id_key" on "AvisoNoRenovacion" av (never executed)
                        Index Cond: (contrato_id = c.id)
                        Filter: (cancelado_en IS NULL)
  ->  Nested Loop Left Join (actual time=34.787..34.791 rows=21 loops=1)
        ->  Aggregate (actual time=34.315..34.315 rows=1 loops=1)
              ->  CTE Scan on encontrados (actual time=3.195..33.999 rows=5000 loops=1)
        ->  Limit (actual time=0.468..0.470 rows=21 loops=1)
              ->  Sort (actual time=0.467..0.468 rows=21 loops=1)
                    Sort Key: encontrados_1.llave DESC, encontrados_1.id
                    Sort Method: top-N heapsort  Memory: 27kB
                    ->  CTE Scan on encontrados encontrados_1 (actual time=0.001..0.239 rows=5000 loops=1)
Planning Time: 0.853 ms
Execution Time: 34.911 ms
(encontrados: 5000)
```
Bogotá, dos zonas y un máximo, por precio: **20.412 ms**.
```
Sort (actual time=20.329..20.334 rows=21 loops=1)
  Sort Key: encontrados_1.llave, encontrados_1.id
  Sort Method: quicksort  Memory: 26kB
  CTE encontrados
    ->  Nested Loop Anti Join (actual time=3.117..20.143 rows=473 loops=1)
          ->  Nested Loop (actual time=3.112..19.597 rows=473 loops=1)
                ->  Hash Semi Join (actual time=3.105..18.925 rows=473 loops=1)
                      Hash Cond: (u.id = f.unidad_id)
                      Join Filter: (starts_with(f.ruta, (((('inmuebles/'::text || (i.id)::text) || '/unidades/'::text) || (u.id)::text) || '/ficha/'::…
                      Rows Removed by Join Filter: 40
                      ->  Nested Loop (actual time=0.047..14.363 rows=473 loops=1)
                            ->  Seq Scan on "Unidad" u (actual time=0.009..1.345 rows=2907 loops=1)
                                  Filter: ((metros_cuadrados IS NOT NULL) AND (administracion IS NOT NULL) AND (respaldo_pedido IS NOT NULL) AND (disp…
                                  Rows Removed by Filter: 2093
                            ->  Subquery Scan on i (actual time=0.004..0.004 rows=0 loops=2907)
                                  Filter: ((regexp_replace(lower(btrim(regexp_replace(regexp_replace(NORMALIZE(i.ciudad, NFKD), '[\u0300-\u036f]'::tex…
                                  Rows Removed by Filter: 1
                                  ->  Index Scan using "Inmueble_pkey" on "Inmueble" (actual time=0.001..0.001 rows=1 loops=2907)
                                        Index Cond: (id = u.inmueble_id)
                      ->  Hash (actual time=3.023..3.024 rows=9960 loops=1)
                            Buckets: 16384  Batches: 1  Memory Usage: 1767kB
                            ->  Seq Scan on "FotoUnidad" f (actual time=0.006..1.711 rows=9960 loops=1)
                                  Filter: ((retirada_en IS NULL) AND visible AND (sin_ubicacion_en IS NOT NULL))
                      SubPlan 3
                        ->  Bitmap Heap Scan on "Contrato" h (actual time=0.002..0.002 rows=0 loops=473)
                              Recheck Cond: (unidad_id = u.id)
                              Filter: ((estado <> ALL ('{PROGRAMADO,CANCELADO}'::"EstadoContrato"[])) AND (fecha_inicio <= ((f.tomada_en AT TIME ZONE …
                              Rows Removed by Filter: 1
                              Heap Blocks: exact=338
                              ->  Bitmap Index Scan on "Contrato_unidad_id_estado_idx" (actual time=0.001..0.001 rows=1 loops=473)
                                    Index Cond: (unidad_id = u.id)
                ->  Index Scan using "Anuncio_unidad_id_idx" on "Anuncio" a (actual time=0.001..0.001 rows=1 loops=473)
                      Index Cond: (unidad_id = u.id)
                      Filter: ((oculto_en IS NULL) AND (confirmado_en > '2026-12-12 05:59:40.514+00'::timestamp with time zone) AND (estado = 'PUBLICA…
          ->  Index Scan using "Contrato_unidad_id_estado_idx" on "Contrato" c (actual time=0.001..0.001 rows=0 loops=473)
                Index Cond: (unidad_id = u.id)
                Filter: ((estado = 'PROGRAMADO'::"EstadoContrato") OR ((estado = 'ACTIVO'::"EstadoContrato") AND ("terminacionAnticipadaConfirmadaEn" …
                Rows Removed by Filter: 1
                SubPlan 1
                  ->  Index Scan using "AvisoNoRenovacion_contrato_id_key" on "AvisoNoRenovacion" av (never executed)
                        Index Cond: (contrato_id = c.id)
                        Filter: (cancelado_en IS NULL)
  ->  Nested Loop Left Join (actual time=20.318..20.322 rows=21 loops=1)
        ->  Aggregate (actual time=20.259..20.259 rows=1 loops=1)
              ->  CTE Scan on encontrados (actual time=3.119..20.224 rows=473 loops=1)
        ->  Limit (actual time=0.057..0.059 rows=21 loops=1)
              ->  Sort (actual time=0.057..0.057 rows=21 loops=1)
                    Sort Key: encontrados_1.llave, encontrados_1.id
                    Sort Method: top-N heapsort  Memory: 27kB
                    ->  CTE Scan on encontrados encontrados_1 (actual time=0.001..0.022 rows=473 loops=1)
Planning Time: 0.909 ms
Execution Time: 20.412 ms
(encontrados: 473)
```

## d) Recorridos completos por HTTP

Con el servidor compilado y su propia base. Son 51 comprobaciones, todas bien. Para no esperar días, la fecha de confirmación del anuncio y el correo comprobado se pusieron directo en la base; lo demás pasó por la API. Los valores están en centavos y los datos son inventados.

```
## 1. Publicar, buscar, preguntar, visita, contrato y aceptar
OK  publicar sin la ficha → {"s":409,"codigo":"ANUNCIO_INCOMPLETO","faltan":["piso","amoblado","parqueadero","administracion","servicios_incluidos","respaldo_pedido","disponible_desde","fotos"]}
OK  ya no falta nada → []
OK  una descripción con celular → 400 TEXTO_CON_DATOS
OK  publicar → {"s":201,"situacion":"VISIBLE","total":153000000}
OK  buscar sin cuenta → {"s":200,"encontrados":11,"privado":[]}
OK  ver el anuncio, sin datos privados → {"s":200,"privado":[]}
OK  página pública, sin datos privados → {"s":200,"bytes":4537}
OK  foto de la página → {"s":200,"tipo":"image/png"}
OK  letrero → {"s":200,"bytes":4016}
OK  preguntar sin cuenta → 401 NO_AUTENTICADO
OK  preguntar, y el doble toque es la misma → {"s":201,"otra":201,"misma":true}
OK  quien arrienda la lee; sin el celular de quien busca → {"s":200,"toca":"RESPONDER","mensajes":1}
OK  otro arrendador → 404 NO_ENCONTRADO
OK  aviso de no pagar → {"aviso_no_pagues":true}
OK  proponer visita → {"s":201,"estado":"PROPUESTA"}
OK  antes de confirmar no se ve dónde es ni quién recibe → {"lugar":null,"toca":"ESCOGER_HORARIO"}
OK  escoger de una propuesta reemplazada → 409 VISITA_YA_CAMBIO
OK  confirmar: ahora sí ve la dirección → {"s":200,"estado":"CONFIRMADA","lugar":{"direccion":"Transversal 77 # 131-29 Interior 4","ciudad":"Bogotá","nombre":"El de Gertrudis 1","recibe":"Eustaquio, el de la portería"}}
OK  contrato lleno → {"s":200,"faltan":["nombre_completo","cedula","dia_pago","forma_pago","datos_recaudo","fecha_inicio","fecha_fin"]}
OK  crear el contrato unido → {"s":201,"estado":"ACTIVO"}
OK  quien busca ve el contrato y su PDF → {"s":200,"llaves":["id","estado","aceptado_en","tipo_plantilla","canon_centavos","deposito_centavos","dia_pago","fecha_inicio","fecha_fin","documento"]}
OK  aceptar con otra cédula → 404 NO_ENCONTRADO
OK  aceptar sin haber preguntado, con la cédula correcta → 404 NO_ENCONTRADO
OK  aceptar → {"s":200}
OK  el arriendo está en su cuenta → {"s":200}
OK  la página dice «Ya se arrendó» → {"s":200}
OK  ya no sale al buscar
OK  publicar otra vez, ocupada → 409 UNIDAD_OCUPADA

## 2. Un anuncio que vence y se renueva
OK  dos días antes avisa una sola vez, con las tareas corridas dos veces → {"s":[200,200],"alertas":[{"tipo":"ANUNCIO_POR_CONFIRMAR","mensaje":"¿«El de Gertrudis 2» sigue libre? Confírmalo antes del 28/12/2026 para que tu anuncio se siga viendo."}]}
OK  a los 15 días se esconde → {"situacion":"POR_CONFIRMAR"}
OK  quien busca no lo ve; la página no dice por qué → {"portal":"404 NO_ENCONTRADO","pagina":200}
OK  «sigue libre» lo devuelve → {"situacion":"VISIBLE","portal":200}

## 3. Reportes que ocultan
OK  dos graves con correo comprobado, uno sin comprobar y uno repetido no ocultan → {"s":[201,201,200,201],"situacion":"VISIBLE"}
OK  el tercero con correo comprobado lo oculta → {"s":201,"situacion":"EN_REVISION"}
OK  ya no se ve → 404 NO_ENCONTRADO
OK  una sola explicación → ["201","409 EXPLICACION_YA_ENVIADA"]
OK  revisar sin el secreto → 401 NO_AUTENTICADO
OK  la lista no dice quién reportó → {"cuantos":4}
OK  descartados: vuelve a verse → {"s":409,"situacion":"VISIBLE"}

## 4. Una búsqueda guardada que avisa
OK  guardar no avisa lo que ya estaba → {"s":201}
OK  uno que no cumple no avisa
OK  uno que cumple avisa, sin valores ni direcciones → [["BUSQUEDA_CON_ANUNCIOS","Hay un lugar como el que buscas. Ábrelo para verlo."]]
OK  pausar y activar no repite
OK  bajar el precio sí avisa → {"s":200,"avisos":2}
OK  dilo con tus palabras, con la IA apagada → {"filtros":{"zonas":["Teusaquillo"],"maximo_centavos":150000000,"tipo":"APARTAMENTO","mascotas":true},"no_entendido":[],"ia":{"usada":false}}

## 5. «Ya existe» cierra el anuncio
OK  registrar el arriendo que ya existía → {"s":201}
OK  el anuncio queda cerrado → {"estado":"CERRADO","motivo_cierre":"SE_ARRENDO"}
OK  persona 1: conversación cerrada, un aviso y sin contrato ajeno → {"estado":"CERRADA","motivo":"SE_ARRENDO","avisos":1}
OK  persona 2: conversación cerrada, un aviso y sin contrato ajeno → {"estado":"CERRADA","motivo":"SE_ARRENDO","avisos":1}
OK  cerrada: no se puede escribir → 409 NO_PUEDES_ESCRIBIR
OK  en guardados dice «Ya se arrendó»

Comprobaciones: 51 bien, 0 mal
```

- En el recorrido 3, el 409 del final es correcto: descartar un reporte grave resuelve juntos los demás graves del mismo anuncio, y el siguiente ya estaba revisado.
- Los mismos 51 puntos pasan con el servidor limitado a **una** conexión a la base.

## e) Memoria y conexiones

Servidor compilado, `--max-old-space-size=300`, 2.000 peticiones con 20 a la vez: búsquedas, zonas, detalle, historia, comparar, página pública, foto, letrero, mensajes, listas, panel, entender y guardados. Ninguna falló.

| | Al arrancar | Pico | Después de otras 2.000 |
|---|---|---|---|
| Medición 1 | 255 MB | 317 MB | 297 MB |
| Medición 2, versión final | 298 MB | **384 MB** | 379 MB |

- **Límite: 420 MB.** Cumple, y no crece con más peticiones. El margen en la peor medición es de 36 MB: conviene mirar la gráfica de Render los primeros días.
- **Conexiones:** nunca pasó de 7, que es el grupo que usa Render. Ninguna transacción quedó detenida.
- **Demora** (medición 2, con las e2e corriendo al lado): mediana 81 ms, 95 % en 177 ms o menos, máxima 397 ms.
- Con una sola conexión y 600 peticiones, ninguna se quedó esperando (máxima 391 ms).

## f) OpenAPI contra `main`

Se compiló `main` aparte y se compararon los dos JSON campo por campo.

| | `main` | BK3 |
|---|---|---|
| Rutas | 248 | 300 |
| Operaciones | 280 | 339 |
| Esquemas | 457 | 553 |

- **Perdido:** nada. Ni rutas, ni parámetros, ni campos, ni valores de una lista, ni respuestas.
- **Obligatorio de nuevo en lo que ya existía:** nada.
- **Agregado a lo que ya existía:** `portal` en capacidades; `matricula_arrendador` en el perfil; `localidad` en el inmueble; `ascensor`, `miniatura` y `mostrar_habitada` en la ficha; `conversacion_id` en `POST /contratos`; `perdonado_*` en los cobros; lo del portal en «mis datos». `POST /pagos` ahora documenta tres campos que ya aceptaba.
- **Valores nuevos en listas que ya existían:** 16 tipos de alerta, dos destinos de alerta (`CONVERSACION`, `ANUNCIO`), el grupo de avisos `MENSAJES`, el estado de cobro `PERDONADO` y 14 tipos de hecho.

El JSON está en `docs/reportes/openapi-bk3.json` y es idéntico al que entrega el servidor. Fuera de Swagger: `GET /a/:codigo`, `GET /a/:codigo/foto`, `GET /interno/reportes` y `POST /interno/reportes/:id/resolver`.

## g) Errores encontrados y corregidos en el cierre

1. **Dos «originales» del mismo contrato.** Ya pasaba en `main`. Entre guardar el PDF y anotar su ruta, el contrato parecía corregido; otra petición en ese instante hacía un segundo original. Ahora esos dos pasos van en cola por contrato. `test/documentos-a-la-vez` lo reproduce siempre sin el arreglo.
2. **El contrato de otra persona.** Si quien arrienda unía la conversación a un contrato hecho a nombre de alguien más, quien preguntó podía ver ese PDF, con nombre y cédula. Ahora solo lo ve si lo podría aceptar.
3. **Contrato en una cuenta cerrada.** Si la baja terminaba mientras se creaba o se vinculaba un contrato, este quedaba en una cuenta cerrada. Ahora responde 404 y no queda nada.
4. **Datos que revivían.** Un cambio de perfil, una foto de la cédula o una foto de la ficha que venían en camino se guardaban después de la baja. Ya no.
5. **Eliminar una unidad mientras alguien pregunta o le hacen un contrato.** Ahora espera y responde 409.
6. **Reportar mientras la limpieza borra la conversación, o mientras se elimina la unidad.** El reporte queda sin la conversación, o responde 404.
7. **Una prueba que no existía.** `test/hechos` dejaba por fuera los hechos del portal y nombraba `portal-hechos`, que nadie había escrito. Ya está, y confirma que ningún hecho lleva nombres, textos, celulares ni direcciones.

Los puntos 2 a 6 salieron de la revisión cruzada de los dos agentes. El 1 y el 7, de la verificación final.

## h) Diferencias con el encargo, decisiones y dudas

**Diferencias**
- El encargo permite una migración por fase; solo hicieron falta dos (H0 y H4).
- `docs/encargos/bk3/nube/almacen-falso.mjs` cambió en 7 líneas, aunque la carpeta es de solo lectura: el almacén de mentira no sabía firmar en lote, que es lo que pide H4.
- El punto 1 de la sección g toca código anterior a BK3. Se arregló porque la aceptación desde la conversación depende de cuál es la última versión del contrato.
- Las e2e se partieron en tres carpetas para tardar menos. Son las mismas pruebas.

**Pruebas viejas que cambiaron, y por qué**

| Prueba | Por qué |
|---|---|
| `alertas-feed` | Cuenta exacta de rutas, operaciones y esquemas, y los dos destinos nuevos |
| `capacidades`, `verificacion-correo` | La respuesta trae `portal` |
| `hechos` | Los tipos del portal los recorre `portal-hechos` |
| `tareas-diarias` | Tres tareas nuevas en la lista exacta |
| `avisos-celular` | Lo pide H1; además, el grupo `MENSAJES` |
| `politica-html` (unitaria) | Solo se agregó una prueba |

**Fechas que `null` quita (H1, punto 4).** Cambiaron `avisado_el` y `arreglado_el` de un daño de «Mi arriendo». El día de la visita de un arreglo (`visita_en`) ya se podía quitar; ahora tiene prueba.

**Valor máximo de un arriendo (H1, punto 7).** No se cambió. Un valor mayor da 400 con el máximo en todos los campos de dinero (`test/valor-maximo`).
- *Qué habría que tocar:* 22 columnas de 32 bits en 13 tablas; el tope `MAX_CENTAVOS_INT`, que se usa en 20 archivos; y convertir a número cada valor leído, porque Prisma devuelve `BigInt` y eso no se puede pasar a JSON. Las sumas no son problema: se hacen en JavaScript, y no hay ninguna suma de dinero en la base.
- *Recomendación:* no hacerlo todavía. $21.474.836 al mes alcanza para casi toda vivienda. Si llegan locales o bodegas por encima, hacerlo en una entrega aparte: cambiar el tipo reescribe esas tablas, y hay que probar todo lo que lee dinero.

**Decisiones**
- «Ya se arrendó» se dice solo si lo cerró un contrato. Uno quitado o cerrado por reportes dice «Ahora no está disponible».
- «Terminó con paz y salvo» en la historia es sí o nada, nunca «no»: no se da a entender una deuda.
- Confirmar «sigue libre» dos veces el mismo día cuenta una sola.
- La cédula del contrato equivocada y los códigos comparten el mismo tope de intentos.
- El recordatorio de la visita se crea a las 00:05 y llega al celular a las 7.

**Dudas para Jesús**
1. ¿Para un local o un parqueadero se pregunta cuántos van a vivir y si hay mascota? Hoy se piden los mismos datos que en vivienda.
2. ¿Quién va a revisar los reportes, y cada cuánto? Un anuncio oculto espera hasta que alguien responda por las rutas internas; no hay pantalla.
3. La política sigue como borrador. Una persona que sepa de leyes debe leer lo nuevo: qué es público en un anuncio y los 12 meses de las conversaciones.
4. La matrícula de arrendador se pide desde el sexto contrato de vivienda (Ley 820, art. 28). Conviene confirmar ese texto con la misma persona.
5. `test/idempotencia` («un error de validación de negocio…») falla entre las 7 p. m. y la medianoche de Bogotá si la máquina está en hora UTC: su «ayer» usa la hora de la máquina. Ya pasaba en `main` y no se cambió. ¿Se arregla en la próxima entrega?

## i) Qué falta

- Del encargo, nada del servidor. Las pantallas son EA3; lo que necesitan está en `docs/reportes/BK3-para-la-app.md`.
- No se probó contra Supabase, Render, Expo ni un proveedor de IA de verdad: el encargo no lo permite. Con el almacén real falta comprobar la firma en lote y la foto por flujo.
- No se midió con datos reales; los 5.000 anuncios son inventados.

## j) Qué debe hacer Jesús

**Antes de publicar**
1. Leer las dudas de la sección h.
2. Decidir si el portal sale encendido. **Si `PORTAL_ACTIVO` no está, el portal queda activo.** Para publicar el servidor sin mostrarlo todavía, pon `PORTAL_ACTIVO=no` en Render antes del despliegue.
3. Comprobar en Render `URL_PUBLICA_BACKEND` (la usan el QR del letrero y la página pública) y `TAREAS_SECRET` (protege la revisión de reportes). Ninguna es nueva.
4. Fusionar `claude/bk3-etapa-5`. Las ramas `claude/bk3-a` y `claude/bk3-b` ya están unidas y no hacen falta.

**Al publicar**
- Render aplica las dos migraciones. No cambian filas. La segunda crea dos índices, sobre `Contrato` y `SolicitudMantenimiento`: mientras se crean no se puede escribir en esas tablas; con pocos datos es un instante.

**Después de publicar**
1. `GET /auth/capacidades` debe traer `portal.activo` como lo decidiste.
2. Comprobar que sigan activos los dos llamados diarios: `POST /interno/tareas-diarias` (00:05) y `POST /interno/despachar-avisos` (en la mañana). De ahí salen «¿sigue libre?», el recordatorio de visita, el aviso de una vez al día y la limpieza.
3. Con el portal encendido: publicar un anuncio de prueba, abrir `/a/<codigo>` desde un celular, compartirlo por WhatsApp para ver la foto y leer el QR del letrero.
4. Revisar `GET /interno/reportes` con el encabezado `X-Tareas-Secret` cada cierto tiempo.
5. Mirar la memoria en Render los primeros días.
6. La política pasa a la versión `2026-12-27`: la app debe pedir que se acepte de nuevo.
