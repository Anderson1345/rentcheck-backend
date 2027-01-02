import { Injectable } from '@nestjs/common';
import { DireccionesFirmadas } from '../../portal/direcciones-firmadas';
import { unidadesConHistoria } from '../../portal/busqueda-sql';
import { PrismaService } from '../../prisma/prisma.service';
import {
  armarAnuncioPublico,
  type DatosDelAnuncio,
  type OpcionesDelCuerpo,
  rutasDelAnuncio,
} from '../anuncio-publico';
import type { AnuncioPublicoDto } from '../dto/anuncio-publico.dto';

/** Arma el cuerpo público de varios anuncios con una sola petición al almacenamiento, o ninguna si ya las recuerda, y una a la base. */
@Injectable()
export class CuerpoDelAnuncio {
  constructor(
    private readonly direcciones: DireccionesFirmadas,
    private readonly prisma: PrismaService,
  ) {}

  /** En el mismo orden. Una foto que no se pudo firmar queda en null y no tumba lo demás. */
  async armar(
    filas: readonly DatosDelAnuncio[],
    opciones: OpcionesDelCuerpo,
  ): Promise<AnuncioPublicoDto[]> {
    const [urls, conHistoria] = await Promise.all([
      this.direcciones.firmar(
        filas.flatMap((fila) => rutasDelAnuncio(fila, opciones)),
      ),
      unidadesConHistoria(
        this.prisma,
        filas.map(({ unidad }) => unidad.id),
      ),
    ]);
    return filas.map((fila) =>
      armarAnuncioPublico(fila, (ruta) => urls.get(ruta) ?? null, {
        ...opciones,
        conHistoria,
      }),
    );
  }
}
