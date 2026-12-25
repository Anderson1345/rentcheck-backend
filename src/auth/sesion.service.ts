import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { RolSolicitante } from '@prisma/client';
import { isUUID } from 'class-validator';
import type { Titular } from '../legal/aceptacion-politica';
import { PrismaService } from '../prisma/prisma.service';
import { quitarDispositivos } from '../push/dispositivos';

const enSegundos = (fecha: Date) => Math.floor(fecha.getTime() / 1000);

/** Emite los tokens y dice si uno todavía sirve (BK1 F5). */
@Injectable()
export class SesionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  emitir({ rol, id }: Titular): string {
    return this.jwt.sign(
      rol === RolSolicitante.ARRENDADOR ? { id } : { inquilinoId: id },
    );
  }

  /**
   * Un token no sirve si la cuenta no existe o se cerró, o si se emitió antes de `sesiones_desde`. Se compara en
   * segundos porque `iat` no trae milisegundos: el que se emite justo después de cerrar las demás sesiones sirve.
   */
  async sigueVigente(
    { rol, id }: Titular,
    emitidoEn: number | undefined,
  ): Promise<boolean> {
    if (!isUUID(id)) {
      return false;
    }
    const consulta = {
      where: { id },
      select: { baja_en: true, sesiones_desde: true },
    };
    const cuenta =
      rol === RolSolicitante.ARRENDADOR
        ? await this.prisma.arrendador.findUnique(consulta)
        : await this.prisma.inquilino.findUnique(consulta);
    if (!cuenta || cuenta.baja_en !== null) {
      return false;
    }
    return (
      cuenta.sesiones_desde === null ||
      (emitidoEn !== undefined &&
        emitidoEn >= enSegundos(cuenta.sesiones_desde))
    );
  }

  /** Deja sin servir todos los tokens emitidos hasta ahora y devuelve uno nuevo para quien lo pidió. */
  async cerrarTodas(titular: Titular): Promise<string> {
    const cambio = {
      where: { id: titular.id, baja_en: null },
      data: { sesiones_desde: new Date() },
    };
    await this.prisma.$transaction(async (tx) => {
      await (titular.rol === RolSolicitante.ARRENDADOR
        ? tx.arrendador.updateMany(cambio)
        : tx.inquilino.updateMany(cambio));
      // Un celular sin sesión tampoco recibe avisos.
      await quitarDispositivos(tx, titular);
    });
    return this.emitir(titular);
  }
}
