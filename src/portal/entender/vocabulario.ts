// Las palabras que entiende «dilo con tus palabras» (BK3 H6). Todas sin tildes y en minúsculas.

/** Lo que una palabra quiere decir, sin importar cómo la escriban. */
export type Lema =
  | 'APARTAMENTO'
  | 'CASA'
  | 'LOCAL'
  | 'HABITACION'
  | 'PARQUEADERO'
  | 'MASCOTA'
  | 'AMOBLADO'
  | 'MUEBLES'
  | 'CODEUDOR'
  | 'ASCENSOR'
  | 'HISTORIA'
  | 'MILLON'
  | 'MIL';

const FORMAS: Record<Lema, string> = {
  APARTAMENTO:
    'apartamento apartamentos apartamentico apto aptos aptico apt apartaestudio apartaestudios aptaestudio aparta apartament',
  CASA: 'casa casas casita casitas kasa',
  LOCAL: 'local locales',
  HABITACION:
    'habitacion habitaciones hab habs alcoba alcobas cuarto cuartos cuartico pieza piezas piecita dormitorio dormitorios recamara recamaras',
  PARQUEADERO:
    'parqueadero parqueaderos garaje garajes garage parqueo parqueos parking',
  MASCOTA:
    'mascota mascotas perro perros perra perrito perritos perrita gato gatos gata gatico gaticos gatito gatitos gatica',
  AMOBLADO:
    'amoblado amoblada amoblados amobladas amueblado amueblada amueblados amuebladas amoblar amueblar amoblao',
  MUEBLES: 'muebles',
  CODEUDOR: 'codeudor codeudores codeudora codeudoras fiador fiadores fiadora',
  ASCENSOR: 'ascensor ascensores elevador',
  HISTORIA: 'historia',
  MILLON: 'millon millones mill millo milloncito palo palos',
  MIL: 'mil k lucas',
};

const lista = (palabras: string) => palabras.trim().split(/\s+/);

/** De cómo se escribe a qué quiere decir. */
const LEMA_DE = new Map<string, Lema>(
  Object.entries(FORMAS).flatMap(([lema, formas]) =>
    lista(formas).map((forma) => [forma, lema as Lema] as const),
  ),
);

/** Cómo suena: «avitasiones» y «habitaciones» suenan igual. */
export const comoSuena = (palabra: string): string =>
  palabra
    .replace(/ch/g, '#')
    .replace(/h/g, '')
    .replace(/#/g, 'ch')
    .replace(/v/g, 'b')
    .replace(/qu(?=[ei])/g, 'k')
    .replace(/c(?=[ei])/g, 's')
    .replace(/c(?!h)/g, 'k')
    .replace(/z/g, 's')
    .replace(/ll/g, 'y')
    .replace(/gu(?=[ei])/g, 'g');

/** ¿Se escriben casi igual? Cuántas letras hay que cambiar, poner, quitar o voltear, hasta `tope`. */
export function parecidas(a: string, b: string, tope: number): boolean {
  if (Math.abs(a.length - b.length) > tope) return false;
  let previa2: number[] = [];
  let previa = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const fila = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const igual = a[i - 1] === b[j - 1] ? 0 : 1;
      let valor = Math.min(
        previa[j] + 1,
        fila[j - 1] + 1,
        previa[j - 1] + igual,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        valor = Math.min(valor, previa2[j - 2] + 1);
      }
      fila.push(valor);
    }
    if (Math.min(...fila) > tope) return false;
    previa2 = previa;
    previa = fila;
  }
  return previa[b.length] <= tope;
}

/** Palabras de verdad que se parecen a las de arriba y quieren decir otra cosa. */
const OTRA_COSA = new Set(
  lista('departamento departamentos apartamiento pedido medida'),
);
const LARGO_PARA_PARECERSE = 7;
const LARGAS = [...LEMA_DE]
  .filter(([forma]) => forma.length >= LARGO_PARA_PARECERSE)
  .map(([forma, lema]) => ({ suena: comoSuena(forma), lema }));

const POR_SONIDO = new Map(
  [...LEMA_DE]
    .filter(([forma]) => forma.length >= 5)
    .map(([forma, lema]) => [comoSuena(forma), lema] as const),
);

/** Qué quiere decir una palabra, aunque esté mal escrita. Una corta tiene que estar bien, o sonar igual. */
export function lemaDe(palabra: string): Lema | null {
  const exacto = LEMA_DE.get(palabra);
  if (exacto) return exacto;
  if (palabra.length < 5 || OTRA_COSA.has(palabra)) return null;
  const suena = comoSuena(palabra);
  const igual = POR_SONIDO.get(suena);
  if (igual) return igual;
  if (palabra.length < LARGO_PARA_PARECERSE) return null;
  const tope = palabra.length >= 10 ? 2 : 1;
  return LARGAS.find((l) => parecidas(suena, l.suena, tope))?.lema ?? null;
}

const NUMEROS: Record<string, number> = {
  un: 1,
  uno: 1,
  una: 1,
  dos: 2,
  tres: 3,
  cuatro: 4,
  cinco: 5,
  seis: 6,
  siete: 7,
  ocho: 8,
  nueve: 9,
  diez: 10,
  once: 11,
  doce: 12,
  trece: 13,
  catorce: 14,
  quince: 15,
  veinte: 20,
  veinticinco: 25,
  treinta: 30,
  cuarenta: 40,
  cincuenta: 50,
  sesenta: 60,
  setenta: 70,
  ochenta: 80,
  noventa: 90,
  cien: 100,
  ciento: 100,
  doscientos: 200,
  docientos: 200,
  dosientos: 200,
  trescientos: 300,
  trecientos: 300,
  tresientos: 300,
  cuatrocientos: 400,
  cuatrosientos: 400,
  quinientos: 500,
  quinientas: 500,
  seiscientos: 600,
  seicientos: 600,
  setecientos: 700,
  sietecientos: 700,
  ochocientos: 800,
  ochosientos: 800,
  novecientos: 900,
  nuevecientos: 900,
  novesientos: 900,
};
export const numeroEnPalabra = (palabra: string): number | null =>
  Object.hasOwn(NUMEROS, palabra) ? NUMEROS[palabra] : null;

const conjunto = (palabras: string) => new Set(lista(palabras));

/** Lo que se dice sin pedir nada: no hace falta avisar que no se entendió. */
export const RELLENO = conjunto(`
  busco buscamos buscando buscar quiero queremos quisiera querria necesito necesitamos necesite requiero ocupo me nos te le
  se gustaria estoy estamos un una unos unas uno el la los las lo de del en a al por para con sin no ni y e o u que sea
  sean este esta tenga tengan tiene tienen tener haya hay acepte acepten aceptan acepta permitan permita permiten permite
  dejen deje reciban reciba pidan pida piden pide pedir exijan exija exigen exige arriendo arriendos arrendar arriende
  arrendamiento alquiler alquilar alquilo renta rentar vivir mudarme mudarnos favor porfa porfavor gracias hola buenas
  buenos buen buena dias tardes noches mi mis su sus tengo tenemos soy somos es son ser estar seria maximo maxima
  minimo minima hasta desde menos mas entre alrededor aproximadamente aprox unos presupuesto valor precio valga cueste
  vale cuesta pase pasen supere exceda pagar pago pagamos pueda puedo podemos mensual mensuales mensualmente mes pesos cop
  importa importan igual da preferiblemente preferible ojala si algo como donde zona zonas barrio barrios sector localidad
  ciudad incluido incluida incluya incluyan tambien ademas muy solo urgente ya alguno alguna ningun ninguna unidad lugar
  sitio inmueble vivienda opcion hace falta necesario necesaria tipo cual cualquier mucho partir tope total todo todos
  esten estar bien pero aunque necesidad encima debajo arriba mayor menor superior inferior va dentro encuentre
  cobren cobre prohiban prohiben prohibido prohibidas pet friendly arrienda arriendan arrendo cel celular telefono correo whatsapp cedula ambos medio media pico quien nada tampoco`);

/** Se sabe qué es, pero no hay un filtro para eso: se dice, y no se le pregunta a la IA. */
export const SIN_FILTRO = conjunto(`
  piso pisos estrato bano banos metro metros mts mt m calle carrera avenida cra cl kr av diagonal transversal barato
  barata baratos economico economica economicos comodo comoda grande grandes amplio amplia amplios pequeno pequena bonito
  bonita lindo linda nuevo nueva remodelado moderno moderna iluminado iluminada luz natural vista balcon terraza patio
  zonas verdes piscina gimnasio gym salon comunal vigilancia porteria portero conjunto cerrado seguro segura tranquilo
  tranquila cerca cercano cercana transmilenio sitp bus buses estacion parque universidad colegio trabajo centro comercial
  cocina integral abierta sala comedor deposito closet closets chimenea calentador gas agua internet wifi servicios
  administracion incluidos incluida lavadora nevera ropas persona personas mudanza inmediata inmediato enero febrero marzo
  abril mayo junio julio agosto septiembre octubre noviembre diciembre semana proximo proxima independiente independientes
  privado privada compartido compartida sueldo salario salarios gano ganamos ingresos poliza sura fianza papeleo norte sur
  oriente occidente alto bajo admin primer primero segundo tercer tercero escaleras moto carro`);

/** Lo que alguien cuenta de las personas: nunca es un filtro (R18), ni sale de aquí hacia la IA. */
const DE_PERSONAS =
  /^(?:hij[oa]s?|hijit[oa]s?|nin[oa]s?|nen[eao]s?|bebes?|menor(?:es)? de edad|embaraz[a-z]*|solter[oa]s?|casad[oa]s?|divorciad[oa]s?|separad[oa]s?|viud[oa]s?|parejas?|novi[oa]s?|espos[oa]s?|marido|familias?|venezolan[oa]s?|venezuela|colombian[oa]s?|extranjer[oa]s?|ecuatorian[oa]s?|peruan[oa]s?|haitian[oa]s?|cuban[oa]s?|argentin[oa]s?|mexican[oa]s?|chilen[oa]s?|bolivian[oa]s?|brasiler[oa]s?|espanol(?:es|as?)?|panamen[oa]s?|dominican[oa]s?|chin[oa]s?|migrantes?|nacionalidad|religion|religios[oa]s?|iglesia|cristian[oa]s?|catolic[oa]s?|evangelic[oa]s?|musulman(?:es|a|as)?|judi[oa]s?|testigos?|gays?|lesbianas?|homosexual(?:es)?|trans|lgbt[a-z]*|indigenas?|afro[a-z]*|raza|mujer(?:es)?|hombres?|senoritas?|caballeros?|estudiantes?|profesional(?:es)?|pensionad[oa]s?|trabajador(?:es|as?)?|adult[oa]s?|ancian[oa]s?|abuel[oa]s?)$/;
export const esDePersonas = (palabra: string): boolean =>
  DE_PERSONAS.test(palabra);

/** Palabras de todos los días que también son nombre de barrios y ciudades: solo cuentan si se dice que son un lugar. */
export const CORRIENTES = conjunto(`
  suba bello bella pasto centro modelo bosque bosques nuevo nueva lago prado prados parque jardin jardines vista vistas
  buena buenavista bellavista paz esperanza libertad victoria gloria flores flor nieves nieve rosa rosas sol luna cielo
  mirador miradores playa playas rio monte campo campestre colina colinas blanca blanco casablanca plaza plazuela mercado
  terminal hospital aeropuerto oriental occidental central real chico chica villa villas pueblo union progreso porvenir
  soledad florida palmas palma pino pinos cedro cedros recreo refugio remanso descanso encanto castillo molino molinos
  puente america colombia salud calma rincon galerias primavera verano oasis polo ferias fuente fuentes puerto puerta
  amparo consuelo milagro paraiso virtud armonia alegria aurora estrella estrellas diamante perla dorado tesoro bosquecito
  roble robles eden cabana quinta quintas portal portales torre torres horizonte panorama tranquilidad`);
