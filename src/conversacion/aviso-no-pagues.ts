// Todo se busca frase por frase en el texto ya normalizado: minúsculas, sin tildes y con espacios sencillos. Los tramos
// libres tienen tope y ninguna repetición va dentro de otra.

const EL_LUGAR =
  '(?:apto|apart[ao]|apartamento|apartaestudio|casa|lugar|inmueble|habitacion|cuarto|pieza|local|cupo|parqueadero|unidad|arriendo)';
const PLATA =
  '(?:plata|platica|dinero|\\$ ?\\d|\\d{3,}|\\d{1,3}[.,]\\d{3}|mil(?![a-z])|millon|lucas|(?:primer|medio|un) mes|la mitad|algo(?![a-z])|cuota|giro)';
const FIN = '(?![a-z])';
const INICIO = '(?<![a-z])';
const SUYO =
  '(?:lo|la|los|las|me|nos|melo|mela|telo|tela|noslo|nosla|selo|sela)';

/** «Separar» y «apartar» también son otras cosas: solo cuentan con el lugar, la plata o un «lo» pegado. */
const guardar = (raiz: string) => [
  new RegExp(`${INICIO}${raiz}(?:[aeo]|ar|[ae]n|ando)${SUYO}${FIN}`),
  new RegExp(
    `${INICIO}${raiz}(?:[ao]|[ae]s|ar|[ae]n)${FIN}(?! (?:de|una?|la|las) (?:hora|visita|cita))(?=.{0,25}(?:${INICIO}con${FIN}|${INICIO}${EL_LUGAR}${FIN}|${PLATA}))`,
  ),
  new RegExp(`${INICIO}para (?:poder )?${raiz}ar(?: ?$|,)`),
  new RegExp(
    `${INICIO}(?:cuanto .{0,25}|lo .{0,8}|la pued[a-z]{1,4} )${raiz}ar${FIN}`,
  ),
];

/** Pagar algo antes de tener contrato: avisa siempre. */
const ANTES = [
  new RegExp(`${INICIO}ant[ie][csz]?[csz]ip(?:o|os|io|ito)${FIN}`),
  new RegExp(`${INICIO}anticip[ae](?:me|nos)`),
  new RegExp(`(?<!${INICIO}(?:me|te|les?|os) )${INICIO}adelantos?${FIN}`),
  new RegExp(`${INICIO}adelant(?:[ae](?:me|nos|le)|ar).{0,20}${PLATA}`),
  ...guardar('[sc]epar'),
  // «Aparta estudio» es un tipo de lugar y «aparte» es otra palabra.
  ...guardar('h?apart(?!a ?(?:estudio|suite)|e(?![a-z]))'),
  new RegExp(`${INICIO}reserv(?:[ae]|ar)(?:lo|la|melo|mela|telo|tela)${FIN}`),
  new RegExp(`${INICIO}reserv(?:a|as|ar) (?:con|el|la) .{0,5}${EL_LUGAR}`),
  new RegExp(`${INICIO}(?:cuota|valor|plata|pago) de (?:la )?(?:separ|reserv)`),
  new RegExp(
    `${INICIO}(?:abono.{0,20}(?:asegur|guard|entreg)|hacer un abono|abon[ae] .{0,5}${PLATA})`,
  ),
  new RegExp(
    `${INICIO}para asegurar(?:lo|la| (?:el|la|tu|su) .{0,5}${EL_LUGAR})${FIN}`,
  ),
  new RegExp(`${INICIO}(?:la|una) reserva (?:cuesta|vale|es de|son)${FIN}`),
  // «Pagar la mitad antes de verlo», «dejar algo de plata para que no lo arrienden».
  new RegExp(
    `${INICIO}(?:pag|d[ae]|dej|mand|transf)[a-z]{0,6} .{0,8}(?:algo|plata|dinero|la mitad).{0,15}${INICIO}(?:antes de|para que)${FIN}`,
  ),
  new RegExp(
    `${INICIO}me (?:mandas?|envias?|pasas?|transfieres?|giras?|adelantas?) .{0,10}${PLATA}`,
  ),
  // Un «depósito» también es un cuarto para guardar cosas.
  new RegExp(
    `${INICIO}(?:d[aeo]n?|dar|dej[aeo]\\w{0,4}|pag\\w{0,5}|p[ie]d\\w{0,4}|cobr\\w{0,4}|exig\\w{0,4}|hac\\w{0,3}|hag\\w{0,4}).{0,15}${INICIO}deposito`,
  ),
  new RegExp(
    `${INICIO}deposito (?:es |son |de |por )?(?:de )?(?:\\$ ?)?(?:\\d|garantia|un mes|medio mes)`,
  ),
  /(?<![a-z])deposit[ae]n?(?:me|nos|le)(?![a-z])/,
  /(?<![a-z])con[sc]ign[ae]n?(?:me|nos|le)(?:la|lo)?(?![a-z])/,
  new RegExp(
    `${INICIO}(?:mand|envi|pas|transfier|transfer|gir|abon|pag|d|dej|prest)[aei]n?(?:me|nos|le)(?:la|lo)? (?!.{0,25}(?:foto|video))[^,]{0,25}${PLATA}`,
  ),
];

/** Formas de mandar plata. Avisan, salvo que se hable de cómo se paga el arriendo cada mes. */
const COMO_MANDAR = [
  /(?<![a-z0-9])n[^a-z0-9]{0,2}[e3][^a-z0-9]{0,2}(?:q[^a-z0-9]{0,2}u?|k|c)[^a-z0-9]{0,2}u?[^a-z0-9]{0,2}[i1y](?![a-z0-9])/,
  /(?<![a-z])davi ?pla?ta?(?![a-z])/,
  /(?<![a-z])con[sc]ign(?:[aeo]|as|es|ar|[ae]n|acion)(?![a-z])/,
  /(?<![a-z])numero de (?:la )?cuenta(?![a-z])/,
  /(?<![a-z])cuenta de ahorros?(?![a-z])/,
  /(?<![a-z])bre ?-? ?b(?![a-z])/,
  /(?<![a-z])(?:el|un|por) giro(?![a-z])/,
  /(?<![a-z])(?:efect[yi]|western|moneygram|transfiya)(?![a-z])/,
  /(?<![a-z])por adelantado(?![a-z])/,
];
const EL_ARRIENDO =
  /(?<![a-z])(?:arriendo|canon|mensual(?:idad|mente)?|cada mes|mes a mes|todos los meses|al mes|administracion|servicios)(?![a-z])/;
const CON_AFAN =
  /(?<![a-z])(?:antes de|hoy|ya mismo|ahora mismo|de una|primer mes|para (?:ver|visitar|guardar|entregar|firmar)[a-z]{0,3}|te entrego|le entrego)(?![a-z])/;

const normalizar = (texto: string) =>
  texto
    .normalize('NFKD')
    .replace(/[\p{M}\p{Cf}]/gu, '')
    .replace(/[^\S\n]+/g, ' ')
    .toLowerCase();

/**
 * ¿Este mensaje habla de pagar algo antes de que haya contrato: anticipo, separar, consignar o una billetera? Solo sirve
 * para mostrar «No pagues antes de firmar»: no bloquea nada y, ante la duda, avisa. Hablar de cuánto vale o de cómo se
 * paga el arriendo cada mes no lo activa. Pura.
 */
export function hablaDePagarAntes(texto: string): boolean {
  return normalizar(texto)
    .split(/[!?;\n]|\.(?=\s|$)/)
    .some(
      (frase) =>
        ANTES.some((patron) => patron.test(frase)) ||
        (COMO_MANDAR.some((patron) => patron.test(frase)) &&
          (!EL_ARRIENDO.test(frase) || CON_AFAN.test(frase))),
    );
}
