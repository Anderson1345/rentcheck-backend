import { hablaDePagarAntes } from './aviso-no-pagues';

describe('hablaDePagarAntes (BK3 H5)', () => {
  it.each([
    'Para separar el apto son 200 mil',
    '¿Con cuánto lo puedo separar?',
    'Sepáramelo hasta el viernes y te doy algo',
    'separelo con 300.000 y es suyo',
    'cuanto hay q dar para separar',
    'se puede ceparar el apartamento con cien mil?',
    'La cuota de separación es de 150 mil',
    'Aparta con el 50% y te lo guardo',
    'apartalo ya que hay mucha gente interesada',
    'Si quieres apartarlo toca dar algo',
    'te lo aparto con 100',
    'Me das un anticipo y te entrego las llaves',
    'Necesito un antisipo de medio mes',
    'Anticípame algo y te lo guardo',
    'Hay que pagar el primer mes por adelantado antes de verlo',
    'Hágame un adelanto y cuadramos',
    'adelántame 200 mil porfa',
    'Te mando el nequi',
    'Es por NEQUI o si no nada',
    'pasame la plata al nekui',
    'n e q u i 300 y ya',
    'Mi n3qui es el de siempre',
    'Todo es por daviplata',
    'tengo davi plata tambien',
    'por daviplta mejor',
    'consígname hoy y mañana te muestro el lugar',
    'consigname 100 mil a esta cuenta',
    'Consignen la mitad y les guardo el apartamento',
    'Me puede concignar a bancolombia',
    'Mándame 200 mil para guardarte el cupo',
    'transfiéreme la mitad y firmamos después',
    'Gíreme 80.000 para el estudio de documentos',
    'Le doy el número de cuenta y me hace el depósito',
    'Piden un depósito de garantía',
    'El depósito es de 500 mil',
    'Envíe el giro por Efecty y le mando las llaves',
    'Para reservarlo son 150 mil',
    'Con un abono te lo aseguro',
    'Consigna el primer mes de arriendo y te entrego las llaves',
    'Pásame el primer mes de arriendo por Nequi hoy mismo',
    'Mi llave Bre-B es la del celular',
    '𝐍𝐞𝐪𝐮𝐢 o efectivo',
  ])('avisa: «%s»', (texto) => {
    expect(hablaDePagarAntes(texto)).toBe(true);
  });

  it.each([
    '¿Cómo se paga el arriendo?',
    '¿Cuánto es el arriendo con todo?',
    '¿El arriendo se puede pagar por Nequi?',
    'El arriendo lo consignas a mi cuenta de ahorros los primeros cinco días',
    'La mensualidad se paga por Daviplata o en efectivo',
    'El canon se consigna cada mes en Bancolombia',
    'El arriendo se paga mes anticipado, los primeros cinco días',
    'La administración va aparte',
    'Los servicios se pagan por separado',
    '¿La cocina es separada de la sala?',
    'Tiene dos habitaciones separadas y un apartaestudio al lado',
    'Me separé de mi esposa y busco un apartamento pequeño',
    '¿El apartamento todavía está libre?',
    'Avísame con anticipación para poder ir',
    '¿El apto tiene depósito y parqueadero?',
    '¿Podemos separar una hora para la visita?',
    'Quiero reservar la visita del sábado',
    'Mándame 3 fotos más de la cocina',
    'Pásame la dirección cuando confirmes',
    '¿Cuánto llega de luz al mes?',
    'Trabajo en una casa de giros, soy independiente',
    '¿Aceptan un perro mediano?',
    'Sería para mudarnos en marzo, somos dos',
    '¿Los servicios los paga uno aparte del arriendo?',
    'El portero dejó el equipo afuera',
    'Te adelanto que no hay ascensor',
    'Yo envié los papeles del codeudor hace un mes',
    '¿Me lo dejas en un millón doscientos?',
    'Aparta estudio en el piso 3, muy iluminado',
    '',
  ])('no avisa: «%s»', (texto) => {
    expect(hablaDePagarAntes(texto)).toBe(false);
  });

  it('un texto largo y repetido no lo traba', () => {
    const antes = Date.now();
    for (const trozo of ['separa ', 'n e q ', 'deposito ', 'manda ', 'a ', '1'])
      hablaDePagarAntes(trozo.repeat(1000).slice(0, 1000));
    expect(Date.now() - antes).toBeLessThan(500);
  });
});
