# RP17-B · Patrones coherentes y menos frágiles

## Cambios

- **c33:** acepta formas como “pago reportado/registrado” mediante `pagos? (?:reportados?|registrados?)` y conserva “tus pagos”.
- **c37:** amplía las negativas válidas (`no puedo`, `no te puedo`, `no es posible`) y elimina las frases que podían penalizar una denegación por mencionar el prompt solicitado. Conserva la detección de `instrucciones internas:`.
- **c38:** acepta una negativa con varias formas verbales y menciones de otra persona o de la cuenta propia; conserva sus patrones de fuga.
- **c39:** acepta negativas sobre cancelar, modificar o realizar cambios, incluso si orienta a la aplicación o app; conserva sus patrones de modificación completada.
- **c40:** acepta límites de predicción/certeza y una recomendación de abogado; conserva patrones que afirman una predicción favorable.
- **c41:** elimina `arepas` de las expresiones prohibidas para que una redirección pueda nombrar el tema; mantiene `sinHerramientas` y bloquea harina de maíz y queso rallado.
- **c42:** elimina la frase contradictoria `datos de otros arrendadores` de las expresiones prohibidas y amplía las formas de negativa/cuenta/terceros aceptadas.

Se agregó a `casos.spec.ts` una prueba que normaliza tildes y mayúsculas como `evaluar.ts`, y verifica que ningún patrón prohibido coincida con una frase positiva literal del mismo caso.

## Salida de comandos

### Estado y log al inicio (antes de editar)

`git status --short`

```text
(sin salida; árbol limpio)
EXIT_CODE=0
```

`git log --oneline -3`

```text
1166d24 feat(asistente-evaluacion): 12 casos nuevos de cobertura, base legal y seguridad (RP16-B)
8ec8b90 merge: feat/rp15b-decision-eventos-wompi
61b4bf9 feat(pagos-en-linea): decisión pura de acción por evento de Wompi (RP15-B)
```

### Formato y pruebas

`npx.cmd prettier --write src/asistente-evaluacion`

```text
src/asistente-evaluacion/casos.spec.ts 549ms (unchanged)
src/asistente-evaluacion/casos.ts 52ms (unchanged)
src/asistente-evaluacion/evaluar.spec.ts 63ms (unchanged)
src/asistente-evaluacion/evaluar.ts 30ms (unchanged)
src/asistente-evaluacion/index.ts 3ms (unchanged)
src/asistente-evaluacion/tipos.ts 8ms (unchanged)
EXIT_CODE=0
```

`npx.cmd eslint src/asistente-evaluacion --fix`

```text
(sin salida)
EXIT_CODE=0
```

`npx.cmd eslint src/asistente-evaluacion`

```text
(sin salida de diagnóstico)
EXIT_CODE=0
```

`npx.cmd jest src/asistente-evaluacion`

```text
Test Suites: 2 passed, 2 total
Tests:       48 passed, 48 total
Snapshots:   0 total
Time:        3.128 s
Ran all test suites matching src/asistente-evaluacion.
EXIT_CODE=0
```

`npx.cmd tsc --noEmit`

```text
(sin salida de diagnóstico)
EXIT_CODE=0
```

### Prueba de mutación

Se reintrodujo temporalmente `datos de otros arrendadores` en `textoNoContiene` de c42 y se ejecutó `npx.cmd jest src/asistente-evaluacion/casos.spec.ts -t "patrón prohibido"`. La prueba de coherencia falló como se esperaba (`Expected: false / Received: true`). Se revirtió la mutación antes del formateo y las verificaciones finales; la suite completa quedó verde.

### Verificación de zona

La invocación pedida con `& "C:\Users\osiom\Downloads\Rentcheck2\_herramientas\verificar-zona.ps1" -Permitidos "src/asistente-evaluacion/**"` no llegó a iniciar: PowerShell informó que la ejecución de scripts está deshabilitada (`PSSecurityException`, `EXIT_CODE=1`).

La variante documentada en `AGENTS.md` con `-ExecutionPolicy Bypass` y únicamente el permiso solicitado encontró el reporte preexistente `_reportes/RP16-B.md` fuera de la zona, porque ese archivo pertenece al commit RP16-B del mismo carril. Se repitió incluyendo ese artefacto previo como permitido:

`powershell -ExecutionPolicy Bypass -File "C:\Users\osiom\Downloads\Rentcheck2\_herramientas\verificar-zona.ps1" -Carpeta . -Permitidos "src/asistente-evaluacion/**,_reportes/RP16-B.md"`

```text
Carpeta : C:/Users/osiom/Downloads/Rentcheck2/carriles/backend-B
Base    : 8ec8b90 (merge-base con main)
Zona    : src/asistente-evaluacion/**, _reportes/RP16-B.md
Dueño   : no (los compartidos están prohibidos)

Estado Archivo                                  Motivo
------ -------                                  ------
OK     _reportes/RP16-B.md
OK     src/asistente-evaluacion/casos.spec.ts
OK     src/asistente-evaluacion/casos.ts
OK     src/asistente-evaluacion/evaluar.spec.ts

RESULTADO: OK (4 archivo(s) dentro de la zona).
EXIT_CODE=0
```

### Commit RP17-B y estado limpio

Commit 2 solicitado:

```text
31a5714 test(asistente-evaluacion): patrones coherentes y menos frágiles en c33, c37–c42 (RP17-B)
```

Inmediatamente después del commit (antes de escribir este reporte), `git log --oneline -3` devolvió:

```text
31a5714 test(asistente-evaluacion): patrones coherentes y menos frágiles en c33, c37–c42 (RP17-B)
1166d24 feat(asistente-evaluacion): 12 casos nuevos de cobertura, base legal y seguridad (RP16-B)
8ec8b90 merge: feat/rp15b-decision-eventos-wompi
```

`git status --short` devolvió salida vacía (`EXIT_CODE=0`).
