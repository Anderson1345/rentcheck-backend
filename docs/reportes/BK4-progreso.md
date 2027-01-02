# BK4 — progreso

Estado: EN CURSO

- Inicio: 2027-01-02 02:33 UTC
- Retomada: 2027-01-02 07:29 UTC (segunda sesión)
- Retomada: 2027-01-02 12:29 UTC (tercera sesión)
- Fase actual: ola 3 (J5 con el agente A, J6 con el agente B)

| Fase | Estado | Commit |
| --- | --- | --- |
| J0 | hecha y revisada | 1 migración (`20270104000000_bk4j0_etapa_6`), `test/etapa6-cimientos`, `cuenta-portal` ampliada |
| J1 | hecha, revisada y unida | `b3f72ff` a `fbb9768`; e2e `idempotencia-bk4`, `inicio-contrato`, `pendientes-entregas` |
| J2 | hecha, revisada y unida | `037ca03` a `c09c205`; e2e `gasto`, `gasto-resumen`, `gasto-una-conexion` |
| J3 | hecha, revisada y unida | `e03f2e9` a `f7f131f`; 7 e2e `ayudante*` y 2 unitarias |
| J4 | hecha, revisada y unida | `be51fa1` a `aa3e2da`; e2e `opinion*`, `historial-compartido` y 2 unitarias |
| J5 | en curso | |
| J6 | en curso | |
| J7 | pendiente | |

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
- J3: el código para entrar al contrato solo le sale a quien ayuda en la respuesta que lo crea. Cambiado al revisar.
- J3: sin marcar por dudosas: arriendo existente, terminación anticipada, cancelar programado, regenerar código, enlaces, historia y desacuerdos.
- J4: retirar una opinión es definitivo. Una que llega después de que salió la otra, dentro de los 60 días, sale de inmediato (riesgo de represalia: duda).
- J4: el historial agrega `en_acuerdo` a los conteos para que cuadren.
- Falta decidir en J6: qué alertas del pago en línea se copian a quien ayuda (`src/ayudante/copiar-alerta.ts`, hoy ninguna) y que lo de prueba no cuente como puntualidad real sin decirlo.
