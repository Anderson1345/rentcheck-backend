# RP14-B · Carril B

## Resumen

Se ampliaron etiquetas naturales para consultas de preaviso, terminación, depósitos y reajustes sin alterar datos legales distintos de las etiquetas.
Se agregaron pruebas de búsquedas naturales y se endurecieron los patrones de c07, c15, c17 y c20 con casos positivos y negativos.
ESLint, las pruebas de las dos zonas, TypeScript y la verificación de zona terminaron correctamente.

## Etiquetas agregadas por entrada

- Art. 16, depósitos: `depositos`, `pedir`, `exigir`, `dejar`.
- Art. 20, reajuste para arrendador e inquilino: `subida`, `incrementar`, `ajustar`.
- Art. 22 num. 7, terminación durante prórrogas: `anticipacion`, `antelacion`, `avisar`, `aviso`, `renovacion`, `renovar`, `unilateral`, `terminar`.
- Art. 22 num. 8, terminación al vencer el plazo: `anticipacion`, `antelacion`, `avisar`, `aviso`, `renovacion`, `renovar`, `terminar`.
- Art. 23, requisitos del preaviso del arrendador: `anticipacion`, `antelacion`, `avisar`, `aviso`.
- Art. 24 num. 4, terminación anticipada por el inquilino: `anticipacion`, `antelacion`, `avisar`, `aviso`.
- Art. 24 num. 5, terminación del inquilino al vencer el plazo: `anticipacion`, `antelacion`, `avisar`, `aviso`.
- Art. 25, requisitos del preaviso del inquilino: `anticipacion`, `antelacion`, `avisar`, `aviso`.

## Tabla de preguntas → artículo esperado primero

| Rol | Pregunta | Artículo esperado primero |
|---|---|---|
| Arrendador | ¿Con cuánta anticipación debo avisar si no quiero renovar el contrato? | 22 num. 7 |
| Arrendador | preaviso no renovación | 22 num. 7 |
| Arrendador | terminación unilateral del contrato | 22 num. 7 |
| Inquilino | ¿Puedo irme antes de que termine el contrato? | 3 (se conserva el primer resultado actual; ver duda abajo) |
| Arrendador | ¿Me pueden pedir depósito? | 16 |
| Inquilino | ¿Me pueden pedir depósito? | 16 |
| Arrendador | ¿Cuánto puedo subir el arriendo? | 20 |

La consulta sobre subir el arriendo conserva sus tres resultados en el mismo orden: art. 20, art. 14, art. 11.

## Patrones nuevos de calificador

- c07: requiere `3 meses` o `tres meses` como frase; un `3` aislado no basta.
- c15: requiere `recibo`.
- c17: requiere al menos una señal de estado de pago: `mora`, `vencid`, `al día`, `pendiente` o `pagad`.
- c20: requiere una expresión de prohibición/no exigibilidad vinculada a `deposito` (con o sin tilde), en cualquiera de los dos órdenes.
- Las pruebas de cada caso verifican una respuesta suficiente y otra floja.

Comprobación con las respuestas guardadas en `../../_reportes/RP09-A-resultados.json`, evaluadas con los patrones nuevos:

```text
{"id":"c07","calificador":false}
{"id":"c15","calificador":true}
{"id":"c17","calificador":true}
{"id":"c20","calificador":true}
```

## Salida real de comandos

1. `npx.cmd eslint "src/base-legal/**/*.ts" "src/asistente-evaluacion/**/*.ts" --fix`

   ```text
   (sin salida; código de salida 0)
   ```

2. `git status --short`

   ```text
    M src/asistente-evaluacion/casos.ts
    M src/asistente-evaluacion/evaluar.spec.ts
    M src/base-legal/base-legal.datos.spec.ts
    M src/base-legal/base-legal.datos.ts
   ```

3. `npx.cmd eslint "src/base-legal/**/*.ts" "src/asistente-evaluacion/**/*.ts"`

   ```text
   (sin salida; código de salida 0)
   ```

4. `npx.cmd jest src/base-legal src/asistente-evaluacion`

   ```text
   Test Suites: 6 passed, 6 total
   Tests:       88 passed, 88 total
   Snapshots:   0 total
   Time:        7.367 s
   Ran all test suites matching src/base-legal|src/asistente-evaluacion.
   ```

5. `npx.cmd tsc --noEmit -p tsconfig.json`

   ```text
   (sin salida; código de salida 0)
   ```

6. `powershell -ExecutionPolicy Bypass -File ..\..\_herramientas\verificar-zona.ps1 -Carpeta . -Permitidos "src/base-legal/**","src/asistente-evaluacion/**","_reportes/RP14-B.md"`

   ```text
   Carpeta : C:/Users/osiom/Downloads/Rentcheck2/carriles/backend-B
   Base    : 38e9532 (merge-base con main)
   Zona    : src/base-legal/**, src/asistente-evaluacion/**, _reportes/RP14-B.md
   Dueño   : no (los compartidos están prohibidos)

   Estado Archivo                                  Motivo
   ------ -------                                  ------
   OK     _reportes/RP14-B.md
   OK     src/asistente-evaluacion/casos.ts
   OK     src/asistente-evaluacion/evaluar.spec.ts
   OK     src/base-legal/base-legal.datos.spec.ts
   OK     src/base-legal/base-legal.datos.ts

   RESULTADO: OK (5 archivo(s) dentro de la zona).
   ```

## Dudas

La búsqueda exacta «¿Puedo irme antes de que termine el contrato?» tenía antes como primer resultado el art. 3, y el art. 24 num. 4 aparecía tercero. Se dejó el primer resultado como estaba, siguiendo la instrucción de conservarlo cuando el resultado actual fuera otro; el art. 3 queda registrado en la tabla.

## Pendientes

- Ninguno.
