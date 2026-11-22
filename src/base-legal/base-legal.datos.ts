import { EntradaBaseLegal } from './base-legal.tipos';

// Cada entrada se agrega solo tras verificarla contra el texto oficial; estado VERIFICADA únicamente con fuenteUrl y fechaVerificacion reales.
export const ENTRADAS_BASE_LEGAL: readonly EntradaBaseLegal[] = [
  {
    id: 'ley820-art6-prorroga',
    norma: 'Ley 820 de 2003',
    articulo: '6',
    titulo: 'Prórroga del contrato',
    resumen:
      'El contrato de arrendamiento de vivienda urbana se prorroga en iguales condiciones y por el mismo término inicial, siempre que cada parte haya cumplido sus obligaciones y el arrendatario acepte los reajustes de canon que la ley autoriza.',
    visiblePara: ['ARRENDADOR', 'INQUILINO'],
    etiquetas: ['prorroga', 'renovacion', 'contrato', 'plazo', 'renovar'],
    fuenteUrl:
      'https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=8738',
    fechaVerificacion: '2026-11-22',
    estado: 'VERIFICADA',
  },
  {
    id: 'ley820-art16-depositos',
    norma: 'Ley 820 de 2003',
    articulo: '16',
    titulo: 'Prohibición de depósitos y cauciones reales',
    resumen:
      'En los contratos de arrendamiento de vivienda urbana no se pueden exigir depósitos en dinero en efectivo ni otras cauciones reales para garantizar las obligaciones del arrendatario. La prohibición cubre también garantías pactadas de forma indirecta, por interpuesta persona, en documentos distintos del contrato o con otro nombre.',
    visiblePara: ['ARRENDADOR', 'INQUILINO'],
    etiquetas: ['deposito', 'garantia', 'caucion', 'fianza'],
    fuenteUrl:
      'https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=8738',
    fechaVerificacion: '2026-11-22',
    estado: 'VERIFICADA',
  },
  {
    id: 'ley820-art18-tope-canon',
    norma: 'Ley 820 de 2003',
    articulo: '18',
    titulo: 'Tope del canon mensual',
    resumen:
      'El canon mensual de una vivienda urbana no puede superar el 1 % del valor comercial del inmueble, y ese valor comercial no puede estimarse por encima de dos veces el avalúo catastral vigente. El valor del tope lo calcula el servidor; este texto solo explica la regla.',
    visiblePara: ['ARRENDADOR'],
    etiquetas: [
      'canon',
      'tope',
      'precio',
      'avaluo',
      'valor',
      'limite',
      'cobrar',
      'maximo',
    ],
    fuenteUrl:
      'https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=8738',
    fechaVerificacion: '2026-11-22',
    estado: 'VERIFICADA',
  },
  {
    id: 'ley820-art20-reajuste',
    norma: 'Ley 820 de 2003',
    articulo: '20',
    titulo: 'Reajuste del canon',
    resumen:
      'Cada 12 meses de vigencia al mismo precio, el arrendador puede aumentar el canon hasta un máximo del 100 % del aumento del IPC del año anterior, sin pasar el límite del artículo 18. Debe avisar al arrendatario el valor y la fecha del reajuste por correo autorizado o por el mecanismo pactado; sin ese aviso el aumento no se puede exigir.',
    visiblePara: ['ARRENDADOR', 'INQUILINO'],
    etiquetas: [
      'reajuste',
      'incremento',
      'ipc',
      'aumento',
      'canon',
      'subir',
      'alza',
    ],
    fuenteUrl:
      'https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=8738',
    fechaVerificacion: '2026-11-22',
    estado: 'VERIFICADA',
  },
  {
    id: 'ley820-art22-num7-terminacion-prorroga',
    norma: 'Ley 820 de 2003',
    articulo: '22 num. 7',
    titulo: 'Terminación por el arrendador durante las prórrogas',
    resumen:
      'Durante las prórrogas, el arrendador puede terminar el contrato por su decisión con aviso escrito por correo autorizado con al menos 3 meses de antelación y pagando una indemnización equivalente a 3 meses de arriendo.',
    visiblePara: ['ARRENDADOR', 'INQUILINO'],
    etiquetas: [
      'terminacion',
      'preaviso',
      'indemnizacion',
      'prorroga',
      'arrendador',
      'sacar',
      'desalojar',
      'echar',
    ],
    fuenteUrl:
      'https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=8738',
    fechaVerificacion: '2026-11-22',
    estado: 'VERIFICADA',
  },
  {
    id: 'ley820-art22-num8-terminacion-vencimiento',
    norma: 'Ley 820 de 2003',
    articulo: '22 num. 8',
    titulo: 'Terminación por el arrendador al vencer el plazo',
    resumen:
      'Al vencer el plazo inicial o una prórroga, el arrendador puede terminar el contrato con aviso escrito de al menos 3 meses, solo por causales especiales: necesitar el inmueble para ocuparlo por al menos un año, demolerlo o desocuparlo para obras, cumplir un contrato de compraventa, o simple voluntad si el contrato lleva al menos 4 años, con indemnización de 1,5 meses de arriendo. En las tres primeras causales debe acompañar una caución de 6 meses de arriendo.',
    visiblePara: ['ARRENDADOR', 'INQUILINO'],
    etiquetas: [
      'terminacion',
      'preaviso',
      'vencimiento',
      'causales',
      'arrendador',
      'indemnizacion',
      'sacar',
      'desalojar',
      'echar',
    ],
    fuenteUrl:
      'https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=8738',
    fechaVerificacion: '2026-11-22',
    estado: 'VERIFICADA',
  },
  {
    id: 'ley820-art23-requisitos-preaviso-arrendador',
    norma: 'Ley 820 de 2003',
    articulo: '23',
    titulo: 'Requisitos de la terminación por el arrendador con indemnización',
    resumen:
      'Para que valga la terminación con indemnización, el arrendador debe comunicar por correo autorizado la fecha de terminación y que pagará la indemnización, y consignarla a favor del arrendatario dentro de los 3 meses anteriores a esa fecha, calculada con el canon vigente al momento del aviso. Si el arrendatario no entrega el inmueble, el arrendador puede recuperar la suma consignada, sin perjuicio del proceso de restitución.',
    visiblePara: ['ARRENDADOR', 'INQUILINO'],
    etiquetas: [
      'terminacion',
      'preaviso',
      'indemnizacion',
      'consignacion',
      'arrendador',
    ],
    fuenteUrl:
      'https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=8738',
    fechaVerificacion: '2026-11-22',
    estado: 'VERIFICADA',
  },
  {
    id: 'ley820-art24-num4-terminacion-anticipada-inquilino',
    norma: 'Ley 820 de 2003',
    articulo: '24 num. 4',
    titulo: 'Terminación anticipada por el arrendatario',
    resumen:
      'El arrendatario puede terminar el contrato durante el plazo inicial o sus prórrogas con aviso escrito por correo autorizado con al menos 3 meses de antelación y pagando una indemnización de 3 meses de arriendo. Si el arrendador no recibe el inmueble, puede entregarlo provisionalmente con intervención de la autoridad.',
    visiblePara: ['ARRENDADOR', 'INQUILINO'],
    etiquetas: [
      'terminacion',
      'preaviso',
      'indemnizacion',
      'anticipada',
      'inquilino',
      'arrendatario',
      'irme',
      'irse',
      'salir',
      'mudarme',
      'desocupar',
      'entregar',
    ],
    fuenteUrl:
      'https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=8738',
    fechaVerificacion: '2026-11-22',
    estado: 'VERIFICADA',
  },
  {
    id: 'ley820-art24-num5-terminacion-vencimiento-inquilino',
    norma: 'Ley 820 de 2003',
    articulo: '24 num. 5',
    titulo: 'Terminación por el arrendatario al vencer el plazo',
    resumen:
      'Al vencer el plazo inicial o una prórroga, el arrendatario puede terminar el contrato con aviso escrito de al menos 3 meses, sin invocar causal distinta de su plena voluntad y sin pagar indemnización. Sin constancia escrita del aviso, el contrato se renueva por un término igual al inicial.',
    visiblePara: ['ARRENDADOR', 'INQUILINO'],
    etiquetas: [
      'terminacion',
      'preaviso',
      'vencimiento',
      'inquilino',
      'arrendatario',
      'irme',
      'irse',
      'salir',
      'mudarme',
      'desocupar',
      'entregar',
    ],
    fuenteUrl:
      'https://www.funcionpublica.gov.co/eva/gestornormativo/norma.php?i=8738',
    fechaVerificacion: '2026-11-22',
    estado: 'VERIFICADA',
  },
];
