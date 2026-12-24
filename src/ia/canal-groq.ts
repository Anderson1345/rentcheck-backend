import {
  CanalIa,
  ErrorProveedorIa,
  RespuestaCanal,
  SolicitudCanal,
} from './canal-ia.interface';
import { MAXIMO_TOKENS_RESPUESTA, PIDE_JSON } from './ia.constants';
import { enteroOpcional, postJsonConTiempo } from './proveedor-http';
import { leerLimite } from './ritmo-proveedor';

const URL_GROQ = 'https://api.groq.com/openai/v1/chat/completions';

interface RespuestaGroq {
  choices?: { message?: { content?: unknown } }[];
  usage?: { prompt_tokens?: unknown; completion_tokens?: unknown };
}

/**
 * Groq (API compatible con OpenAI): `POST /openai/v1/chat/completions` con `Authorization: Bearer`,
 * imagen como data URL en base64 y `response_format: json_object`. Los modelos Qwen razonan por
 * defecto (`<think>` en el contenido y 400 con JSON mode si el formato es "raw"): se apaga con
 * `reasoning_format: hidden` y `reasoning_effort: none`.
 */
export class CanalGroq implements CanalIa {
  readonly proveedor = 'groq' as const;

  constructor(
    private readonly apiKey: string,
    private readonly fetchImpl?: typeof fetch,
  ) {}

  async llamar(solicitud: SolicitudCanal): Promise<RespuestaCanal> {
    const usuario = solicitud.imagen
      ? [
          ...(solicitud.texto ? [{ type: 'text', text: solicitud.texto }] : []),
          {
            type: 'image_url',
            image_url: {
              url: `data:${solicitud.imagen.tipoMime};base64,${solicitud.imagen.datos.toString('base64')}`,
            },
          },
        ]
      : (solicitud.texto ?? '');

    const cuerpo: Record<string, unknown> = {
      model: solicitud.modelo,
      messages: [
        {
          role: 'system',
          content: `${solicitud.instruccionSistema}\n\n${PIDE_JSON}`,
        },
        { role: 'user', content: usuario },
      ],
      response_format: { type: 'json_object' },
      temperature: 0,
      max_completion_tokens: MAXIMO_TOKENS_RESPUESTA,
      stream: false,
    };
    if (solicitud.modelo.startsWith('qwen/')) {
      cuerpo.reasoning_format = 'hidden';
      cuerpo.reasoning_effort = 'none';
    }

    const { cuerpo: json, cabeceras } = await postJsonConTiempo(
      this.fetchImpl ?? globalThis.fetch,
      URL_GROQ,
      {
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(cuerpo),
      },
      solicitud.tiempoMaximoMs,
    );

    const respuesta = json as RespuestaGroq | null;
    const texto = respuesta?.choices?.[0]?.message?.content;
    if (typeof texto !== 'string' || texto.trim() === '') {
      throw new ErrorProveedorIa(
        'RESPUESTA_INVALIDA',
        'El proveedor de IA no devolvió contenido.',
      );
    }
    const limite = leerLimite(cabeceras);
    return {
      texto,
      tokensEntrada: enteroOpcional(respuesta?.usage?.prompt_tokens),
      tokensSalida: enteroOpcional(respuesta?.usage?.completion_tokens),
      ...(limite ? { limite } : {}),
    };
  }
}
