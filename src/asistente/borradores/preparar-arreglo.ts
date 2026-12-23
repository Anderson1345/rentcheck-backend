import { UrgenciaMantenimiento } from '@prisma/client';
import { recortar, reemplazarUrls } from '../filtrar-respuesta';
import {
  ocultarDatosPersonales,
  recortarEtiqueta,
} from '../herramientas/etiquetas';
import type { ResultadoHerramienta } from '../herramientas/herramientas.tipos';
import type { LecturasAsistenteService } from '../herramientas/lecturas-asistente.service';
import { textoVisible } from '../tarjetas';
import type { BorradorArreglo, OpcionContrato } from './borradores.tipos';
import {
  type Conversacion,
  dichoPorLaPersona,
  MARCA_DATO,
  normalizar,
  palabras,
} from './conversacion';
import { MAXIMO_OPCIONES, parametro } from './preparar-contrato';

export const AVISO_EMERGENCIA =
  'Si hay peligro, llama primero al 123, o al 164 si es gas.';
export const MAXIMO_DESCRIPCION_ARREGLO = 500;

// Sobre texto sin tildes ni mayúsculas. "Recibo del gas", "me sale caro el gas" o "gasté" no son emergencia.
const EMERGENCIA = [
  /\b(?:huel\w*|ol(?:or|ores|iendo|io))\b[^.;!?]{0,30}\bgas\b/,
  /\b(?:fugas?|escapes?|escap\w+)\s+(?:de\s+|del\s+|el\s+)?gas\b/,
  /\bsaliendo\s+(?:el\s+|mucho\s+)?gas\b/,
  /\bgas\b[^.;!?]{0,20}\b(?:fuga|escapando|saliendo)\b/,
  /\bfuego\b|\bincendi\w*|\ben llamas\b/,
  /\binund\w*/,
  /\bchispas?\b|\bchisp(?:orrot|e)\w*/,
];

/** La decide el servidor con palabras clave, nunca el modelo. Ante la duda, avisa. */
export function esEmergencia(texto: string): boolean {
  const normal = normalizar(texto);
  return EMERGENCIA.some((patron) => patron.test(normal));
}

const NEGACIONES = ['no', 'ni', 'sin', 'nunca', 'tampoco'];
/** Lo que pesa en una descripción: palabras de cuatro letras o más (por su raíz) y las negaciones. */
const raices = (texto: string) =>
  new Set(
    palabras(texto)
      .filter((p) => p.length >= 4 || NEGACIONES.includes(p) || /\d/.test(p))
      .map((p) => p.slice(0, 5)),
  );

/**
 * La descripción del modelo solo si no agrega ni niega nada frente a lo que escribió la persona; si no, el turno de
 * la persona que más se le parece, tal cual.
 */
function descripcionFiel(delModelo: string, dichos: readonly string[]): string {
  const suyas = [...raices(delModelo)];
  const turnos = dichos.map((texto) => {
    const dichas = raices(texto);
    return {
      texto,
      dichas,
      comunes: suyas.filter((r) => dichas.has(r)).length,
    };
  });
  // Con empate, el más reciente.
  const parecido = turnos.reduce((a, b) => (b.comunes >= a.comunes ? b : a));
  const todas = new Set(turnos.flatMap((t) => [...t.dichas]));
  const fiel =
    suyas.every((r) => todas.has(r)) &&
    NEGACIONES.every((n) => !parecido.dichas.has(n) || suyas.includes(n));
  return fiel ? delModelo : parecido.texto;
}

const limpiar = (texto: string) =>
  recortarEtiqueta(
    ocultarDatosPersonales(reemplazarUrls(texto.replaceAll(MARCA_DATO, ' '))),
    MAXIMO_DESCRIPCION_ARREGLO,
  );

const NOMBRE_URGENCIA: Record<UrgenciaMantenimiento, string> = {
  BAJO: 'baja',
  MEDIO: 'media',
  ALTO: 'alta',
};

/** Prepara una solicitud de arreglo del inquilino, solo de sus contratos ACTIVOS y vinculados. No crea nada. */
export async function prepararArreglo(
  {
    lecturas,
  }: {
    lecturas: Pick<LecturasAsistenteService, 'contratosActivosDelInquilino'>;
  },
  inquilinoId: string,
  parametros: Record<string, unknown>,
  conversacion: Conversacion,
): Promise<ResultadoHerramienta> {
  const pedida = parametro(parametros, 'descripcion');
  const enElMensaje = esEmergencia(conversacion.mensaje);
  const descripcion = limpiar(
    pedida
      ? descripcionFiel(pedida, dichoPorLaPersona(conversacion))
      : enElMensaje
        ? conversacion.mensaje
        : '',
  );
  const emergencia = enElMensaje || esEmergencia(descripcion);
  const terminar = (
    lineas: string[],
    borrador?: BorradorArreglo,
  ): ResultadoHerramienta => ({
    ok: true,
    ...(borrador ? { borrador } : {}),
    texto_final: recortar(
      [...(emergencia ? [AVISO_EMERGENCIA] : []), ...lineas].join('\n'),
    ),
  });

  const contratos = (
    await lecturas.contratosActivosDelInquilino(inquilinoId)
  ).map((c): OpcionContrato => ({
    contrato_id: c.id,
    unidad_id: c.unidad.id,
    unidad: textoVisible(c.unidad.nombre) || 'Unidad',
    direccion: textoVisible(c.unidad.inmueble.direccion, 100),
  }));
  if (contratos.length === 0) {
    return terminar([
      'No tienes un contrato activo y vinculado para pedir un arreglo, así que no preparé ninguna solicitud.',
    ]);
  }
  if (!descripcion) {
    return terminar(['Cuéntame qué se dañó y preparo la solicitud.']);
  }

  // Un contrato que no es suyo es como no haber dicho ninguno.
  const contratoId = parametro(parametros, 'contrato_id');
  const elegido =
    contratos.length === 1
      ? contratos[0]
      : (contratos.find((c) => c.contrato_id === contratoId) ?? null);
  const urgencia = parametro(parametros, 'urgencia')?.toUpperCase() ?? '';
  const borrador: BorradorArreglo = {
    tipo: 'ARREGLO',
    contrato_id: elegido?.contrato_id ?? null,
    unidad_id: elegido?.unidad_id ?? null,
    unidad: elegido?.unidad ?? null,
    descripcion,
    urgencia: emergencia
      ? 'ALTO'
      : Object.hasOwn(UrgenciaMantenimiento, urgencia)
        ? (urgencia as UrgenciaMantenimiento)
        : 'MEDIO',
    opciones_contrato: elegido ? [] : contratos.slice(0, MAXIMO_OPCIONES),
    emergencia,
  };
  return terminar(
    [
      `Preparé la solicitud de arreglo${elegido ? ` de ${elegido.unidad}` : ''}: «${descripcion}». Urgencia: ${NOMBRE_URGENCIA[borrador.urgencia]}.`,
      ...(elegido
        ? []
        : [
            `¿De cuál unidad es? ${borrador.opciones_contrato.map((o) => `${o.unidad} (${o.direccion})`).join('; ')}.`,
          ]),
      'No envié nada: revísala, agrégale una foto si quieres y confírmala en la app.',
    ],
    borrador,
  );
}
