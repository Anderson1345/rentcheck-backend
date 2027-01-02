import { Prisma } from '@prisma/client';
import { seLeOculta, taparLoQueNoVe } from './lo-que-no-ve';

describe('Lo que quien ayuda no puede ver (BK4 J3)', () => {
  const todos = ['PAGOS', 'ARREGLOS', 'CONTRATOS'] as const;

  it('ninguna columna de la base con un dato de identidad, del avalúo o para pagar queda a la vista', () => {
    const sospechosas =
      /cedula|correo|contrasena|matricula|avaluo|comercial|recaudo|llave|fiador|documento$|foto_cedula/i;
    const columnas = new Set(
      Prisma.dmmf.datamodel.models.flatMap((m) => m.fields.map((f) => f.name)),
    );
    const todas = [...columnas].filter((c) => sospechosas.test(c));
    expect(todas).toEqual(
      expect.arrayContaining([
        'cedula',
        'inquilino_cedula',
        'tipo_documento',
        'inquilino_tipo_documento',
        'correo',
        'matricula_inmobiliaria',
        'avaluo_catastral_centavos',
        'valor_comercial_centavos',
        'datos_recaudo',
        'llave_breb',
        'datos_fiador_o_poliza',
      ]),
    );
    expect(todas.filter((c) => !seLeOculta(c, todos))).toEqual([]);
  });

  it('tapa a cualquier profundidad, con null, y deja lo demás como saldría en JSON', () => {
    const dia = new Date('2030-01-02T00:00:00Z');
    const original = {
      id: 'a',
      dia,
      lista: [
        { inquilino: { nombre: 'Fermin', cedula: '1', telefono: '300' } },
      ],
      codigo_acceso: { codigo: 'RC' },
      tope_canon_centavos: 5,
      documento: { url_firmada: 'x' },
    };
    expect(taparLoQueNoVe(original, ['ARREGLOS'])).toEqual({
      id: 'a',
      dia: dia.toISOString(),
      lista: [
        { inquilino: { nombre: 'Fermin', cedula: null, telefono: null } },
      ],
      codigo_acceso: null,
      tope_canon_centavos: null,
      documento: null,
    });
    expect(original.lista[0].inquilino.cedula).toBe('1');
    expect(taparLoQueNoVe(original, todos)).toMatchObject({
      lista: [{ inquilino: { cedula: null, telefono: '300' } }],
      codigo_acceso: null,
    });
  });

  it('el código para entrar al contrato solo sale al crearlo, con el permiso', () => {
    const creado = { codigo_acceso: { codigo: 'RC' } };
    expect(taparLoQueNoVe(creado, todos, false)).toEqual(creado);
    expect(taparLoQueNoVe(creado, ['PAGOS'], false)).toEqual({
      codigo_acceso: null,
    });
  });

  it('un campo que se llama como algo de JavaScript no rompe nada', () => {
    expect(seLeOculta('constructor', [])).toBe(false);
    expect(taparLoQueNoVe(undefined, [])).toBeUndefined();
    expect(taparLoQueNoVe(null, [])).toBeNull();
  });
});
