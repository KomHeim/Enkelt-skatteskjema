import { validateXML } from "xmllint-wasm";
import { readFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { decimal, orgValid, type Book } from "../src/model.ts";
import { calculate, type Result } from "../src/calculate.ts";
import { example } from "../src/examples.ts";

export async function lookup(org: string) {
  if (!orgValid(org)) throw Error("Kontrollsiffer");
  const response = await fetch(
    `https://data.brreg.no/enhetsregisteret/api/enheter/${org}`,
    { signal: AbortSignal.timeout(7000), redirect: "error" },
  );
  if (!response.ok) throw Error("Oppslag");
  const data = z
    .object({
      navn: z.string(),
      organisasjonsform: z.object({ kode: z.literal("AS") }),
      stiftelsesdato: z.string().optional(),
      forretningsadresse: z
        .object({
          adresse: z.array(z.string()).optional(),
          postnummer: z.string().optional(),
          poststed: z.string().optional(),
        })
        .optional(),
    })
    .parse(await response.json());
  const a = data.forretningsadresse;
  return {
    name: data.navn,
    founded: data.stiftelsesdato,
    address: a
      ? [...(a.adresse ?? []), a.postnummer, a.poststed]
          .filter(Boolean)
          .join(", ")
      : undefined,
  };
}

const schema = readFileSync(new URL("./test.xsd", import.meta.url), "utf8");
export async function valid(xml: string) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) return false;
  return (await validateXML({ xml, schema })).valid;
}
const taxReturn = (r: Result) =>
  `<TaxReturn><Income>${decimal(r.taxable)}</Income><Tax>${decimal(r.payable)}</Tax><Loss>${decimal(r.lossEnd)}</Loss></TaxReturn>`;
const accounts = (r: Result) =>
  `<AnnualAccounts><Net>${decimal(r.net)}</Net><Assets>${decimal(r.totalAssets)}</Assets></AnnualAccounts>`;
const shareholders = (b: Book) =>
  `<Shareholders><Shares>${b.shares}</Shares></Shareholders>`;
export function documentXml(b: Book, r: Result, service: string) {
  if (!/^\d{9}$/.test(b.org) || !/^\d+$/.test(b.shares)) throw Error("Format");
  const payload =
    service === "tax"
      ? `<Business><BeforeTax>${decimal(r.before)}</BeforeTax><TaxBase>${decimal(r.base)}</TaxBase></Business>${taxReturn(r)}`
      : service === "accounts"
        ? accounts(r)
        : shareholders(b);
  return `<LocalTest xmlns="urn:aarsoppgjor:test:1"><Company>${b.org}</Company><Year>${b.year}</Year>${payload}</LocalTest>`;
}
// Test identities exist for one request only. They cannot be exchanged for access tokens.
const idPorten = {
  confirm: (confirmed: boolean) => (confirmed ? "test-person" : null),
};
const maskinporten = {
  authorize: (b: Book) => (b.synthetic ? "test-system" : null),
};
const altinn = {
  submit(xml: string, person: string | null, system: string | null) {
    if (!person || !system) throw Error("Bekreftelse mangler");
    return {
      test: true,
      id: `TEST-${randomUUID()}`,
      time: new Date().toISOString(),
      digest: createHash("sha256").update(xml).digest("hex"),
    };
  },
};
export const testServices = {
  prefill() {
    const b = example(1);
    return { test: true, org: b.org, year: b.year, loss: b.loss };
  },
  async validate(
    b: Book,
    previous: Book | undefined,
    service: string,
    confirmed: boolean,
  ) {
    const r = calculate(b, previous);
    if (!b.synthetic || r.blocked) throw Error("Sperret");
    const xml = documentXml(b, r, service);
    if (!(await valid(xml))) throw Error("XSD");
    return {
      test: true,
      xml,
      receipt: confirmed
        ? altinn.submit(
            xml,
            idPorten.confirm(confirmed),
            maskinporten.authorize(b),
          )
        : undefined,
    };
  },
};
