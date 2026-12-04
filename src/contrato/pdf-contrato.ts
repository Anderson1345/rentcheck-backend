import PDFDocument from 'pdfkit';

export type TipoBloqueContrato =
  | 'titulo'
  | 'introduccion'
  | 'clausula'
  | 'condiciones-titulo'
  | 'condiciones'
  | 'constancia'
  | 'firma'
  | 'parrafo';

export interface BloqueContrato {
  tipo: TipoBloqueContrato;
  texto: string;
  /** Separador original posterior al bloque; permite reconstruir el texto sin perder caracteres. */
  separadorDespues: string;
  prefijoNegrita?: string;
}

export interface TextoContratoParseado {
  bloques: BloqueContrato[];
  estructurado: boolean;
}

export interface PaginasFirmas {
  constancia: number | null;
  arrendador: number | null;
  arrendatario: number | null;
  ultima: number;
}

export interface ResultadoPdfContrato {
  buffer: Buffer;
  paginasFirmas: PaginasFirmas;
}

interface ParrafoOriginal {
  texto: string;
  separadorDespues: string;
}

const TITULO_CONDICIONES = 'CONDICIONES PARTICULARES DEL CONTRATO';
const PREFIJO_CLAUSULA = /^([A-ZÁÉÍÓÚÜÑ]+ — [^\n.]+\.[\t ]*)/;
const FIRMA = /^_{3,}\r?\nEL (ARRENDADOR|ARRENDATARIO) — /;
const FUENTE_CUERPO = 'Times-Roman';
const FUENTE_NEGRITA = 'Times-Bold';
const FUENTE_CURSIVA = 'Times-Italic';
const ESPACIADO_PARRAFO = 11;
const INTERLINEADO = 4;

function separarParrafos(texto: string): ParrafoOriginal[] {
  const resultado: ParrafoOriginal[] = [];
  const separador = /\r?\n[\t ]*(?:\r?\n[\t ]*)+/g;
  let inicio = 0;
  let coincidencia: RegExpExecArray | null;

  while ((coincidencia = separador.exec(texto)) !== null) {
    resultado.push({
      texto: texto.slice(inicio, coincidencia.index),
      separadorDespues: coincidencia[0],
    });
    inicio = separador.lastIndex;
  }

  if (inicio < texto.length || resultado.length === 0) {
    resultado.push({ texto: texto.slice(inicio), separadorDespues: '' });
  }

  return resultado;
}

/**
 * Analiza los párrafos sin normalizar ni recortar sus textos. La propiedad
 * `separadorDespues` conserva incluso los saltos de línea originales.
 */
export function parsearTextoContrato(texto: string): TextoContratoParseado {
  const parrafos = separarParrafos(texto);
  const ultima = parrafos.length - 1;
  const firmas: Array<{ indice: number; rol: string }> = [];

  parrafos.forEach((parrafo, indice) => {
    const firma = FIRMA.exec(parrafo.texto);
    if (firma) firmas.push({ indice, rol: firma[1] });
  });

  const indiceConstancia = parrafos.findIndex((parrafo) =>
    /^Para constancia se firma\b/i.test(parrafo.texto),
  );
  const indiceCondiciones = parrafos.findIndex(
    (parrafo) => parrafo.texto === TITULO_CONDICIONES,
  );
  const clausulas = parrafos
    .map((parrafo, indice) => ({
      indice,
      prefijo: PREFIJO_CLAUSULA.exec(parrafo.texto)?.[0],
    }))
    .filter((item): item is { indice: number; prefijo: string } =>
      Boolean(item.prefijo),
    );

  const estructurado =
    parrafos.length >= 4 &&
    parrafos[0].texto.length > 0 &&
    clausulas.length > 0 &&
    indiceConstancia >= 0 &&
    firmas.length === 2 &&
    firmas[0].rol === 'ARRENDADOR' &&
    firmas[1].rol === 'ARRENDATARIO' &&
    firmas[0].indice > indiceConstancia &&
    firmas[1].indice === ultima;

  if (!estructurado) {
    return {
      estructurado: false,
      bloques: parrafos.map((parrafo) => ({ ...parrafo, tipo: 'parrafo' })),
    };
  }

  const indiceTitulo = 0;
  const indiceIntroduccion = 1;
  const indiceFirmaArrendador = firmas[0].indice;
  const indiceFirmaArrendatario = firmas[1].indice;
  const indiceFinalConstancia = indiceConstancia;
  const indiceUltimaClausula = clausulas[clausulas.length - 1].indice;

  const bloques = parrafos.map((parrafo, indice): BloqueContrato => {
    if (indice === indiceTitulo) return { ...parrafo, tipo: 'titulo' };
    if (indice === indiceIntroduccion)
      return { ...parrafo, tipo: 'introduccion' };
    if (indice === indiceCondiciones)
      return { ...parrafo, tipo: 'condiciones-titulo' };
    if (indice === indiceFinalConstancia)
      return { ...parrafo, tipo: 'constancia' };
    if (indice === indiceFirmaArrendador || indice === indiceFirmaArrendatario)
      return { ...parrafo, tipo: 'firma' };

    const prefijo = PREFIJO_CLAUSULA.exec(parrafo.texto)?.[0];
    if (prefijo) {
      return { ...parrafo, tipo: 'clausula', prefijoNegrita: prefijo };
    }
    if (
      indiceCondiciones >= 0 &&
      indice > indiceCondiciones &&
      indice < indiceFinalConstancia
    )
      return { ...parrafo, tipo: 'condiciones' };

    // Los textos estructurados pueden tener párrafos adicionales entre cláusulas.
    // Su texto sigue intacto y recibe el formato normal del cuerpo.
    if (indice < indiceUltimaClausula) return { ...parrafo, tipo: 'parrafo' };
    return { ...parrafo, tipo: 'parrafo' };
  });

  return { bloques, estructurado: true };
}

/** Une los bloques con los separadores originales; útil para comprobar fidelidad del parser. */
export function reconstruirTextoContrato(
  parseado: TextoContratoParseado,
): string {
  return parseado.bloques
    .map((bloque) => bloque.texto + bloque.separadorDespues)
    .join('');
}

function anchoUtil(documento: PDFKit.PDFDocument): number {
  return (
    documento.page.width -
    documento.page.margins.left -
    documento.page.margins.right
  );
}

function limiteInferior(documento: PDFKit.PDFDocument): number {
  return documento.page.height - documento.page.margins.bottom;
}

function paginaActual(documento: PDFKit.PDFDocument): number {
  const rango = documento.bufferedPageRange();
  return rango.start + rango.count;
}

function asegurarEspacio(documento: PDFKit.PDFDocument, alto: number): void {
  if (documento.y + alto > limiteInferior(documento)) documento.addPage();
}

function opcionesCuerpo(ancho: number) {
  return {
    width: ancho,
    align: 'justify' as const,
    lineGap: INTERLINEADO,
  };
}

function altoDeParrafo(
  documento: PDFKit.PDFDocument,
  texto: string,
  ancho = anchoUtil(documento),
  tamano = 11,
  fuente = 'Times-Roman',
): number {
  documento.font(fuente).fontSize(tamano);
  return documento.heightOfString(texto, opcionesCuerpo(ancho));
}

function altoDeFirmas(documento: PDFKit.PDFDocument, firmas: string[]): number {
  const anchoColumna = (anchoUtil(documento) - 28) / 2;
  if (firmas.length !== 2) return 0;
  return Math.max(
    altoDeParrafo(documento, firmas[0], anchoColumna, 10.5),
    altoDeParrafo(documento, firmas[1], anchoColumna, 10.5),
  );
}

function dibujarEncabezadoYPie(documento: PDFKit.PDFDocument): void {
  const rango = documento.bufferedPageRange();
  const total = rango.count;
  const yOriginal = documento.y;
  const xOriginal = documento.x;

  for (let indice = rango.start; indice < rango.start + total; indice += 1) {
    documento.switchToPage(indice);
    const ancho = anchoUtil(documento);
    const izquierda = documento.page.margins.left;
    documento
      .font(FUENTE_CURSIVA)
      .fontSize(8)
      .fillColor('#687078')
      .text('Contrato de arrendamiento', izquierda, 27, {
        width: ancho,
        align: 'right',
        lineBreak: false,
      });

    const yPie = documento.page.height - 40;
    documento
      .moveTo(izquierda, yPie - 8)
      .lineTo(izquierda + ancho, yPie - 8)
      .lineWidth(0.5)
      .strokeColor('#c9cdd0')
      .stroke();
    const margenInferior = documento.page.margins.bottom;
    // El pie queda por debajo del área de texto; amplía el límite solo mientras lo dibuja.
    documento.page.margins.bottom = 24;
    documento
      .font(FUENTE_CUERPO)
      .fontSize(8)
      .fillColor('#687078')
      .text(
        `Página ${indice - rango.start + 1} de ${total} · Documento generado con RentCheck`,
        izquierda,
        yPie,
        {
          width: ancho,
          align: 'center',
          lineBreak: false,
        },
      );
    documento.page.margins.bottom = margenInferior;
  }

  documento.switchToPage(rango.start + total - 1);
  documento.x = xOriginal;
  documento.y = yOriginal;
}

function crearDocumento(): PDFKit.PDFDocument {
  const documento = new PDFDocument({
    size: 'LETTER',
    margins: { top: 64, right: 64, bottom: 68, left: 64 },
    bufferPages: true,
  });
  return documento;
}

function estimarDesde(
  documento: PDFKit.PDFDocument,
  bloques: BloqueContrato[],
  indiceInicio: number,
): number {
  const firmas = bloques
    .filter((bloque) => bloque.tipo === 'firma')
    .map((bloque) => bloque.texto);
  let alto = 0;
  for (let indice = indiceInicio; indice < bloques.length; indice += 1) {
    const bloque = bloques[indice];
    if (bloque.tipo === 'firma') {
      if (bloque.texto.includes('EL ARRENDADOR'))
        alto += altoDeFirmas(documento, firmas) + 4;
      continue;
    }
    const fuente =
      bloque.tipo === 'condiciones-titulo' ? 'Times-Bold' : 'Times-Roman';
    const tamano = bloque.tipo === 'condiciones-titulo' ? 12 : 11;
    alto += altoDeParrafo(
      documento,
      bloque.texto,
      anchoUtil(documento),
      tamano,
      fuente,
    );
    alto += bloque.tipo === 'constancia' ? 14 : ESPACIADO_PARRAFO;
  }
  return alto;
}

function inicioGrupoQueAcompanaFirmas(
  documento: PDFKit.PDFDocument,
  bloques: BloqueContrato[],
): number {
  const indiceConstancia = bloques.findIndex(
    (bloque) => bloque.tipo === 'constancia',
  );
  const indiceCondiciones = bloques.findIndex(
    (bloque) => bloque.tipo === 'condiciones-titulo',
  );
  const indiceUltimaClausula = bloques.reduce(
    (ultima, bloque, indice) => (bloque.tipo === 'clausula' ? indice : ultima),
    -1,
  );
  const altoDisponible = limiteInferior(documento) - documento.page.margins.top;
  const candidatos = [indiceCondiciones, indiceUltimaClausula].filter(
    (indice) => indice >= 0 && indice < indiceConstancia,
  );

  for (const indice of candidatos) {
    if (estimarDesde(documento, bloques, indice) <= altoDisponible)
      return indice;
  }
  return indiceConstancia;
}

function dibujarFirmas(
  documento: PDFKit.PDFDocument,
  arrendador: string,
  arrendatario: string,
  paginas: PaginasFirmas,
): void {
  const ancho = anchoUtil(documento);
  const separacion = 28;
  const anchoColumna = (ancho - separacion) / 2;
  const altoArrendador = altoDeParrafo(
    documento,
    arrendador,
    anchoColumna,
    10.5,
  );
  const altoArrendatario = altoDeParrafo(
    documento,
    arrendatario,
    anchoColumna,
    10.5,
  );
  const alto = Math.max(altoArrendador, altoArrendatario);
  asegurarEspacio(documento, alto);
  const inicio = documento.y;

  documento
    .font(FUENTE_CUERPO)
    .fontSize(10.5)
    .fillColor('#172126')
    .text(arrendador, documento.page.margins.left, inicio, {
      ...opcionesCuerpo(anchoColumna),
      align: 'left',
    });
  documento
    .font(FUENTE_CUERPO)
    .fontSize(10.5)
    .fillColor('#172126')
    .text(
      arrendatario,
      documento.page.margins.left + anchoColumna + separacion,
      inicio,
      {
        ...opcionesCuerpo(anchoColumna),
        align: 'left',
      },
    );
  documento.y = inicio + alto + 2;
  paginas.arrendador = paginaActual(documento);
  paginas.arrendatario = paginaActual(documento);
  // Mantiene el cursor de lectura al final de la composición en la página actual.
  documento.x = documento.page.margins.left;
}

/** Maqueta el contrato y reporta la página de la constancia y las firmas. */
export function generarPdfContrato(
  texto: string,
): Promise<ResultadoPdfContrato> {
  const parseado = parsearTextoContrato(texto);
  const documento = crearDocumento();
  const fragmentos: Buffer[] = [];
  const paginasFirmas: PaginasFirmas = {
    constancia: null,
    arrendador: null,
    arrendatario: null,
    ultima: 1,
  };

  return new Promise((resolve, reject) => {
    documento.on('data', (fragmento: Buffer) => fragmentos.push(fragmento));
    documento.on('error', reject);
    documento.on('end', () =>
      resolve({ buffer: Buffer.concat(fragmentos), paginasFirmas }),
    );

    const bloques = parseado.bloques;
    const indiceFirmas = bloques.findIndex((bloque) => bloque.tipo === 'firma');
    const indiceConstancia = bloques.findIndex(
      (bloque) => bloque.tipo === 'constancia',
    );
    const inicioGrupoFinal =
      indiceFirmas >= 0 && indiceConstancia >= 0
        ? inicioGrupoQueAcompanaFirmas(documento, bloques)
        : -1;
    const ancho = anchoUtil(documento);
    let yaAseguroGrupoFinal = false;

    for (let indice = 0; indice < bloques.length; indice += 1) {
      const bloque = bloques[indice];

      if (indice === inicioGrupoFinal && !yaAseguroGrupoFinal) {
        const altoGrupo = estimarDesde(documento, bloques, indice);
        if (
          altoGrupo <=
          limiteInferior(documento) - documento.page.margins.top
        ) {
          asegurarEspacio(documento, altoGrupo);
        }
        yaAseguroGrupoFinal = true;
      }

      if (bloque.tipo === 'firma') {
        continue;
      }

      if (bloque.tipo === 'titulo') {
        const alto = altoDeParrafo(
          documento,
          bloque.texto,
          ancho,
          14,
          'Times-Bold',
        );
        asegurarEspacio(documento, alto + 15);
        documento.font(FUENTE_NEGRITA).fontSize(14).fillColor('#172126');
        documento.text(bloque.texto, {
          width: ancho,
          align: 'center',
          lineGap: 3,
        });
        documento.moveDown(0.35);
        const yFilete = documento.y;
        documento
          .moveTo(documento.page.margins.left, yFilete)
          .lineTo(documento.page.margins.left + ancho, yFilete)
          .lineWidth(0.7)
          .strokeColor('#78838a')
          .stroke();
        documento.y = yFilete + 12;
        documento.x = documento.page.margins.left;
        continue;
      }

      if (bloque.tipo === 'condiciones-titulo') {
        const siguiente = bloques[indice + 1];
        const altoSiguiente = siguiente
          ? altoDeParrafo(documento, siguiente.texto)
          : 0;
        const alto = altoDeParrafo(
          documento,
          bloque.texto,
          ancho,
          12,
          'Times-Bold',
        );
        asegurarEspacio(documento, alto + altoSiguiente + 18);
        documento.font(FUENTE_NEGRITA).fontSize(12).fillColor('#172126');
        documento.text(bloque.texto, { width: ancho, align: 'left' });
        documento.moveDown(0.3);
        const yFilete = documento.y;
        documento
          .moveTo(documento.page.margins.left, yFilete)
          .lineTo(documento.page.margins.left + ancho, yFilete)
          .lineWidth(0.5)
          .strokeColor('#aeb5b9')
          .stroke();
        documento.y = yFilete + 8;
        documento.x = documento.page.margins.left;
        continue;
      }

      if (bloque.tipo === 'constancia') {
        const firmas = bloques.filter((item) => item.tipo === 'firma');
        const textosFirma = firmas.map((firma) => firma.texto);
        const alto =
          altoDeParrafo(documento, bloque.texto) +
          14 +
          altoDeFirmas(documento, textosFirma);
        asegurarEspacio(documento, alto);
        paginasFirmas.constancia = paginaActual(documento);
        documento.font(FUENTE_CUERPO).fontSize(11).fillColor('#172126');
        documento.text(bloque.texto, opcionesCuerpo(ancho));
        documento.moveDown(0.7);
        const arrendador = firmas.find((firma) =>
          firma.texto.includes('EL ARRENDADOR'),
        );
        const arrendatario = firmas.find((firma) =>
          firma.texto.includes('EL ARRENDATARIO'),
        );
        if (arrendador && arrendatario)
          dibujarFirmas(
            documento,
            arrendador.texto,
            arrendatario.texto,
            paginasFirmas,
          );
        continue;
      }

      if (bloque.tipo === 'clausula' && bloque.prefijoNegrita) {
        const prefijo = bloque.prefijoNegrita;
        const resto = bloque.texto.slice(prefijo.length);
        const alto = altoDeParrafo(documento, bloque.texto) + ESPACIADO_PARRAFO;
        asegurarEspacio(documento, alto);
        documento.font(FUENTE_NEGRITA).fontSize(11).fillColor('#172126');
        documento.text(prefijo, { ...opcionesCuerpo(ancho), continued: true });
        documento.font(FUENTE_CUERPO).fontSize(11).fillColor('#172126');
        documento.text(resto, opcionesCuerpo(ancho));
        documento.y += ESPACIADO_PARRAFO;
        documento.x = documento.page.margins.left;
        continue;
      }

      const alto = altoDeParrafo(
        documento,
        bloque.texto,
        ancho,
        11,
        FUENTE_CUERPO,
      );
      asegurarEspacio(documento, alto + ESPACIADO_PARRAFO);
      documento.font(FUENTE_CUERPO).fontSize(11).fillColor('#172126');
      documento.text(bloque.texto, opcionesCuerpo(ancho));
      documento.y += ESPACIADO_PARRAFO;
      documento.x = documento.page.margins.left;
    }

    paginasFirmas.ultima = paginaActual(documento);
    dibujarEncabezadoYPie(documento);
    documento.end();
  });
}
