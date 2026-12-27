# BK3 — progreso

Estado: EN CURSO

- Inicio: 2026-12-26 16:53 UTC
- Fase actual: ola 4 (A = H7, B = H8)
- Retomado: 2026-12-26 19:52 UTC, 2026-12-27 00:53 UTC

| Fase | Estado | Commit |
| --- | --- | --- |
| H0 | hecha | 1 migración (`20270102000000_bk3h0_portal`), `test/portal-cimientos` |
| H1 | hecha y revisada | `708e36b`…`25805ad`, `test/perdonar-cobro`, `una-conexion`, `valor-maximo`, `quitar-fechas`, `invitacion-anulada` |
| H2 | hecha y revisada | `7a1ae00`…`74f8492`, `test/anuncio*` |
| H3 | hecha y revisada | `1f503b6`, `69803e8`, `test/pagina-anuncio`, `letrero`, `reporte`, `bloqueo` |
| H4 | hecha y revisada | `d87fc84`, `b7a9a26`, migración `20270103000000_bk3h4_indices`, `test/portal-*` |
| H5 | hecha y revisada | `c49f0da`, `1a8d28f`, `test/conversacion*`, `test/visita` |
| H6 | hecha y revisada | `14f6f7f`, `fcffaeb`, `99bbd69`, `420edb9`, `test/avisame*`, `entender`, `historia-lugar` |
| H7 | en curso (A) | |
| H8 | en curso (B) | |
| H9 | pendiente | |

## Decisiones y pendientes para el reporte

- «Ya se arrendó» se dice solo si el anuncio se cerró por un contrato. Uno quitado o cerrado por reportes dice «Ahora no está disponible»: lo otro sería falso.
- Los tres conteos fijos de `test/alertas-feed` (rutas, operaciones y esquemas) suben en cada ola: es una lista exacta y el portal agrega rutas.
- H8: la baja debe cerrar los anuncios (`visibilidadDe` no mira la cuenta), y al borrar conversaciones viejas hay que borrar o dejar quitar el bloqueo.
- El recordatorio de la visita sale con las tareas diarias; falta decidir la hora (H8).
- Presentación al preguntar: se piden los mismos datos para local y parqueadero, aunque «cuántos van a vivir» ahí no aplica (duda para Jesús).
- «Con paz y salvo» en la historia es `true` o `null`, nunca `false`: no se da a entender que hubo una deuda.
