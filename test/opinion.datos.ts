import type { Prisma } from '@prisma/client';
import type { AppDePrueba } from './helpers/app-de-prueba';
import { anuncioPublicado, quienBusca } from './helpers/anuncio.helper';
import { Escenario } from './helpers/escenario';
import { enDias } from './helpers/fechas.helper';

/** Lo que nunca puede salir en público ni en el historial que se comparte. */
export const QUIEN_VIVIO = 'Saturnina Echavarría';

export const DEL_LUGAR = {
  agua: 'BIEN',
  humedad: 'MAL',
  ruido: null,
  seguridad: 'REGULAR',
  arreglos: 'BIEN',
} as const;
export const DEL_ARRIENDO = {
  cuido_el_lugar: 'BIEN',
  aviso_los_danos: 'BIEN',
  convivencia: 'REGULAR',
  devolucion: null,
  comunicacion: 'BIEN',
} as const;

type Lado = 'arrienda' | 'vive';

export interface LoQueVe {
  puedes_opinar: boolean;
  por_que_no: string | null;
  hasta: string | null;
  te_pueden_reconocer?: boolean;
  tuya: {
    estado: string;
    sale_el: string | null;
    la_puedes_cambiar: boolean;
    la_puedes_retirar: boolean;
    respuestas: Record<string, string | null>;
  } | null;
  la_de_la_otra_parte: {
    respuestas: Record<string, string | null>;
    respuesta?: string | null;
    puedes_responder?: boolean;
  } | null;
}

/** Un arriendo terminado, con las dos cuentas, para opinar como cada quien. */
export class Terminado {
  private constructor(
    readonly prueba: AppDePrueba,
    readonly e: Escenario,
    readonly id: string,
    readonly unidadId: string,
    readonly persona: { id: string; token: string },
  ) {}

  static async crear(
    prueba: AppDePrueba,
    e: Escenario,
    {
      unidadId,
      persona,
      ...datos
    }: Partial<Prisma.ContratoUncheckedCreateInput> & {
      unidadId?: string;
      persona?: { id: string; token: string };
    } = {},
  ): Promise<Terminado> {
    const quien = persona ?? (await quienBusca(e, { nombre: QUIEN_VIVIO }));
    const unidad = unidadId ?? (await anuncioPublicado(e)).unidadId;
    const { id } = await prueba.prisma.contrato.create({
      data: {
        arrendador_id: e.arrendadorId,
        unidad_id: unidad,
        inquilino_id: quien.id,
        inquilino_nombre: QUIEN_VIVIO,
        inquilino_telefono: '3167778899',
        tipo_plantilla: 'VIVIENDA_URBANA_LEY_820',
        canon_centavos: 123_456_700,
        dia_pago: 5,
        forma_pago: 'Transferencia',
        datos_recaudo: 'Cuenta',
        fecha_inicio: new Date(enDias(-400)),
        fecha_fin: new Date(enDias(-10)),
        estado: 'VENCIDO',
        vinculado_en: new Date(),
        ...datos,
      },
      select: { id: true },
    });
    return new Terminado(prueba, e, id, unidad, quien);
  }

  token = (lado: Lado) =>
    lado === 'arrienda' ? this.e.token : this.persona.token;
  ruta = (lado: Lado, resto = '') =>
    `${lado === 'arrienda' ? '' : '/inquilino'}/contratos/${this.id}${resto}`;

  get = (lado: Lado, resto: string) =>
    this.e.get(this.ruta(lado, resto), this.token(lado));
  ver = async (lado: Lado): Promise<LoQueVe> =>
    (await this.get(lado, '/opinion').expect(200)).body as LoQueVe;
  opinar = (
    lado: Lado,
    respuestas: object = lado === 'arrienda' ? DEL_ARRIENDO : DEL_LUGAR,
  ) => this.e.post(this.ruta(lado, '/opinion'), respuestas, this.token(lado));
  retirar = (lado: Lado) =>
    this.e.post(this.ruta(lado, '/opinion/retirar'), {}, this.token(lado));
  responder = (texto: string) =>
    this.e.post(this.ruta('arrienda', '/opinion/respuesta'), { texto });

  /** Como si la hubiera enviado hace tantos días. */
  haceDias = (lado: Lado, dias: number) =>
    this.prueba.prisma.opinion.updateMany({
      where: {
        contrato_id: this.id,
        autor: lado === 'arrienda' ? 'ARRENDADOR' : 'INQUILINO',
      },
      data: { enviada_en: new Date(Date.now() - dias * 86_400_000) },
    });
  avisos = (lado: Lado) =>
    this.prueba.prisma.alerta.findMany({
      where: {
        tipo: { in: ['OPINIONES_LISTAS', 'OPINION_RESPONDIDA'] },
        ...(lado === 'arrienda'
          ? { arrendador_id: this.e.arrendadorId }
          : { inquilino_id: this.persona.id }),
      },
      orderBy: { creado_en: 'asc' },
      select: { tipo: true, mensaje: true, contrato_id: true },
    });
}
