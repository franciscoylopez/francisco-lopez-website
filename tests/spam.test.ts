import { describe, expect, it } from "vitest";

import type { ContactValues } from "@/lib/contact-form";
import { senalesDeSpam } from "@/lib/spam";

// Los casos de spam NO son inventados: son fragmentos de los envíos que llegaron
// entre septiembre y diciembre de 2026 (P74.591). Y los legítimos son lo que
// escribiría alguien que de verdad quiere contactar, que es lo que no se puede
// romper: un falso positivo es un reclutador que no llega.

const con = (parche: Partial<ContactValues>): ContactValues => ({
  nombre: "Marta Ruiz",
  email: "marta@example.com",
  mensaje: "Hola, os escribo por una vacante de Product Manager.",
  ...parche,
});

describe("senalesDeSpam", () => {
  describe("la bandeja real", () => {
    it.each<[string, Partial<ContactValues>, string[]]>([
      [
        "red de captación, con baja y nuestro dominio en la URL",
        {
          nombre: "Jodie Haenke",
          email: "hello@ultraleadgeneration.com",
          mensaje:
            "Hey team, I wrote this using the contact form on your website. Not a fit? Opt out here: https://ultraleadgeneration.com/unsubscribe.aspx?d=franciscolopez.es",
        },
        ["baja", "dominio-rastreado", "remitente-leadgen"],
      ],
      [
        "la misma red con otro dominio",
        {
          email: "hello@boostleadgen.com",
          mensaje:
            "Not interested? Unsubscribe here: https://firstleadgen.com/unsubscribe.aspx?d=franciscolopez.es",
        },
        ["baja", "dominio-rastreado", "remitente-leadgen"],
      ],
      [
        "remitente de Gmail, pero con la baja rastreada",
        {
          email: "gemmamarshall112@gmail.com",
          mensaje:
            "If you're not interested, unsubscribe here and we won't contact you again: https://instagrow.business/unsubscribe.php?d=franciscolopez.es",
        },
        ["baja", "dominio-rastreado"],
      ],
      [
        "venta de enlaces",
        {
          email: "pettis.leonardo@msn.com",
          mensaje:
            "Hello there from bonusbacklinks, Upgrade your seo rank with best seo backlinks!",
        },
        ["seo"],
      ],
      [
        "una URL en el nombre",
        {
          nombre: ":https://franciscolopez.es/contacto:",
          mensaje: "NEW MESSAGE: something something",
        },
        ["url-en-nombre"],
      ],
    ])("%s", (_caso, parche, esperado) => {
      expect(senalesDeSpam(con(parche))).toEqual(esperado);
    });
  });

  describe("lo que escribe quien de verdad contacta", () => {
    it.each<[string, Partial<ContactValues>]>([
      ["un mensaje normal", {}],
      [
        "un reclutador que menciona el formulario",
        {
          mensaje:
            "Hi Francisco, I found your contact form after reading your case studies. We are hiring a Senior PM.",
        },
      ],
      [
        "alguien que enlaza a nuestra propia web",
        {
          mensaje:
            "Me gustó mucho https://franciscolopez.es/trayectoria/thetool, ¿hablamos?",
        },
      ],
      [
        "un correo corporativo cualquiera",
        { email: "talent@leadership-partners.com" },
      ],
      [
        "un PM que habla de SEO como parte del trabajo",
        {
          mensaje:
            "Buscamos alguien con experiencia en SEO y growth para el producto.",
        },
      ],
    ])("%s no lleva señales", (_caso, parche) => {
      expect(senalesDeSpam(con(parche))).toEqual([]);
    });
  });
});
