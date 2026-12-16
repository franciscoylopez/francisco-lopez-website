// La forma del formulario de contacto y su validación, COMPARTIDAS por el
// cliente y el servidor (P67). Módulo puro: sin React, sin `nodemailer`, sin
// nada que no pueda cruzar la frontera.
//
// POR QUÉ DEVUELVE CÓDIGOS Y NO MENSAJES. El sitio no tiene un solo string
// hardcodeado (`CLAUDE.md`), y un mensaje de error no es una excepción por
// ocurrir en el servidor: se traduce igual que el resto. Así que la validación
// dice QUÉ falla (`required`, `email`, `short`…) y el diccionario de la página
// pone las palabras, en ES y en EN. Es lo que evita que la mitad del formulario
// hable español cuando el visitante está en `/en/contact`.
//
// POR QUÉ LA MISMA FUNCIÓN EN LOS DOS LADOS. La del cliente existe para no
// mandar un viaje al servidor por un campo vacío; la del servidor existe porque
// la del cliente NO EXISTE para quien postea a mano. Son la misma regla aplicada
// con dos propósitos distintos, así que se escribe una vez: si divergieran, la
// que decide es siempre la del servidor y el visitante vería un error que su
// navegador no había anticipado.

/** Los tres campos que se envían. Sin apellidos, sin asunto, sin empresa (P65). */
export const FIELD_NAMES = ["nombre", "email", "mensaje"] as const;

export type FieldName = (typeof FIELD_NAMES)[number];

export type ContactValues = Record<FieldName, string>;

/**
 * El campo trampa. No lo rellena una persona —va oculto y con `tabIndex={-1}`—,
 * así que si llega con contenido, quien envió no era una persona. Se llama
 * `empresa` a propósito: un bot rellena lo que reconoce, y «empresa» es un campo
 * plausible en un formulario de contacto. Un `name="honeypot"` no engaña a nadie.
 */
export const HONEYPOT_FIELD = "empresa";

/**
 * Cuánto tiempo pasó entre montar el formulario y enviarlo, en milisegundos,
 * para el filtro de velocidad. Lo mide el NAVEGADOR de principio a fin
 * (P74.593).
 *
 * POR QUÉ UNA DURACIÓN Y NO UNA HORA. Hasta P74.593 aquí viajaba la hora de
 * montaje, y la acción la restaba de SU reloj: dos relojes distintos. Un
 * dispositivo adelantado le parecía al servidor más rápido de lo que era, y con
 * minutos de desfase TODOS sus envíos se callaban (con la pantalla de éxito
 * delante). Se vio en la preview: una máquina 16 s por delante perdió dos envíos
 * sin enterarse. Con una duración los dos extremos salen del mismo reloj, y el
 * desfase se cancela. Un bot puede falsearla, pero también podía falsear la
 * hora: no se pierde defensa.
 */
export const ELAPSED_FIELD = "transcurrido";

/**
 * Cuánto tarda una persona, como mínimo, en leer tres campos y escribir un
 * mensaje. Por debajo de esto no hubo lectura: hubo un POST automático.
 */
export const MIN_FILL_MS = 3_000;

/**
 * Si el envío fue más rápido de lo que tarda una persona. Recibe el campo tal
 * como llega, porque lo que NO llega importa: sin JavaScript no hay duración, y
 * entonces no se juzga (`Number("")` es 0, y sin esta guarda un envío sin JS
 * caería como instantáneo). Una duración negativa o que no es un número no la
 * produce ningún navegador honesto, y tampoco se juzga: el filtro solo juzga por
 * abajo (P68.48).
 */
export function demasiadoRapido(transcurrido: string): boolean {
  if (transcurrido.trim() === "") return false;
  const ms = Number(transcurrido);
  return Number.isFinite(ms) && ms >= 0 && ms < MIN_FILL_MS;
}

export const NAME_MAX = 80;
export const EMAIL_MAX = 254; // El límite real de una dirección (RFC 5321).
export const MESSAGE_MIN = 10;
export const MESSAGE_MAX = 4_000;

/**
 * Qué puede fallar en un campo. `long` no es defensa contra nadie: es lo que
 * impide que un mensaje de 2 MB llegue al buzón.
 */
export type ErrorCode = "required" | "email" | "short" | "long";

export type FieldErrors = Partial<Record<FieldName, ErrorCode>>;

/**
 * Deliberadamente permisiva: hay una arroba, hay algo a cada lado y el dominio
 * tiene punto. Validar direcciones con precisión es imposible con una expresión
 * regular, y el precio de intentarlo es rechazar correos válidos. La prueba real
 * de que la dirección existe es que la respuesta llegue.
 */
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateContact(values: ContactValues): FieldErrors {
  const errors: FieldErrors = {};

  const nombre = values.nombre.trim();
  if (!nombre) errors.nombre = "required";
  else if (nombre.length > NAME_MAX) errors.nombre = "long";

  const email = values.email.trim();
  if (!email) errors.email = "required";
  else if (email.length > EMAIL_MAX) errors.email = "long";
  else if (!EMAIL_SHAPE.test(email)) errors.email = "email";

  const mensaje = values.mensaje.trim();
  if (!mensaje) errors.mensaje = "required";
  else if (mensaje.length < MESSAGE_MIN) errors.mensaje = "short";
  else if (mensaje.length > MESSAGE_MAX) errors.mensaje = "long";

  return errors;
}

/**
 * Lo que el formulario sabe de sí mismo entre un envío y el siguiente. Vive
 * aquí y no junto a la Server Action porque un módulo `"use server"` solo puede
 * exportar funciones asíncronas: la constante inicial no cabe ahí.
 */
export type ContactState =
  | { status: "idle" }
  | { status: "invalid"; errors: FieldErrors }
  | { status: "sent"; contabiliza?: false }
  | { status: "failed"; reason: "rate" | "server" };

export const INITIAL_STATE: ContactState = { status: "idle" };

/**
 * Si este envío cuenta para la métrica primaria del PRD §7. NO es lo mismo que
 * `status === "sent"`, y creer que lo era es lo que la dejaba inflada: el
 * «enviado» tiene TRES causas —el envío real y los dos filtros que callan, la
 * trampa y el suelo de 3 s— y solo una manda correo.
 *
 * El silencio hacia el bot es correcto y no se toca: lo que estaba mal era
 * propagarlo a la analítica. Con la primaria en `n=1` (GA4, 1-28 ago 2026), un
 * solo falso positivo la deja en cero, y el camino de los 3 s lo recorre una
 * persona que pega los tres campos y pulsa.
 *
 * ES UNA FUNCIÓN Y NO UNA COMPARACIÓN EN EL COMPONENTE a propósito: aquí la
 * decisión tiene tests y un caso malo en `check:guardianes`, y dentro de un
 * `useEffect` no tendría ninguno de los dos. La UI pinta lo mismo en los tres
 * casos, así que un bot no aprende nada: lo único que cambia es el `dataLayer`.
 */
export function cuentaComoEnvio(state: ContactState): boolean {
  return state.status === "sent" && state.contabiliza !== false;
}

export function hasErrors(errors: FieldErrors): boolean {
  return FIELD_NAMES.some((name) => errors[name]);
}

/** Los campos, ya recortados. Lo que se valida y lo que se envía es lo mismo. */
export function trimValues(values: ContactValues): ContactValues {
  return {
    nombre: values.nombre.trim(),
    email: values.email.trim(),
    mensaje: values.mensaje.trim(),
  };
}
