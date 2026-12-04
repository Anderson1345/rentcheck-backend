import { TipoPlantillaContrato } from '@prisma/client';
import { mkdir, writeFile } from 'fs/promises';
import { resolve } from 'path';
import {
  construirTextoContrato,
  DatosContratoParaTexto,
} from './plantillas-contrato';
import { construirTextoOtrosi } from './plantillas-otrosi';
import {
  generarPdfContrato,
  parsearTextoContrato,
  reconstruirTextoContrato,
} from './pdf-contrato';

function datosContrato(
  tipo: TipoPlantillaContrato,
  deposito: boolean,
  garantia: boolean,
): DatosContratoParaTexto {
  const fechaInicio = new Date();
  const fechaFin = new Date(fechaInicio);
  fechaFin.setUTCFullYear(fechaFin.getUTCFullYear() + 1);

  return {
    tipo_plantilla: tipo,
    deposito_centavos: deposito ? 25_000_000 : null,
    dia_pago: 5,
    forma_pago: 'Transferencia bancaria',
    datos_recaudo: 'Cuenta ficticia de pruebas 000-000',
    datos_fiador_o_poliza: garantia
      ? 'Fiador ficticio José Muñoz, CC 1000000001'
      : null,
    condicionesParticularesTexto:
      'Las partes acuerdan condiciones de ejemplo para esta muestra.',
    fecha_inicio: fechaInicio,
    arrendador: { nombre: 'Camila Ejemplo', cedula: '900000001' },
    inquilino: { nombre: 'José Muñoz', cedula: '1000000001' },
    unidad: {
      nombre: 'Unidad demostrativa 101',
      inmueble: { direccion: 'Calle Ficticia 123', ciudad: 'Bogotá' },
    },
  };
}

function textoDeContrato(
  tipo: TipoPlantillaContrato,
  deposito = false,
  garantia = false,
): string {
  const datos = datosContrato(tipo, deposito, garantia);
  const fechaFin = new Date(datos.fecha_inicio);
  fechaFin.setUTCFullYear(fechaFin.getUTCFullYear() + 1);
  return construirTextoContrato(
    datos,
    { canon_centavos: 85_000_000, fecha_fin: fechaFin },
    new Date(),
  );
}

function textoDeOtrosi(): string {
  const fecha = new Date();
  const datos = {
    arrendador: { nombre: 'Camila Ejemplo', cedula: '900000001' },
    inquilino: { nombre: 'José Muñoz', cedula: '1000000001' },
    unidad: {
      nombre: 'Unidad demostrativa 101',
      inmueble: { direccion: 'Calle Ficticia 123', ciudad: 'Bogotá' },
    },
    fecha_inicio: fecha,
    fecha_aplicacion: fecha,
    canon_anterior_centavos: 85_000_000,
    canon_nuevo_centavos: 90_000_000,
    porcentaje_aplicado: 5.88,
    ipc_referencia_anio: null,
    ipc_referencia_porcentaje: null,
  };
  return construirTextoOtrosi('OTROSI_INCREMENTO', datos, new Date());
}

describe('PDF profesional del contrato', () => {
  it('el parser conserva el texto y sus caracteres, incluidos tildes, ñ y raya', () => {
    const texto = textoDeContrato(
      TipoPlantillaContrato.VIVIENDA_URBANA_LEY_820,
      false,
      true,
    );
    const parseado = parsearTextoContrato(texto);

    expect(parseado.estructurado).toBe(true);
    expect(reconstruirTextoContrato(parseado)).toBe(texto);
    expect(texto).toContain('Bogotá');
    expect(texto).toContain('José Muñoz');
    expect(texto).toContain(' — ');
  });

  it.each([
    [
      'vivienda sin garantía',
      TipoPlantillaContrato.VIVIENDA_URBANA_LEY_820,
      false,
      false,
    ],
    [
      'vivienda con garantía',
      TipoPlantillaContrato.VIVIENDA_URBANA_LEY_820,
      false,
      true,
    ],
    ['local sin depósito', TipoPlantillaContrato.LOCAL_COMERCIAL, false, false],
    [
      'local sin depósito con garantía',
      TipoPlantillaContrato.LOCAL_COMERCIAL,
      false,
      true,
    ],
    ['local con depósito', TipoPlantillaContrato.LOCAL_COMERCIAL, true, false],
    [
      'local con depósito y garantía',
      TipoPlantillaContrato.LOCAL_COMERCIAL,
      true,
      true,
    ],
    [
      'parqueadero sin depósito',
      TipoPlantillaContrato.PARQUEADERO,
      false,
      false,
    ],
    [
      'parqueadero sin depósito con garantía',
      TipoPlantillaContrato.PARQUEADERO,
      false,
      true,
    ],
    [
      'parqueadero con depósito',
      TipoPlantillaContrato.PARQUEADERO,
      true,
      false,
    ],
    [
      'parqueadero con depósito y garantía',
      TipoPlantillaContrato.PARQUEADERO,
      true,
      true,
    ],
  ])(
    '%s genera un PDF válido y mantiene juntos el cierre y las firmas',
    async (_, tipo, deposito, garantia) => {
      const texto = textoDeContrato(tipo, deposito, garantia);
      const resultado = await generarPdfContrato(texto);

      expect(resultado.buffer.subarray(0, 4).toString()).toBe('%PDF');
      expect(resultado.paginasFirmas.constancia).not.toBeNull();
      expect(resultado.paginasFirmas.arrendador).toBe(
        resultado.paginasFirmas.constancia,
      );
      expect(resultado.paginasFirmas.arrendatario).toBe(
        resultado.paginasFirmas.constancia,
      );
      expect(resultado.paginasFirmas.ultima).toBe(
        resultado.paginasFirmas.constancia,
      );
    },
  );

  it('genera un otrosí válido con las firmas en columnas junto a la constancia', async () => {
    const resultado = await generarPdfContrato(textoDeOtrosi());

    expect(resultado.buffer.subarray(0, 4).toString()).toBe('%PDF');
    expect(resultado.paginasFirmas.arrendador).toBe(
      resultado.paginasFirmas.constancia,
    );
    expect(resultado.paginasFirmas.arrendatario).toBe(
      resultado.paginasFirmas.constancia,
    );
    expect(resultado.paginasFirmas.ultima).toBe(
      resultado.paginasFirmas.constancia,
    );
  });

  it('degrada texto sin estructura a párrafos limpios sin fallar ni perder contenido', async () => {
    const texto =
      'Texto libre con tildes: acción, Bogotá y Muñoz.\n\nOtra línea — sin cláusulas.';
    const parseado = parsearTextoContrato(texto);
    const resultado = await generarPdfContrato(texto);

    expect(parseado.estructurado).toBe(false);
    expect(reconstruirTextoContrato(parseado)).toBe(texto);
    expect(resultado.buffer.subarray(0, 4).toString()).toBe('%PDF');
  });

  it('escribe muestras ficticias de vivienda, local, parqueadero y otrosí', async () => {
    const carpeta = resolve(process.cwd(), '..', '_reportes', 'muestras-pdf');
    await mkdir(carpeta, { recursive: true });
    const muestras: Array<[string, string]> = [
      [
        'vivienda.pdf',
        textoDeContrato(
          TipoPlantillaContrato.VIVIENDA_URBANA_LEY_820,
          false,
          true,
        ),
      ],
      [
        'local.pdf',
        textoDeContrato(TipoPlantillaContrato.LOCAL_COMERCIAL, true, false),
      ],
      [
        'parqueadero.pdf',
        textoDeContrato(TipoPlantillaContrato.PARQUEADERO, false, false),
      ],
      ['otrosi.pdf', textoDeOtrosi()],
    ];

    for (const [nombre, texto] of muestras) {
      const resultado = await generarPdfContrato(texto);
      await writeFile(resolve(carpeta, nombre), resultado.buffer);
      expect(resultado.buffer.subarray(0, 4).toString()).toBe('%PDF');
    }
  });
});
