import { CanalIaFalso } from './canal-falso';
import { CanalGemini } from './canal-gemini';
import { CanalGroq } from './canal-groq';
import { CanalIa } from './canal-ia.interface';
import { ConfiguracionIa } from './ia.config';

/** El canal que corresponde a la configuración; null con la IA apagada. */
export function crearCanalIa(config: ConfiguracionIa): CanalIa | null {
  switch (config.proveedor) {
    case 'falso':
      return new CanalIaFalso();
    case 'groq':
      return new CanalGroq(config.apiKey ?? '');
    case 'gemini':
      return new CanalGemini(config.apiKey ?? '');
    default:
      return null;
  }
}
