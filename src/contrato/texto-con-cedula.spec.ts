import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TipoPlantillaContrato } from '@prisma/client';
import {
  construirTextoContrato,
  type DatosContratoParaTexto,
} from './plantillas-contrato';
import { construirTextoOtrosi } from './plantillas-otrosi';

/**
 * El texto de contratos y otrosíes con cédula de ciudadanía, byte por byte (BK4 J5). El archivo se generó con las
 * plantillas de antes de que existiera el tipo de documento: si esta prueba falla, cambió un texto legal. No se regenera
 * para que pase.
 */
const ARCHIVO = join(__dirname, '__fixtures__', 'textos-con-cedula.json');

const f = (anio: number, mes: number, dia: number) =>
  new Date(Date.UTC(anio, mes - 1, dia));
const AHORA = new Date('2027-01-20T15:00:00Z');
/** La hora de generación depende de la zona de la máquina. */
const sinHora = (texto: string) =>
  texto.split(AHORA.toLocaleString('es-CO')).join('<AHORA>');

const unidad = {
  nombre: 'Apto 101',
  inmueble: { direccion: 'Calle 1 # 2-3', ciudad: 'Bogotá' },
};
const PARTES = {
  normal: {
    arrendador: { nombre: 'Ana Arrendadora', cedula: '52.123.456' },
    inquilino: { nombre: 'Ivan Inquilino', cedula: '1000111222' },
  },
  // Como están hoy en la base: sin normalizar, con espacios, o sin número.
  vieja: {
    arrendador: { nombre: 'Casas S.A.S.', cedula: ' 900.123.456-8 ' },
    inquilino: { nombre: 'Ivan Inquilino', cedula: 'AB12345' },
  },
  pendiente: {
    arrendador: { nombre: 'Ana Arrendadora', cedula: null },
    inquilino: {
      nombre: 'Ivan Inquilino',
      cedula: '[cédula pendiente de registrar]',
    },
  },
};
type Partes = (typeof PARTES)[keyof typeof PARTES];

/** Con `tipos`, lo mismo dicho con el tipo escrito. */
function textosConCedula(tipos: object = {}): Record<string, string> {
  const textos: Record<string, string> = {};
  for (const [quienes, partes] of Object.entries(PARTES) as [
    string,
    Partes,
  ][]) {
    const arrendador = { ...partes.arrendador, ...tipos };
    const inquilino = { ...partes.inquilino, ...tipos };
    for (const tipo_plantilla of Object.values(TipoPlantillaContrato)) {
      for (const lleno of [true, false]) {
        const contrato: DatosContratoParaTexto = {
          tipo_plantilla,
          deposito_centavos: lleno ? 200_000_000 : null,
          dia_pago: 5,
          forma_pago: 'Transferencia',
          datos_recaudo: 'Bancolombia 123',
          datos_fiador_o_poliza: lleno ? 'Fiador Juan Pérez, CC 123' : null,
          condicionesParticularesTexto: lleno
            ? 'No se permiten fiestas.'
            : null,
          fecha_inicio: f(2026, 1, 10),
          arrendador,
          inquilino,
          unidad,
        };
        textos[`${quienes} ${tipo_plantilla} ${lleno ? 'lleno' : 'corto'}`] =
          construirTextoContrato(
            contrato,
            { canon_centavos: 100_000_000, fecha_fin: f(2027, 1, 9) },
            AHORA,
          );
      }
    }
    const base = {
      arrendador,
      inquilino,
      unidad,
      fecha_inicio: f(2026, 1, 10),
      fecha_aplicacion: f(2027, 1, 20),
    };
    for (const conIpc of [true, false]) {
      textos[`${quienes} OTROSI_INCREMENTO ${conIpc ? 'con' : 'sin'} IPC`] =
        construirTextoOtrosi(
          'OTROSI_INCREMENTO',
          {
            ...base,
            canon_anterior_centavos: 100_000_000,
            canon_nuevo_centavos: 105_100_000,
            porcentaje_aplicado: 5.1,
            ipc_referencia_anio: conIpc ? 2026 : null,
            ipc_referencia_porcentaje: conIpc ? 5.1 : null,
          },
          AHORA,
        );
    }
    for (const tipo_prorroga of ['MANUAL', 'AUTOMATICA'] as const) {
      textos[`${quienes} OTROSI_PRORROGA ${tipo_prorroga}`] =
        construirTextoOtrosi(
          'OTROSI_PRORROGA',
          {
            ...base,
            fecha_fin_anterior: f(2027, 1, 9),
            fecha_fin_nueva: f(2028, 1, 9),
            meses: 12,
            tipo_prorroga,
          },
          AHORA,
        );
    }
  }
  return Object.fromEntries(
    Object.entries(textos).map(([cual, texto]) => [cual, sinHora(texto)]),
  );
}

describe('El texto con cédula de ciudadanía (BK4 J5)', () => {
  const DE_ANTES = JSON.parse(readFileSync(ARCHIVO, 'utf8')) as Record<
    string,
    string
  >;

  it('cubre las tres plantillas y los dos otrosíes', () => {
    expect(Object.keys(DE_ANTES)).toHaveLength(30);
  });

  const AHORA_SALE = textosConCedula();
  const CON_TIPO = [null, 'CC'].map((tipo_documento) =>
    textosConCedula({ tipo_documento }),
  );
  it.each(Object.keys(DE_ANTES))('es el mismo de antes: %s', (cual) => {
    expect(AHORA_SALE[cual]).toBe(DE_ANTES[cual]);
    for (const textos of CON_TIPO) expect(textos[cual]).toBe(DE_ANTES[cual]);
  });
});
