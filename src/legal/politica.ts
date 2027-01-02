import type { Prisma } from '@prisma/client';

/**
 * Política de tratamiento de datos personales (BK1 F5, B-46). Este archivo ES el texto: al cambiar lo que dice se
 * cambian `VERSION_POLITICA` y `POLITICA_VIGENTE_DESDE`, y la app vuelve a pedir la aceptación.
 */
export const VERSION_POLITICA = '2027-01-02';
export const POLITICA_VIGENTE_DESDE = '2027-01-02';

/** Mientras sea true, la página dice arriba que es un borrador para revisión. */
export const POLITICA_ES_BORRADOR = true;

export interface DatoGuardado {
  que: string;
  para: string;
  cuanto: string;
}

const VALOR_LEGAL =
  'Se conserva aunque cierres la cuenta: prueba lo que acordaron las dos partes.';
const MIENTRAS_LA_CUENTA = 'Mientras tengas la cuenta. Al cerrarla se borra.';

/**
 * Lo que dice la política de cada tabla. `null`: la tabla no guarda datos de una persona. Una tabla nueva no compila
 * hasta que se decide aquí qué se le dice a la gente. Lo que dice cada `cuanto` lo hacen la baja (`src/cuenta`) y la limpieza
 * diaria (`src/alerta/limpieza-tecnica.service.ts`): se cambian juntos.
 */
export const DATOS_POR_TABLA: Record<Prisma.ModelName, DatoGuardado | null> = {
  Arrendador: {
    que: 'Cuenta de quien arrienda: nombre, correo, teléfono, documento (tipo y número), foto de la cédula o el NIT, llave Bre-B, matrícula de arrendador si la escribes, y contraseña (cifrada: nadie la puede leer).',
    para: 'Entrar a la app, hacer los contratos y recibos, y que te puedan pagar.',
    cuanto: MIENTRAS_LA_CUENTA,
  },
  Inquilino: {
    que: 'Cuenta de quien vive en arriendo o busca dónde vivir: nombre, correo, teléfono, documento (tipo y número), foto de la cédula y contraseña (cifrada: nadie la puede leer).',
    para: 'Entrar a la app, ver tus arriendos y preguntar por un lugar.',
    cuanto: MIENTRAS_LA_CUENTA,
  },
  AceptacionPolitica: {
    que: 'Qué versión de esta política aceptaste, cuándo y por qué medio.',
    para: 'Probar que diste tu autorización.',
    cuanto:
      'Se conserva aunque cierres la cuenta, sin tu nombre ni tu correo: la ley pide poder probarla.',
  },
  Inmueble: {
    que: 'El inmueble: dirección, barrio, ciudad, estrato, matrícula inmobiliaria, avalúo, valor comercial y foto.',
    para: 'Hacer el contrato y calcular el tope legal del arriendo.',
    cuanto: VALOR_LEGAL,
  },
  Unidad: {
    que: 'La unidad que se arrienda: nombre, medidas, características, qué incluye y foto.',
    para: 'Describir lo que se arrienda.',
    cuanto: VALOR_LEGAL,
  },
  DispositivoPush: {
    que: 'El código que identifica la app en tu celular para mandarle avisos.',
    para: 'Avisarte cuando pasa algo en tu arriendo.',
    cuanto:
      'Hasta que salgas de la cuenta en ese celular, cierres las sesiones o cierres la cuenta.',
  },
  PreferenciaAviso: {
    que: 'Qué avisos quieres recibir en el celular.',
    para: 'No mandarte los que apagaste.',
    cuanto: MIENTRAS_LA_CUENTA,
  },
  EnvioPush: null,
  FotoUnidad: {
    que: 'Las fotos de la ficha del lugar y el nombre de cada espacio.',
    para: 'Llenarlas una sola vez, usarlas en la entrega y mostrarlas en el anuncio si lo publicas.',
    cuanto:
      'Hasta que las quites o cierres la cuenta. La copia que se usó en una entrega se conserva con ese contrato.',
  },
  ServicioUnidad: {
    que: 'Quién paga cada servicio del lugar y el número de cuenta con la empresa, si se escribe.',
    para: 'Saber a quién le toca cada factura.',
    cuanto: VALOR_LEGAL,
  },
  FacturaServicio: {
    que: 'Las facturas de servicios: valor, mes, fechas, números de cuenta y de factura, foto, y cuándo y quién anotó el pago con su comprobante.',
    para: 'Mostrar a las dos partes qué está al día.',
    cuanto: VALOR_LEGAL,
  },
  ReglaReparto: null,
  ParticipanteReparto: {
    que: 'Cuántas personas viven en cada unidad, o qué porcentaje le toca, si se reparte un recibo.',
    para: 'Calcular la parte de cada unidad.',
    cuanto: VALOR_LEGAL,
  },
  RepartoFactura: null,
  ParteFactura: {
    que: 'La parte de cada arriendo en un recibo compartido, si se dio, cuándo y por qué medio.',
    para: 'Saber qué falta por dar.',
    cuanto: VALOR_LEGAL,
  },
  ReclamoParte: {
    que: 'El motivo, el texto y la foto de quien no está de acuerdo con su parte, y la respuesta.',
    para: 'Aclarar el reparto entre las dos partes.',
    cuanto: VALOR_LEGAL,
  },
  DocumentoInmueble: {
    que: 'Documentos del inmueble: certificado de tradición, predial y paz y salvo de la administración.',
    para: 'Que quien arrienda los tenga a la mano.',
    cuanto: VALOR_LEGAL,
  },
  Contrato: {
    que: 'El arriendo: nombre, documento (tipo y número) y teléfono de quien vive ahí, valor, fechas, depósito, forma de pago, datos para pagar, datos del fiador o de la póliza, y el motivo si se termina antes.',
    para: 'Llevar el arriendo y sus cuentas.',
    cuanto: VALOR_LEGAL,
  },
  DocumentoContrato: {
    que: 'Los contratos y otrosíes en PDF, y las fotos del contrato escrito que se suban.',
    para: 'Que las dos partes tengan el mismo documento.',
    cuanto: VALOR_LEGAL,
  },
  IncrementoIPC: {
    que: 'Los aumentos del arriendo: valor anterior, valor nuevo y fecha.',
    para: 'Saber cuánto se paga en cada mes.',
    cuanto: VALOR_LEGAL,
  },
  Prorroga: {
    que: 'Las prórrogas del contrato y sus fechas.',
    para: 'Saber hasta cuándo va el contrato.',
    cuanto: VALOR_LEGAL,
  },
  AvisoNoRenovacion: {
    que: 'El aviso de que el contrato no sigue: quién lo dio, cuándo y el motivo, si lo escribió.',
    para: 'Que quede constancia del aviso.',
    cuanto: VALOR_LEGAL,
  },
  FotoInventario: {
    que: 'Las fotos de entrega y devolución del lugar.',
    para: 'Mostrar cómo se recibió y cómo se devolvió.',
    cuanto: VALOR_LEGAL,
  },
  ActaEntrega: {
    que: 'Lo que se envió en la entrega o la devolución: llaves, lecturas de los contadores, observación y si se aceptó.',
    para: 'Que las dos partes tengan lo mismo.',
    cuanto: VALOR_LEGAL,
  },
  FotoDeActa: {
    que: 'Qué fotos llevaba cada entrega que se envió.',
    para: 'Que lo enviado no cambie.',
    cuanto: VALOR_LEGAL,
  },
  NotaEntrega: {
    que: 'Lo que anota quien vive ahí al aceptar una entrega, con foto si la agrega.',
    para: 'Que quede escrito cómo recibió o devolvió el lugar.',
    cuanto: VALOR_LEGAL,
  },
  Pago: {
    que: 'Los pagos: valor, fecha, mes, medio, foto del comprobante, quién entregó y quién recibió la plata, y lo que se responda.',
    para: 'Llevar la cuenta y hacer los recibos.',
    cuanto: VALOR_LEGAL,
  },
  DocumentoEmitido: {
    que: 'Los recibos y paz y salvos en PDF, con su número y su código para comprobarlos. En el completo, también lo que escribió quien arrienda sobre cómo recibió el lugar.',
    para: 'Probar lo que se pagó.',
    cuanto: VALOR_LEGAL,
  },
  AnulacionPazYSalvo: {
    que: 'Si se pidió anular un paz y salvo: el motivo, lo que se escribió, cuándo y qué se respondió.',
    para: 'Que un paz y salvo solo se anule si las dos partes quieren.',
    cuanto: VALOR_LEGAL,
  },
  Desacuerdo: {
    que: 'Los desacuerdos sobre un pago o un saldo: quién los abrió, cuándo y cómo se cerraron.',
    para: 'Guardar que las dos partes no contaban lo mismo.',
    cuanto: VALOR_LEGAL,
  },
  VersionDesacuerdo: {
    que: 'Lo que cada parte cuenta en un desacuerdo: texto y foto.',
    para: 'Que cada quien pueda decir su versión.',
    cuanto: VALOR_LEGAL,
  },
  SolicitudMantenimiento: {
    que: 'Los arreglos que se piden o se anotan: descripción, foto o video, visita, estado, costo y si quedó bien. Quien arrienda puede escribir el nombre y el teléfono de quien lo arregló: solo los ve esa cuenta.',
    para: 'Que se atiendan y quede claro qué se hizo.',
    cuanto: `${VALOR_LEGAL} El nombre y el teléfono de quien lo arregló se borran al cerrar la cuenta de quien arrienda.`,
  },
  SeguimientoArreglo: {
    que: 'Las notas, fotos y facturas que cada parte agrega a un arreglo. La factura que sube quien arrienda no la ve quien vive ahí, salvo que le proponga pagar una parte.',
    para: 'Contar cómo va cada arreglo.',
    cuanto: VALOR_LEGAL,
  },
  CobroArreglo: {
    que: 'Las propuestas sobre quién paga un arreglo: valor, motivo y qué respondió la otra parte.',
    para: 'Que nadie quede debiendo por un arreglo algo que no aceptó.',
    cuanto: VALOR_LEGAL,
  },
  DescuentoCanon: {
    que: 'Lo que se acordó descontar del arriendo de cada mes por un arreglo.',
    para: 'Llevar la cuenta de cada mes.',
    cuanto: VALOR_LEGAL,
  },
  AcuerdoPago: {
    que: 'Los acuerdos para pagar por cuotas: quién lo propuso, cuándo se aceptó y cómo terminó.',
    para: 'Que las dos partes sepan qué acordaron.',
    cuanto: VALOR_LEGAL,
  },
  CubiertoPorAcuerdo: {
    que: 'Qué meses, saldo o cobros entraron en un acuerdo y con qué valor.',
    para: 'Llevar la cuenta de lo que se paga por cuotas.',
    cuanto: VALOR_LEGAL,
  },
  CuotaAcuerdo: {
    que: 'Las cuotas de un acuerdo: valor, fecha y cuándo se avisó.',
    para: 'Llevar la cuenta de lo que se paga por cuotas.',
    cuanto: VALOR_LEGAL,
  },
  SoporteContrato: {
    que: 'Los papeles que una de las partes guarda con el arriendo: archivo, título, fecha, quién lo subió y, si se retiró, por qué.',
    para: 'Que las dos partes tengan los mismos documentos.',
    cuanto: VALOR_LEGAL,
  },
  ArriendoPropio: {
    que: 'El arriendo que llevas por tu cuenta: cómo le dices al lugar y a quien te arrienda, cuánto pagas y desde cuándo.',
    para: 'Que puedas llevar tu arriendo aunque quien te arrienda no use la app. No lo ve nadie más si no invitas a alguien.',
    cuanto: MIENTRAS_LA_CUENTA,
  },
  PagoPropio: {
    que: 'Los pagos que anotas por tu cuenta: mes, valor, fecha, medio, nota y foto.',
    para: 'Que tengas tus pagos en un solo lugar.',
    cuanto: MIENTRAS_LA_CUENTA,
  },
  DanoPropio: {
    que: 'Los daños que anotas por tu cuenta: qué pasó, cuándo y cómo avisaste, y cuándo quedó arreglado.',
    para: 'Que recuerdes qué se dañó y cuándo avisaste.',
    cuanto: MIENTRAS_LA_CUENTA,
  },
  FotoPropia: {
    que: 'Las fotos del lugar y de los daños que guardas por tu cuenta, con la fecha en que las subiste.',
    para: 'Que sepas cómo estaba el lugar.',
    cuanto: MIENTRAS_LA_CUENTA,
  },
  InvitacionArriendo: {
    que: 'La invitación a quien te arrienda: qué compartiste, qué se respondió desde el enlace, quién la tomó con su cuenta y qué condiciones propuso. El código del enlace no se guarda.',
    para: 'Que las dos partes puedan pasar el arriendo a un contrato.',
    cuanto:
      'Mientras quien invitó tenga la cuenta. Las condiciones propuestas se borran al responder.',
  },
  Anuncio: {
    que: 'Los anuncios de quien arrienda: título, descripción, cuándo se publicó y si sigue libre. Si alguien lo reportó, también tu explicación.',
    para: 'Que otras personas encuentren el lugar.',
    cuanto:
      'Al cerrar la cuenta se quita el anuncio y se borra lo que escribiste. Se conserva qué unidad se publicó, cuándo y cómo se cerró.',
  },
  AnuncioGuardado: {
    que: 'Los anuncios que guardas.',
    para: 'Que los vuelvas a encontrar. Quien publicó no sabe que lo guardaste.',
    cuanto: 'Hasta que los quites o cierres la cuenta.',
  },
  BusquedaGuardada: {
    que: 'Las búsquedas que guardas: tipo de lugar, zona, valor máximo y lo demás que escojas.',
    para: 'Avisarte cuando salga algo así. Quien publica ve cuántas personas buscan algo como lo suyo, nunca quiénes.',
    cuanto: 'Hasta que las borres o cierres la cuenta.',
  },
  CoincidenciaBusqueda: {
    que: 'Qué anuncios ya te avisamos por cada búsqueda.',
    para: 'No avisarte dos veces lo mismo.',
    cuanto:
      'Hasta 30 días después de que se cierre el anuncio. Antes, si borras la búsqueda o cierras la cuenta.',
  },
  Conversacion: {
    que: 'Las conversaciones por un anuncio: cuántas personas van a vivir, si hay mascota, si hay codeudor, desde cuándo y si compartiste tu WhatsApp.',
    para: 'Que quien busca y quien arrienda se entiendan antes del contrato.',
    cuanto:
      'Hasta 12 meses después de cerrarse, o hasta que se revise un reporte que esté pendiente. Si terminó en contrato, se conserva con él. Si buscas y cierras la cuenta, lo que contaste de ti se borra enseguida.',
  },
  MensajeConversacion: {
    que: 'Los mensajes que escribes en una conversación.',
    para: 'Que las dos partes los puedan leer.',
    cuanto:
      'Lo mismo que la conversación. Si cierras tu cuenta, el texto de los tuyos se borra y la otra persona ve «Mensaje borrado». Solo se conservan los de quien arrienda cuando la conversación terminó en contrato.',
  },
  Visita: {
    que: 'Las visitas: horarios propuestos, el escogido, quién recibe y si se canceló.',
    para: 'Ponerse de acuerdo para ver el lugar.',
    cuanto:
      'Lo mismo que la conversación. El nombre de quien recibe se borra si quien arrienda cierra su cuenta.',
  },
  ReporteAnuncio: {
    que: 'Los reportes que haces de un anuncio: el motivo y lo que escribas. Quien publicó no se entera de quién fue.',
    para: 'Revisar anuncios que pueden ser un engaño.',
    cuanto:
      'El motivo se conserva. Al cerrar la cuenta se borra lo que escribiste, y queda sin tu nombre ni tu correo.',
  },
  Bloqueo: {
    que: 'A quién bloqueaste. A esa persona no se le dice.',
    para: 'Que no te pueda escribir.',
    cuanto: 'Hasta que lo quites o cierres la cuenta.',
  },
  EnlacePrivado: {
    que: 'Los enlaces que quien arrienda manda para ver un recibo o responder: cuándo vencen y qué se respondió. El código del enlace no se guarda.',
    para: 'Que alguien sin la app pueda ver su recibo y responder.',
    cuanto: VALOR_LEGAL,
  },
  Hecho: {
    que: 'El registro de cada cambio: qué pasó, cuándo y cuál de las partes lo hizo. No lleva nombres, cédulas ni textos.',
    para: 'Saber cómo llegó cada cosa a donde está.',
    cuanto: VALOR_LEGAL,
  },
  CodigoAcceso: {
    que: 'El código para unirse a un arriendo.',
    para: 'Que solo entre la persona a la que se lo dieron.',
    cuanto: 'Sirve 7 días y queda guardado con el contrato.',
  },
  Alerta: {
    que: 'Los avisos que te mostramos en la app.',
    para: 'Contarte lo que pasa en tus arriendos.',
    cuanto: 'Los que ya leíste se borran a los 60 días.',
  },
  CodigoCorreo: {
    que: 'El correo al que enviamos un código. El código no se guarda en claro.',
    para: 'Comprobar que el correo es tuyo.',
    cuanto: 'Se borra cerca de un día después de usarse o vencer.',
  },
  IntentoCodigo: {
    que: 'La dirección IP o la cuenta desde la que se escribieron códigos equivocados.',
    para: 'Frenar a quien intenta adivinar códigos o contraseñas.',
    cuanto: 'Se borra cerca de un día después.',
  },
  UsoIa: {
    que: 'Cuántas veces usaste la inteligencia artificial, cuándo y para qué tarea. Lo que escribes o envías no se guarda.',
    para: 'Respetar el límite diario.',
    cuanto: 'Se conserva sin tu nombre ni tu correo.',
  },
  Gasto: {
    que: 'Lo que anotas que gastaste en tus inmuebles: en qué, cuánto, cuándo y la foto de la factura, si la agregas.',
    para: 'Que sepas cuánto te quedó en el año. No lo ve nadie más, ni quien te ayuda.',
    cuanto: MIENTRAS_LA_CUENTA,
  },
  AccesoAyudante: {
    que: 'Quién te ayuda con tus arriendos, o a quién le ayudas: cómo le dices, qué puede hacer y desde cuándo. El código de la invitación no se guarda.',
    para: 'Que otra persona pueda ayudarte con su propia cuenta y quede escrito qué hizo.',
    cuanto:
      'Cómo le dices se borra si cualquiera de los dos cierra la cuenta. Se conserva, sin nombre, que alguien ayudó y cuándo.',
  },
  Opinion: {
    que: 'Lo que cada parte opina cuando termina un arriendo: respuestas cerradas sobre el lugar, o sobre cómo fue el arriendo. También lo que responda quien arrienda.',
    para: 'Que quien busca sepa cómo es el lugar, y que quien vivió ahí pueda mostrar cómo le fue.',
    cuanto:
      'La del lugar se conserva sin decir de quién es, aunque cierres la cuenta; la puedes retirar antes. Lo que opinaron de ti se borra al cerrarla. Si arriendas y la cierras, se borra lo que respondiste.',
  },
  HistorialCompartido: {
    que: 'A quién le dejaste ver tu historial de arriendos, qué escogiste, hasta cuándo y qué texto aceptaste. El historial no se copia: se calcula cada vez.',
    para: 'Que quien arrienda lo vea solo si tú quieres y solo por esos días.',
    cuanto:
      'Lo puedes quitar cuando quieras. El registro se borra con la conversación o al cerrar la cuenta.',
  },
  IntentoPagoEnLinea: {
    que: 'Los pagos de prueba en línea: qué se quería pagar, cuánto, cuándo y cómo terminó. No guardamos datos de tarjetas ni de bancos.',
    para: 'Mostrar cómo sería pagar en línea. No se mueve plata.',
    cuanto: VALOR_LEGAL,
  },
  EventoPagoEnLinea: null,
  ClaveIdempotencia: null,
  ConfiguracionIpc: null,
};

/** Lo que ve cualquiera, sin cuenta, en un anuncio (R16). Sale de `anuncio-publico.ts` y de la historia del lugar. */
export const QUE_ES_PUBLICO = {
  sale: [
    'Lo que quien arrienda escribe en el título y la descripción.',
    'La ciudad, la localidad y el barrio.',
    'Las fotos de la ficha que quien arrienda no haya escondido. Antes de publicarlas les quitamos los datos de ubicación. Las que se tomaron con alguien viviendo ahí no salen, salvo que quien arrienda las revise y lo decida.',
    'Cómo es el lugar: tipo, medidas, habitaciones, baños, piso, ascensor, parqueadero, si está amoblado, si acepta mascotas y qué respaldo se pide.',
    'Cuánto se paga al mes y desde cuándo está libre.',
    'El primer nombre de quien arrienda y si comprobó su correo.',
    'Lo que opinó del lugar quien vivió ahí, con respuestas cerradas y sin decir quién ni cuándo, y lo que respondió quien arrienda.',
    'La historia del lugar: en qué mes terminó cada arriendo, cuánto duró y si hubo paz y salvo; de qué fue cada arreglo y cuánto se demoró. Nunca dice quién vivió ahí.',
  ],
  nunca_sale: [
    'La dirección. Quien busca la ve solo cuando los dos confirman una visita, con el nombre del lugar y quién recibe.',
    'La matrícula inmobiliaria, el avalúo y el nombre que quien arrienda le puso al lugar.',
    'La cédula, el correo, el celular y el apellido de nadie. El celular lo ve la otra persona de una conversación solo si lo compartes ahí.',
    'Nada de lo que haya escrito quien vive o vivió en el lugar.',
  ],
  cuanto:
    'El anuncio se ve mientras esté publicado. Si en 15 días nadie confirma que el lugar sigue libre, deja de verse. Al pausarlo, quitarlo o cerrar la cuenta deja de verse enseguida; una foto que alguien ya tenía abierta puede seguir cargando hasta por una hora. Quien ya lo guardó o preguntó sigue viendo de qué lugar era, sin fotos ni precio. Lo que alguien haya copiado o compartido por su cuenta no lo podemos borrar.',
} as const;

/** Con quién se comparte. Cada fila es algo que el servidor hace hoy. */
export const CON_QUIEN: ReadonlyArray<{ quien: string; que: string }> = [
  {
    quien: 'La otra parte de tu arriendo',
    que: 'Quien arrienda y quien vive ahí ven el contrato, los pagos, los recibos, las fotos y los arreglos que tienen en común. Quien arrienda ve también el correo de quien ya unió su arriendo a la app. La foto de la cédula no se le muestra a la otra parte.',
  },
  {
    quien: 'La otra persona de una conversación por un anuncio',
    que: 'Quien arrienda ve tu primer nombre, cuántas personas van a vivir, si hay mascota, si hay codeudor y desde cuándo buscas. Los dos ven los mensajes y las visitas. El celular, solo si lo compartes en esa conversación.',
  },
  {
    quien: 'Quien revisa los reportes en RentCheck',
    que: 'Ve el anuncio, el motivo, lo que escribió quien reportó y la explicación de quien publicó. No le mostramos quién reportó ni los mensajes de la conversación.',
  },
  {
    quien: 'Quien le ayuda a quien arrienda',
    que: 'Entra con su propia cuenta y ve los arriendos, pagos o arreglos que le permitieron, sin cédulas, documentos ni avalúo. Quien vive ahí ve cómo le dicen a esa persona cuando anota algo.',
  },
  {
    quien: 'Quien arrienda un lugar por el que preguntaste',
    que: 'Tu historial de arriendos, solo si lo compartes en esa conversación y solo por los días que escojas: tipo de lugar y zona, cuántos meses y cuántos pagaste a tiempo o tarde. Sin direcciones, valores ni nombres.',
  },
  {
    quien: 'Quien tenga un enlace o el código de un recibo',
    que: 'El enlace privado muestra ese pago y deja descargar su recibo, que lleva los nombres y la dirección. La página para comprobar un recibo no muestra nombres.',
  },
  {
    quien: 'El proveedor de inteligencia artificial',
    que: 'Solo si usas esas funciones: la foto del comprobante cuando pides leerlo; lo que le escribes al asistente, con los datos de tus arriendos que necesita para responder (pueden incluir nombres y direcciones); la descripción del lugar cuando pides un precio sugerido; y, cuando dices con tus palabras qué lugar buscas, los pedazos que no entendimos. Antes de enviar un texto quitamos cédulas, teléfonos y correos. En la foto de un comprobante no podemos quitarlos.',
  },
  {
    quien: 'Las empresas que nos prestan los servidores',
    que: 'Guardan la base de datos y los archivos, y envían los correos por encargo nuestro.',
  },
  {
    quien: 'Las autoridades',
    que: 'Solo cuando la ley lo ordena.',
  },
];
