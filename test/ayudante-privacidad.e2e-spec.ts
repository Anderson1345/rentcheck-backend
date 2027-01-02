import type { PermisoAyudante } from '@prisma/client';
import { Ayudante, montar, SECRETOS, TELEFONO, TODOS } from './ayudante.datos';
import { PUEDE } from './ayudante-rutas.datos';
import { AppDePrueba, levantarApp } from './helpers/app-de-prueba';
import { limpiarBd } from './helpers/limpiar-bd';
import { textoDelPdf } from './helpers/texto-pdf.helper';

const LLAVES_PROHIBIDAS =
  /cedula|documento|correo|contrasena|matricula|avaluo|valor_comercial|recaudo|llave|fiador|pdf_contrato|tope_.*centavos|gasto|opinion/i;
/** Así empieza, en el almacén de mentira, la dirección de un papel del contrato o del inmueble. */
const PAPELES = ['contratos/', 'documentos/'].map((ruta) =>
  Buffer.from(ruta).toString('hex'),
);

/** Todo lo que trae un valor en una respuesta, con su camino. */
function hojas(valor: unknown, camino = ''): [string, string][] {
  if (valor === null || valor === undefined) return [];
  if (typeof valor !== 'object') {
    return [[camino, JSON.stringify(valor)]];
  }
  return Object.entries(valor).flatMap(([k, v]) => hojas(v, `${camino}.${k}`));
}
const conMiles = (numero: string) =>
  Number(numero).toLocaleString('es-CO', { maximumFractionDigits: 0 });

describe('Nada de lo que no puede ver sale en ninguna respuesta (e2e, BK4 J3)', () => {
  let prueba: AppDePrueba;

  beforeAll(async () => {
    prueba = await levantarApp();
  });
  afterAll(() => prueba.cerrar());
  beforeEach(() => limpiarBd(prueba.prisma));

  const secretos = [
    ...Object.values(SECRETOS),
    // En un mensaje los valores salen en pesos.
    ...[SECRETOS.avaluo, SECRETOS.comercial, SECRETOS.tope].map((c) =>
      conMiles(String(Math.round(Number(c) / 100))),
    ),
  ];

  it.each<[string, PermisoAyudante[]]>([
    ['PAGOS', ['PAGOS']],
    ['ARREGLOS', ['ARREGLOS']],
    ['CONTRATOS', ['CONTRATOS']],
    ['los tres', TODOS],
  ])(
    'con %s, recorriendo llaves y valores de todas las rutas',
    async (_nombre, permisos) => {
      const { dueno, rutas } = await montar(prueba);
      const paola = await Ayudante.crear(prueba.app, dueno, permisos);
      const malo: string[] = [];
      const entraron: string[] = [];
      for (const [permiso, suyas] of Object.entries(PUEDE)) {
        for (const ruta of suyas) {
          const puede =
            permiso === 'SIEMPRE' ||
            permisos.includes(permiso as PermisoAyudante);
          const r = await rutas[ruta](paola);
          if (puede ? r.status >= 300 : r.status !== 403) {
            malo.push(`${ruta}: ${r.status} ${r.text}`);
          }
          if (puede) entraron.push(ruta);
          const esPdf = r.type === 'application/pdf';
          if (esPdf) expect(textoDelPdf(r.body as Buffer)).toContain('ANULADO');
          const suyo = esPdf
            ? ([['pdf', textoDelPdf(r.body as Buffer)]] as [string, string][])
            : hojas(r.body);
          for (const [camino, valor] of suyo) {
            if (LLAVES_PROHIBIDAS.test(camino)) {
              malo.push(`${ruta}${camino} = ${valor}`);
            }
            if (secretos.some((s) => valor.includes(s))) {
              malo.push(`${ruta}${camino} trae un secreto: ${valor}`);
            }
            if (PAPELES.some((p) => valor.includes(p))) {
              malo.push(`${ruta}${camino} es un papel: ${valor}`);
            }
            if (valor.includes(TELEFONO) && !permisos.includes('PAGOS')) {
              malo.push(`${ruta}${camino} es el teléfono`);
            }
            if (
              /codigo_acceso/.test(camino) &&
              (ruta.startsWith('GET') || !permisos.includes('CONTRATOS'))
            ) {
              malo.push(`${ruta}${camino} deja entrar al contrato`);
            }
            if (
              /estado_pago|saldo_anterior|ultimos_12/.test(camino) &&
              !permisos.includes('PAGOS')
            ) {
              malo.push(`${ruta}${camino} habla de los pagos`);
            }
          }
        }
      }
      expect(malo).toEqual([]);
      expect(entraron.length).toBeGreaterThan(5);
    },
    60_000,
  );

  it('esos secretos sí están donde se buscan: al dueño le salen', async () => {
    const { dueno, rutas, unidad } = await montar(prueba);
    const cuerpos: unknown[] = [];
    for (const pedir of [
      rutas['GET /inmuebles'],
      rutas['GET /contratos/:id'],
      rutas['GET /contratos/:id/incremento/vista-previa'],
      rutas['GET /solicitudes-mantenimiento/:id'],
      rutas['GET /pagos'],
      (q: typeof dueno) => q.get(`/unidades/${unidad}/tope-canon`),
      (q: typeof dueno) => q.get('/arrendadores/perfil'),
      (q: typeof dueno) => q.get('/gastos'),
    ]) {
      cuerpos.push((await pedir(dueno).expect(200)).body);
    }
    const suyo = JSON.stringify(cuerpos);
    const faltan = Object.entries(SECRETOS)
      .filter(([nombre]) => !/nueva|corregida|foto/.test(nombre))
      .filter(([, secreto]) => !suyo.includes(secreto));
    expect(faltan).toEqual([]);
    expect(suyo).toContain(TELEFONO);
  });
});
