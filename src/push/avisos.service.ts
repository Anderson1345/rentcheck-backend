import { BadRequestException, Injectable } from '@nestjs/common';
import type { Titular } from '../legal/aceptacion-politica';
import { PrismaService } from '../prisma/prisma.service';
import { DespachoService } from './despacho.service';
import { duenoDe, quitarDispositivos } from './dispositivos';
import { PreferenciaDto, PreferenciasDto } from './dto/avisos.dto';
import { gruposDe } from './reglas-aviso';

/** Los celulares de una cuenta y qué avisos quiere (BK1 F7). */
@Injectable()
export class AvisosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly despacho: DespachoService,
  ) {}

  /**
   * La app lo llama cada vez que abre: con la misma cuenta no cambia nada. Con otra, el celular pasa a esa cuenta y
   * empieza a recibir desde ahora.
   */
  async registrar(titular: Titular, codigo: string): Promise<void> {
    const dueno = duenoDe(titular);
    const registrado_en = new Date();
    const { count } = await this.prisma.dispositivoPush.createMany({
      data: [{ ...dueno, codigo, registrado_en }],
      skipDuplicates: true,
    });
    if (count === 1) return;
    await this.prisma.dispositivoPush.updateMany({
      where: { codigo, NOT: { ...dueno, activo: true } },
      data: { ...dueno, activo: true, registrado_en },
    });
  }

  /** Solo el propio; no dice si existía. */
  async quitar(titular: Titular, codigo: string): Promise<void> {
    await this.prisma.$transaction((tx) =>
      quitarDispositivos(tx, titular, codigo),
    );
  }

  async verPreferencias(titular: Titular): Promise<PreferenciasDto> {
    const apagados = await this.prisma.preferenciaAviso.findMany({
      where: { ...duenoDe(titular), activo: false },
      select: { grupo: true },
    });
    return {
      disponible: this.despacho.disponible(),
      preferencias: gruposDe(titular.rol).map((grupo) => ({
        grupo,
        activo: !apagados.some((apagado) => apagado.grupo === grupo),
      })),
    };
  }

  async cambiarPreferencias(
    titular: Titular,
    cambios: PreferenciaDto[],
  ): Promise<PreferenciasDto> {
    const suyos = gruposDe(titular.rol);
    if (cambios.some(({ grupo }) => !suyos.includes(grupo))) {
      throw new BadRequestException({
        codigo: 'GRUPO_NO_APLICA',
        mensaje: 'Ese grupo de avisos no es de tu cuenta.',
        detalles: { grupos: suyos },
      });
    }
    const dueno = duenoDe(titular);
    await this.prisma.$transaction(async (tx) => {
      await tx.preferenciaAviso.createMany({
        data: cambios.map(({ grupo, activo }) => ({ ...dueno, grupo, activo })),
        skipDuplicates: true,
      });
      for (const { grupo, activo } of cambios) {
        await tx.preferenciaAviso.updateMany({
          where: { ...dueno, grupo },
          data: { activo },
        });
      }
    });
    return this.verPreferencias(titular);
  }
}
