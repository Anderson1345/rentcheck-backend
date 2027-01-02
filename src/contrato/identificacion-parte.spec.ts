import { TipoDocumentoIdentidad, TipoPlantillaContrato } from '@prisma/client';
import { identificacionDeParte } from './identificacion-parte';
import { construirTextoContrato } from './plantillas-contrato';
import { construirTextoOtrosi } from './plantillas-otrosi';

describe('Cómo identifican a cada parte los contratos y otrosíes (BK4 J5)', () => {
  const de = (
    cedula: string | null,
    tipo_documento: TipoDocumentoIdentidad | null,
  ) => identificacionDeParte({ nombre: 'Alguien', cedula, tipo_documento });

  it('cada tipo, completo; el NIT no supone una persona', () => {
    expect(de('345678', 'CE')).toBe(
      'identificado(a) con cédula de extranjería n.º 345678, quien',
    );
    expect(de('4567890', 'PPT')).toBe(
      'identificado(a) con permiso por protección temporal n.º 4567890, quien',
    );
    expect(de('AB12345', 'PASAPORTE')).toBe(
      'identificado(a) con pasaporte n.º AB12345, quien',
    );
    expect(de('890903938-8', 'NIT')).toBe('con NIT n.º 890903938-8, que');
  });

  it('sin número queda pendiente, como siempre', () => {
    for (const tipo of [null, 'CC', 'CE'] as const) {
      expect(de(null, tipo)).toBe(
        'identificado(a) con cédula de ciudadanía No. [cédula pendiente de registrar], quien',
      );
    }
  });

  it('ninguna plantilla ni otrosí dice «mayor de edad» ni deja algo sin llenar cuando arrienda una empresa', () => {
    const dia = new Date(Date.UTC(2026, 0, 10));
    const fin = new Date(Date.UTC(2027, 0, 9));
    const partes = {
      arrendador: {
        nombre: 'Casas S.A.S.',
        cedula: '890903938-8',
        tipo_documento: 'NIT',
      },
      inquilino: { nombre: 'Ivan', cedula: '345678', tipo_documento: 'CE' },
      unidad: {
        nombre: 'Apto 101',
        inmueble: { direccion: 'Calle 1 # 2-3', ciudad: 'Bogotá' },
      },
      fecha_inicio: dia,
    } as const;
    const contratos = Object.values(TipoPlantillaContrato).map(
      (tipo_plantilla) =>
        construirTextoContrato(
          {
            ...partes,
            tipo_plantilla,
            deposito_centavos: null,
            dia_pago: 5,
            forma_pago: 'Transferencia',
            datos_recaudo: 'Bancolombia 123',
            datos_fiador_o_poliza: null,
            condicionesParticularesTexto: null,
          },
          { canon_centavos: 100_000_000, fecha_fin: fin },
        ),
    );
    const otrosies = [
      construirTextoOtrosi('OTROSI_INCREMENTO', {
        ...partes,
        fecha_aplicacion: fin,
        canon_anterior_centavos: 100_000_000,
        canon_nuevo_centavos: 105_000_000,
        porcentaje_aplicado: 5,
        ipc_referencia_anio: null,
        ipc_referencia_porcentaje: null,
      }),
      construirTextoOtrosi('OTROSI_PRORROGA', {
        ...partes,
        fecha_aplicacion: fin,
        fecha_fin_anterior: fin,
        fecha_fin_nueva: fin,
        meses: 12,
        tipo_prorroga: 'AUTOMATICA',
      }),
    ];
    for (const texto of [...contratos, ...otrosies]) {
      expect(texto).toContain(
        'Entre los suscritos, Casas S.A.S., con NIT n.º 890903938-8, que en adelante se denominará EL ARRENDADOR, y Ivan, identificado(a) con cédula de extranjería n.º 345678, quien en adelante se denominará EL ARRENDATARIO',
      );
      expect(texto).not.toMatch(
        /mayor(es)? de edad|cédula de ciudadanía|{{|vecin[oa]/i,
      );
    }
  });
});
