import { it, expect, vi } from "vitest";
import { readAccounts } from "../server/import.ts";
import { workbook } from "../src/excel.ts";
import { row } from "../src/model.ts";
import {
  documentXml,
  lookup,
  testServices,
  valid,
} from "../server/services.ts";
import { example } from "../src/examples.ts";
import { calculate } from "../src/calculate.ts";
import { createApp } from "../server/app.ts";

const read = (text: string, format = "csv") =>
  readAccounts(Buffer.from(text), format, 2025, "000000027");
it("imports quoted UTF-8 and derives movement", () => {
  expect(read('Konto;Navn;IB;UB\n1920;"Æ; Ø";-1,35;0,11')[0].movement).toBe(
    "1.46",
  );
});
it.each([
  "Konto;Navn;IB;Bevegelse;UB\n1920;A;1;2;4",
  "Konto;Navn;IB;UB\n1920;A;0;1\n1920;B;0;2",
  "Konto;Navn;IB;UB\n1920;A;=1+1;1",
  "a;b;c",
])("rejects malformed tables %s", (text) => expect(() => read(text)).toThrow());
it("reads an exported Excel ledger", () => {
  const bytes = workbook([
    ["Konto", "Navn", "IB", "Bevegelse", "UB"],
    ["1920", "Bank", 100n, -13n, 87n],
  ]);
  expect(readAccounts(bytes, "xlsx", 2025, "")[0]).toEqual(
    row("1920", "Bank", "1.00", "-0.13"),
  );
});
const xml = `<AuditFile><Header><Company><RegistrationNumber>000000027</RegistrationNumber></Company><DefaultCurrencyCode>NOK</DefaultCurrencyCode><SelectionCriteria><SelectionStartDate>2025-01-01</SelectionStartDate><SelectionEndDate>2025-12-31</SelectionEndDate></SelectionCriteria></Header><MasterFiles><GeneralLedgerAccounts><Account><AccountID>2000</AccountID><AccountDescription>Capital</AccountDescription><OpeningCreditBalance>100</OpeningCreditBalance><ClosingCreditBalance>130</ClosingCreditBalance></Account></GeneralLedgerAccounts></MasterFiles></AuditFile>`;
it("imports SAF-T credit balances with negative signs", () => {
  expect(read(xml, "xml")[0]).toEqual(
    row("2000", "Capital", "-100.00", "-30.00"),
  );
});
it.each([
  `<!DOCTYPE AuditFile>${xml}`,
  xml.replace("2025", "2026"),
  xml.replace("NOK", "EUR"),
  xml.replace("027", "028"),
])("rejects unsafe or mismatched XML", (source) =>
  expect(() => read(source, "xml")).toThrow(),
);
it("maps a public AS lookup without sending local accounts", async () => {
  const stub = vi
    .fn()
    .mockResolvedValue(
      Response.json({
        navn: "Test AS",
        organisasjonsform: { kode: "AS" },
        forretningsadresse: { adresse: ["Gate 1"] },
      }),
    );
  vi.stubGlobal("fetch", stub);
  try {
    expect(await lookup("974760673")).toMatchObject({
      name: "Test AS",
      address: "Gate 1",
    });
    expect(stub.mock.calls[0][0]).toBe(
      "https://data.brreg.no/enhetsregisteret/api/enheter/974760673",
    );
  } finally {
    vi.unstubAllGlobals();
  }
});
it.each(["tax", "shares", "accounts"])(
  "validates local %s XML and requires confirmation",
  async (service) => {
    const b = example(1);
    const draft = await testServices.validate(b, undefined, service, false);
    expect(draft.receipt).toBeUndefined();
    expect(
      (await testServices.validate(b, undefined, service, true)).receipt?.id,
    ).toMatch(/^TEST-/);
  },
);
it("rejects unknown XML fields and blocks invalid or non-test data", async () => {
  const b = example(1);
  expect(
    await valid(
      documentXml(b, calculate(b), "tax").replaceAll("TaxBase", "Wrong"),
    ),
  ).toBe(false);
  await expect(
    testServices.validate({ ...b, synthetic: false }, undefined, "tax", true),
  ).rejects.toThrow();
  await expect(
    testServices.validate({ ...b, transfer: "0" }, undefined, "tax", true),
  ).rejects.toThrow();
});
it("persists, restores, records revisions and rejects stale or foreign writes", async () => {
  const app = createApp(":memory:");
  const book = example(1);
  const save = (revision: number) =>
    app.inject({
      method: "POST",
      url: "/api/save",
      headers: { "x-local": "1" },
      payload: { book, revision },
    });
  try {
    expect((await save(0)).statusCode).toBe(200);
    expect((await save(0)).statusCode).toBe(409);
    expect(
      (
        await app.inject({
          url: "/api/state",
          headers: { host: "other.example" },
        })
      ).statusCode,
    ).toBe(403);
    expect(
      (
        await app.inject({
          url: "/api/save",
          method: "POST",
          payload: { book, revision: 1 },
        })
      ).statusCode,
    ).toBe(403);
    const restore = await app.inject({
      method: "POST",
      url: "/api/restore",
      headers: { "x-local": "1" },
      payload: {
        revision: 1,
        backup: { format: 1, book: { ...book, name: "Restored AS" } },
      },
    });
    expect(restore.json().books[0].name).toBe("Restored AS");
    const test = await app.inject({
      method: "POST",
      url: "/api/test",
      headers: { "x-local": "1" },
      payload: { id: book.id, revision: 2, service: "tax", confirmed: true },
    });
    expect(test.json().state.history).toHaveLength(3);
    expect(test.json().state.history[0].receipt).toContain("TEST-");
  } finally {
    await app.close();
  }
});

it("reopens the SQLite file after shutdown", async () => {
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const folder = mkdtempSync(join(tmpdir(), "books-"));
  const path = join(folder, "test.sqlite");
  try {
    const first = createApp(path);
    const book = example(2);
    const save = await first.inject({
      method: "POST",
      url: "/api/save",
      headers: { "x-local": "1" },
      payload: { book, revision: 0 },
    });
    await first.close();
    expect(save.statusCode).toBe(200);
    const second = createApp(path);
    const state = await second.inject({ url: "/api/state" });
    await second.close();
    expect(state.json().books).toEqual([book]);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
