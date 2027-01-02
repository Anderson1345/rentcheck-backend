# BK4 — progreso

Estado: EN CURSO

- Inicio: 2027-01-02 02:33 UTC
- Retomada: 2027-01-02 07:29 UTC (segunda sesión)
- Retomada: 2027-01-02 12:29 UTC (tercera sesión)
- Fase actual: termina J6 (agente B) y va la revisión cruzada de J7

| Fase | Estado | Commit |
| --- | --- | --- |
| J0 | hecha y revisada | 1 migración (`20270104000000_bk4j0_etapa_6`), `test/etapa6-cimientos`, `cuenta-portal` ampliada |
| J1 | hecha, revisada y unida | `b3f72ff` a `fbb9768`; e2e `idempotencia-bk4`, `inicio-contrato`, `pendientes-entregas` |
| J2 | hecha, revisada y unida | `037ca03` a `c09c205`; e2e `gasto`, `gasto-resumen`, `gasto-una-conexion` |
| J3 | hecha, revisada y unida | `e03f2e9` a `f7f131f`; 7 e2e `ayudante*` y 2 unitarias |
| J4 | hecha, revisada y unida | `be51fa1` a `aa3e2da`; e2e `opinion*`, `historial-compartido` y 2 unitarias |
| J5 | hecha, revisada y unida | `93f6b96` a `5dc267e`; 2 e2e `tipo-documento*` y 3 unitarias |
| J6 | en curso | |
| J7 | en curso | revisión cruzada de J2, J4 y J6 hecha: `e998524`, `5387841` y cuatro arreglos en J6 |

## Decisiones y pendientes para el reporte

- J0: la identidad por tipo y número exige cambiar el índice único de `Inquilino.cedula` por uno sobre (tipo, número). Va en la única migración: se crea el nuevo antes de quitar el anterior.
- J0: `Conversacion.personas` y `mascota` ya admitían `null` desde BK3; no hizo falta cambiarlas.
- J0: la baja, «mis datos» y la política de las tablas nuevas quedaron hechas aquí y no en J7: sin eso el proyecto no compila.
- J0: un inmueble o una unidad con gastos no se elimina (409 `INMUEBLE_CON_GASTOS`, `UNIDAD_CON_GASTOS`), como con las facturas.
- J0: un intento de pago cancelado queda VENCIDO con `cancelado_en`: el encargo fija cinco estados.
- J0: dos pruebas viejas dependían del reloj y fallaban también en `claude/bk3-etapa-5`: `pagos-por-periodo` (entre las 7 p. m. y la medianoche de Bogotá, con la máquina en UTC) y `valor-maximo` (antes del día 5 de cada mes). Arregladas sin aflojarlas.
- J2: lo que pagó quien vive ahí por un cobro aceptado NO se resta del costo del arreglo, aunque el encargo lo dice: Ingresos ya lo cuenta como recibido y restarlo lo contaría dos veces. Manda la casilla «ningún peso se cuenta dos veces». El resumen muestra ese valor aparte. El descuento del arriendo sí se resta. Va como duda en el reporte.
- J3: a quien ayuda se le pide confirmar siempre el tope legal (409 `CONFIRMA_EL_TOPE_LEGAL`): uno que solo saliera al pasarse dejaría hallar el avalúo probando valores.
- J3: quien ayuda no escribe `datos_recaudo`; salen de lo que ya puso el dueño. En OpenAPI ese campo dejó de ser obligatorio; al dueño se le sigue exigiendo.
- J3: el código para entrar al contrato no le sale nunca a quien ayuda, tampoco al crearlo: lo entrega el dueño. Cambiado en J7: con él se entraba como quien vive ahí a la cédula y a los datos para pagarle al dueño.
- J3: sin marcar por dudosas: arriendo existente, terminación anticipada, cancelar programado, regenerar código, enlaces, historia y desacuerdos.
- J4: retirar una opinión es definitivo. Una que llega después de que salió la otra, dentro de los 60 días, sale de inmediato (riesgo de represalia: duda).
- J4: el historial agrega `en_acuerdo` a los conteos para que cuadren.
- Falta decidir en J6: qué alertas del pago en línea se copian a quien ayuda (`src/ayudante/copiar-alerta.ts`, hoy ninguna) y que lo de prueba no cuente como puntualidad real sin decirlo.
- J5: recibo y paz y salvo siguen SIN documento de identidad: el encargo lo pide, pero `AGENTS.md` dice que la cédula no va en esos PDF. Manda `AGENTS.md`. Va como duda.
- J5: un cuerpo sin `tipo_documento` se valida como siempre; la validación por tipo solo aplica si el tipo llega. El NIT se guarda con guion y dígito.
- J5: quien ya tenía un número de extranjería guardado como cédula (sin tipo) no se puede vincular si ahora le hacen un contrato con «CE»: para el servidor es otra persona. Va como duda.
- J7: la respuesta pública de quien arrienda a una opinión puede traer el nombre de quien vivió ahí: `TEXTO_CON_DATOS` solo mira celular, correo, web y dirección, que es lo que pide el encargo. Va como duda.
- J7: falta correr los recorridos por HTTP, las e2e completas dos veces, OpenAPI, memoria, y escribir `BK4.md` y `BK4-para-la-app.md`.
