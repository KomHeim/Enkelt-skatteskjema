import { unzipSync } from "fflate";
import { XMLParser, XMLValidator } from "fast-xml-parser";
import { parse } from "csv-parse/sync";
import { z } from "zod";
import { account, row, cents, decimal } from "../src/model.ts";

function decode(bytes: Uint8Array) {
  return new TextDecoder("utf8", { fatal: true }).decode(bytes);
}
function xml(data: Uint8Array, arrays: string[]): unknown {
  const source = decode(data);
  if (
    /<!DOCTYPE|<!ENTITY/i.test(source) ||
    XMLValidator.validate(source) !== true
  )
    throw Error("Ugyldig XML");
  return new XMLParser({
    parseTagValue: false,
    removeNSPrefix: true,
    ignoreAttributes: false,
    isArray: (tag) => arrays.includes(tag),
    processEntities: true,
  }).parse(source);
}
const cell = z.object({
  "@_r": z.string(),
  "@_t": z.string().optional(),
  v: z.string().optional(),
  is: z.object({ t: z.string() }).optional(),
  f: z.never().optional(),
});
function sheet(bytes: Uint8Array) {
  let size = 0;
  const files = unzipSync(bytes, {
    filter: (file) => {
      size += file.originalSize;
      if (size > 12_000_000 || /vbaProject|externalLinks/i.test(file.name))
        throw Error("Ugyldig arbeidsbok");
      return ["xl/worksheets/sheet1.xml", "xl/sharedStrings.xml"].includes(
        file.name,
      );
    },
  });
  const strings = files["xl/sharedStrings.xml"];
  const shared = strings
    ? z
        .object({ sst: z.object({ si: z.array(z.object({ t: z.string() })) }) })
        .parse(xml(strings, ["si"])).sst.si
    : [];
  const data = z
    .object({
      worksheet: z.object({
        sheetData: z.object({ row: z.array(z.object({ c: z.array(cell) })) }),
      }),
    })
    .parse(xml(files["xl/worksheets/sheet1.xml"], ["row", "c"]));
  return data.worksheet.sheetData.row.map((r) => {
    const fields: string[] = [];
    for (const c of r.c) {
      const ref = c["@_r"];
      if (!/^[A-E]\d+$/.test(ref)) throw Error("Kolonne utenfor mal");
      if (!["n", "s", "inlineStr", "str"].includes(c["@_t"] ?? "n"))
        throw Error("Celleformat");
      const v = c.v ?? c.is?.t ?? "";
      fields[ref.charCodeAt(0) - 65] =
        c["@_t"] === "s" ? shared[Number(v)].t : v;
    }
    return fields;
  });
}
const ledger = z.object({
  AccountID: z.string(),
  AccountDescription: z.string(),
  OpeningDebitBalance: z.string().optional(),
  OpeningCreditBalance: z.string().optional(),
  ClosingDebitBalance: z.string().optional(),
  ClosingCreditBalance: z.string().optional(),
});
function balance(debit?: string, credit?: string) {
  if ((debit === undefined) === (credit === undefined))
    throw Error("Ufullstendig saldo");
  return cents(debit ?? "0") - cents(credit ?? "0");
}
function saft(bytes: Uint8Array, year: number, org: string) {
  const file = z
    .object({
      AuditFile: z.object({
        Header: z.object({
          DefaultCurrencyCode: z.literal("NOK"),
          Company: z.object({ RegistrationNumber: z.string() }),
          SelectionCriteria: z.object({
            SelectionStartDate: z.literal(`${year}-01-01`),
            SelectionEndDate: z.literal(`${year}-12-31`),
          }),
        }),
        MasterFiles: z.object({
          GeneralLedgerAccounts: z.object({ Account: z.array(ledger) }),
        }),
      }),
    })
    .parse(xml(bytes, ["Account"])).AuditFile;
  if (file.Header.Company.RegistrationNumber !== org)
    throw Error("Feil selskap");
  return file.MasterFiles.GeneralLedgerAccounts.Account.map((a) => {
    const ib = balance(a.OpeningDebitBalance, a.OpeningCreditBalance);
    const ub = balance(a.ClosingDebitBalance, a.ClosingCreditBalance);
    return row(
      a.AccountID,
      a.AccountDescription,
      decimal(ib),
      decimal(ub - ib),
    );
  });
}
function table(records: string[][]) {
  const [header, ...data] = records;
  const columns = header.map((s) => s.trim().toLowerCase());
  if (
    ![
      "konto;navn;ib;bevegelse",
      "konto;navn;ib;ub",
      "konto;navn;ib;bevegelse;ub",
    ].includes(columns.join(";"))
  )
    throw Error("Ukjente kolonner");
  return data.map((fields) => {
    const [code, name, opening, amount, closing] = fields;
    if (fields.length !== columns.length) throw Error("Feil kolonner");
    const movement =
      cents(amount) - (columns[3] === "ub" ? cents(opening) : 0n);
    if (columns.length === 5 && cents(opening) + movement !== cents(closing))
      throw Error("UB stemmer ikke");
    return row(code, name, opening, decimal(movement));
  });
}
export function readAccounts(
  bytes: Uint8Array,
  format: string,
  year: number,
  org: string,
) {
  if (!["csv", "xml", "xlsx"].includes(format) || bytes.length > 5000000)
    throw Error("Filtype eller størrelse");
  const records =
    format === "xml"
      ? saft(bytes, year, org)
      : table(
          format === "xlsx"
            ? sheet(bytes)
            : parse(decode(bytes), {
                delimiter: decode(bytes).split("\n")[0].includes(";")
                  ? ";"
                  : ",",
                trim: true,
                skip_empty_lines: true,
                max_record_size: 1000,
              }),
        );
  const accounts = z.array(account).min(1).max(3000).parse(records);
  if (
    new Set(accounts.map((a) => a.code)).size !== accounts.length ||
    accounts.some((a) => !/^\d{3,12}$/.test(a.code) || !a.name.trim())
  )
    throw Error("Kontonummer eller navn");
  return accounts;
}
