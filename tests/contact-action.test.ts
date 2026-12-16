import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  HONEYPOT_FIELD,
  INITIAL_STATE,
  MIN_FILL_MS,
  ELAPSED_FIELD,
  cuentaComoEnvio,
} from "@/lib/contact-form";
import type { SendResult } from "@/lib/mailer";

// Las decisiones de la Server Action: a quién se le contesta «enviado» sin
// enviar nada, cuándo se juzga el sello, y qué ve una persona cuando el correo
// no sale. El envío en sí es de `lib/mailer.ts` y tiene sus propios tests: aquí
// se sustituye para poder afirmar CUÁNDO se llama y cuándo no.

const entorno = vi.hoisted(() => ({
  ip: "203.0.113.1",
  enviar: vi.fn<() => Promise<SendResult>>(),
  botid: vi.fn<() => Promise<{ isBot: boolean }>>(),
}));

vi.mock("botid/server", () => ({
  checkBotId: entorno.botid,
}));

vi.mock("next/headers", () => ({
  headers: async () => new Headers({ "x-forwarded-for": entorno.ip }),
}));

vi.mock("@/lib/mailer", () => ({
  sendContactMessage: entorno.enviar,
}));

const { submitContact } = await import("@/app/[lang]/contacto/actions");

/**
 * Un envío como el que manda el navegador: la duración que pida cada caso;
 * `null` es «sin duración», que es lo que llega sin JavaScript.
 */
function envio(
  parche: Partial<Record<string, string>> = {},
  opciones: { transcurridoMs?: number | null } = {},
): FormData {
  const data = new FormData();
  data.set("nombre", "Marta Ruiz");
  data.set("email", "marta@example.com");
  data.set("mensaje", "Os escribo por la oferta de Product Manager.");
  data.set("lang", "es");

  const { transcurridoMs = MIN_FILL_MS + 1_000 } = opciones;
  if (transcurridoMs !== null) {
    data.set(ELAPSED_FIELD, String(transcurridoMs));
  }

  for (const [campo, valor] of Object.entries(parche)) {
    if (valor === undefined) data.delete(campo);
    else data.set(campo, valor);
  }
  return data;
}

const enviar = (data: FormData) => submitContact(INITIAL_STATE, data);

/** Cada caso estrena IP: el límite de frecuencia es estado vivo del módulo. */
let sufijo = 0;
beforeEach(() => {
  entorno.enviar.mockClear();
  entorno.enviar.mockResolvedValue({ ok: true });
  entorno.botid.mockReset();
  entorno.botid.mockResolvedValue({ isBot: false });
  entorno.ip = `198.51.100.${(sufijo += 1)}`;
});

describe("submitContact", () => {
  it("envía un formulario correcto y lo confirma", async () => {
    await expect(enviar(envio())).resolves.toEqual({ status: "sent" });
    expect(entorno.enviar).toHaveBeenCalledTimes(1);
    expect(entorno.enviar).toHaveBeenCalledWith(
      {
        nombre: "Marta Ruiz",
        email: "marta@example.com",
        mensaje: "Os escribo por la oferta de Product Manager.",
      },
      { locale: "es", sospechas: [] },
    );
  });

  it("recorta los campos antes de mandarlos: lo validado y lo enviado son lo mismo", async () => {
    await enviar(
      envio({ nombre: "  Marta Ruiz  ", email: " marta@example.com " }),
    );

    expect(entorno.enviar).toHaveBeenCalledWith(
      expect.objectContaining({
        nombre: "Marta Ruiz",
        email: "marta@example.com",
      }),
      expect.anything(),
    );
  });

  describe("los dos filtros que callan", () => {
    // A un bot no se le dice que lo has cazado: aprendería a evitarlo.
    it("con la trampa rellena contesta «enviado» y no envía nada", async () => {
      await expect(
        enviar(envio({ [HONEYPOT_FIELD]: "Acme S.L." })),
      ).resolves.toEqual({ status: "sent", contabiliza: false });
      expect(entorno.enviar).not.toHaveBeenCalled();
    });

    it("la trampa con solo espacios no cuenta como rellena", async () => {
      await expect(enviar(envio({ [HONEYPOT_FIELD]: "   " }))).resolves.toEqual(
        {
          status: "sent",
        },
      );
      expect(entorno.enviar).toHaveBeenCalledTimes(1);
    });

    it("un envío más rápido de lo que se tarda en leer se calla igual", async () => {
      await expect(
        enviar(envio({}, { transcurridoMs: MIN_FILL_MS - 500 })),
      ).resolves.toEqual({ status: "sent", contabiliza: false });
      expect(entorno.enviar).not.toHaveBeenCalled();
    });

    // La regresión de P68.48: aquí hubo también un tope por arriba, y con él
    // quien dejaba la pestaña abierta y enviaba al día siguiente veía la
    // pantalla de éxito sin que se enviara nada. El que caza bots es el suelo.
    it("una pestaña abierta desde ayer SÍ envía: el filtro solo juzga por abajo", async () => {
      await expect(
        enviar(envio({}, { transcurridoMs: 24 * 60 * 60 * 1_000 })),
      ).resolves.toEqual({ status: "sent" });
      expect(entorno.enviar).toHaveBeenCalledTimes(1);
    });

    // La regresión de P74.593: hasta aquí el cliente mandaba la HORA de montaje
    // y la acción la restaba de su propio reloj. Un dispositivo 16 s adelantado
    // perdió dos envíos en la preview, con la pantalla de éxito delante. Ahora
    // el reloj del servidor no interviene: se mueve una semana y da igual.
    it.each([
      ["una semana atrasado", -7 * 24 * 60 * 60 * 1_000],
      ["una semana adelantado", 7 * 24 * 60 * 60 * 1_000],
    ])(
      "el reloj del servidor no decide: con él %s, una persona envía",
      async (_caso, desfase) => {
        const ahora = Date.now();
        const reloj = vi.spyOn(Date, "now").mockReturnValue(ahora + desfase);

        await expect(
          enviar(envio({}, { transcurridoMs: MIN_FILL_MS + 1_000 })),
        ).resolves.toEqual({ status: "sent" });
        expect(entorno.enviar).toHaveBeenCalledTimes(1);
        reloj.mockRestore();
      },
    );

    it("una duración de cero es instantánea, y se calla", async () => {
      await expect(enviar(envio({}, { transcurridoMs: 0 }))).resolves.toEqual({
        status: "sent",
        contabiliza: false,
      });
      expect(entorno.enviar).not.toHaveBeenCalled();
    });

    it.each([
      ["sin duración, que es lo que llega sin JavaScript", null],
      ["con una duración vacía", ""],
      ["con una duración que no es un número", "mañana"],
      ["con una duración negativa", "-500"],
    ])("no juzga %s", async (_caso, duracion) => {
      const data = envio({}, { transcurridoMs: null });
      if (typeof duracion === "string") data.set(ELAPSED_FIELD, duracion);

      await expect(enviar(data)).resolves.toEqual({ status: "sent" });
      expect(entorno.enviar).toHaveBeenCalledTimes(1);
    });
  });

  // La métrica primaria del PRD §7 se define como «envíos», y hasta P52.5 sumaba
  // los tres «enviado»: el real y los dos que callan. Con la primaria en n=1, un
  // falso positivo la deja en cero. Se afirma sobre lo que la acción DEVUELVE y
  // sobre la función que decide, no sobre el efecto del componente, que no tiene
  // quien lo mire.
  describe("qué cuenta como envío para la analítica", () => {
    it("los dos filtros que callan devuelven contabiliza: false", async () => {
      const trampa = await enviar(envio({ [HONEYPOT_FIELD]: "Acme S.L." }));
      const rapido = await enviar(
        envio({}, { transcurridoMs: MIN_FILL_MS - 500 }),
      );

      expect(cuentaComoEnvio(trampa)).toBe(false);
      expect(cuentaComoEnvio(rapido)).toBe(false);
      expect(entorno.enviar).not.toHaveBeenCalled();
    });

    it("el envío real no lleva la marca, así que sí cuenta", async () => {
      const real = await enviar(envio());

      expect(real).toEqual({ status: "sent" });
      expect(cuentaComoEnvio(real)).toBe(true);
      expect(entorno.enviar).toHaveBeenCalledTimes(1);
    });

    it.each([
      [{ status: "idle" } as const],
      [{ status: "invalid", errors: { email: "email" } } as const],
      [{ status: "failed", reason: "server" } as const],
    ])("no cuenta lo que no es un envío: %o", (state) => {
      expect(cuentaComoEnvio(state)).toBe(false);
    });
  });

  describe("la validación del servidor, que es la que decide", () => {
    it("devuelve los códigos de error y no llega al correo", async () => {
      await expect(
        enviar(
          envio({ nombre: "", email: "no-es-un-correo", mensaje: "Hola" }),
        ),
      ).resolves.toEqual({
        status: "invalid",
        errors: { nombre: "required", email: "email", mensaje: "short" },
      });
      expect(entorno.enviar).not.toHaveBeenCalled();
    });

    // Quien postea a mano no ha ejecutado la validación de cliente, así que
    // puede no mandar ni los campos.
    it("un POST sin los campos se valida igual", async () => {
      const data = new FormData();
      await expect(enviar(data)).resolves.toEqual({
        status: "invalid",
        errors: { nombre: "required", email: "required", mensaje: "required" },
      });
      expect(entorno.enviar).not.toHaveBeenCalled();
    });

    it("un campo que llega como archivo se trata como vacío, no revienta", async () => {
      const data = envio();
      data.set("nombre", new File(["x"], "cv.pdf"));

      await expect(enviar(data)).resolves.toEqual({
        status: "invalid",
        errors: { nombre: "required" },
      });
    });
  });

  // P74.591: el spam que pasa las dos capas que callan. Se marca y no cuenta,
  // pero LLEGA: un falso positivo aquí es un contacto de verdad.
  describe("las señales de spam", () => {
    it("un envío con señales llega marcado y no cuenta en la métrica", async () => {
      const estado = await enviar(
        envio({
          email: "hello@ultraleadgeneration.com",
          mensaje:
            "Hey team, I wrote this using the contact form on your website. Opt out here: https://ultraleadgeneration.com/unsubscribe.aspx?d=franciscolopez.es",
        }),
      );

      expect(estado).toEqual({ status: "sent", contabiliza: false });
      expect(cuentaComoEnvio(estado)).toBe(false);
      expect(entorno.enviar).toHaveBeenCalledTimes(1);
      expect(entorno.enviar).toHaveBeenCalledWith(expect.anything(), {
        locale: "es",
        sospechas: ["baja", "dominio-rastreado", "remitente-leadgen"],
      });
    });

    // P74.592. Sin JavaScript no hay cabecera de BotID y el veredicto sale
    // «bot» siendo una persona: por eso marca y no descarta.
    it("un veredicto de bot de BotID marca, no descarta", async () => {
      entorno.botid.mockResolvedValue({ isBot: true });
      const estado = await enviar(envio());

      expect(estado).toEqual({ status: "sent", contabiliza: false });
      expect(entorno.enviar).toHaveBeenCalledWith(expect.anything(), {
        locale: "es",
        sospechas: ["botid"],
      });
    });

    it("si BotID no puede juzgar (fuera de Vercel), el envío sigue y cuenta", async () => {
      entorno.botid.mockRejectedValue(
        new Error("VERCEL_OIDC_TOKEN is not set"),
      );
      const error = vi.spyOn(console, "error").mockImplementation(() => {});

      await expect(enviar(envio())).resolves.toEqual({ status: "sent" });
      expect(entorno.enviar).toHaveBeenCalledTimes(1);
      expect(error).toHaveBeenCalledWith(
        "[contacto] BotID no ha juzgado este envío:",
        expect.any(Error),
      );
      error.mockRestore();
    });

    it("si el correo marcado no sale, la persona lo sabe igual", async () => {
      entorno.enviar.mockResolvedValue({ ok: false, reason: "smtp" });
      await expect(
        enviar(envio({ mensaje: "Hello, unsubscribe below please." })),
      ).resolves.toEqual({ status: "failed", reason: "server" });
    });
  });

  describe("el idioma del correo", () => {
    it("viaja el del formulario", async () => {
      await enviar(envio({ lang: "en" }));
      expect(entorno.enviar).toHaveBeenCalledWith(expect.anything(), {
        locale: "en",
        sospechas: [],
      });
    });

    it.each([["pt"], [""]])(
      "un idioma que no existe (%s) cae al de por defecto",
      async (lang) => {
        await enviar(envio({ lang }));
        expect(entorno.enviar).toHaveBeenCalledWith(expect.anything(), {
          locale: "es",
          sospechas: [],
        });
      },
    );
  });

  describe("límite de frecuencia", () => {
    it("deja pasar cinco desde la misma IP y para el sexto", async () => {
      for (let i = 0; i < 5; i += 1) {
        await expect(enviar(envio())).resolves.toEqual({ status: "sent" });
      }

      await expect(enviar(envio())).resolves.toEqual({
        status: "failed",
        reason: "rate",
      });
      expect(entorno.enviar).toHaveBeenCalledTimes(5);
    });

    it("el tope es por IP: otro visitante no paga lo del anterior", async () => {
      for (let i = 0; i < 6; i += 1) await enviar(envio());

      entorno.ip = "198.51.100.250";
      await expect(enviar(envio())).resolves.toEqual({ status: "sent" });
    });

    it("se queda con la primera IP de `x-forwarded-for`, no con la cadena entera", async () => {
      const cliente = "198.51.100.240";
      entorno.ip = `${cliente}, 10.0.0.1, 10.0.0.2`;
      for (let i = 0; i < 5; i += 1) await enviar(envio());

      // Misma IP de cliente, otra cadena de proxies: tiene que contar igual.
      entorno.ip = `${cliente}, 172.16.0.9`;
      await expect(enviar(envio())).resolves.toEqual({
        status: "failed",
        reason: "rate",
      });
    });

    // Un envío inválido no gasta cupo: se rechaza antes de contarlo.
    it("los envíos inválidos no consumen el cupo", async () => {
      for (let i = 0; i < 10; i += 1) await enviar(envio({ email: "roto" }));

      await expect(enviar(envio())).resolves.toEqual({ status: "sent" });
    });
  });

  describe("cuando el correo no sale", () => {
    it("se le dice a la persona, no se le contesta «enviado»", async () => {
      entorno.enviar.mockResolvedValue({ ok: false, reason: "smtp" });

      await expect(enviar(envio())).resolves.toEqual({
        status: "failed",
        reason: "server",
      });
    });

    it("el motivo técnico no viaja al cliente", async () => {
      entorno.enviar.mockResolvedValue({
        ok: false,
        reason: "535 Username and Password not accepted",
      });

      const estado = await enviar(envio());
      expect(JSON.stringify(estado)).not.toContain("535");
    });
  });
});
