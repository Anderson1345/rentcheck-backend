import { ConflictException } from '@nestjs/common';
import {
  camposInvalidosDeContrato,
  choqueEnUnidad,
  ESTADOS_QUE_OCUPAN,
  SELECT_PARA_TRASLAPE,
  verificarTraslapeEnUnidad,
} from './reglas-contrato';

const dia = (d: string) => new Date(`${d}T00:00:00Z`);
const existente = (estado: 'ACTIVO' | 'PROGRAMADO') => ({
  estado,
  fecha_inicio: dia('2027-01-01'),
  fecha_fin: dia('2027-12-31'),
  terminacion_fecha_efectiva: null,
  terminacionAnticipadaConfirmadaEn: null,
});

describe('traslape: la parte pura y la que usa crear() (IA2-B2)', () => {
  it('choqueEnUnidad devuelve el contrato que choca, o null', () => {
    const c = existente('PROGRAMADO');
    const con = (inicio: string, fin: string) =>
      choqueEnUnidad({ inicio: dia(inicio), fin: dia(fin) }, [c]);
    expect(con('2027-12-31', '2028-12-30')).toMatchObject({
      estado: 'PROGRAMADO',
      inicio: c.fecha_inicio,
      fin: c.fecha_fin,
    });
    expect(con('2028-01-01', '2028-12-31')).toBeNull();
  });

  it('verificarTraslapeEnUnidad consulta y responde lo mismo de siempre', async () => {
    const findMany = jest.fn();
    const verificar = (
      estado: 'ACTIVO' | 'PROGRAMADO',
      excluirContratoId?: string,
    ) =>
      verificarTraslapeEnUnidad({ contrato: { findMany } } as never, {
        unidadId: 'u',
        inicio: dia('2027-06-01'),
        fin: dia('2028-05-31'),
        estado,
        excluirContratoId,
      });
    findMany.mockResolvedValue([]);
    await expect(verificar('ACTIVO', 'c')).resolves.toBeUndefined();
    expect(findMany).toHaveBeenCalledWith({
      where: {
        unidad_id: 'u',
        estado: { in: ['ACTIVO', 'PROGRAMADO'] },
        id: { not: 'c' },
      },
      select: SELECT_PARA_TRASLAPE,
    });
    expect(ESTADOS_QUE_OCUPAN).toEqual(['ACTIVO', 'PROGRAMADO']);

    findMany.mockResolvedValue([existente('ACTIVO')]);
    await expect(verificar('ACTIVO')).rejects.toThrow(
      new ConflictException('Esta unidad ya tiene un contrato activo'),
    );
    const error: unknown = await verificar('PROGRAMADO').catch(
      (e: unknown) => e,
    );
    expect((error as ConflictException).getResponse()).toMatchObject({
      codigo: 'TRASLAPE_DE_CONTRATOS',
      detalles: { fecha_inicio: '2027-01-01', fecha_fin: '2027-12-31' },
    });
  });
});

describe('camposInvalidosDeContrato: las reglas del DTO de crear()', () => {
  it('solo mira lo que viene y dice qué campo no cumple', () => {
    expect(camposInvalidosDeContrato({})).toEqual([]);
    expect(
      camposInvalidosDeContrato({
        canon_centavos: 1_200_000_00,
        dia_pago: 5,
        forma_pago: 'Efectivo',
        fecha_inicio: dia('2027-01-01'),
        fecha_fin: dia('2027-12-31'),
      }),
    ).toEqual([]);
    expect(
      camposInvalidosDeContrato({
        canon_centavos: 2_147_483_648,
        dia_pago: 32,
        fecha_inicio: dia('2027-01-01'),
        fecha_fin: dia('2027-01-01'),
      }).sort(),
    ).toEqual(['canon_centavos', 'dia_pago', 'fecha_fin']);
  });
});
