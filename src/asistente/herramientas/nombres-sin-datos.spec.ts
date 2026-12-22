import {
  mapearContratosArrendador,
  mapearContratosInquilino,
  mapearContratosPorVencer,
  mapearInmuebles,
  mapearMorosos,
  mapearPagos,
  mapearSolicitudes,
} from './herramientas.registro';

// Un arrendador puede escribir un teléfono o una cédula en el nombre: al modelo no le llega.
const inquilino = { nombre: 'Ana Ruiz 3001234567' };
const unidad = { nombre: 'Apto 302 CC 52.123.456' };

it.each([
  ['morosos', mapearMorosos([{ inquilino, unidad }])],
  ['pagos', mapearPagos([{ contrato: { inquilino, unidad } }])],
  ['contratos', mapearContratosArrendador([{ inquilino, unidad }])],
  [
    'contratos (copia)',
    mapearContratosArrendador([{ inquilino_nombre: inquilino.nombre, unidad }]),
  ],
  ['mis contratos', mapearContratosInquilino([{ unidad }])],
  ['por vencer', mapearContratosPorVencer([{ unidad: unidad.nombre }])],
  ['solicitudes', mapearSolicitudes([{ unidad }])],
  ['inmuebles', mapearInmuebles([{ unidades: [unidad] }])],
])('%s: el nombre va sin teléfono ni cédula', (_nombre, datos) => {
  const salida = JSON.stringify(datos);
  expect(salida).toContain('Apto 302');
  expect(salida).not.toMatch(/3001234567|52\.123\.456/);
});
