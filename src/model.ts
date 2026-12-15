import { z } from "zod";

z.config({ jitless: true });
export const lines = {
  unknown: "Velg kobling",
  fixed: "Maskiner og inventar",
  stock: "Varer",
  customers: "Kundefordringer",
  otherAssets: "Andre kortsiktige fordringer",
  cash: "Bank og kontanter",
  benefit: "Utsatt skattefordel",
  capital: "Aksjekapital",
  premium: "Overkurs",
  retained: "Annen egenkapital",
  deficit: "Udekket tap",
  deferred: "Utsatt skatt",
  loans: "Langsiktig gjeld",
  suppliers: "Leverandørgjeld",
  due: "Betalbar skatt",
  charges: "Skyldige offentlige avgifter",
  dividend: "Avsatt utbytte",
  debt: "Annen kortsiktig gjeld",
  sales: "Salgsinntekt",
  income: "Annen driftsinntekt",
  goods: "Varekostnad",
  salary: "Lønnskostnad",
  depreciation: "Avskrivninger",
  expenses: "Annen driftskostnad",
  interest: "Renteinntekt",
  cost: "Rentekostnad",
};
export type Line = keyof typeof lines;
export const keys = Object.keys(lines) as Line[];
export const assets = keys.slice(1, keys.indexOf("capital"));
export const equity = keys.slice(
  keys.indexOf("capital"),
  keys.indexOf("deferred"),
);
export const liabilities = keys.slice(
  keys.indexOf("deferred"),
  keys.indexOf("sales"),
);
export const operating = keys.slice(
  keys.indexOf("sales"),
  keys.indexOf("interest"),
);
export const profit = [...operating, "interest", "cost"] as Line[];
export const rules = {
  2025: { rate: 22n, reversal: 22n },
  2026: { rate: 22n, reversal: 22n },
};
export function suggest(code: string): Line {
  const exact: Record<string, Line> = {
    "1070": "benefit",
    "2000": "capital",
    "2020": "premium",
    "2050": "retained",
    "2080": "deficit",
    "2120": "deferred",
    "2500": "due",
    "2800": "dividend",
    "8050": "interest",
    "8150": "cost",
  };
  if (Object.hasOwn(exact, code)) return exact[code];
  for (const [prefix, line] of Object.entries({
    12: "fixed",
    14: "stock",
    15: "customers",
    19: "cash",
    22: "loans",
    24: "suppliers",
    26: "charges",
    27: "charges",
    29: "debt",
    60: "depreciation",
    3: "sales",
    4: "goods",
    5: "salary",
    6: "expenses",
    7: "expenses",
  }).sort(([a], [b]) => b.length - a.length)) {
    if (code.startsWith(prefix)) return line as Line;
  }
  return "unknown";
}
export function cents(value: string) {
  const clean = value
    .trim()
    .replace(/[ \u00a0\u202f]/g, "")
    .replace(",", ".");
  if (!/^-?\d{1,15}(\.\d{1,2})?$/.test(clean))
    throw Error("Ugyldig beløp. Bruk inntil to desimaler.");
  const [whole, fraction = ""] = clean.split(".");
  return BigInt(whole + fraction.padEnd(2, "0"));
}
export function decimal(n: bigint) {
  const v = n < 0n ? -n : n;
  return `${(n < 0n ? "-" : "") + String(v / 100n)}.${String(v % 100n).padStart(2, "0")}`;
}
export function fmt(n: bigint) {
  return decimal(n)
    .replace(".", ",")
    .replace(/\B(?=(\d{3})+,)/g, " ");
}
export function orgValid(id: string) {
  return (
    /^\d{9}$/.test(id) &&
    id !== "000000000" &&
    [3, 2, 7, 6, 5, 4, 3, 2, 1].reduce((v, w, i) => v + w * Number(id[i]), 0) %
      11 ===
      0
  );
}
const str = z
  .string()
  .max(300)
  .refine((s) => [...s].every((c) => c.charCodeAt(0) >= 32));
const amount = z
  .string()
  .max(28)
  .refine((v) => {
    try {
      cents(v);
      return true;
    } catch {
      return false;
    }
  });
export const account = z.strictObject({
  code: str.max(12),
  name: str,
  opening: amount,
  movement: amount,
  line: z.enum(keys),
});
export type Account = z.infer<typeof account>;
export const bookSchema = z.strictObject({
  id: z.uuid(),
  year: z.number().int().min(1900).max(2100),
  org: str,
  name: str,
  address: str,
  founded: str,
  capital: amount,
  shares: str,
  board: str,
  audit: z.enum(["", "Revisjon", "Fravalgt"]),
  accounts: z.array(account).max(3000),
  permanent: amount,
  tempStart: amount,
  tempEnd: amount,
  loss: amount,
  recognize: z.boolean(),
  dividend: amount,
  transfer: amount,
  capitalChange: amount,
  explanation: str.max(300),
  notes: z.string().max(30000),
  scope: z.boolean(),
  reviewed: z.boolean(),
  synthetic: z.boolean(),
});
export type Book = z.infer<typeof bookSchema>;
export function blank(year = 2025): Book {
  return {
    id: crypto.randomUUID(),
    year,
    org: "",
    name: "",
    address: "",
    founded: "",
    capital: "0",
    shares: "",
    board: "",
    audit: "",
    accounts: [],
    permanent: "0",
    tempStart: "0",
    tempEnd: "0",
    loss: "0",
    recognize: false,
    dividend: "0",
    transfer: "0",
    capitalChange: "0",
    notes: "",
    explanation: "",
    scope: false,
    reviewed: false,
    synthetic: false,
  };
}
export function row(
  code = "",
  name = "",
  opening = "0",
  movement = "0",
): Account {
  return { code, name, opening, movement, line: suggest(code) };
}
