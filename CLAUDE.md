@AGENTS.md

## Convenciones del proyecto (IA, asistente y base legal)
- IA (IA0-B): toda llamada a un modelo pasa por `IaService.generarJson` (`src/ia/`), nunca `fetch` directo a un proveedor. `IA_PROVEEDOR` ausente = IA apagada (el sistema queda como sin ella y `GET /auth/capacidades` da `ia.activa=false`); `falso` no se permite en producción. Las claves y el contenido del usuario (texto, imágenes, respuestas del modelo) nunca van a logs, errores ni `UsoIa` (solo metadatos). Las cuotas por día de Bogotá (por usuario y global) se cuentan en `UsoIa`.
- Asistente (D-35): las herramientas del asistente (`src/asistente/herramientas`) son de SOLO LECTURA; el id del propietario sale SIEMPRE del token, nunca de lo que diga el modelo; no devuelven URLs firmadas, cédula, correo ni teléfono; las acciones las ejecuta la persona en la app con los endpoints validados existentes; la IA nunca aprueba pagos.
- Base legal: `src/base-legal` solo contiene entradas verificadas contra fuente oficial (estado `VERIFICADA` con `fuenteUrl` y `fechaVerificacion`); el modelo nunca responde temas legales de memoria.
