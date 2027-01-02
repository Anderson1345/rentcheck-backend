import type { Prisma } from '@prisma/client';
import { Conversando } from './conversacion.datos';
import { unidadConFicha } from './helpers/anuncio.helper';
import type { AppDePrueba } from './helpers/app-de-prueba';
import { Escenario } from './helpers/escenario';
import { primerDiaDelMes } from './helpers/fechas.helper';

const CANON = 100_000_000;
const MESES = 12;

/** Lo que identifica los arriendos de antes: nada de esto puede llegarle a otra persona sin permiso. */
export const DE_ANTES = {
  barrio: 'Barrio Las Margaritas',
  direccion: 'Diagonal 88 Bis # 45-67',
  dueno: 'Petronila Cifuentes',
  unidad: 'El del fondo de Petronila',
} as const;

export interface Visto {
  hasta: string;
  arriendos: {
    tipo: string;
    barrio: string | null;
    meses: number;
    pagos: Record<string, number> | null;
    aviso: string | null;
    opinion: Record<string, string | null> | null;
  }[];
}
export type Mio = Visto['arriendos'][number] & { contrato_id: string };
export interface MiHistorial {
  arriendos: Mio[];
  autorizacion: { version: string; texto: string };
}
export type Compartido = {
  compartido: {
    contratos: string[];
    con_opinion: string[];
    se_ve: Visto;
  } | null;
};

const dia = (texto: string) => new Date(texto);
const mas = (fecha: string, dias: number) =>
  new Date(dia(fecha).getTime() + dias * 86_400_000);

/** Alguien que busca, con los arriendos que tuvo con otra persona y una conversación abierta con quien arrienda ahora. */
export class ConHistoria {
  private constructor(
    readonly prueba: AppDePrueba,
    readonly antes: Escenario,
    readonly c: Conversando,
    private readonly version: string,
  ) {}

  static async crear(
    prueba: AppDePrueba,
    { c, antes }: { c?: Conversando; antes?: Escenario } = {},
  ): Promise<ConHistoria> {
    const conversacion =
      c ?? (await Conversando.crear(prueba, await Escenario.crear(prueba.app)));
    const leido = await conversacion.e
      .get('/inquilino/historial', conversacion.persona.token)
      .expect(200);
    return new ConHistoria(
      prueba,
      antes ?? (await Escenario.crear(prueba.app, DE_ANTES.dueno)),
      conversacion,
      (leido.body as MiHistorial).autorizacion.version,
    );
  }

  /**
   * Un arriendo que terminó el mes pasado, de 12 meses. Por cada mes, del más viejo al más nuevo: `a` pagado a tiempo, `t`
   * pagado tarde y `d` sin pagar.
   */
  async arriendo(
    meses = 'aaaaaaaaaaaa',
    datos: Partial<Prisma.ContratoUncheckedCreateInput> = {},
  ): Promise<string> {
    const { unidadId } = await unidadConFicha(this.antes, {
      inmueble: {
        barrio: DE_ANTES.barrio,
        direccion: DE_ANTES.direccion,
        ciudad: 'Bogotá',
      },
      unidad: { nombre: DE_ANTES.unidad },
    });
    const { id } = await this.prueba.prisma.contrato.create({
      data: {
        arrendador_id: this.antes.arrendadorId,
        unidad_id: unidadId,
        inquilino_id: this.c.persona.id,
        inquilino_nombre: 'Hermenegildo Tibaduiza',
        inquilino_telefono: '3167778899',
        tipo_plantilla: 'VIVIENDA_URBANA_LEY_820',
        canon_centavos: CANON,
        dia_pago: 5,
        forma_pago: 'Transferencia',
        datos_recaudo: 'Cuenta',
        fecha_inicio: dia(primerDiaDelMes(-MESES)),
        fecha_fin: mas(primerDiaDelMes(0), -1),
        estado: 'VENCIDO',
        vinculado_en: new Date(),
        ...datos,
      },
      select: { id: true },
    });
    for (const [i, como] of [...meses].entries()) {
      if (como === 'd') continue;
      const periodo = primerDiaDelMes(i - MESES);
      await this.pago(id, {
        periodo: dia(periodo),
        fecha_reportada: mas(periodo, como === 'a' ? 3 : 20),
      });
    }
    return id;
  }

  pago = (
    contrato_id: string,
    datos: Pick<
      Prisma.PagoUncheckedCreateInput,
      'periodo' | 'fecha_reportada'
    > &
      Partial<Prisma.PagoUncheckedCreateInput>,
  ) =>
    this.prueba.prisma.pago.create({
      data: {
        contrato_id,
        arrendador_id: this.antes.arrendadorId,
        monto_centavos: CANON,
        estado: 'APROBADO',
        ...datos,
      },
    });

  /** Un acuerdo vigente por los últimos `cuantos` meses, con una cuota por mes que vence en tantos días. */
  acuerdo = (contrato_id: string, cuantos: number, venceEn: number) =>
    this.prueba.prisma.acuerdoPago.create({
      data: {
        contrato_id,
        estado: 'VIGENTE',
        propuesto_por: 'INQUILINO',
        huella: 'x',
        aceptado_en: new Date(),
        cubiertos: {
          create: Array.from({ length: cuantos }, (_, i) => ({
            orden: i,
            concepto: 'CANON' as const,
            periodo: dia(primerDiaDelMes(i - cuantos)),
            valor_centavos: CANON,
          })),
        },
        cuotas: {
          create: Array.from({ length: cuantos }, (_, i) => ({
            numero: i + 1,
            valor_centavos: CANON,
            vence: new Date(Date.now() + (venceEn + i * 30) * 86_400_000),
          })),
        },
      },
      include: { cuotas: { orderBy: { numero: 'asc' } } },
    });

  /** La opinión de quien arrendaba, ya afuera. */
  opinion = (contrato_id: string, publicada_en: Date | null = new Date()) =>
    this.prueba.prisma.opinion.create({
      data: {
        contrato_id,
        autor: 'ARRENDADOR',
        cuido_el_lugar: 'BIEN',
        convivencia: 'REGULAR',
        publicada_en,
      },
    });

  mio = async (): Promise<MiHistorial> =>
    (
      await this.c.e
        .get('/inquilino/historial', this.c.persona.token)
        .expect(200)
    ).body as MiHistorial;
  vistaPrevia = (cuerpo: object) =>
    this.c.e.post(
      '/inquilino/historial/vista-previa',
      { dias: 7, ...cuerpo },
      this.c.persona.token,
    );
  /** Como la app: con la versión del texto que trajo `GET /inquilino/historial`. Se lee una vez. */
  compartir = (cuerpo: object) =>
    this.c.post('busca', '/historial', {
      dias: 7,
      entiendo: true,
      version_texto: this.version,
      ...cuerpo,
    });
  quitar = () =>
    this.c.e.eliminar(this.c.ruta('busca', '/historial'), this.c.persona.token);
  compartido = async (): Promise<Compartido> =>
    (
      await this.c.e
        .get(this.c.ruta('busca', '/historial'), this.c.persona.token)
        .expect(200)
    ).body as Compartido;
  /** Lo que recibe quien arrienda. */
  recibe = (token = this.c.e.token) =>
    this.c.e.get(this.c.ruta('arrienda', '/historial'), token);

  /** Otra conversación de la misma persona, con otro dueño. */
  async conOtro(): Promise<ConHistoria> {
    const e = await Escenario.crear(this.prueba.app, 'Eulalia Ardila');
    return ConHistoria.crear(this.prueba, {
      antes: this.antes,
      c: await Conversando.crear(this.prueba, e, { persona: this.c.persona }),
    });
  }
}
