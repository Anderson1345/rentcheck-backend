import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { tipoDeComprobante } from '../common/comprobante-tipo.util';
import { diaEnTexto } from './armar-resumen';
import type { GastoDto } from './dto/gasto.dto';

export const SELECT_GASTO = {
  id: true,
  inmueble: { select: { id: true, direccion: true } },
  unidad: { select: { id: true, nombre: true } },
  categoria: true,
  en_que: true,
  valor_centavos: true,
  dia: true,
  archivo_ruta: true,
  creado_en: true,
  anulado_en: true,
  motivo_anulacion: true,
} satisfies Prisma.GastoSelect;

/** La ruta del archivo no sale: solo de qué tipo es. */
export const vistaDeGasto = ({
  archivo_ruta,
  dia,
  ...gasto
}: Prisma.GastoGetPayload<{ select: typeof SELECT_GASTO }>): GastoDto => ({
  ...gasto,
  dia: diaEnTexto(dia),
  archivo_tipo: tipoDeComprobante(archivo_ruta),
});

interface Posicion {
  dia: Date;
  id: string;
}

/** Cursor opaco: el día y el id del último entregado. */
export const codificarCursor = ({ dia, id }: Posicion): string =>
  Buffer.from(`${diaEnTexto(dia)}|${id}`).toString('base64url');

export function decodificarCursor(cursor: string): Posicion {
  const partes = /^(\d{4}-\d{2}-\d{2})\|([0-9a-f-]{36})$/.exec(
    Buffer.from(cursor, 'base64url').toString('utf8'),
  );
  const dia = new Date(`${partes?.[1]}T00:00:00Z`);
  if (
    !partes ||
    Number.isNaN(dia.getTime()) ||
    !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(partes[2])
  ) {
    throw new BadRequestException({
      codigo: 'VALIDACION',
      mensaje: 'Los datos enviados no son válidos.',
      detalles: ['cursor no es válido'],
    });
  }
  return { dia, id: partes[2] };
}
