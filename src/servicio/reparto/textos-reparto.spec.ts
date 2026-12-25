import { TipoServicio } from '@prisma/client';
import { TEXTO_DE_HECHO } from '../../historia/textos-historia';
import * as textos from './textos-reparto';

const MES = new Date('2026-12-01T00:00:00Z');

describe('textos de servicios (BK1 F10 y F11)', () => {
  it.each(Object.values(TipoServicio))(
    'ninguno dice «de el» con %s',
    (servicio) => {
      const datos = {
        servicio,
        mes: '2026-12',
        valor_centavos: 100_00,
        resolucion: 'ACEPTADO',
      };
      const deLaHistoria = (
        [
          'FACTURA_SUBIDA',
          'FACTURA_ANULADA',
          'FACTURA_VALOR_CORREGIDO',
          'PARTE_ENVIADA',
          'PARTE_DADA',
          'PARTE_RECIBIDA',
          'PARTE_NO_RECIBIDA',
          'PARTE_RECLAMADA',
          'RECLAMO_RESUELTO',
        ] as const
      ).map((tipo) =>
        TEXTO_DE_HECHO[tipo]({ antes: null, despues: datos } as never),
      );
      const deLosAvisos = [
        textos.textoParteEnviada(servicio, MES, 100_00),
        textos.textoParteCambio(servicio, MES, 100_00, 200_00),
        textos.textoFacturaAnulada(servicio, MES),
        textos.textoParteDicha(servicio, MES),
        textos.textoParteRecibida(servicio, MES),
        textos.textoParteNoRecibida(servicio, MES),
        textos.textoReclamo(servicio, MES),
        textos.textoReclamoResuelto(servicio, MES, true),
      ];
      for (const texto of [...deLaHistoria, ...deLosAvisos]) {
        expect(texto).not.toMatch(/\bde el\b/);
        expect(texto).toMatch(/\b(del|de la) /);
      }
    },
  );
});
