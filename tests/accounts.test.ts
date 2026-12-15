import { expect, it } from "vitest";
import { calculate } from "../src/calculate.ts";
import { example } from "../src/examples.ts";
import { cents, decimal, fmt, orgValid, row, type Book } from "../src/model.ts";

it("keeps exact minor units above the safe integer limit", () => {
  expect(decimal(cents("999 999 999 999 999,99") + 1n)).toBe(
    "1000000000000000.00",
  );
  expect(fmt(-123456789n)).toBe("-1 234 567,89");
  expect(cents("-0,01")).toBe(-1n);
});
it.each(["", "NaN", "2e3", "1.005", "1,2,3", "Infinity"])("rejects %s", (v) =>
  expect(() => cents(v)).toThrow(),
);
it("validates the modulus 11 checksum", () => {
  expect(orgValid("974760673")).toBe(true);
  expect(orgValid("974760674")).toBe(false);
});
it.each([
  [0, 0, 0, 0, 0],
  [1, 100000, 22000, 78000, 0],
  [2, -10000, 0, -10000, 10000],
  [3, 36000, 7700, 28080, 0],
])("reconciles example %i", (i, before, payable, net, loss) => {
  const r = calculate(example(i));
  expect(r.blocked).toBe(false);
  expect([r.before, r.payable, r.net, r.lossEnd]).toEqual(
    [before, payable, net, loss].map((v) => BigInt(v) * 100n),
  );
  expect([...r.closing.values()].reduce((a, b) => a + b)).toBe(0n);
});
it("reconciles taxable differences, dividend and loss deduction", () => {
  const b = {
    ...example(1),
    year: 2026,
    permanent: "1000",
    tempEnd: "2000",
    loss: "8000",
    dividend: "10000",
    transfer: "69540",
    explanation: "Test",
  };
  const r = calculate(b);
  expect(r.taxable).toBe(9100000n);
  expect(r.payable).toBe(2002000n);
  expect(r.tax).toBe(2046000n);
  expect(r.effective).toBe("20,46 %");
  expect(r.closing.get("2800")).toBe(-1000000n);
  expect(r.blocked).toBe(false);
});
it("limits loss use to positive income", () => {
  const r = calculate({ ...example(1), loss: "150000" });
  expect(r.payable).toBe(0n);
  expect(r.lossEnd).toBe(5000000n);
});
it("recognizes a deferred asset only when selected", () => {
  const b = example(2);
  expect(calculate(b).closing.get("1070")).toBeUndefined();
  const r = calculate({
    ...b,
    recognize: true,
    explanation: "Test",
    transfer: "-7800",
  });
  expect(r.closing.get("1070")).toBe(220000n);
  expect(r.tax).toBe(-220000n);
  expect(r.blocked).toBe(false);
});
it("reverses opening deferred tax", () => {
  const b = example(0);
  b.accounts.push(
    row("2120", "Deferred", "-220"),
    row("1200", "Machine", "220"),
  );
  const r = calculate({ ...b, tempStart: "1000", explanation: "Test" });
  expect(r.payable).toBe(22000n);
  expect(r.tax).toBe(0n);
  expect(r.blocked).toBe(false);
});
it("checks every opening balance even for missing accounts", () => {
  const prior = example(1);
  const b = {
    ...prior,
    year: 2026,
    transfer: "0",
    accounts: [
      row("1920", "Bank", "130000"),
      row("2000", "Capital", "-30000"),
      row("2050", "Equity", "-78000"),
      row("2500", "Tax", "-22000"),
    ],
  };
  expect(calculate(b, prior).blocked).toBe(false);
  b.accounts.pop();
  expect(
    calculate(b, prior).checks.some(
      (c) => c.level === "Feil" && c.detail.includes("2500"),
    ),
  ).toBe(true);
});
const failures: [Partial<Book>, string][] = [
  [{ year: 2027 }, "Regelsett"],
  [{ scope: false }, "Avgrensning"],
  [{ org: "12" }, "Organisasjonsnummer"],
  [{ name: " " }, "Selskapsopplysninger"],
  [{ reviewed: false }, "Kontokobling"],
  [{ transfer: "1" }, "Resultatdisponering"],
  [{ transfer: "1" }, "Balanse"],
  [{ capitalChange: "1" }, "Egenkapital"],
  [{ capital: "1" }, "Aksjekapital"],
  [{ loss: "-1" }, "Skatteavstemming"],
  [{ notes: "" }, "Noter"],
  [
    { accounts: [row("1920", "Bank", "-1")] },
    "Debet og kredit ved årets start",
  ],
  [{ accounts: [row("1920", "Bank", "0", "1")] }, "Debet og kredit i perioden"],
  [{ accounts: [row("9999", "Other")] }, "Kontroll av konto"],
  [{ accounts: [row("8300", "Tax")] }, "Kontroll av konto"],
  [
    { accounts: [row("1920", "Bank"), row("1920", "Bank")] },
    "Kontroll av konto",
  ],
];
it.each(failures)("blocks invalid records (%j, %s)", (changes, name) => {
  const r = calculate({ ...example(1), ...changes });
  expect(r.blocked).toBe(true);
  expect(r.checks.some((c) => c.name === name && c.level === "Feil")).toBe(
    true,
  );
});

it("blocks inconsistent opening tax positions", () => {
  const result = calculate({
    ...example(0),
    tempStart: "1000",
    explanation: "Test",
  });
  expect(
    result.checks.some(
      (c) => c.level === "Feil" && c.name === "Utsatt skatt ved årets start",
    ),
  ).toBe(true);
});
