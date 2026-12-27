# BK3 — progreso

Estado: TERMINADO

- Inicio: 2026-12-26 16:53 UTC
- Fase actual: ninguna. El reporte es docs/reportes/BK3.md
- Retomado: 2026-12-26 19:52 UTC, 2026-12-27 00:53 UTC, 2026-12-27 05:53 UTC

| Fase | Estado | Commit |
| --- | --- | --- |
| H0 | hecha | 1 migración (`20270102000000_bk3h0_portal`), `test/portal-cimientos` |
| H1 | hecha y revisada | `708e36b`…`25805ad`, `test/perdonar-cobro`, `una-conexion`, `valor-maximo`, `quitar-fechas`, `invitacion-anulada` |
| H2 | hecha y revisada | `7a1ae00`…`74f8492`, `test/anuncio*` |
| H3 | hecha y revisada | `1f503b6`, `69803e8`, `test/pagina-anuncio`, `letrero`, `reporte`, `bloqueo` |
| H4 | hecha y revisada | `d87fc84`, `b7a9a26`, migración `20270103000000_bk3h4_indices`, `test/portal-*` |
| H5 | hecha y revisada | `c49f0da`, `1a8d28f`, `test/conversacion*`, `test/visita` |
| H6 | hecha y revisada | `14f6f7f`, `fcffaeb`, `99bbd69`, `420edb9`, `test/avisame*`, `entender`, `historia-lugar` |
| H7 | hecha y revisada | `0252e79`, `92db232`, `test/conversacion-contrato`, `anuncio-contrato` |
| H8 | hecha y revisada | `a6595fd`…`17fa409`, `d9d4adc`, `test/cuenta-portal*`, `tareas-portal`, `limpieza-portal` |
| H9 | hecha | `1ae8b73`…`63cc3e1`, `test/cruces-portal`, `cruce-contrato`, `cuenta-cerrada-en-camino`, `portal-hechos`, `documentos-a-la-vez` |

## Decisiones y pendientes para el reporte

- «Ya se arrendó» se dice solo si el anuncio se cerró por un contrato. Uno quitado o cerrado por reportes dice «Ahora no está disponible»: lo otro sería falso.
- Los tres conteos fijos de `test/alertas-feed` (rutas, operaciones y esquemas) suben en cada ola: es una lista exacta y el portal agrega rutas.
- H8: la baja debe cerrar los anuncios (`visibilidadDe` no mira la cuenta), y al borrar conversaciones viejas hay que borrar o dejar quitar el bloqueo.
- El recordatorio de la visita sale con las tareas diarias; falta decidir la hora (H8).
- Presentación al preguntar: se piden los mismos datos para local y parqueadero, aunque «cuántos van a vivir» ahí no aplica (duda para Jesús).
- «Con paz y salvo» en la historia es `true` o `null`, nunca `false`: no se da a entender que hubo una deuda.
- `test/idempotencia` («un error de validación de negocio…») falla entre las 7 p. m. y la medianoche de Bogotá si la máquina está en UTC: su `ayerLocal()` usa la hora de la máquina. Ya pasaba en `main`; no se cambió porque el encargo no lo pide.
- Hueco cerrado al unir H8: un reporte en camino guardaba su texto después de cerrarse la cuenta.
- H9: la segunda corrida completa encontró dos «originales» del mismo contrato si se pedían a la vez (ya pasaba en `main`). Arreglado, con `test/documentos-a-la-vez`.
- H9: faltaba `test/portal-hechos`, que `test/hechos` daba por hecha. Escrita.
