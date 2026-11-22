import {
  CanalIa,
  ErrorProveedorIa,
  RespuestaCanal,
  SolicitudCanal,
} from './canal-ia.interface';
import { PIDE_JSON } from './ia.constants';
import { enteroOpcional, postJsonConTiempo } from './proveedor-http';

const BASE_GEMINI = 'https://generativelanguage.googleapis.com/v1beta/models';

interface RespuestaGemini {
  candidates?: { content?: { parts?: { text?: unknown }[] } }[];
  usageMetadata?: {
    promptTokenCount?: unknown;
    candidatesTokenCount?: unknown;
  };
}

/**
 * Gemini (REST `generateContent`): `POST /v1beta/models/{modelo}:generateContent`, clave en la
 * cabecera `x-goog-api-key` (nunca en la URL), imagen en línea (`inlineData`) y respuesta JSON con
 * `generationConfig.responseMimeType`. El nivel gratuito de Google usa el contenido para mejorar sus
 * productos: solo con datos de prueba.
 */
export class CanalGemini implements CanalIa {
  readonly proveedor = 'gemini' as const;

  constructor(
    private readonly apiKey: string,
    private readonly fetchImpl?: typeof fetch,
  ) {}

  async llamar(solicitud: SolicitudCanal): Promise<RespuestaCanal> {
    const partes: Record<string, unknown>[] = [];
    if (solicitud.texto) partes.push({ text: solicitud.texto });
    if (solicitud.imagen) {
      partes.push({
        inlineData: {
          mimeType: solicitud.imagen.tipoMime,
          data: solicitud.imagen.datos.toString('base64'),
        },
      });
    }

    const cuerpo = {
      systemInstruction: {
        parts: [{ text: `${solicitud.instruccionSistema}\n\n${PIDE_JSON}` }],
      },
      contents: [{ role: 'user', parts: partes }],
      generationConfig: {
        responseMimeType: 'application/json',
        temperature: 0,
      },
    };

    const { cuerpo: json } = await postJsonConTiempo(
      this.fetchImpl ?? globalThis.fetch,
      `${BASE_GEMINI}/${encodeURIComponent(solicitud.modelo)}:generateContent`,
      {
        headers: {
          'x-goog-api-key': this.apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(cuerpo),
      },
      solicitud.tiempoMaximoMs,
    );

    const respuesta = json as RespuestaGemini | null;
    const texto = (respuesta?.candidates?.[0]?.content?.parts ?? [])
      .map((parte) => (typeof parte.text === 'string' ? parte.text : ''))
      .join('');
    if (texto.trim() === '') {
      throw new ErrorProveedorIa(
        'RESPUESTA_INVALIDA',
        'El proveedor de IA no devolvió contenido.',
      );
    }
    return {
      texto,
      tokensEntrada: enteroOpcional(respuesta?.usageMetadata?.promptTokenCount),
      tokensSalida: enteroOpcional(
        respuesta?.usageMetadata?.candidatesTokenCount,
      ),
    };
  }
}
