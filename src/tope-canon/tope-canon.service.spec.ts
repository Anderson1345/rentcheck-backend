import { NotFoundException } from '@nestjs/common';
import { TipoUnidad, UsoPermitido } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { TopeCanonService } from './tope-canon.service';

function crearServicio(unidad: unknown) {
  const findFirst = jest.fn().mockResolvedValue(unidad);
  const prisma = { unidad: { findFirst } } as unknown as PrismaService;
  return { servicio: new TopeCanonService(prisma), findFirst };
}

describe('TopeCanonService.obtenerTopeUnidad', () => {
  it('busca la unidad por id Y por arrendador del token, y calcula con el inmueble', async () => {
    const { servicio, findFirst } = crearServicio({
      tipo: TipoUnidad.APARTAMENTO,
      uso_permitido: UsoPermitido.RESIDENCIAL,
      inmueble: {
        avaluo_catastral_centavos: 4_000_000_000n,
        avaluo_anio: 2026,
        valor_comercial_centavos: null,
        _count: { unidades: 1 },
      },
    });

    const r = await servicio.obtenerTopeUnidad(
      'arrendador-1',
      'unidad-1',
      new Date('2026-06-01T12:00:00Z'),
    );

    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          id: 'unidad-1',
          inmueble: { arrendador_id: 'arrendador-1' },
        },
      }),
    );
    expect(r.tope_centavos).toBe(80_000_000);
    expect(r.advertencias).toEqual([]);
  });

  it('una unidad ajena o inexistente es 404', async () => {
    const { servicio } = crearServicio(null);
    await expect(
      servicio.obtenerTopeUnidad('arrendador-1', 'unidad-x'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('usa el año de Bogotá para decidir si el avalúo es de un año anterior', async () => {
    const { servicio } = crearServicio({
      tipo: TipoUnidad.CASA,
      uso_permitido: UsoPermitido.RESIDENCIAL,
      inmueble: {
        avaluo_catastral_centavos: 4_000_000_000n,
        avaluo_anio: 2026,
        valor_comercial_centavos: null,
        _count: { unidades: 1 },
      },
    });
    // 1 ene 2027 02:00 UTC es todavía 2026 en Bogotá: el avalúo de 2026 NO es de año anterior.
    const r = await servicio.obtenerTopeUnidad(
      'a',
      'u',
      new Date('2027-01-01T02:00:00Z'),
    );
    expect(r.advertencias).toEqual([]);
  });
});
