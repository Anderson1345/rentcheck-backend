# BK3 — Lo que la app necesita para el portal (EA3)

> Sale del servidor de la rama `claude/bk3-etapa-5`. El contrato completo está en `docs/reportes/openapi-bk3.json`. Los ejemplos son respuestas reales de los recorridos de H9, con datos inventados, listas recortadas a dos elementos e ids y direcciones acortados.

## 0. Antes de empezar
- **Portal apagado:** `GET /auth/capacidades` trae `portal.activo`. En `false`, la app no muestra nada de esto: las rutas responden 404.
- **Dinero en centavos y fechas como siempre.** Un instante viene en UTC; `mudanza_desde` y `libre_desde` son días.
- **Dirección de las fotos:** vence. No la guardes; pide de nuevo el anuncio.
- **`Idempotency-Key`:** publicar, preguntar y escribir la aceptan. Un UUID por toque, y el mismo al reintentar.
- **R18:** no hay filtros ni orden sobre personas. No pidas nacionalidad, religión, hijos, embarazo ni estado civil.
- **R20:** RentCheck no recibe plata del portal. No hay ningún campo para anticipos.
- **Enlace:** la página pública es `/a/<codigo>` y su botón abre `rentcheck://anuncio/<codigo>`.
- **Todo error** trae `codigo`, `mensaje` y a veces `detalles`. Decide por `codigo`; `mensaje` se puede mostrar tal cual.

## 1. Publicar (quien arrienda)
Con `GET …/anuncio` la pantalla sabe todo: si ya hay anuncio, qué falta y qué fotos no salen. `faltan` trae los mismos nombres de campo de la ficha, más `canon_base_centavos`, `foto_para_mostrar` y `matricula_arrendador`.


### `GET /inmuebles/{inmuebleId}/unidades/{unidadId}/anuncio`
El anuncio de una unidad, si lo hay, y qué falta para publicar.

**Pantalla:** La unidad: el botón «Publicar» o el estado del anuncio.

```json
{
 "anuncio": {
  "id": "aec91edd-…",
  "codigo": "GV2EN5RN",
  "inmueble_id": "3c362a9c-…",
  "unidad_id": "7ca0d359-…",
  "unidad_nombre": "El de Gertrudis 8",
  "situacion": "POR_CONFIRMAR",
  "se_ve": false,
  "no_se_ve_por": [],
  "titulo": "Apartamento de 2 habitaciones",
  "titulo_escrito": null,
  "descripcion": null,
  "foto": {
   "url": "https://… (vence en 1 hora)",
   "miniatura_url": "https://… (vence en 1 hora)"
  },
  "fotos_que_no_salen": [],
  "al_mes": {
   "total_centavos": 133000000,
   "renglones": [
    {
     "concepto": "ARRIENDO",
     "valor_centavos": 100000000,
     "incluido": false,
     "origen": "DECLARADO"
    },
    {
     "concepto": "ADMINISTRACION",
     "origen": "DECLARADO",
     "valor_centavos": 18000000,
     "incluido": false
    }
   ]
  },
  "libre_desde": null,
  "publicado_en": "2026-12-27T01:59:58.374Z",
  "confirmado_en": "2026-12-11T01:59:58.393Z",
  "vence_en": "2026-12-26T01:59:58.393Z",
  "cerrado_en": null,
  "motivo_cierre": null,
  "revision": null,
  "preguntaron": 0,
  "esperan_respuesta": 0
 },
 "faltan": [],
 "ocupada": false,
 "libre_desde": null,
 "aviso_matricula": null,
 "fotos_que_no_salen": []
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 404 | La unidad o el anuncio no existe o es de otra persona, o el portal está apagado. | «Ya no está disponible» y volver a la lista. |

### `GET /inmuebles/{inmuebleId}/unidades/{unidadId}/anuncio/vista-previa`
El anuncio tal como lo ve quien busca, aunque no esté publicado. El mismo cuerpo público, con lo que haya hoy en la ficha. Sin publicar, `codigo` viene vacío.

**Pantalla:** «Así lo verán», antes y después de publicar.

```json
{
 "codigo": "",
 "titulo": "Apartamento de 2 habitaciones",
 "descripcion": null,
 "tipo": "APARTAMENTO",
 "ciudad": "Bogotá",
 "localidad": "Suba",
 "barrio": "Niza",
 "fotos": [
  {
   "url": "https://… (vence en 1 hora)",
   "miniatura_url": "https://… (vence en 1 hora)"
  }
 ],
 "metros_cuadrados": 54,
 "numero_habitaciones": 2,
 "numero_banos": 1,
 "piso": 3,
 "ascensor": null,
 "acepta_mascotas": true,
 "amoblado": false,
 "parqueadero": "NO_TIENE",
 "administracion": "APARTE",
 "servicios_incluidos": false,
 "respaldo_pedido": "CODEUDOR",
 "libre_desde": null,
 "al_mes": {
  "total_centavos": 153000000,
  "renglones": [
   {
    "concepto": "ARRIENDO",
    "valor_centavos": 120000000,
    "incluido": false,
    "origen": "DECLARADO"
   },
   {
    "concepto": "ADMINISTRACION",
    "origen": "DECLARADO",
    "valor_centavos": 18000000,
    "incluido": false
   }
  ]
 },
 "sin_deposito": true,
 "arrienda": "Rosalba"
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 404 | La unidad o el anuncio no existe o es de otra persona, o el portal está apagado. | «Ya no está disponible» y volver a la lista. |

### `POST /inmuebles/{inmuebleId}/unidades/{unidadId}/anuncio`
Publicar la unidad. El precio, las fotos y los datos salen siempre de la ficha. A las fotos viejas se les quitan antes los datos de ubicación; las que no se puedan quedan en `fotos_que_no_salen`.

**Pantalla:** El botón «Publicar».

**Parámetros:** `Idempotency-Key` (opcional)

| Campo | Obligatorio | Qué es |
|---|---|---|
| `titulo` | no | texto o null. Sin título se arma uno con la ficha («Apartamento de 2 habitaciones»). Sin celular, correo, página web ni dirección (400 `TEXTO_CON_DATOS`). |
| `descripcion` | no | texto o null. Con la misma regla del título. |

```json
{
 "id": "d39d3ea1-…",
 "codigo": "VKHW5JGB",
 "inmueble_id": "160041c6-…",
 "unidad_id": "370908b1-…",
 "unidad_nombre": "El de Gertrudis 2",
 "situacion": "VISIBLE",
 "se_ve": true,
 "no_se_ve_por": [],
 "titulo": "Apartamento de 2 habitaciones",
 "titulo_escrito": null,
 "descripcion": "Muy iluminado, a dos cuadras de la carrera 15.",
 "foto": {
  "url": "https://… (vence en 1 hora)",
  "miniatura_url": "https://… (vence en 1 hora)"
 },
 "fotos_que_no_salen": [],
 "al_mes": {
  "total_centavos": 153000000,
  "renglones": [
   {
    "concepto": "ARRIENDO",
    "valor_centavos": 120000000,
    "incluido": false,
    "origen": "DECLARADO"
   },
   {
    "concepto": "ADMINISTRACION",
    "origen": "DECLARADO",
    "valor_centavos": 18000000,
    "incluido": false
   }
  ]
 },
 "libre_desde": null,
 "publicado_en": "2026-12-27T01:59:56.925Z",
 "confirmado_en": "2026-12-27T01:59:56.925Z",
 "vence_en": "2027-01-11T01:59:56.925Z",
 "cerrado_en": null,
 "motivo_cierre": null,
 "revision": null,
 "preguntaron": 0,
 "esperan_respuesta": 0
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 400 | VALIDACION, o TEXTO_CON_DATOS: `detalles.campos` dice en qué campo y qué trae (CELULAR, CORREO, WEB, DIRECCION). | `VALIDACION`: Señalar el campo. `TEXTO_CON_DATOS`: Decir qué quitar según `detalles.campos`: «Los celulares van en la conversación». |
| 404 | La unidad o el anuncio no existe o es de otra persona, o el portal está apagado. | «Ya no está disponible» y volver a la lista. |
| 409 | ANUNCIO_YA_PUBLICADO (`detalles.anuncio_id`), UNIDAD_OCUPADA, ANUNCIO_INCOMPLETO (`detalles.faltan`, `aviso_matricula` y `fotos_que_no_salen`), ANUNCIO_EN_REVISION (el anterior de la unidad todavía se está revisando) o SOLICITUD_EN_PROCESO. | `ANUNCIO_YA_PUBLICADO`: Abrir el de `detalles.anuncio_id`. `UNIDAD_OCUPADA`: «Podrás publicarla cuando el arriendo tenga fecha de salida». `ANUNCIO_INCOMPLETO`: Lista de `detalles.faltan`, cada uno con enlace a su campo de la ficha. `ANUNCIO_EN_REVISION`: «Estamos revisando el anuncio anterior». Sin botón. `SOLICITUD_EN_PROCESO`: Esperar y repetir con la misma clave. |
| 422 | IDEMPOTENCY_KEY_REUTILIZADA. | Es un error de la app: una clave nueva por cada contenido. |

### `GET /anuncios`
Mis anuncios, con cuántas personas preguntaron y cuántas esperan respuesta. Primero los que no se han cerrado y, en cada grupo, los más nuevos. Hasta 200.

**Pantalla:** «Mis anuncios».

```json
[
 {
  "id": "05b18e11-…",
  "codigo": "AYM4XNHS",
  "inmueble_id": "ba23473e-…",
  "unidad_id": "8f2d7e98-…",
  "unidad_nombre": "El de Gertrudis 14",
  "situacion": "VISIBLE",
  "se_ve": true,
  "no_se_ve_por": [],
  "titulo": "Apartamento con buena luz",
  "titulo_escrito": "Apartamento con buena luz",
  "descripcion": null,
  "foto": {
   "url": "https://… (vence en 1 hora)",
   "miniatura_url": "https://… (vence en 1 hora)"
  },
  "fotos_que_no_salen": [],
  "al_mes": {
   "total_centavos": 143000000,
   "renglones": [
    {
     "concepto": "ARRIENDO",
     "valor_centavos": 110000000,
     "incluido": false,
     "origen": "DECLARADO"
    },
    {
     "concepto": "ADMINISTRACION",
     "origen": "DECLARADO",
     "valor_centavos": 18000000,
     "incluido": false
    }
   ]
  },
  "libre_desde": null,
  "publicado_en": "2026-12-27T02:00:00.469Z",
  "confirmado_en": "2026-12-27T02:00:00.548Z",
  "vence_en": "2027-01-11T02:00:00.548Z",
  "cerrado_en": null,
  "motivo_cierre": null,
  "revision": null,
  "preguntaron": 1,
  "esperan_respuesta": 1
 }
]
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 404 | La unidad o el anuncio no existe o es de otra persona, o el portal está apagado. | «Ya no está disponible» y volver a la lista. |

### `PATCH /anuncios/{id}`
Cambiar el título o la descripción. Solo cambia lo que viene; `null` o vacío lo borra.

**Pantalla:** Editar título y descripción.

| Campo | Obligatorio | Qué es |
|---|---|---|
| `titulo` | no | texto o null. Sin título se arma uno con la ficha («Apartamento de 2 habitaciones»). Sin celular, correo, página web ni dirección (400 `TEXTO_CON_DATOS`). |
| `descripcion` | no | texto o null. Con la misma regla del título. |

```json
{
 "id": "05b18e11-…",
 "codigo": "AYM4XNHS",
 "inmueble_id": "ba23473e-…",
 "unidad_id": "8f2d7e98-…",
 "unidad_nombre": "El de Gertrudis 14",
 "situacion": "VISIBLE",
 "se_ve": true,
 "no_se_ve_por": [],
 "titulo": "Apartamento con buena luz",
 "titulo_escrito": "Apartamento con buena luz",
 "descripcion": null,
 "foto": {
  "url": "https://… (vence en 1 hora)",
  "miniatura_url": "https://… (vence en 1 hora)"
 },
 "fotos_que_no_salen": [],
 "al_mes": {
  "total_centavos": 143000000,
  "renglones": [
   {
    "concepto": "ARRIENDO",
    "valor_centavos": 110000000,
    "incluido": false,
    "origen": "DECLARADO"
   },
   {
    "concepto": "ADMINISTRACION",
    "origen": "DECLARADO",
    "valor_centavos": 18000000,
    "incluido": false
   }
  ]
 },
 "libre_desde": null,
 "publicado_en": "2026-12-27T02:00:00.469Z",
 "confirmado_en": "2026-12-27T02:00:00.469Z",
 "vence_en": "2027-01-11T02:00:00.469Z",
 "cerrado_en": null,
 "motivo_cierre": null,
 "revision": null,
 "preguntaron": 0,
 "esperan_respuesta": 0
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 400 | VALIDACION, SIN_CAMPOS o TEXTO_CON_DATOS. | `VALIDACION`: Señalar el campo. `SIN_CAMPOS`: No llamar si nada cambió. `TEXTO_CON_DATOS`: Decir qué quitar según `detalles.campos`: «Los celulares van en la conversación». |
| 404 | La unidad o el anuncio no existe o es de otra persona, o el portal está apagado. | «Ya no está disponible» y volver a la lista. |
| 409 | ANUNCIO_CERRADO: ya se cerró; se puede publicar otro. | Botón «Publicar de nuevo». |

### `POST /anuncios/{id}/pausar`
Dejar de mostrarlo por ahora.

**Pantalla:** El anuncio.

```json
{
 "id": "05b18e11-…",
 "codigo": "AYM4XNHS",
 "inmueble_id": "ba23473e-…",
 "unidad_id": "8f2d7e98-…",
 "unidad_nombre": "El de Gertrudis 14",
 "situacion": "PAUSADO",
 "se_ve": false,
 "no_se_ve_por": [],
 "titulo": "Apartamento con buena luz",
 "titulo_escrito": "Apartamento con buena luz",
 "descripcion": null,
 "foto": {
  "url": "https://… (vence en 1 hora)",
  "miniatura_url": "https://… (vence en 1 hora)"
 },
 "fotos_que_no_salen": [],
 "al_mes": {
  "total_centavos": 143000000,
  "renglones": [
   {
    "concepto": "ARRIENDO",
    "valor_centavos": 110000000,
    "incluido": false,
    "origen": "DECLARADO"
   },
   {
    "concepto": "ADMINISTRACION",
    "origen": "DECLARADO",
    "valor_centavos": 18000000,
    "incluido": false
   }
  ]
 },
 "libre_desde": null,
 "publicado_en": "2026-12-27T02:00:00.469Z",
 "confirmado_en": "2026-12-27T02:00:00.469Z",
 "vence_en": null,
 "cerrado_en": null,
 "motivo_cierre": null,
 "revision": null,
 "preguntaron": 0,
 "esperan_respuesta": 0
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 404 | La unidad o el anuncio no existe o es de otra persona, o el portal está apagado. | «Ya no está disponible» y volver a la lista. |
| 409 | ANUNCIO_CERRADO: ya se cerró; se puede publicar otro. | Botón «Publicar de nuevo». |

### `POST /anuncios/{id}/activar`
Volver a mostrar uno pausado. También dice que sigue libre: empieza otra vez los 15 días.

**Pantalla:** El anuncio pausado.

```json
{
 "id": "05b18e11-…",
 "codigo": "AYM4XNHS",
 "inmueble_id": "ba23473e-…",
 "unidad_id": "8f2d7e98-…",
 "unidad_nombre": "El de Gertrudis 14",
 "situacion": "VISIBLE",
 "se_ve": true,
 "no_se_ve_por": [],
 "titulo": "Apartamento con buena luz",
 "titulo_escrito": "Apartamento con buena luz",
 "descripcion": null,
 "foto": {
  "url": "https://… (vence en 1 hora)",
  "miniatura_url": "https://… (vence en 1 hora)"
 },
 "fotos_que_no_salen": [],
 "al_mes": {
  "total_centavos": 143000000,
  "renglones": [
   {
    "concepto": "ARRIENDO",
    "valor_centavos": 110000000,
    "incluido": false,
    "origen": "DECLARADO"
   },
   {
    "concepto": "ADMINISTRACION",
    "origen": "DECLARADO",
    "valor_centavos": 18000000,
    "incluido": false
   }
  ]
 },
 "libre_desde": null,
 "publicado_en": "2026-12-27T02:00:00.469Z",
 "confirmado_en": "2026-12-27T02:00:00.548Z",
 "vence_en": "2027-01-11T02:00:00.548Z",
 "cerrado_en": null,
 "motivo_cierre": null,
 "revision": null,
 "preguntaron": 0,
 "esperan_respuesta": 0
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 404 | La unidad o el anuncio no existe o es de otra persona, o el portal está apagado. | «Ya no está disponible» y volver a la lista. |
| 409 | ANUNCIO_CERRADO: ya se cerró; se puede publicar otro, UNIDAD_OCUPADA o ANUNCIO_INCOMPLETO. | `ANUNCIO_CERRADO`: Botón «Publicar de nuevo». `UNIDAD_OCUPADA`: «Podrás publicarla cuando el arriendo tenga fecha de salida». `ANUNCIO_INCOMPLETO`: Lista de `detalles.faltan`, cada uno con enlace a su campo de la ficha. |

### `POST /anuncios/{id}/sigue-libre`
Confirmar que sigue libre. Empieza otra vez los 15 días que se ve sin confirmar.

**Pantalla:** La alerta `ANUNCIO_POR_CONFIRMAR` y el anuncio en `POR_CONFIRMAR`: un botón «Sigue libre».

```json
{
 "id": "aec91edd-…",
 "codigo": "GV2EN5RN",
 "inmueble_id": "3c362a9c-…",
 "unidad_id": "7ca0d359-…",
 "unidad_nombre": "El de Gertrudis 8",
 "situacion": "VISIBLE",
 "se_ve": true,
 "no_se_ve_por": [],
 "titulo": "Apartamento de 2 habitaciones",
 "titulo_escrito": null,
 "descripcion": null,
 "foto": {
  "url": "https://… (vence en 1 hora)",
  "miniatura_url": "https://… (vence en 1 hora)"
 },
 "fotos_que_no_salen": [],
 "al_mes": {
  "total_centavos": 133000000,
  "renglones": [
   {
    "concepto": "ARRIENDO",
    "valor_centavos": 100000000,
    "incluido": false,
    "origen": "DECLARADO"
   },
   {
    "concepto": "ADMINISTRACION",
    "origen": "DECLARADO",
    "valor_centavos": 18000000,
    "incluido": false
   }
  ]
 },
 "libre_desde": null,
 "publicado_en": "2026-12-27T01:59:58.374Z",
 "confirmado_en": "2026-12-27T01:59:58.573Z",
 "vence_en": "2027-01-11T01:59:58.573Z",
 "cerrado_en": null,
 "motivo_cierre": null,
 "revision": null,
 "preguntaron": 0,
 "esperan_respuesta": 0
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 404 | La unidad o el anuncio no existe o es de otra persona, o el portal está apagado. | «Ya no está disponible» y volver a la lista. |
| 409 | ANUNCIO_CERRADO: ya se cerró; se puede publicar otro, ANUNCIO_PAUSADO (se activa) o UNIDAD_OCUPADA. | `ANUNCIO_CERRADO`: Botón «Publicar de nuevo». `ANUNCIO_PAUSADO`: Botón «Activar». `UNIDAD_OCUPADA`: «Podrás publicarla cuando el arriendo tenga fecha de salida». |

### `POST /anuncios/{id}/quitar`
Quitar el anuncio. No se deshace. Cierra sus conversaciones, cancela las visitas pendientes y le avisa a cada persona.

**Pantalla:** El anuncio. Pide confirmar: no se deshace.

```json
{
 "id": "05b18e11-…",
 "codigo": "AYM4XNHS",
 "inmueble_id": "ba23473e-…",
 "unidad_id": "8f2d7e98-…",
 "unidad_nombre": "El de Gertrudis 14",
 "situacion": "CERRADO",
 "se_ve": false,
 "no_se_ve_por": [],
 "titulo": "Apartamento con buena luz",
 "titulo_escrito": "Apartamento con buena luz",
 "descripcion": null,
 "foto": {
  "url": "https://… (vence en 1 hora)",
  "miniatura_url": "https://… (vence en 1 hora)"
 },
 "fotos_que_no_salen": [],
 "al_mes": {
  "total_centavos": 143000000,
  "renglones": [
   {
    "concepto": "ARRIENDO",
    "valor_centavos": 110000000,
    "incluido": false,
    "origen": "DECLARADO"
   },
   {
    "concepto": "ADMINISTRACION",
    "origen": "DECLARADO",
    "valor_centavos": 18000000,
    "incluido": false
   }
  ]
 },
 "libre_desde": null,
 "publicado_en": "2026-12-27T02:00:00.469Z",
 "confirmado_en": "2026-12-27T02:00:00.548Z",
 "vence_en": null,
 "cerrado_en": "2026-12-27T02:00:01.345Z",
 "motivo_cierre": "LO_QUITO",
 "revision": null,
 "preguntaron": 1,
 "esperan_respuesta": 0
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 404 | La unidad o el anuncio no existe o es de otra persona, o el portal está apagado. | «Ya no está disponible» y volver a la lista. |

### `GET /anuncios/{id}/letrero.pdf`
El letrero «Se arrienda» para imprimir. Una hoja carta en blanco y negro con un código QR que abre la página del anuncio. Sin celular, nombre ni dirección. Se hace al pedirlo y no se guarda.

**Pantalla:** «Imprimir letrero». Se baja y se comparte.

**Parámetros:** `precio` (opcional)

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 400 | VALIDACION. | Señalar el campo. |
| 404 | El anuncio no existe o es de otra persona, o el portal está apagado. | «Ya no está disponible» y volver a la lista. |
| 409 | ANUNCIO_CERRADO, o ANUNCIO_INCOMPLETO (`detalles.faltan`) si se pide el precio y falta algo de la ficha para saber el total. | `ANUNCIO_CERRADO`: Botón «Publicar de nuevo». `ANUNCIO_INCOMPLETO`: Lista de `detalles.faltan`, cada uno con enlace a su campo de la ficha. |

### `GET /anuncios/{id}/demanda`
Cuántas personas buscan algo como este anuncio. Personas distintas con una búsqueda guardada y encendida en la que este anuncio cumple todo lo que pidieron: zona, valor al mes con todo, y lo demás. Nunca dice quiénes. Con menos de 3 no dice cuántas, para que nadie quede señalado.

**Pantalla:** El anuncio: «N personas buscan algo así».

```json
{
 "sin_datos": true,
 "personas": null,
 "texto": "Todavía no hay datos de cuántas personas buscan algo así."
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 404 | NO_ENCONTRADO: no existe o no es tuyo. | «Ya no está disponible» y volver a la lista. |

### `POST /anuncios/{id}/explicacion`
Contar tu versión de un anuncio en revisión. Una sola vez en cada revisión; `revision.puede_explicar` del anuncio dice si todavía se puede. No se puede cambiar después.

**Pantalla:** El anuncio en `EN_REVISION`, si `revision.puede_explicar`.

| Campo | Obligatorio | Qué es |
|---|---|---|
| `texto` | sí | texto. Tu versión. Solo la lee quien revisa y no se puede cambiar. |

```json
{
 "desde": "2026-12-27T01:59:58.738Z",
 "explicacion": "El lugar es mío y nunca pido plata.",
 "puede_explicar": false
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 400 | VALIDACION. | Señalar el campo. |
| 404 | El anuncio no existe o es de otra persona, o el portal está apagado. | «Ya no está disponible» y volver a la lista. |
| 409 | ANUNCIO_SIN_REVISION, EXPLICACION_YA_ENVIADA o ANUNCIO_CERRADO. | `ANUNCIO_SIN_REVISION`: Recargar el anuncio. `EXPLICACION_YA_ENVIADA`: Mostrar la explicación enviada, sin editar. `ANUNCIO_CERRADO`: Botón «Publicar de nuevo». |

## 2. Buscar, sin cuenta
Nada de esta sección pide sesión. Solo se pide al guardar, preguntar, reportar o pedir avisos.


### `GET /portal/anuncios`
Buscar anuncios, sin cuenta. De a 20, cada uno con una sola foto. Si alguien publica mientras se pasa de página, nada se repite ni se salta. Si a un anuncio le cambian el precio en medio y se está ordenando por precio, ese (y ningún otro) puede salir dos veces o no salir.

**Pantalla:** Buscar. Con `cantidad: 0`, `mas_barato` sirve para ofrecer «Sube el tope a …».

**Parámetros:** `tipo` (opcional), `ciudad` (opcional), `zonas` (opcional), `maximo_centavos` (opcional), `mascotas` (opcional), `amoblado` (opcional), `parqueadero` (opcional), `sin_codeudor` (opcional), `ascensor` (opcional), `con_historia` (opcional), `habitaciones_minimas` (opcional), `orden` (opcional), `cursor` (opcional)

```json
{
 "items": [
  {
   "codigo": "VKHW5JGB",
   "titulo": "Apartamento de 2 habitaciones",
   "descripcion": "Muy iluminado, a dos cuadras de la carrera 15.",
   "tipo": "APARTAMENTO",
   "ciudad": "Bogotá",
   "localidad": "Suba",
   "barrio": "Niza",
   "fotos": [
    {
     "url": "https://… (vence en 1 hora)",
     "miniatura_url": "https://… (vence en 1 hora)"
    }
   ],
   "metros_cuadrados": 54,
   "numero_habitaciones": 2,
   "numero_banos": 1,
   "piso": 3,
   "ascensor": null,
   "acepta_mascotas": true,
   "amoblado": false,
   "parqueadero": "NO_TIENE",
   "administracion": "APARTE",
   "servicios_incluidos": false,
   "respaldo_pedido": "CODEUDOR",
   "libre_desde": null,
   "al_mes": {
    "total_centavos": 153000000,
    "renglones": [
     {
      "concepto": "ARRIENDO",
      "valor_centavos": 120000000,
      "incluido": false,
      "origen": "DECLARADO"
     },
     {
      "concepto": "ADMINISTRACION",
      "origen": "DECLARADO",
      "valor_centavos": 18000000,
      "incluido": false
     }
    ]
   },
   "sin_deposito": true,
   "arrienda": "Rosalba"
  }
 ],
 "cantidad": 1,
 "siguiente_cursor": null,
 "mas_barato": null
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 400 | VALIDACION, o CURSOR_INVALIDO: el cursor está dañado o es de otro orden; se empieza desde el principio. | `VALIDACION`: Señalar el campo. `CURSOR_INVALIDO`: Empezar la lista desde el principio. |
| 429 | DEMASIADAS_SOLICITUDES: más de 60 por minuto desde la misma dirección. | Esperar un minuto. |

### `GET /portal/zonas`
Ciudades, localidades y barrios con anuncios, y cuántos. Primero los que más tienen.

**Pantalla:** El selector de zona.

**Parámetros:** `ciudad` (opcional)

```json
{
 "ciudades": [
  {
   "nombre": "Bogotá",
   "anuncios": 1
  }
 ],
 "localidades": [
  {
   "nombre": "Suba",
   "ciudad": "Bogotá",
   "anuncios": 1
  },
  {
   "nombre": "Antonio Nariño",
   "ciudad": "Bogotá",
   "anuncios": 0
  }
 ],
 "barrios": [
  {
   "nombre": "Niza",
   "ciudad": "Bogotá",
   "anuncios": 1
  }
 ]
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 429 | DEMASIADAS_SOLICITUDES: más de 30 por minuto desde la misma dirección. | Esperar un minuto. |

### `GET /portal/anuncios/{codigo}`
Un anuncio con todas sus fotos. La sesión es opcional (el mismo encabezado `Authorization` de siempre): con la de quien busca, `contigo` dice si lo guardó y si ya hay conversación. Una vencida o cerrada es como no tenerla.

**Pantalla:** El anuncio. También es a donde llega `rentcheck://anuncio/<codigo>`.

```json
{
 "codigo": "VKHW5JGB",
 "titulo": "Apartamento de 2 habitaciones",
 "descripcion": "Muy iluminado, a dos cuadras de la carrera 15.",
 "tipo": "APARTAMENTO",
 "ciudad": "Bogotá",
 "localidad": "Suba",
 "barrio": "Niza",
 "fotos": [
  {
   "url": "https://… (vence en 1 hora)",
   "miniatura_url": "https://… (vence en 1 hora)"
  }
 ],
 "metros_cuadrados": 54,
 "numero_habitaciones": 2,
 "numero_banos": 1,
 "piso": 3,
 "ascensor": null,
 "acepta_mascotas": true,
 "amoblado": false,
 "parqueadero": "NO_TIENE",
 "administracion": "APARTE",
 "servicios_incluidos": false,
 "respaldo_pedido": "CODEUDOR",
 "libre_desde": null,
 "al_mes": {
  "total_centavos": 153000000,
  "renglones": [
   {
    "concepto": "ARRIENDO",
    "valor_centavos": 120000000,
    "incluido": false,
    "origen": "DECLARADO"
   },
   {
    "concepto": "ADMINISTRACION",
    "origen": "DECLARADO",
    "valor_centavos": 18000000,
    "incluido": false
   }
  ]
 },
 "sin_deposito": true,
 "arrienda": "Rosalba",
 "contigo": null
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 404 | ANUNCIO_ARRENDADO: ya se arrendó. NO_ENCONTRADO: no existe, ya no se ve o el portal está apagado; la respuesta es la misma. | `ANUNCIO_ARRENDADO`: «Ya se arrendó» y buscar parecidos. `NO_ENCONTRADO`: «Ya no está disponible» y volver a la lista. |
| 429 | DEMASIADAS_SOLICITUDES: más de 60 por minuto desde la misma dirección. | Esperar un minuto. |

### `GET /portal/anuncios/{codigo}/historia`
La historia del lugar, sin cuenta. Arriendos que terminaron y arreglos resueltos, solo de este lugar. Sale de los registros: quien arrienda no la puede cambiar. No dice quién vivió ahí, ni valores, atrasos o desacuerdos, ni si un arriendo terminó antes de tiempo.

**Pantalla:** El anuncio, «Historia del lugar».

```json
{
 "sin_datos": true,
 "arriendos": [],
 "arreglos": [],
 "quien_arrienda": {
  "correo_comprobado": false,
  "dias_promedio_en_resolver": null,
  "arriendos_con_paz_y_salvo": null,
  "origen": "REGISTRO"
 }
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 404 | Lo mismo que el anuncio. ANUNCIO_ARRENDADO: ya se arrendó. NO_ENCONTRADO: no existe, ya no se ve o el portal está apagado. | `ANUNCIO_ARRENDADO`: «Ya se arrendó» y buscar parecidos. `NO_ENCONTRADO`: «Ya no está disponible» y volver a la lista. |
| 429 | DEMASIADAS_SOLICITUDES: más de 60 por minuto desde la misma dirección. | Esperar un minuto. |

### `GET /portal/comparar`
Dos anuncios y cuánto cambia el total al mes. Cada uno con una sola foto. No dice cuál es mejor.

**Pantalla:** Comparar dos.

**Parámetros:** `a`, `b`

```json
{
 "a": {
  "codigo": "DBV6LLBW",
  "titulo": "Apartamento de 2 habitaciones",
  "descripcion": null,
  "tipo": "APARTAMENTO",
  "ciudad": "Bogotá",
  "localidad": "Suba",
  "barrio": "Pasadena",
  "fotos": [
   {
    "url": "https://… (vence en 1 hora)",
    "miniatura_url": "https://… (vence en 1 hora)"
   }
  ],
  "metros_cuadrados": 54,
  "numero_habitaciones": 2,
  "numero_banos": 1,
  "piso": 3,
  "ascensor": null,
  "acepta_mascotas": true,
  "amoblado": false,
  "parqueadero": "NO_TIENE",
  "administracion": "APARTE",
  "servicios_incluidos": false,
  "respaldo_pedido": "CODEUDOR",
  "libre_desde": null,
  "al_mes": {
   "total_centavos": 123000000,
   "renglones": [
    {
     "concepto": "ARRIENDO",
     "valor_centavos": 90000000,
     "incluido": false,
     "origen": "DECLARADO"
    },
    {
     "concepto": "ADMINISTRACION",
     "origen": "DECLARADO",
     "valor_centavos": 18000000,
     "incluido": false
    }
   ]
  },
  "sin_deposito": true,
  "arrienda": "Rosalba"
 },
 "b": {
  "codigo": "WWUM2FER",
  "titulo": "Apartamento de 2 habitaciones",
  "descripcion": null,
  "tipo": "APARTAMENTO",
  "ciudad": "Bogotá",
  "localidad": "Suba",
  "barrio": "Pasadena",
  "fotos": [
   {
    "url": "https://… (vence en 1 hora)",
    "miniatura_url": "https://… (vence en 1 hora)"
   }
  ],
  "metros_cuadrados": 54,
  "numero_habitaciones": 2,
  "numero_banos": 1,
  "piso": 3,
  "ascensor": null,
  "acepta_mascotas": true,
  "amoblado": false,
  "parqueadero": "NO_TIENE",
  "administracion": "APARTE",
  "servicios_incluidos": false,
  "respaldo_pedido": "CODEUDOR",
  "libre_desde": null,
  "al_mes": {
   "total_centavos": 128000000,
   "renglones": [
    {
     "concepto": "ARRIENDO",
     "valor_centavos": 95000000,
     "incluido": false,
     "origen": "DECLARADO"
    },
    {
     "concepto": "ADMINISTRACION",
     "origen": "DECLARADO",
     "valor_centavos": 18000000,
     "incluido": false
    }
   ]
  },
  "sin_deposito": true,
  "arrienda": "Rosalba"
 },
 "diferencia_centavos": 5000000
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 400 | ANUNCIOS_IGUALES. | Pedir escoger otro. |
| 404 | NO_ENCONTRADO: no existe, ya no se ve o el portal está apagado; la respuesta es la misma. `detalles.codigos` dice cuáles. | «Ya no está disponible» y volver a la lista. |
| 429 | DEMASIADAS_SOLICITUDES: más de 30 por minuto desde la misma dirección. | Esperar un minuto. |

## 3. Guardar, «Avísame» y «dilo con tus palabras» (quien busca)


### `GET /inquilino/guardados`
Los anuncios que guardé, el último primero. Uno que ya no se ve sigue en la lista, con `aviso` y sin `anuncio`.

**Pantalla:** «Guardados».

```json
[
 {
  "codigo": "VKHW5JGB",
  "guardado_en": "2026-12-27T01:59:57.381Z",
  "estado": "YA_SE_ARRENDO",
  "aviso": "Ya se arrendó",
  "titulo": "Apartamento de 2 habitaciones",
  "tipo": "APARTAMENTO",
  "ciudad": "Bogotá",
  "localidad": "Suba",
  "barrio": "Niza",
  "anuncio": null
 }
]
```

### `POST /inquilino/guardados/{codigo}`
Guardar un anuncio. Guardarlo dos veces no hace nada.

**Pantalla:** El corazón del anuncio.

```json
{
 "codigo": "VKHW5JGB",
 "guardado": true
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 404 | NO_ENCONTRADO: no existe o ya no se ve. | «Ya no está disponible» y volver a la lista. |
| 409 | MAXIMO_DE_GUARDADOS: hasta 100 (`detalles.maximo`). | Ir a Guardados para quitar alguno. |

### `DELETE /inquilino/guardados/{codigo}`
Quitar un anuncio de los guardados. Quitar uno que no estaba no hace nada.

**Pantalla:** El corazón del anuncio.

```json
{
 "codigo": "VKHW5JGB",
 "guardado": false
}
```

### `GET /inquilino/busquedas`
Mis búsquedas guardadas, la primera primero.

**Pantalla:** «Avísame».

```json
[
 {
  "id": "7109c15f-…",
  "filtros": {
   "tipo": null,
   "ciudad": "Bogotá",
   "zonas": [
    "Pasadena"
   ],
   "maximo_centavos": 150000000,
   "mascotas": true,
   "amoblado": null,
   "parqueadero": null,
   "sin_codeudor": null,
   "ascensor": null,
   "con_historia": null,
   "habitaciones_minimas": null
  },
  "frecuencia": "APENAS_SALGA",
  "activa": true,
  "desde": "2026-12-27T01:59:59.042Z",
  "creado_en": "2026-12-27T01:59:59.042Z",
  "avisados": [
   {
    "anuncio_id": "ad4b5ded-…",
    "codigo": "DBV6LLBW",
    "avisado_en": "2026-12-27T01:59:59.081Z"
   }
  ]
 }
]
```

### `POST /inquilino/busquedas`
«Avísame»: guardar una búsqueda. Los mismos filtros de `GET /portal/anuncios`. No avisa lo que ya estaba publicado: para eso está buscar. Hasta 5 por persona, encendidas o no; guardar otra vez lo mismo deja una sola. Llegan como mucho 5 avisos de estos al día; lo que pase de ahí sale al día siguiente, todo en un aviso.

**Pantalla:** Buscar: «Avísame cuando salga algo así».

| Campo | Obligatorio | Qué es |
|---|---|---|
| `tipo` | no | `APARTAMENTO` \| `CASA` \| `LOCAL` \| `PARQUEADERO` \| `HABITACION` o null.  |
| `ciudad` | no | texto o null. Sin importar tildes ni mayúsculas. |
| `zonas` | no | lista de texto. Barrios o localidades, con el nombre completo (los de `GET /portal/zonas`); basta con que case uno. En la dirección se repite: `zonas=Suba&zonas=Niza`. |
| `maximo_centavos` | no | número o null. Lo máximo al mes con todo (`al_mes.total_centavos`). |
| `mascotas` | no | sí o no o null. `true`: aceptan mascotas. `false`: no aceptan. Si da igual, no lo mandes. |
| `amoblado` | no | sí o no o null. `true`: con muebles. `false`: sin muebles. |
| `parqueadero` | no | sí o no o null. `true`: tiene, incluido o aparte. `false`: no tiene. |
| `sin_codeudor` | no | sí o no o null. `true`: no piden codeudor. `false`: sí piden. |
| `ascensor` | no | sí o no o null. `true`: tiene. `false`: no tiene. Si nadie lo ha dicho, no sale en ninguno de los dos. |
| `con_historia` | no | sí o no o null. `true`: el lugar tiene arriendos terminados o arreglos resueltos en RentCheck. `false`: no tiene. |
| `habitaciones_minimas` | no | número o null.  |
| `frecuencia` | sí | `APENAS_SALGA` \| `UNA_VEZ_AL_DIA`. `APENAS_SALGA`: un aviso cuando se publica, se activa o baja de precio uno así. `UNA_VEZ_AL_DIA`: todo lo de ayer en un solo aviso. |

```json
{
 "id": "7109c15f-…",
 "filtros": {
  "tipo": null,
  "ciudad": "Bogotá",
  "zonas": [
   "Pasadena"
  ],
  "maximo_centavos": 150000000,
  "mascotas": true,
  "amoblado": null,
  "parqueadero": null,
  "sin_codeudor": null,
  "ascensor": null,
  "con_historia": null,
  "habitaciones_minimas": null
 },
 "frecuencia": "APENAS_SALGA",
 "activa": true,
 "desde": "2026-12-27T01:59:59.042Z",
 "creado_en": "2026-12-27T01:59:59.042Z",
 "avisados": []
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 400 | VALIDACION (datos inválidos o campos de más), BUSQUEDA_SIN_FILTROS (no se escogió nada) o LUGAR_CON_DATOS (un lugar trae una dirección o un celular). | `VALIDACION`: Señalar el campo. `BUSQUEDA_SIN_FILTROS`: Pedir por lo menos un filtro. `LUGAR_CON_DATOS`: Pedir solo el barrio o la localidad. |
| 409 | MAXIMO_DE_BUSQUEDAS: ya hay 5 (`detalles.maximo`). | Ir a «Avísame» para borrar una. |

### `PATCH /inquilino/busquedas/{id}`
Cambiar una búsqueda, apagarla o encenderla. Lo que no llega queda como estaba y `null` quita ese filtro. Al cambiar los filtros o volver a encenderla, solo avisa lo que salga desde ese momento.

**Pantalla:** «Avísame»: editar, apagar o encender.

| Campo | Obligatorio | Qué es |
|---|---|---|
| `tipo` | no | `APARTAMENTO` \| `CASA` \| `LOCAL` \| `PARQUEADERO` \| `HABITACION` o null.  |
| `ciudad` | no | texto o null. Sin importar tildes ni mayúsculas. |
| `zonas` | no | lista de texto. Barrios o localidades, con el nombre completo (los de `GET /portal/zonas`); basta con que case uno. En la dirección se repite: `zonas=Suba&zonas=Niza`. |
| `maximo_centavos` | no | número o null. Lo máximo al mes con todo (`al_mes.total_centavos`). |
| `mascotas` | no | sí o no o null. `true`: aceptan mascotas. `false`: no aceptan. Si da igual, no lo mandes. |
| `amoblado` | no | sí o no o null. `true`: con muebles. `false`: sin muebles. |
| `parqueadero` | no | sí o no o null. `true`: tiene, incluido o aparte. `false`: no tiene. |
| `sin_codeudor` | no | sí o no o null. `true`: no piden codeudor. `false`: sí piden. |
| `ascensor` | no | sí o no o null. `true`: tiene. `false`: no tiene. Si nadie lo ha dicho, no sale en ninguno de los dos. |
| `con_historia` | no | sí o no o null. `true`: el lugar tiene arriendos terminados o arreglos resueltos en RentCheck. `false`: no tiene. |
| `habitaciones_minimas` | no | número o null.  |
| `frecuencia` | no | `APENAS_SALGA` \| `UNA_VEZ_AL_DIA`. `APENAS_SALGA`: un aviso cuando se publica, se activa o baja de precio uno así. `UNA_VEZ_AL_DIA`: todo lo de ayer en un solo aviso. |
| `activa` | no | sí o no. `false` la apaga: sigue guardada, pero no avisa. |

```json
{
 "id": "7109c15f-…",
 "filtros": {
  "tipo": null,
  "ciudad": "Bogotá",
  "zonas": [
   "Pasadena"
  ],
  "maximo_centavos": 150000000,
  "mascotas": true,
  "amoblado": null,
  "parqueadero": null,
  "sin_codeudor": null,
  "ascensor": null,
  "con_historia": null,
  "habitaciones_minimas": null
 },
 "frecuencia": "APENAS_SALGA",
 "activa": false,
 "desde": "2026-12-27T01:59:59.042Z",
 "creado_en": "2026-12-27T01:59:59.042Z",
 "avisados": [
  {
   "anuncio_id": "ad4b5ded-…",
   "codigo": "DBV6LLBW",
   "avisado_en": "2026-12-27T01:59:59.081Z"
  }
 ]
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 400 | SIN_CAMPOS (no llegó nada), VALIDACION (datos inválidos o campos de más), BUSQUEDA_SIN_FILTROS (no se escogió nada) o LUGAR_CON_DATOS (un lugar trae una dirección o un celular). | `SIN_CAMPOS`: No llamar si nada cambió. `VALIDACION`: Señalar el campo. `BUSQUEDA_SIN_FILTROS`: Pedir por lo menos un filtro. `LUGAR_CON_DATOS`: Pedir solo el barrio o la localidad. |
| 404 | NO_ENCONTRADO: no existe o no es tuya. | «Ya no está disponible» y volver a la lista. |

### `DELETE /inquilino/busquedas/{id}`
Borrar una búsqueda.

**Pantalla:** «Avísame».

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 404 | NO_ENCONTRADO: no existe o no es tuya. | «Ya no está disponible» y volver a la lista. |

### `POST /portal/entender`
«Dilo con tus palabras»: de un texto a los filtros. No busca ni guarda nada: la persona revisa los filtros y decide. Las reglas del servidor entienden lo más común; la IA solo ayuda con lo que falte, si está encendida, y sin ella responde igual. Nunca trae un valor que la persona no escribió.

**Pantalla:** La caja «Dilo con tus palabras». Muestra los filtros para revisarlos y, aparte, `no_entendido`.

| Campo | Obligatorio | Qué es |
|---|---|---|
| `texto` | sí | texto.  |

```json
{
 "filtros": {
  "zonas": [
   "Suba"
  ],
  "maximo_centavos": 200000000,
  "tipo": "APARTAMENTO",
  "mascotas": true
 },
 "no_entendido": [],
 "ia": {
  "usada": false
 }
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 400 | VALIDACION: sin texto, con más de 300 letras o campos de más. | Señalar el campo. |
| 429 | DEMASIADAS_SOLICITUDES: más de 20 por minuto. | Esperar un minuto. |

## 4. Conversaciones
`toca` dice qué sigue para quien mira: la app muestra el botón de eso. `aviso_no_pagues: true` pide mostrar un aviso fijo: «No mandes plata antes de ver el lugar y firmar». El celular de la otra persona viene en `whatsapp` solo si lo compartió; en null no digas que existe.


### `POST /portal/anuncios/{codigo}/preguntar`
Preguntar por un anuncio. Abre la conversación con quien arrienda, que ve el primer nombre y lo que se cuenta aquí. Una por persona y anuncio.

**Pantalla:** El anuncio: «Preguntar».

**Parámetros:** `Idempotency-Key` (opcional)

| Campo | Obligatorio | Qué es |
|---|---|---|
| `personas` | sí | número. Cuántas personas van a vivir. |
| `mascota` | sí | `NO` \| `GATO` \| `PERRO` \| `OTRA`.  |
| `codeudor` | sí | `SI` \| `NO` \| `LO_BUSCO`.  |
| `mudanza_desde` | sí | texto (date). Desde qué día se mudaría: de hoy a un año. |
| `mensaje` | sí | texto.  |

```json
{
 "id": "514a11a7-…",
 "estado": "ABIERTA",
 "motivo_cierre": null,
 "cerrada_en": null,
 "creado_en": "2026-12-27T01:59:57.410Z",
 "ultimo_mensaje": {
  "id": "d53aba3e-…",
  "mio": true,
  "texto": "Hola, ¿todavía está libre?",
  "borrado": false,
  "creado_en": "2026-12-27T01:59:57.410Z"
 },
 "sin_leer": 0,
 "toca": "ESPERAR",
 "contrato": null,
 "la_bloqueaste": false,
 "compartiste_whatsapp": false,
 "whatsapp": null,
 "anuncio": {
  "codigo": "VKHW5JGB",
  "estado": "VISIBLE",
  "aviso": null,
  "titulo": "Apartamento de 2 habitaciones",
  "tipo": "APARTAMENTO",
  "ciudad": "Bogotá",
  "localidad": "Suba",
  "barrio": "Niza",
  "foto_url": "https://… (vence en 1 hora)",
  "total_centavos": 153000000,
  "arrienda": "Rosalba"
 },
 "presentacion": {
  "personas": 2,
  "mascota": "GATO",
  "codeudor": "LO_BUSCO",
  "mudanza_desde": "2027-01-15"
 },
 "visita": null
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 400 | VALIDACION o IDEMPOTENCY_KEY_INVALIDA. | `VALIDACION`: Señalar el campo. `IDEMPOTENCY_KEY_INVALIDA`: Es un error de la app. |
| 404 | NO_ENCONTRADO: no existe, ya no se ve o no se le puede preguntar. | «Ya no está disponible» y volver a la lista. |
| 409 | YA_PREGUNTASTE: `detalles.conversacion_id` y `detalles.estado` (ABIERTA o CERRADA) dicen cuál es la que ya hay. LA_BLOQUEASTE: hay que quitar primero el bloqueo que uno mismo puso. SOLICITUD_EN_PROCESO: la misma clave sigue en proceso. | `YA_PREGUNTASTE`: Abrir la conversación de `detalles.conversacion_id`. `LA_BLOQUEASTE`: Ofrecer quitar el bloqueo. `SOLICITUD_EN_PROCESO`: Esperar y repetir con la misma clave. |
| 422 | IDEMPOTENCY_KEY_REUTILIZADA: la misma clave con otro contenido. | Es un error de la app: una clave nueva por cada contenido. |
| 429 | MAXIMO_DE_CONVERSACIONES: hasta 10 abiertas. MAXIMO_DE_PREGUNTAS_HOY: hasta 5 nuevas al día. DEMASIADAS_SOLICITUDES: espera un minuto. | `MAXIMO_DE_CONVERSACIONES`: Ir a las conversaciones para cerrar alguna. `MAXIMO_DE_PREGUNTAS_HOY`: «Mañana puedes preguntar por otros». Ofrecer guardarlo. `DEMASIADAS_SOLICITUDES`: Esperar un minuto. |

### `GET /conversaciones`
Mis conversaciones. Quienes preguntaron por tus anuncios: por anuncio, el más nuevo primero, y en cada uno por orden de llegada. De a 30.

**Pantalla:** Quien arrienda: «Interesados», por anuncio y por orden de llegada. No ofrezcas ordenar ni filtrar por la presentación.

**Parámetros:** `estado` (opcional), `cursor` (opcional), `anuncio_id` (opcional)

```json
{
 "items": [
  {
   "id": "514a11a7-…",
   "estado": "ABIERTA",
   "motivo_cierre": null,
   "cerrada_en": null,
   "creado_en": "2026-12-27T01:59:57.410Z",
   "ultimo_mensaje": {
    "id": "d53aba3e-…",
    "mio": false,
    "texto": "Hola, ¿todavía está libre?",
    "borrado": false,
    "creado_en": "2026-12-27T01:59:57.410Z"
   },
   "sin_leer": 1,
   "toca": "RESPONDER",
   "contrato": null,
   "la_bloqueaste": false,
   "compartiste_whatsapp": false,
   "whatsapp": null,
   "anuncio": {
    "id": "d39d3ea1-…",
    "codigo": "VKHW5JGB",
    "titulo": "Apartamento de 2 habitaciones",
    "unidad_id": "370908b1-…",
    "unidad": "El de Gertrudis 2"
   },
   "quien_busca": {
    "nombre": "Hermenegildo",
    "personas": 2,
    "mascota": "GATO",
    "codeudor": "LO_BUSCO",
    "mudanza_desde": "2027-01-15"
   },
   "visita": null
  },
  {
   "id": "a3686441-…",
   "estado": "ABIERTA",
   "motivo_cierre": null,
   "cerrada_en": null,
   "creado_en": "2026-12-27T01:59:57.476Z",
   "ultimo_mensaje": {
    "id": "bda95b39-…",
    "mio": false,
    "texto": "Hola, ¿todavía está libre?",
    "borrado": false,
    "creado_en": "2026-12-27T01:59:57.476Z"
   },
   "sin_leer": 1,
   "toca": "RESPONDER",
   "contrato": null,
   "la_bloqueaste": false,
   "compartiste_whatsapp": false,
   "whatsapp": null,
   "anuncio": {
    "id": "d39d3ea1-…",
    "codigo": "VKHW5JGB",
    "titulo": "Apartamento de 2 habitaciones",
    "unidad_id": "370908b1-…",
    "unidad": "El de Gertrudis 2"
   },
   "quien_busca": {
    "nombre": "Saturnina",
    "personas": 2,
    "mascota": "GATO",
    "codeudor": "LO_BUSCO",
    "mudanza_desde": "2027-01-15"
   },
   "visita": null
  }
 ],
 "siguiente_cursor": null
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 400 | VALIDACION o CURSOR_INVALIDO. | `VALIDACION`: Señalar el campo. `CURSOR_INVALIDO`: Empezar la lista desde el principio. |
| 404 | El portal está apagado. | «Ya no está disponible» y volver a la lista. |

### `GET /conversaciones/{id}`
Una conversación con sus mensajes. Sin parámetros, los últimos 30. Con `cursor`, los de más atrás. Con `despues_de`, hasta 100 de los que llegaron después de ese: para refrescar sin volver a cargar todo. Leerla no la marca como leída.

**Pantalla:** Quien arrienda: el chat. Refresca con `despues_de`.

**Parámetros:** `cursor` (opcional), `despues_de` (opcional)

```json
{
 "id": "04f37a57-…",
 "estado": "CERRADA",
 "motivo_cierre": "SE_ARRENDO",
 "cerrada_en": "2026-12-27T02:00:00.265Z",
 "creado_en": "2026-12-27T02:00:00.229Z",
 "ultimo_mensaje": {
  "id": "c3fa08ce-…",
  "mio": false,
  "texto": "Mensaje borrado",
  "borrado": true,
  "creado_en": "2026-12-27T02:00:00.229Z"
 },
 "sin_leer": 1,
 "toca": "NADA",
 "contrato": null,
 "la_bloqueaste": false,
 "compartiste_whatsapp": false,
 "whatsapp": null,
 "anuncio": {
  "id": "ad4b5ded-…",
  "codigo": "DBV6LLBW",
  "titulo": "Apartamento de 2 habitaciones",
  "unidad_id": "f83a365b-…",
  "unidad": "El de Gertrudis 11"
 },
 "quien_busca": {
  "nombre": "Cuenta cerrada",
  "personas": null,
  "mascota": null,
  "codeudor": null,
  "mudanza_desde": null
 },
 "visita": null,
 "mensajes": [
  {
   "id": "c3fa08ce-…",
   "mio": false,
   "texto": "Mensaje borrado",
   "borrado": true,
   "creado_en": "2026-12-27T02:00:00.229Z"
  }
 ],
 "siguiente_cursor": null,
 "hay_mas_nuevos": false,
 "aviso_no_pagues": false
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 400 | CURSOR_INVALIDO: `cursor` o `despues_de` no es un mensaje de esta conversación. VALIDACION: vienen los dos. | `CURSOR_INVALIDO`: Empezar la lista desde el principio. `VALIDACION`: Señalar el campo. |
| 404 | La conversación no existe o es de otras personas, o el portal está apagado. | «Ya no está disponible» y volver a la lista. |

### `POST /conversaciones/{id}/mensajes`
Escribir un mensaje. No se puede cambiar ni borrar después. A la otra persona le llega un solo aviso hasta que lea, no uno por mensaje.

**Pantalla:** El chat.

**Parámetros:** `Idempotency-Key` (opcional)

| Campo | Obligatorio | Qué es |
|---|---|---|
| `texto` | sí | texto.  |

```json
{
 "id": "88599ca7-…",
 "mio": true,
 "texto": "Sí, está libre. ¿Cuándo quieres verlo?",
 "borrado": false,
 "creado_en": "2026-12-27T01:59:57.628Z"
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 400 | VALIDACION o IDEMPOTENCY_KEY_INVALIDA. | `VALIDACION`: Señalar el campo. `IDEMPOTENCY_KEY_INVALIDA`: Es un error de la app. |
| 404 | La conversación no existe o es de otras personas, o el portal está apagado. | «Ya no está disponible» y volver a la lista. |
| 409 | NO_PUEDES_ESCRIBIR: la conversación está cerrada o, por cualquier otra razón, ya no se le puede escribir a esa persona. SOLICITUD_EN_PROCESO: la misma clave sigue en proceso. | `NO_PUEDES_ESCRIBIR`: Dejar el chat solo para leer. No decir por qué: puede ser un bloqueo. `SOLICITUD_EN_PROCESO`: Esperar y repetir con la misma clave. |
| 422 | IDEMPOTENCY_KEY_REUTILIZADA: la misma clave con otro contenido. | Es un error de la app: una clave nueva por cada contenido. |
| 429 | DEMASIADAS_SOLICITUDES: espera un minuto. | Esperar un minuto. |

### `POST /conversaciones/{id}/leida`
Marcar leída. Si no queda nada por leer, los avisos de esta conversación también quedan leídos.

**Pantalla:** El chat, al verlo.

| Campo | Obligatorio | Qué es |
|---|---|---|
| `hasta` | no | texto (uuid). El último mensaje que se alcanzó a ver: los que llegaron después siguen sin leer. Sin él, queda leída toda. |

```json
{
 "id": "f424c53a-…",
 "estado": "ABIERTA",
 "motivo_cierre": null,
 "cerrada_en": null,
 "creado_en": "2026-12-27T02:00:00.679Z",
 "ultimo_mensaje": {
  "id": "dc797415-…",
  "mio": false,
  "texto": "Hola, ¿todavía está libre?",
  "borrado": false,
  "creado_en": "2026-12-27T02:00:00.679Z"
 },
 "sin_leer": 0,
 "toca": "RESPONDER",
 "contrato": null,
 "la_bloqueaste": false,
 "compartiste_whatsapp": false,
 "whatsapp": null,
 "anuncio": {
  "id": "05b18e11-…",
  "codigo": "AYM4XNHS",
  "titulo": "Apartamento con buena luz",
  "unidad_id": "8f2d7e98-…",
  "unidad": "El de Gertrudis 14"
 },
 "quien_busca": {
  "nombre": "Eduviges",
  "personas": 2,
  "mascota": "GATO",
  "codeudor": "LO_BUSCO",
  "mudanza_desde": "2027-01-15"
 },
 "visita": null
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 400 | VALIDACION: `hasta` no es un mensaje de esta conversación. | Señalar el campo. |
| 404 | La conversación no existe o es de otras personas, o el portal está apagado. | «Ya no está disponible» y volver a la lista. |

### `POST /conversaciones/{id}/whatsapp`
Compartir mi WhatsApp en esta conversación. La otra persona ve el celular que tengas en tu cuenta. Solo el tuyo y solo aquí. No se puede deshacer. Repetirlo no hace nada.

**Pantalla:** El chat.

```json
{
 "id": "f424c53a-…",
 "estado": "ABIERTA",
 "motivo_cierre": null,
 "cerrada_en": null,
 "creado_en": "2026-12-27T02:00:00.679Z",
 "ultimo_mensaje": {
  "id": "6610d7b4-…",
  "mio": false,
  "texto": "Prefiero verlo primero.",
  "borrado": false,
  "creado_en": "2026-12-27T02:00:00.811Z"
 },
 "sin_leer": 1,
 "toca": "RESPONDER",
 "contrato": null,
 "la_bloqueaste": false,
 "compartiste_whatsapp": true,
 "whatsapp": null,
 "anuncio": {
  "id": "05b18e11-…",
  "codigo": "AYM4XNHS",
  "titulo": "Apartamento con buena luz",
  "unidad_id": "8f2d7e98-…",
  "unidad": "El de Gertrudis 14"
 },
 "quien_busca": {
  "nombre": "Eduviges",
  "personas": 2,
  "mascota": "GATO",
  "codeudor": "LO_BUSCO",
  "mudanza_desde": "2027-01-15"
 },
 "visita": null
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 404 | La conversación no existe o es de otras personas, o el portal está apagado. | «Ya no está disponible» y volver a la lista. |
| 409 | NO_PUEDES_ESCRIBIR: la conversación está cerrada o, por cualquier otra razón, ya no se le puede escribir a esa persona. SIN_CELULAR: tu cuenta no tiene celular. | `NO_PUEDES_ESCRIBIR`: Dejar el chat solo para leer. No decir por qué: puede ser un bloqueo. `SIN_CELULAR`: Ir al perfil para agregarlo. |
| 429 | DEMASIADAS_SOLICITUDES: espera un minuto. | Esperar un minuto. |

### `POST /conversaciones/{id}/cerrar`
Cerrar la conversación. Se puede seguir leyendo, no escribir, y no se vuelve a abrir. La visita que estaba en pie se cancela. Repetirlo no hace nada.

**Pantalla:** El chat.

```json
{
 "id": "f424c53a-…",
 "estado": "CERRADA",
 "motivo_cierre": "LA_CERRO_QUIEN_BUSCA",
 "cerrada_en": "2026-12-27T02:00:01.303Z",
 "creado_en": "2026-12-27T02:00:00.679Z",
 "ultimo_mensaje": {
  "id": "6610d7b4-…",
  "mio": false,
  "texto": "Prefiero verlo primero.",
  "borrado": false,
  "creado_en": "2026-12-27T02:00:00.811Z"
 },
 "sin_leer": 1,
 "toca": "NADA",
 "contrato": null,
 "la_bloqueaste": false,
 "compartiste_whatsapp": true,
 "whatsapp": null,
 "anuncio": {
  "id": "05b18e11-…",
  "codigo": "AYM4XNHS",
  "titulo": "Apartamento con buena luz",
  "unidad_id": "8f2d7e98-…",
  "unidad": "El de Gertrudis 14"
 },
 "quien_busca": {
  "nombre": "Eduviges",
  "personas": 2,
  "mascota": "GATO",
  "codeudor": "LO_BUSCO",
  "mudanza_desde": "2027-01-15"
 },
 "visita": {
  "id": "0f510eec-…",
  "estado": "NO_VINO",
  "horarios": [
   "2026-12-28T11:00:00.000Z"
  ],
  "escogido": "2026-12-27T01:00:01.147Z",
  "cancelada_por_ti": null,
  "recibe": "Eustaquio",
  "con_otra_visita": []
 }
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 404 | La conversación no existe o es de otras personas, o el portal está apagado. | «Ya no está disponible» y volver a la lista. |
| 429 | DEMASIADAS_SOLICITUDES: espera un minuto. | Esperar un minuto. |

### `GET /inquilino/conversaciones`
Mis conversaciones. Los lugares por los que preguntaste: el del último mensaje, primero. De a 30.

**Pantalla:** Quien busca: «Mis preguntas».

**Parámetros:** `estado` (opcional), `cursor` (opcional)

```json
{
 "items": [
  {
   "id": "f424c53a-…",
   "estado": "ABIERTA",
   "motivo_cierre": null,
   "cerrada_en": null,
   "creado_en": "2026-12-27T02:00:00.679Z",
   "ultimo_mensaje": {
    "id": "6610d7b4-…",
    "mio": true,
    "texto": "Prefiero verlo primero.",
    "borrado": false,
    "creado_en": "2026-12-27T02:00:00.811Z"
   },
   "sin_leer": 0,
   "toca": "ESPERAR",
   "contrato": null,
   "la_bloqueaste": false,
   "compartiste_whatsapp": false,
   "whatsapp": null,
   "anuncio": {
    "codigo": "AYM4XNHS",
    "estado": "VISIBLE",
    "aviso": null,
    "titulo": "Apartamento con buena luz",
    "tipo": "APARTAMENTO",
    "ciudad": "Bogotá",
    "localidad": "Suba",
    "barrio": "Galerías",
    "foto_url": "https://… (vence en 1 hora)",
    "total_centavos": 143000000,
    "arrienda": "Rosalba"
   },
   "presentacion": {
    "personas": 2,
    "mascota": "GATO",
    "codeudor": "LO_BUSCO",
    "mudanza_desde": "2027-01-15"
   },
   "visita": null
  }
 ],
 "siguiente_cursor": null
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 400 | VALIDACION o CURSOR_INVALIDO. | `VALIDACION`: Señalar el campo. `CURSOR_INVALIDO`: Empezar la lista desde el principio. |
| 404 | El portal está apagado. | «Ya no está disponible» y volver a la lista. |

### `GET /inquilino/conversaciones/{id}`
Una conversación con sus mensajes. Sin parámetros, los últimos 30. Con `cursor`, los de más atrás. Con `despues_de`, hasta 100 de los que llegaron después de ese: para refrescar sin volver a cargar todo. Leerla no la marca como leída.

**Pantalla:** Quien busca: el chat.

**Parámetros:** `cursor` (opcional), `despues_de` (opcional)

```json
{
 "id": "a3686441-…",
 "estado": "CERRADA",
 "motivo_cierre": "SE_ARRENDO",
 "cerrada_en": "2026-12-27T01:59:57.820Z",
 "creado_en": "2026-12-27T01:59:57.476Z",
 "ultimo_mensaje": {
  "id": "bda95b39-…",
  "mio": true,
  "texto": "Hola, ¿todavía está libre?",
  "borrado": false,
  "creado_en": "2026-12-27T01:59:57.476Z"
 },
 "sin_leer": 0,
 "toca": "NADA",
 "contrato": null,
 "la_bloqueaste": false,
 "compartiste_whatsapp": false,
 "whatsapp": null,
 "anuncio": {
  "codigo": "VKHW5JGB",
  "estado": "YA_SE_ARRENDO",
  "aviso": "Ya se arrendó",
  "titulo": "Apartamento de 2 habitaciones",
  "tipo": "APARTAMENTO",
  "ciudad": "Bogotá",
  "localidad": "Suba",
  "barrio": "Niza",
  "foto_url": null,
  "total_centavos": null,
  "arrienda": "Rosalba"
 },
 "presentacion": {
  "personas": 2,
  "mascota": "GATO",
  "codeudor": "LO_BUSCO",
  "mudanza_desde": "2027-01-15"
 },
 "visita": null,
 "mensajes": [
  {
   "id": "bda95b39-…",
   "mio": true,
   "texto": "Hola, ¿todavía está libre?",
   "borrado": false,
   "creado_en": "2026-12-27T01:59:57.476Z"
  }
 ],
 "siguiente_cursor": null,
 "hay_mas_nuevos": false,
 "aviso_no_pagues": false
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 400 | CURSOR_INVALIDO: `cursor` o `despues_de` no es un mensaje de esta conversación. VALIDACION: vienen los dos. | `CURSOR_INVALIDO`: Empezar la lista desde el principio. `VALIDACION`: Señalar el campo. |
| 404 | La conversación no existe o es de otras personas, o el portal está apagado. | «Ya no está disponible» y volver a la lista. |

### `POST /inquilino/conversaciones/{id}/mensajes`
Escribir un mensaje. No se puede cambiar ni borrar después. A la otra persona le llega un solo aviso hasta que lea, no uno por mensaje.

**Pantalla:** El chat.

**Parámetros:** `Idempotency-Key` (opcional)

| Campo | Obligatorio | Qué es |
|---|---|---|
| `texto` | sí | texto.  |

```json
{
 "id": "6610d7b4-…",
 "mio": true,
 "texto": "Prefiero verlo primero.",
 "borrado": false,
 "creado_en": "2026-12-27T02:00:00.811Z"
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 400 | VALIDACION o IDEMPOTENCY_KEY_INVALIDA. | `VALIDACION`: Señalar el campo. `IDEMPOTENCY_KEY_INVALIDA`: Es un error de la app. |
| 404 | La conversación no existe o es de otras personas, o el portal está apagado. | «Ya no está disponible» y volver a la lista. |
| 409 | NO_PUEDES_ESCRIBIR: la conversación está cerrada o, por cualquier otra razón, ya no se le puede escribir a esa persona. SOLICITUD_EN_PROCESO: la misma clave sigue en proceso. | `NO_PUEDES_ESCRIBIR`: Dejar el chat solo para leer. No decir por qué: puede ser un bloqueo. `SOLICITUD_EN_PROCESO`: Esperar y repetir con la misma clave. |
| 422 | IDEMPOTENCY_KEY_REUTILIZADA: la misma clave con otro contenido. | Es un error de la app: una clave nueva por cada contenido. |
| 429 | DEMASIADAS_SOLICITUDES: espera un minuto. | Esperar un minuto. |

### `POST /inquilino/conversaciones/{id}/leida`
Marcar leída. Si no queda nada por leer, los avisos de esta conversación también quedan leídos.

**Pantalla:** El chat, al verlo.

| Campo | Obligatorio | Qué es |
|---|---|---|
| `hasta` | no | texto (uuid). El último mensaje que se alcanzó a ver: los que llegaron después siguen sin leer. Sin él, queda leída toda. |

```json
{
 "id": "f424c53a-…",
 "estado": "ABIERTA",
 "motivo_cierre": null,
 "cerrada_en": null,
 "creado_en": "2026-12-27T02:00:00.679Z",
 "ultimo_mensaje": {
  "id": "762f5dbe-…",
  "mio": false,
  "texto": "Consígname un anticipo para separarlo.",
  "borrado": false,
  "creado_en": "2026-12-27T02:00:00.758Z"
 },
 "sin_leer": 0,
 "toca": "RESPONDER",
 "contrato": null,
 "la_bloqueaste": false,
 "compartiste_whatsapp": false,
 "whatsapp": null,
 "anuncio": {
  "codigo": "AYM4XNHS",
  "estado": "VISIBLE",
  "aviso": null,
  "titulo": "Apartamento con buena luz",
  "tipo": "APARTAMENTO",
  "ciudad": "Bogotá",
  "localidad": "Suba",
  "barrio": "Galerías",
  "foto_url": "https://… (vence en 1 hora)",
  "total_centavos": 143000000,
  "arrienda": "Rosalba"
 },
 "presentacion": {
  "personas": 2,
  "mascota": "GATO",
  "codeudor": "LO_BUSCO",
  "mudanza_desde": "2027-01-15"
 },
 "visita": null
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 400 | VALIDACION: `hasta` no es un mensaje de esta conversación. | Señalar el campo. |
| 404 | La conversación no existe o es de otras personas, o el portal está apagado. | «Ya no está disponible» y volver a la lista. |

### `POST /inquilino/conversaciones/{id}/whatsapp`
Compartir mi WhatsApp en esta conversación. La otra persona ve el celular que tengas en tu cuenta. Solo el tuyo y solo aquí. No se puede deshacer. Repetirlo no hace nada.

**Pantalla:** El chat.

```json
{
 "id": "514a11a7-…",
 "estado": "ABIERTA",
 "motivo_cierre": null,
 "cerrada_en": null,
 "creado_en": "2026-12-27T01:59:57.410Z",
 "ultimo_mensaje": {
  "id": "88599ca7-…",
  "mio": false,
  "texto": "Sí, está libre. ¿Cuándo quieres verlo?",
  "borrado": false,
  "creado_en": "2026-12-27T01:59:57.628Z"
 },
 "sin_leer": 1,
 "toca": "RESPONDER",
 "contrato": null,
 "la_bloqueaste": false,
 "compartiste_whatsapp": true,
 "whatsapp": null,
 "anuncio": {
  "codigo": "VKHW5JGB",
  "estado": "VISIBLE",
  "aviso": null,
  "titulo": "Apartamento de 2 habitaciones",
  "tipo": "APARTAMENTO",
  "ciudad": "Bogotá",
  "localidad": "Suba",
  "barrio": "Niza",
  "foto_url": "https://… (vence en 1 hora)",
  "total_centavos": 153000000,
  "arrienda": "Rosalba"
 },
 "presentacion": {
  "personas": 2,
  "mascota": "GATO",
  "codeudor": "LO_BUSCO",
  "mudanza_desde": "2027-01-15"
 },
 "visita": {
  "id": "81f27555-…",
  "estado": "CONFIRMADA",
  "horarios": [
   "2026-12-28T01:59:00.000Z",
   "2026-12-29T01:59:00.000Z"
  ],
  "escogido": "2026-12-28T01:59:00.000Z",
  "cancelada_por_ti": null,
  "lugar": {
   "direccion": "Transversal 77 # 131-29 Interior 4",
   "ciudad": "Bogotá",
   "nombre": "El de Gertrudis 2",
   "recibe": "Eustaquio, el de la portería"
  }
 }
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 404 | La conversación no existe o es de otras personas, o el portal está apagado. | «Ya no está disponible» y volver a la lista. |
| 409 | NO_PUEDES_ESCRIBIR: la conversación está cerrada o, por cualquier otra razón, ya no se le puede escribir a esa persona. SIN_CELULAR: tu cuenta no tiene celular. | `NO_PUEDES_ESCRIBIR`: Dejar el chat solo para leer. No decir por qué: puede ser un bloqueo. `SIN_CELULAR`: Ir al perfil para agregarlo. |
| 429 | DEMASIADAS_SOLICITUDES: espera un minuto. | Esperar un minuto. |

### `POST /inquilino/conversaciones/{id}/cerrar`
Cerrar la conversación. Se puede seguir leyendo, no escribir, y no se vuelve a abrir. La visita que estaba en pie se cancela. Repetirlo no hace nada.

**Pantalla:** El chat.

```json
{
 "id": "f424c53a-…",
 "estado": "CERRADA",
 "motivo_cierre": "LA_CERRO_QUIEN_BUSCA",
 "cerrada_en": "2026-12-27T02:00:01.303Z",
 "creado_en": "2026-12-27T02:00:00.679Z",
 "ultimo_mensaje": {
  "id": "6610d7b4-…",
  "mio": true,
  "texto": "Prefiero verlo primero.",
  "borrado": false,
  "creado_en": "2026-12-27T02:00:00.811Z"
 },
 "sin_leer": 0,
 "toca": "NADA",
 "contrato": null,
 "la_bloqueaste": false,
 "compartiste_whatsapp": false,
 "whatsapp": "3001234567",
 "anuncio": {
  "codigo": "AYM4XNHS",
  "estado": "VISIBLE",
  "aviso": null,
  "titulo": "Apartamento con buena luz",
  "tipo": "APARTAMENTO",
  "ciudad": "Bogotá",
  "localidad": "Suba",
  "barrio": "Galerías",
  "foto_url": "https://… (vence en 1 hora)",
  "total_centavos": 143000000,
  "arrienda": "Rosalba"
 },
 "presentacion": {
  "personas": 2,
  "mascota": "GATO",
  "codeudor": "LO_BUSCO",
  "mudanza_desde": "2027-01-15"
 },
 "visita": {
  "id": "0f510eec-…",
  "estado": "NO_VINO",
  "horarios": [
   "2026-12-28T11:00:00.000Z"
  ],
  "escogido": "2026-12-27T01:00:01.147Z",
  "cancelada_por_ti": null,
  "lugar": null
 }
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 404 | La conversación no existe o es de otras personas, o el portal está apagado. | «Ya no está disponible» y volver a la lista. |
| 429 | DEMASIADAS_SOLICITUDES: espera un minuto. | Esperar un minuto. |

## 5. Visitas
La dirección, el nombre del lugar y quién recibe vienen en `visita.lugar` solo con la visita confirmada. Si se cancela vuelven a ser null: no los guardes en el celular.


### `POST /conversaciones/{id}/visitas`
Proponer una visita. Proponer otra vez reemplaza la anterior, aunque ya estuviera confirmada, y se le avisa a quien busca. Quien busca no ve quién recibe hasta que confirme. `visita.con_otra_visita` dice a cuáles horarios ya tienes otra.

**Pantalla:** Quien arrienda: proponer de 1 a 3 horarios.

| Campo | Obligatorio | Qué es |
|---|---|---|
| `horarios` | sí | lista de texto (date-time). De 1 a 3 horarios distintos, con zona horaria, de una hora en adelante y hasta 30 días. Los segundos se quitan. |
| `recibe` | sí | texto. Quién recibe. Quien busca lo ve solo con la visita confirmada. |

```json
{
 "id": "514a11a7-…",
 "estado": "ABIERTA",
 "motivo_cierre": null,
 "cerrada_en": null,
 "creado_en": "2026-12-27T01:59:57.410Z",
 "ultimo_mensaje": {
  "id": "88599ca7-…",
  "mio": true,
  "texto": "Sí, está libre. ¿Cuándo quieres verlo?",
  "borrado": false,
  "creado_en": "2026-12-27T01:59:57.628Z"
 },
 "sin_leer": 1,
 "toca": "ESPERAR",
 "contrato": null,
 "la_bloqueaste": false,
 "compartiste_whatsapp": false,
 "whatsapp": null,
 "anuncio": {
  "id": "d39d3ea1-…",
  "codigo": "VKHW5JGB",
  "titulo": "Apartamento de 2 habitaciones",
  "unidad_id": "370908b1-…",
  "unidad": "El de Gertrudis 2"
 },
 "quien_busca": {
  "nombre": "Hermenegildo",
  "personas": 2,
  "mascota": "GATO",
  "codeudor": "LO_BUSCO",
  "mudanza_desde": "2027-01-15"
 },
 "visita": {
  "id": "81f27555-…",
  "estado": "PROPUESTA",
  "horarios": [
   "2026-12-28T01:59:00.000Z",
   "2026-12-29T01:59:00.000Z"
  ],
  "escogido": null,
  "cancelada_por_ti": null,
  "recibe": "Eustaquio, el de la portería",
  "con_otra_visita": []
 }
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 400 | VALIDACION, o HORARIOS_INVALIDOS: repetidos, antes de una hora o después de 30 días. | `VALIDACION`: Señalar el campo. `HORARIOS_INVALIDOS`: Pedir horarios distintos, de una hora en adelante y hasta 30 días. |
| 404 | La conversación no existe o es de otras personas, o el portal está apagado. | «Ya no está disponible» y volver a la lista. |
| 409 | NO_PUEDES_ESCRIBIR: la conversación está cerrada o, por cualquier otra razón, ya no se le puede escribir a esa persona. | Dejar el chat solo para leer. No decir por qué: puede ser un bloqueo. |
| 429 | DEMASIADAS_SOLICITUDES: espera un minuto. | Esperar un minuto. |

### `POST /conversaciones/{id}/visitas/{visitaId}/cancelar`
Cancelar la visita. Propuesta o confirmada, cualquiera de los dos. Quien busca deja de ver la dirección. Repetirlo no hace nada.

**Pantalla:** Quien arrienda.

```json
{
 "id": "f424c53a-…",
 "estado": "ABIERTA",
 "motivo_cierre": null,
 "cerrada_en": null,
 "creado_en": "2026-12-27T02:00:00.679Z",
 "ultimo_mensaje": {
  "id": "6610d7b4-…",
  "mio": false,
  "texto": "Prefiero verlo primero.",
  "borrado": false,
  "creado_en": "2026-12-27T02:00:00.811Z"
 },
 "sin_leer": 1,
 "toca": "RESPONDER",
 "contrato": null,
 "la_bloqueaste": false,
 "compartiste_whatsapp": true,
 "whatsapp": null,
 "anuncio": {
  "id": "05b18e11-…",
  "codigo": "AYM4XNHS",
  "titulo": "Apartamento con buena luz",
  "unidad_id": "8f2d7e98-…",
  "unidad": "El de Gertrudis 14"
 },
 "quien_busca": {
  "nombre": "Eduviges",
  "personas": 2,
  "mascota": "GATO",
  "codeudor": "LO_BUSCO",
  "mudanza_desde": "2027-01-15"
 },
 "visita": {
  "id": "5d8939bf-…",
  "estado": "CANCELADA",
  "horarios": [
   "2026-12-28T10:00:00.000Z"
  ],
  "escogido": null,
  "cancelada_por_ti": true,
  "recibe": "Eustaquio",
  "con_otra_visita": []
 }
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 404 | La visita no existe o es de otras personas, o el portal está apagado. | «Ya no está disponible» y volver a la lista. |
| 409 | VISITA_YA_PASO: ya pasó la hora. VISITA_YA_CAMBIO: se reemplazó o ya se había respondido otra cosa. | `VISITA_YA_PASO`: Recargar la conversación. `VISITA_YA_CAMBIO`: Recargar y mostrar la visita de ahora. |
| 429 | DEMASIADAS_SOLICITUDES: espera un minuto. | Esperar un minuto. |

### `POST /conversaciones/{id}/visitas/{visitaId}/no-vino`
Decir que no vino. Solo quien arrienda, con la visita confirmada y después de la hora. Repetirlo no hace nada.

**Pantalla:** Quien arrienda, después de la hora.

```json
{
 "id": "f424c53a-…",
 "estado": "ABIERTA",
 "motivo_cierre": null,
 "cerrada_en": null,
 "creado_en": "2026-12-27T02:00:00.679Z",
 "ultimo_mensaje": {
  "id": "6610d7b4-…",
  "mio": false,
  "texto": "Prefiero verlo primero.",
  "borrado": false,
  "creado_en": "2026-12-27T02:00:00.811Z"
 },
 "sin_leer": 1,
 "toca": "RESPONDER",
 "contrato": null,
 "la_bloqueaste": false,
 "compartiste_whatsapp": true,
 "whatsapp": null,
 "anuncio": {
  "id": "05b18e11-…",
  "codigo": "AYM4XNHS",
  "titulo": "Apartamento con buena luz",
  "unidad_id": "8f2d7e98-…",
  "unidad": "El de Gertrudis 14"
 },
 "quien_busca": {
  "nombre": "Eduviges",
  "personas": 2,
  "mascota": "GATO",
  "codeudor": "LO_BUSCO",
  "mudanza_desde": "2027-01-15"
 },
 "visita": {
  "id": "0f510eec-…",
  "estado": "NO_VINO",
  "horarios": [
   "2026-12-28T11:00:00.000Z"
  ],
  "escogido": "2026-12-27T01:00:01.147Z",
  "cancelada_por_ti": null,
  "recibe": "Eustaquio",
  "con_otra_visita": []
 }
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 404 | La visita no existe o es de otras personas, o el portal está apagado. | «Ya no está disponible» y volver a la lista. |
| 409 | VISITA_SIN_PASAR: todavía no es la hora. VISITA_YA_CAMBIO: no está confirmada. | `VISITA_SIN_PASAR`: No mostrar «No vino» antes de la hora. `VISITA_YA_CAMBIO`: Recargar y mostrar la visita de ahora. |
| 429 | DEMASIADAS_SOLICITUDES: espera un minuto. | Esperar un minuto. |

### `POST /inquilino/conversaciones/{id}/visitas/{visitaId}/escoger`
Escoger un horario y confirmar la visita. Desde aquí, y solo mientras siga confirmada, `visita.lugar` dice la dirección, cómo se llama el lugar y quién recibe. Repetir el mismo horario no hace nada.

**Pantalla:** Quien busca.

| Campo | Obligatorio | Qué es |
|---|---|---|
| `horario` | sí | texto (date-time). Uno de los `horarios` de esa visita, tal como llegó. |

```json
{
 "id": "514a11a7-…",
 "estado": "ABIERTA",
 "motivo_cierre": null,
 "cerrada_en": null,
 "creado_en": "2026-12-27T01:59:57.410Z",
 "ultimo_mensaje": {
  "id": "88599ca7-…",
  "mio": false,
  "texto": "Sí, está libre. ¿Cuándo quieres verlo?",
  "borrado": false,
  "creado_en": "2026-12-27T01:59:57.628Z"
 },
 "sin_leer": 1,
 "toca": "RESPONDER",
 "contrato": null,
 "la_bloqueaste": false,
 "compartiste_whatsapp": false,
 "whatsapp": null,
 "anuncio": {
  "codigo": "VKHW5JGB",
  "estado": "VISIBLE",
  "aviso": null,
  "titulo": "Apartamento de 2 habitaciones",
  "tipo": "APARTAMENTO",
  "ciudad": "Bogotá",
  "localidad": "Suba",
  "barrio": "Niza",
  "foto_url": "https://… (vence en 1 hora)",
  "total_centavos": 153000000,
  "arrienda": "Rosalba"
 },
 "presentacion": {
  "personas": 2,
  "mascota": "GATO",
  "codeudor": "LO_BUSCO",
  "mudanza_desde": "2027-01-15"
 },
 "visita": {
  "id": "81f27555-…",
  "estado": "CONFIRMADA",
  "horarios": [
   "2026-12-28T01:59:00.000Z",
   "2026-12-29T01:59:00.000Z"
  ],
  "escogido": "2026-12-28T01:59:00.000Z",
  "cancelada_por_ti": null,
  "lugar": {
   "direccion": "Transversal 77 # 131-29 Interior 4",
   "ciudad": "Bogotá",
   "nombre": "El de Gertrudis 2",
   "recibe": "Eustaquio, el de la portería"
  }
 }
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 400 | VALIDACION. | Señalar el campo. |
| 404 | La visita no existe o es de otras personas, o el portal está apagado. | «Ya no está disponible» y volver a la lista. |
| 409 | NO_PUEDES_ESCRIBIR: la conversación está cerrada o, por cualquier otra razón, ya no se le puede escribir a esa persona. VISITA_YA_CAMBIO: se reemplazó, se canceló o ya se respondió. HORARIO_NO_PROPUESTO: no es de los que propusieron. HORARIO_YA_PASO: ya pasó. | `NO_PUEDES_ESCRIBIR`: Dejar el chat solo para leer. No decir por qué: puede ser un bloqueo. `VISITA_YA_CAMBIO`: Recargar y mostrar la visita de ahora. `HORARIO_NO_PROPUESTO`: Recargar y mostrar los horarios de ahora. `HORARIO_YA_PASO`: Pedir otro horario. |
| 429 | DEMASIADAS_SOLICITUDES: espera un minuto. | Esperar un minuto. |

### `POST /inquilino/conversaciones/{id}/visitas/{visitaId}/ninguno-sirve`
Decir que ningún horario sirve. Quien arrienda puede proponer otros. Repetirlo no hace nada.

**Pantalla:** Quien busca.

```json
{
 "id": "f424c53a-…",
 "estado": "ABIERTA",
 "motivo_cierre": null,
 "cerrada_en": null,
 "creado_en": "2026-12-27T02:00:00.679Z",
 "ultimo_mensaje": {
  "id": "6610d7b4-…",
  "mio": true,
  "texto": "Prefiero verlo primero.",
  "borrado": false,
  "creado_en": "2026-12-27T02:00:00.811Z"
 },
 "sin_leer": 0,
 "toca": "ESPERAR",
 "contrato": null,
 "la_bloqueaste": false,
 "compartiste_whatsapp": false,
 "whatsapp": "3001234567",
 "anuncio": {
  "codigo": "AYM4XNHS",
  "estado": "VISIBLE",
  "aviso": null,
  "titulo": "Apartamento con buena luz",
  "tipo": "APARTAMENTO",
  "ciudad": "Bogotá",
  "localidad": "Suba",
  "barrio": "Galerías",
  "foto_url": "https://… (vence en 1 hora)",
  "total_centavos": 143000000,
  "arrienda": "Rosalba"
 },
 "presentacion": {
  "personas": 2,
  "mascota": "GATO",
  "codeudor": "LO_BUSCO",
  "mudanza_desde": "2027-01-15"
 },
 "visita": {
  "id": "134a2907-…",
  "estado": "NINGUNO_SIRVE",
  "horarios": [
   "2026-12-28T02:00:00.000Z"
  ],
  "escogido": null,
  "cancelada_por_ti": null,
  "lugar": null
 }
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 404 | La visita no existe o es de otras personas, o el portal está apagado. | «Ya no está disponible» y volver a la lista. |
| 409 | NO_PUEDES_ESCRIBIR: la conversación está cerrada o, por cualquier otra razón, ya no se le puede escribir a esa persona. VISITA_YA_CAMBIO: se reemplazó, se canceló o ya se confirmó. | `NO_PUEDES_ESCRIBIR`: Dejar el chat solo para leer. No decir por qué: puede ser un bloqueo. `VISITA_YA_CAMBIO`: Recargar y mostrar la visita de ahora. |
| 429 | DEMASIADAS_SOLICITUDES: espera un minuto. | Esperar un minuto. |

### `POST /inquilino/conversaciones/{id}/visitas/{visitaId}/cancelar`
Cancelar la visita. Propuesta o confirmada, cualquiera de los dos. Quien busca deja de ver la dirección. Repetirlo no hace nada.

**Pantalla:** Quien busca.

```json
{
 "id": "f424c53a-…",
 "estado": "ABIERTA",
 "motivo_cierre": null,
 "cerrada_en": null,
 "creado_en": "2026-12-27T02:00:00.679Z",
 "ultimo_mensaje": {
  "id": "6610d7b4-…",
  "mio": true,
  "texto": "Prefiero verlo primero.",
  "borrado": false,
  "creado_en": "2026-12-27T02:00:00.811Z"
 },
 "sin_leer": 0,
 "toca": "ESPERAR",
 "contrato": null,
 "la_bloqueaste": false,
 "compartiste_whatsapp": false,
 "whatsapp": "3001234567",
 "anuncio": {
  "codigo": "AYM4XNHS",
  "estado": "VISIBLE",
  "aviso": null,
  "titulo": "Apartamento con buena luz",
  "tipo": "APARTAMENTO",
  "ciudad": "Bogotá",
  "localidad": "Suba",
  "barrio": "Galerías",
  "foto_url": "https://… (vence en 1 hora)",
  "total_centavos": 143000000,
  "arrienda": "Rosalba"
 },
 "presentacion": {
  "personas": 2,
  "mascota": "GATO",
  "codeudor": "LO_BUSCO",
  "mudanza_desde": "2027-01-15"
 },
 "visita": {
  "id": "587fbb31-…",
  "estado": "CANCELADA",
  "horarios": [
   "2026-12-28T09:00:00.000Z"
  ],
  "escogido": "2026-12-28T09:00:00.000Z",
  "cancelada_por_ti": true,
  "lugar": null
 }
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 404 | La visita no existe o es de otras personas, o el portal está apagado. | «Ya no está disponible» y volver a la lista. |
| 409 | VISITA_YA_PASO: ya pasó la hora. VISITA_YA_CAMBIO: se reemplazó o ya se había respondido otra cosa. | `VISITA_YA_PASO`: Recargar la conversación. `VISITA_YA_CAMBIO`: Recargar y mostrar la visita de ahora. |
| 429 | DEMASIADAS_SOLICITUDES: espera un minuto. | Esperar un minuto. |

## 6. Del anuncio al contrato
1) Quien arrienda abre `contrato-lleno` y completa lo de `faltan`. 2) Llama `POST /contratos` como hoy, con `conversacion_id`. Ese contrato cierra el anuncio y las demás conversaciones. 3) A quien busca le llega `CONTRATO_PARA_ACEPTAR`, y `toca` pasa a `ACEPTAR_CONTRATO`. 4) Lee el PDF y acepta con su cédula, sin código. Manda `documento_version`: así nadie acepta algo que cambió después de leerlo. **Antes de crear el contrato, muestra a quien arrienda el nombre de la conversación y pide confirmar que es la misma persona:** si escoge a otra que no tiene cuenta, el servidor no lo puede notar y quien preguntó vería ese contrato.


### `GET /conversaciones/{id}/contrato-lleno`
El contrato para esta persona, con lo que ya se sabe. No crea nada. `contrato` son los campos de `POST /contratos` que ya se saben, con su `conversacion_id`; `faltan`, los que hay que llenar.

**Pantalla:** Quien arrienda: «Hacer el contrato». Llena el formulario y pide lo de `faltan`.

```json
{
 "contrato": {
  "conversacion_id": "514a11a7-…",
  "unidad_id": "370908b1-…",
  "tipo_plantilla": "VIVIENDA_URBANA_LEY_820",
  "canon_centavos": 120000000,
  "inquilino_nuevo": {
   "nombre": "Hermenegildo",
   "telefono": "3167778899"
  }
 },
 "faltan": [
  "nombre_completo",
  "cedula"
 ]
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 404 | La conversación no existe o es de otras personas, o el portal está apagado. | «Ya no está disponible» y volver a la lista. |
| 409 | NO_PUEDES_ESCRIBIR: la conversación está cerrada o, por cualquier otra razón, ya no se le puede escribir a esa persona. CONVERSACION_CON_CONTRATO: ya salió uno de aquí; `detalles.contrato_id` dice cuál. | `NO_PUEDES_ESCRIBIR`: Dejar el chat solo para leer. No decir por qué: puede ser un bloqueo. `CONVERSACION_CON_CONTRATO`: Abrir el contrato de `detalles.contrato_id`. |

### `GET /inquilino/conversaciones/{id}/contrato`
El contrato que te hicieron en esta conversación. El PDF completo y lo esencial, antes de aceptarlo. Los datos para pagar no van aquí: solo están en el PDF. Si hay algo mal, no se responde nada: se sigue escribiendo en la conversación.

**Pantalla:** Quien busca: «Tu contrato está listo» (alerta `CONTRATO_PARA_ACEPTAR`).

```json
{
 "id": "9d0e4247-…",
 "estado": "ACTIVO",
 "aceptado_en": null,
 "tipo_plantilla": "VIVIENDA_URBANA_LEY_820",
 "canon_centavos": 120000000,
 "deposito_centavos": null,
 "dia_pago": 5,
 "fecha_inicio": "2026-12-26",
 "fecha_fin": "2027-12-26",
 "documento": {
  "version": 1,
  "generado_en": "2026-12-27T01:59:57.885Z",
  "url_firmada": "https://… (vence en 1 hora)"
 }
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 404 | SIN_CONTRATO: no hay contrato, se canceló o ya lo tomó otra cuenta. NO_ENCONTRADO: la conversación no existe o es de otras personas, o el portal está apagado. | `SIN_CONTRATO`: Volver al chat: ya no hay un contrato por aceptar. `NO_ENCONTRADO`: «Ya no está disponible» y volver a la lista. |

### `POST /inquilino/conversaciones/{id}/aceptar-contrato`
Aceptar el contrato, sin escribir el código. Con la cédula que dice el contrato. Queda en tu cuenta y el código de acceso ya no sirve. Repetirlo no hace nada.

**Pantalla:** Quien busca: «Estoy de acuerdo». «Hay algo mal» no llama nada: vuelve al chat.

| Campo | Obligatorio | Qué es |
|---|---|---|
| `cedula` | sí | texto. Tiene que ser la del contrato. Con puntos o sin ellos da lo mismo. |
| `entiendo` | sí | `true`. La persona dijo que lo leyó completo y está de acuerdo. |
| `documento_version` | no | número. La `documento.version` que se vio. Si el contrato se corrigió después, responde CONTRATO_CAMBIO. |

```json
{
 "id": "9d0e4247-…",
 "estado": "ACTIVO",
 "aceptado_en": "2026-12-27T01:59:58.003Z",
 "tipo_plantilla": "VIVIENDA_URBANA_LEY_820",
 "canon_centavos": 120000000,
 "deposito_centavos": null,
 "dia_pago": 5,
 "fecha_inicio": "2026-12-26",
 "fecha_fin": "2027-12-26",
 "documento": {
  "version": 1,
  "generado_en": "2026-12-27T01:59:57.885Z",
  "url_firmada": "https://… (vence en 1 hora)"
 }
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 400 | VALIDACION. | Señalar el campo. |
| 404 | SIN_CONTRATO: no hay contrato, se canceló o ya lo tomó otra cuenta. NO_ENCONTRADO: la conversación no existe o es de otras personas, o el portal está apagado. Con el mensaje «Código de acceso no válido»: la cédula no es la del contrato, o el contrato no puede quedar en esta cuenta; cuenta como intento fallido. | `SIN_CONTRATO`: Volver al chat: ya no hay un contrato por aceptar. `NO_ENCONTRADO`: «Ya no está disponible» y volver a la lista. |
| 409 | CONTRATO_CAMBIO: se corrigió después de `documento_version`; hay que verlo otra vez. CONTRATO_SIN_DOCUMENTO: el PDF todavía no está listo. | `CONTRATO_CAMBIO`: Recargar el contrato y pedir que lo lea otra vez. `CONTRATO_SIN_DOCUMENTO`: «El contrato se está preparando». Ofrecer volver a intentar. |
| 429 | DEMASIADOS_INTENTOS: cinco fallidos seguidos, juntos con los de escribir un código; espera 15 minutos. DEMASIADAS_SOLICITUDES: espera un minuto. | `DEMASIADOS_INTENTOS`: Esperar 15 minutos. `DEMASIADAS_SOLICITUDES`: Esperar un minuto. |

## 7. Reportar y bloquear
Quien publicó nunca se entera de quién reportó, y a quien bloquean no se le dice.


### `POST /portal/anuncios/{codigo}/reportar`
Reportar un anuncio (quien busca). Uno por persona y anuncio: repetirlo antes de que se revise cambia el motivo del que ya hizo (200). Quien publicó no se entera de quién fue.

**Pantalla:** El anuncio: «Reportar».

| Campo | Obligatorio | Qué es |
|---|---|---|
| `motivo` | sí | `PIDE_PLATA_ANTES` \| `NO_EXISTE` \| `YA_SE_ARRENDO` \| `ME_TRATO_MAL` \| `OTRO`.  |
| `texto` | no | texto o null. Qué pasó. Solo lo lee quien revisa. |

```json
{
 "motivo": "PIDE_PLATA_ANTES",
 "texto": "Me pidió plata antes de verlo.",
 "creado_en": "2026-12-27T01:59:58.601Z"
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 400 | VALIDACION. | Señalar el campo. |
| 404 | No hay un anuncio con ese código, o el portal está apagado. | «Ya no está disponible» y volver a la lista. |
| 409 | REPORTE_YA_REVISADO: esta persona ya lo reportó y ya se revisó. | «Ya revisamos tu reporte». |

### `POST /conversaciones/{id}/bloqueo`
Bloquear a la otra persona. Ninguna de las dos le puede escribir a la otra, en ninguna conversación. A la otra persona no se le dice. Repetirlo no hace nada.

**Pantalla:** El chat de quien arrienda.

```json
{
 "bloqueado": true
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 404 | La conversación no existe o es de otras personas, o el portal está apagado. | «Ya no está disponible» y volver a la lista. |

### `DELETE /conversaciones/{id}/bloqueo`
Quitar el bloqueo que tú pusiste. Solo el tuyo: si la otra persona también bloqueó, siguen sin poder escribirse. Sin bloqueo no hace nada.

**Pantalla:** El chat de quien arrienda.

```json
{
 "bloqueado": false
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 404 | La conversación no existe o es de otras personas, o el portal está apagado. | «Ya no está disponible» y volver a la lista. |

### `POST /inquilino/conversaciones/{id}/bloqueo`
Bloquear a la otra persona. Ninguna de las dos le puede escribir a la otra, en ninguna conversación. A la otra persona no se le dice. Repetirlo no hace nada.

**Pantalla:** El chat de quien busca.

```json
{
 "bloqueado": true
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 404 | La conversación no existe o es de otras personas, o el portal está apagado. | «Ya no está disponible» y volver a la lista. |

### `DELETE /inquilino/conversaciones/{id}/bloqueo`
Quitar el bloqueo que tú pusiste. Solo el tuyo: si la otra persona también bloqueó, siguen sin poder escribirse. Sin bloqueo no hace nada.

**Pantalla:** El chat de quien busca.

```json
{
 "bloqueado": false
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 404 | La conversación no existe o es de otras personas, o el portal está apagado. | «Ya no está disponible» y volver a la lista. |

### `POST /portal/anuncios/{codigo}/bloqueo`
Bloquear a la otra persona. Ninguna de las dos le puede escribir a la otra, en ninguna conversación. A la otra persona no se le dice. Repetirlo no hace nada.

**Pantalla:** El anuncio, sin conversación.

```json
{
 "bloqueado": true
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 404 | No hay un anuncio con ese código, o el portal está apagado. | «Ya no está disponible» y volver a la lista. |

### `DELETE /portal/anuncios/{codigo}/bloqueo`
Quitar el bloqueo que tú pusiste. Solo el tuyo: si la otra persona también bloqueó, siguen sin poder escribirse. Sin bloqueo no hace nada.

**Pantalla:** El anuncio.

```json
{
 "bloqueado": false
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 404 | No hay un anuncio con ese código, o el portal está apagado. | «Ya no está disponible» y volver a la lista. |

### `GET /bloqueos`
A quién bloqueaste. Solo los que pusiste tú, el último primero. Nunca dice si alguien te bloqueó. Un bloqueo dura hasta que lo quites, aunque la conversación ya se haya borrado.

**Pantalla:** Ajustes de quien arrienda: «Personas bloqueadas».

```json
[
 {
  "id": "0544de67-…",
  "nombre": "Eduviges",
  "desde": "2026-12-27T02:00:01.175Z",
  "conversacion_id": "f424c53a-…"
 }
]
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 404 | El portal está apagado. | «Ya no está disponible» y volver a la lista. |

### `DELETE /bloqueos/{id}`
Quitar uno de la lista de quienes bloqueaste. Si la otra persona también bloqueó, siguen sin poder escribirse.

**Pantalla:** Ajustes de quien arrienda.

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 404 | El bloqueo no existe, ya se quitó o no lo pusiste tú, o el portal está apagado. | «Ya no está disponible» y volver a la lista. |

### `GET /inquilino/bloqueos`
A quién bloqueaste. Solo los que pusiste tú, el último primero. Nunca dice si alguien te bloqueó. Un bloqueo dura hasta que lo quites, aunque la conversación ya se haya borrado.

**Pantalla:** Ajustes de quien busca.

```json
[
 {
  "id": "646ff515-…",
  "nombre": "Rosalba",
  "desde": "2026-12-27T02:00:01.227Z",
  "conversacion_id": "f424c53a-…"
 }
]
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 404 | El portal está apagado. | «Ya no está disponible» y volver a la lista. |

### `DELETE /inquilino/bloqueos/{id}`
Quitar uno de la lista de quienes bloqueaste. Si la otra persona también bloqueó, siguen sin poder escribirse.

**Pantalla:** Ajustes de quien busca.

```json
{
 "bloqueado": false
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 404 | El bloqueo no existe, ya se quitó o no lo pusiste tú, o el portal está apagado. | «Ya no está disponible» y volver a la lista. |

## 8. Cabos sueltos


### `POST /solicitudes-mantenimiento/{id}/cobros/{cobroId}/perdonar`
Perdonar lo que falta de un cobro aceptado. Solo quien arrienda y con `entiendo: true`: no se puede deshacer. Queda PERDONADO, con cuánto en `perdonado_centavos`. Lo ya pagado se queda pagado, con su recibo. No suma en Ingresos y deja de bloquear el paz y salvo. Si después se anula un pago de ese cobro, ese valor vuelve a deberse y lo perdonado sigue perdonado.

**Pantalla:** El cobro de un arreglo, para quien arrienda: «Perdonar lo que falta». Pide confirmar.

| Campo | Obligatorio | Qué es |
|---|---|---|
| `entiendo` | sí | `true`.  |

```json
{
 "id": "6a3b0934-…",
 "arrendador_id": "d85b9163-…",
 "unidad_id": "370908b1-…",
 "inquilino_id": "12377197-…",
 "descripcion": "Se dañó la chapa de la puerta",
 "urgencia": "MEDIO",
 "estado": "PENDIENTE",
 "creado_en": "2026-12-27T01:59:58.077Z",
 "actualizado_en": "2026-12-27T01:59:58.097Z",
 "resuelta_en": null,
 "titulo": null,
 "contrato_id": "9d0e4247-…",
 "pedida_por": "INQUILINO",
 "anotada_por": "INQUILINO",
 "pedida_el": null,
 "visita_en": null,
 "visita_franja": null,
 "respuesta_inquilino": null,
 "respondida_en": null,
 "veces_reabierta": 0,
 "unidad": {
  "id": "370908b1-…",
  "inmueble_id": "160041c6-…",
  "nombre": "El de Gertrudis 2",
  "tipo": "APARTAMENTO",
  "metros_cuadrados": "54",
  "numero_habitaciones": 2,
  "numero_banos": 1,
  "canon_base_centavos": 120000000,
  "ocupantes_maximos": 3,
  "acepta_mascotas": true,
  "uso_permitido": "RESIDENCIAL",
  "foto_principal_url": null,
  "creado_en": "2026-12-27T01:59:56.719Z",
  "piso": 3,
  "amoblado": false,
  "parqueadero": "NO_TIENE",
  "administracion": "APARTE",
  "administracion_centavos": 18000000,
  "servicios_incluidos": false,
  "servicios_estimado_centavos": 15000000,
  "respaldo_pedido": "CODEUDOR",
  "disponible_desde": "2026-12-26T00:00:00.000Z",
  "ascensor": null,
  "inmueble": {
   "id": "160041c6-…",
   "direccion": "Transversal 77 # 131-29 Interior 4",
   "ciudad": "Bogotá",
   "estrato": 3,
   "matricula_inmobiliaria": "50N-2099887",
   "creado_en": "2026-12-27T01:59:56.698Z"
  }
 },
 "inquilino": {
  "id": "12377197-…",
  "nombre": "Hermenegildo Tibaduiza",
  "cedula": "60000001",
  "telefono": "3167778899"
 },
 "dias_que_tomo": null,
 "adjunto_url": null,
 "adjunto_tipo": null,
 "costo_centavos": 10000000,
 "lo_arreglo_nombre": null,
 "lo_arreglo_telefono": null,
 "cobros": [
  {
   "id": "926dbee6-…",
   "sentido": "LO_PAGA_EL_INQUILINO",
   "valor_centavos": 10000000,
   "motivo": "Se dañó por un golpe",
   "estado": "PERDONADO",
   "propuesto_por": "ARRENDADOR",
   "creado_en": "2026-12-27T01:59:58.133Z",
   "cerrado_en": "2026-12-27T01:59:58.168Z",
   "costo_centavos": 10000000,
   "pagado_centavos": 0,
   "perdonado_centavos": 10000000,
   "perdonado_en": "2026-12-27T01:59:58.201Z",
   "pendiente_centavos": 0,
   "descuentos": [],
   "quitar_pedido_por": null
  }
 ],
 "seguimientos": [],
 "base_legal": [
  "ley820-art8-obligaciones-arrendador",
  "ley820-art9-obligaciones-arrendatario"
 ]
}
```

| Código | Cuándo | Qué ofrecer |
|---|---|---|
| 400 | VALIDACION (también sin `entiendo`). | Señalar el campo. |
| 404 | El arreglo o la propuesta no existe o no es suya. | «Ya no está disponible» y volver a la lista. |
| 409 | PAGO_POR_REVISAR (`detalles.pago_id`), COBRO_EN_ACUERDO, NADA_POR_PERDONAR o ARREGLO_SIN_CONTRATO. | `PAGO_POR_REVISAR`: Abrir el pago de `detalles.pago_id` para aprobarlo o rechazarlo primero. `COBRO_EN_ACUERDO`: Abrir el acuerdo de pago. `NADA_POR_PERDONAR`: Recargar el cobro. `ARREGLO_SIN_CONTRATO`: No mostrar «Perdonar». |

## 9. Lo que cambia en rutas que ya existían
Nada se pierde ni se vuelve obligatorio. Se agrega:

| Ruta | Qué trae o acepta de nuevo |
|---|---|
| `GET /auth/capacidades` | `portal.activo` |
| `POST /contratos` | `conversacion_id` opcional. Errores nuevos solo si viene: 404 si no es tuya, 409 `NO_PUEDES_ESCRIBIR`, `CONVERSACION_DE_OTRA_UNIDAD` o `CONVERSACION_CON_CONTRATO` |
| Ficha de la unidad | `ascensor`, que no entra en `faltan` |
| `POST .../fotos` de la ficha | Archivo opcional `miniatura` (hasta 100 KB). La hace la app: así las listas gastan menos datos |
| `PATCH .../fotos/:id` | `mostrar_habitada`: muestra en el anuncio una foto tomada con alguien viviendo ahí. Pide verla antes |
| Inmueble | `localidad` |
| Perfil de quien arrienda | `matricula_arrendador` |
| `PATCH` de un daño de «Mi arriendo» | `avisado_el` y `arreglado_el` en `null` se quitan |
| `PATCH /solicitudes-mantenimiento/:id` | `visita_en` en `null` quita el día y su franja |
| `POST /pagos` | Swagger ya documenta `concepto`, `cobro_arreglo_id` y `cuota_id`, con sus errores |
| `GET /cuenta/mis-datos` | `anuncios`, `guardados`, `busquedas`, `conversaciones`, `reportes_que_hiciste` y `bloqueos` |
| `POST /cuenta/baja` | 503 `CUENTA_OCUPADA`: la cuenta sigue abierta; ofrece repetir. Avisa antes que se quitan los anuncios |
| Cobros de arreglo | Estado `PERDONADO`, `perdonado_centavos` y `perdonado_en` |

## 10. Alertas y avisos nuevos
Las alertas del portal traen `recurso.tipo` `CONVERSACION` o `ANUNCIO`. En las preferencias de avisos hay un grupo nuevo, `MENSAJES`, para los dos roles: ahí van las de conversaciones, visitas y búsquedas. Las del estado de un anuncio y `CONTRATO_PARA_ACEPTAR` van en `VENCIMIENTOS` para quien arrienda y en `CONTRATO` para quien busca. La app publicada debe tratar un tipo que no conoce como una alerta sin destino.

| Tipo | Para quién | A dónde lleva |
|---|---|---|
| `ANUNCIO_POR_CONFIRMAR` | Quien arrienda | El anuncio, con «Sigue libre» |
| `ANUNCIO_EN_REVISION`, `ANUNCIO_REVISADO` | Quien arrienda | El anuncio |
| `CONVERSACION_NUEVA` | Quien arrienda | El chat |
| `MENSAJE_NUEVO`, `WHATSAPP_COMPARTIDO`, `CONVERSACION_CERRADA` | Los dos | El chat |
| `VISITA_PROPUESTA` | Quien busca | El chat, con los horarios |
| `VISITA_RESPONDIDA` | Quien arrienda | El chat |
| `VISITA_CANCELADA`, `VISITA_HOY` | Los dos | El chat |
| `ANUNCIO_ARRENDADO` | Quien busca | El chat, solo para leer |
| `BUSQUEDA_CON_ANUNCIOS` | Quien busca | El anuncio si es uno; si son varios, «Avísame» |
| `CONTRATO_PARA_ACEPTAR` | Quien busca | «Tu contrato está listo» |
| `COBRO_ARREGLO_PERDONADO` | Quien vive ahí | El arreglo |
| `INVITACION_ARRIENDO_ANULADA` | Quien la tomó | Sin destino |

## 11. Política de datos
La versión pasó a `2026-12-27` y agrega «Qué ve cualquiera en un anuncio». La app debe pedir que se acepte de nuevo.
