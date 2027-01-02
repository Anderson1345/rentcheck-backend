# BK4 — progreso

Estado: EN CURSO

- Inicio: 2027-01-02 02:33 UTC
- Retomada: 2027-01-02 07:29 UTC (segunda sesión)
- Fase actual: ola 2 (J3 con el agente A, J4 con el agente B)

| Fase | Estado | Commit |
| --- | --- | --- |
| J0 | hecha y revisada | 1 migración (`20270104000000_bk4j0_etapa_6`), `test/etapa6-cimientos`, `cuenta-portal` ampliada |
| J1 | hecha, revisada y unida | `b3f72ff` a `fbb9768`; e2e `idempotencia-bk4`, `inicio-contrato`, `pendientes-entregas` |
| J2 | hecha, revisada y unida | `037ca03` a `c09c205`; e2e `gasto`, `gasto-resumen`, `gasto-una-conexion` |
| J3 | en curso | |
| J4 | en curso | |
| J5 | pendiente | |
| J6 | pendiente | |
| J7 | pendiente | |

## Decisiones y pendientes para el reporte

- J0: la identidad por tipo y número exige cambiar el índice único de `Inquilino.cedula` por uno sobre (tipo, número). Va en la única migración: se crea el nuevo antes de quitar el anterior.
- J0: `Conversacion.personas` y `mascota` ya admitían `null` desde BK3; no hizo falta cambiarlas.
- J0: la baja, «mis datos» y la política de las tablas nuevas quedaron hechas aquí y no en J7: sin eso el proyecto no compila.
- J0: un inmueble o una unidad con gastos no se elimina (409 `INMUEBLE_CON_GASTOS`, `UNIDAD_CON_GASTOS`), como con las facturas.
- J0: un intento de pago cancelado queda VENCIDO con `cancelado_en`: el encargo fija cinco estados.
- J0: dos pruebas viejas dependían del reloj y fallaban también en `claude/bk3-etapa-5`: `pagos-por-periodo` (entre las 7 p. m. y la medianoche de Bogotá, con la máquina en UTC) y `valor-maximo` (antes del día 5 de cada mes). Arregladas sin aflojarlas.
- J2: lo que pagó quien vive ahí por un cobro aceptado NO se resta del costo del arreglo, aunque el encargo lo dice: Ingresos ya lo cuenta como recibido y restarlo lo contaría dos veces. Manda la casilla «ningún peso se cuenta dos veces». El resumen muestra ese valor aparte. El descuento del arriendo sí se resta. Va como duda en el reporte.
