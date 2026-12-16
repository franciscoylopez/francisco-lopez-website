// BotID en el cliente (P74.592): le pone la cabecera de reto al POST del
// formulario de contacto para que `checkBotId()` lo juzgue en la Server Action.
//
// POR QUÉ AQUÍ Y NO EN `instrumentation-client.ts`, que es lo que propone la
// documentación. Ese archivo carga en las catorce páginas, y solo una tiene algo
// que proteger: el JS de cliente se minimiza (`CLAUDE.md`). Este módulo lo importa
// solo `contact-form.tsx`, así que viaja únicamente con `/contacto`.
//
// QUÉ CUESTA AL CARGAR: nada de red. `initBotId` parchea `fetch` y deja listo el
// reto, pero su script (`…/c.js`, del MISMO origen, por eso la CSP no cambia) se
// pide al enviar, no al abrir la página.
//
// La Server Action postea a la URL de la página, así que lo protegido son las
// dos rutas de la página. Sin JavaScript no hay parche ni cabecera, y el
// servidor lo ve como bot: por eso un veredicto de bot MARCA y nunca descarta.

import { initBotId } from "botid/client/core";

// Un módulo de cliente también se evalúa en el servidor al prerenderizar, y ahí
// no hay `window` que parchear.
if (typeof window !== "undefined") {
  initBotId({
    protect: [
      { path: "/contacto", method: "POST" },
      { path: "/en/contacto", method: "POST" },
    ],
  });
}
