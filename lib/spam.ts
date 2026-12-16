// Las señales de spam del formulario de contacto — las REGLAS, sin E/S.
//
// POR QUÉ HACE FALTA, si D95 ya puso tres capas. Entre septiembre y diciembre de
// 2026 llegaron 29 envíos y ninguno era un contacto: venta en frío que pasa el
// campo trampa y el suelo de 3 s porque la rellena un navegador real, al ritmo de
// una persona. Esas dos capas paran al bot que postea; esto no es un bot que
// postea, es un servicio que rellena formularios en masa.
//
// POR QUÉ MARCA Y NO DESCARTA. Un falso positivo aquí es un reclutador que no
// llega, y eso es exactamente lo que el sitio existe para conseguir (PRD §1). Así
// que una señal hace dos cosas y ninguna más: el correo llega con `[spam?]` en el
// asunto y el envío no cuenta en la métrica primaria (PRD §7), que estos 29 tenían
// inflada. Pasar a descartar se decide con datos, no ahora.
//
// POR QUÉ SOLO SEÑALES FUERTES. Cada una sale de los textos reales de la bandeja,
// y ninguna la escribe una persona que de verdad quiere contactar: nadie pone un
// enlace de baja en un primer mensaje, ni nuestro dominio como parámetro de su
// URL. Lo que suena a spam pero también podría escribirlo un reclutador («I found
// your contact form») se queda fuera a propósito.
//
// LO QUE NO CAZA: el mensaje personalizado con IA, que cita el titular del sitio y
// no repite ninguna frase. Ese lo juzga BotID por cómo se envió, no por qué dice.

import type { ContactValues } from "./contact-form";

export type Senal =
  /** Un enlace o una frase de baja: lo lleva el envío masivo, no un primer contacto. */
  | "baja"
  /** Nuestro dominio dentro de SU URL (`?d=franciscolopez.es`): así llevan la cuenta por sitio. */
  | "dominio-rastreado"
  /** Las agencias de captación rotan dominios, pero todos se llaman igual. */
  | "remitente-leadgen"
  /** Venta de enlaces o de posicionamiento. */
  | "seo"
  /** Una URL en el nombre: ninguna persona se llama así. */
  | "url-en-nombre";

const REGLAS: ReadonlyArray<{
  senal: Senal;
  campo: keyof ContactValues;
  patron: RegExp;
}> = [
  {
    senal: "baja",
    campo: "mensaje",
    patron: /\bunsubscribe\b|\bopt[\s-]?out\b|darte de baja|darse de baja/i,
  },
  {
    senal: "dominio-rastreado",
    campo: "mensaje",
    patron:
      /[?&][\w-]+=(?:https?(?::|%3A)(?:\/\/|%2F%2F))?(?:www\.)?franciscolopez\.es\b/i,
  },
  {
    senal: "remitente-leadgen",
    campo: "email",
    patron: /@[^@]*lead-?gen/i,
  },
  {
    senal: "seo",
    campo: "mensaje",
    patron:
      /\bbacklinks?\b|\bguest posts?\b|\blink[\s-]?building\b|\bseo rank/i,
  },
  {
    senal: "url-en-nombre",
    campo: "nombre",
    patron: /https?:|www\./i,
  },
];

/** Qué señales lleva un envío. Vacío = ninguna; el orden es el de `REGLAS`. */
export function senalesDeSpam(values: ContactValues): Senal[] {
  return REGLAS.filter(({ campo, patron }) => patron.test(values[campo])).map(
    ({ senal }) => senal,
  );
}
