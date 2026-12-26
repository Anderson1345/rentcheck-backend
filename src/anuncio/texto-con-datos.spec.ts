import { datosEnTexto } from './texto-con-datos';

describe('datosEnTexto', () => {
  it.each([
    'Llámame al 3001234567',
    'cel 300 123 4567',
    'cel 300.123.4567',
    'cel 300-123-4567',
    'cel (300) 123 45 67',
    '3 0 0 1 2 3 4 5 6 7',
    '3.0.0.1.2.3.4.5.6.7',
    '+57 300 123 4567',
    '573001234567',
    'cel ３００１２３４５６７',
    'cel 300\u200B123\u200B4567',
    '3️⃣0️⃣0️⃣1️⃣2️⃣3️⃣4️⃣5️⃣6️⃣7️⃣',
    'fijo 601 234 5678',
    'Tel: 234 5678',
    'Arriendo 1.200.000 300 123 4567',
    'Apto de 54 m2 3001234567',
    '3.001.234.567',
    '300.123 4567',
    '300 / 123 / 4567',
  ])('celular o teléfono: %s', (texto) => {
    expect(datosEnTexto(texto)).toEqual(['CELULAR']);
  });

  it.each([
    'escribe a rosa@correo.com',
    'rosa @ correo . com',
    'rosa arroba correo punto com',
    'rosa (arroba) gmail',
    'Búscame como @aptos_suba',
  ])('correo o usuario: %s', (texto) => {
    expect(datosEnTexto(texto)).toContain('CORREO');
  });

  it.each([
    'Mira https://ejemplo.org/apto',
    'www ejemplo com',
    'www.ejemplo.com',
    'entra a ejemplo.com.co',
    'entra a ejemplo punto com',
    'wa.me/573001',
    'bit.ly/abc',
  ])('dirección web: %s', (texto) => {
    expect(datosEnTexto(texto)).toContain('WEB');
  });

  it.each([
    'Calle 80 # 12-34',
    'Calle 80 #12-34',
    'calle 80 12-34',
    'Cra. 15 No. 93-60',
    'Cra 15 Nº 93 - 60',
    'KR 7A BIS # 45 - 12',
    'Transversal 77 # 131-29 Interior 4',
    'cl 127 bis sur 70 a - 20',
    'Avenida Carrera 68 # 13-20',
    'Av. 68 nro 13',
    'diag 40a numero 8-15',
    'queda en la # 12-34',
    'Calle 80 12 34',
    'Manzana 4 casa 12',
    'Mz B Casa 7',
  ])('dirección de calle: %s', (texto) => {
    expect(datosEnTexto(texto)).toEqual(['DIRECCION']);
  });

  it.each([
    '',
    'Apartamento de 2 habitaciones',
    'Cuesta $1.200.000 al mes',
    '$ 1.200.000 con administración de 180.000',
    'Entre $1.300.000 - 1.500.000',
    'De 1.300.000 a 3.000.000',
    'Queda en $1200000',
    'Tiene 54 m2',
    '54 m² y 2 baños',
    'Cerca de la calle 80',
    'cerca a la Calle 80, 3 habitaciones, 2 baños',
    'a dos cuadras de la carrera 15',
    'Entre la calle 80 y la carrera 15',
    'Calle 80 con carrera 15',
    'a 10-15 minutos de la calle 80',
    'calle 80 a 10-15 minutos',
    'sobre la carrera 15 - 20 minutos al centro',
    'Bonito.Con vista a la montaña',
    'Piso 3, sin ascensor. No fumadores.',
    'Construido en 2015 - 2016',
    'Conjunto con 4 torres, 120 apartamentos y 2 salones',
    'Arriendo $3.000.000, 120 m2',
    'La casa 12 es de otra persona',
    'Disponible desde el 15/01/2027',
  ])('se puede publicar: %s', (texto) => {
    expect(datosEnTexto(texto)).toEqual([]);
  });

  it('dice todo lo que encontró', () => {
    expect(
      datosEnTexto('Calle 80 # 12-34, 3001234567, rosa@correo.com, www.x.com'),
    ).toEqual(['CELULAR', 'CORREO', 'WEB', 'DIRECCION']);
  });

  it.each([
    ['1', '1'],
    ['1 ', '1 '],
    ['1.200.', '1.200.'],
    ['300.', '300.'],
    ['a.', 'a.'],
    ['calle 80 ', 'calle 80 '],
    ['calle 80 bis ', 'calle 80 bis '],
    ['# ', '# '],
    ['a@', 'a '],
    ['punto ', 'punto '],
    ['tel ', 'tel '],
    ['manzana ', 'manzana '],
    [' ', ' '],
  ])('un texto muy largo de %j no la cuelga', (pedazo) => {
    const largo = pedazo.repeat(Math.ceil(200_000 / pedazo.length));
    const inicio = Date.now();
    datosEnTexto(`${largo}x`);
    expect(Date.now() - inicio).toBeLessThan(1_000);
  });
});
