import { useState, type ReactNode } from "react";
import {
  cents,
  fmt,
  decimal,
  keys,
  lines,
  row,
  suggest,
  type Book,
  type Account,
  type Line,
} from "./model.ts";
import type { Report, Result } from "./calculate.ts";
import { workbook } from "./excel.ts";

export const pages = [
  "Selskapsopplysninger",
  "Saldobalanse",
  "Resultatregnskap",
  "Balanse",
  "Skattemessige forskjeller",
  "Skatteberegning",
  "Disponering av resultat",
  "Noter",
  "Årsregnskap",
  "Næringsspesifikasjon",
  "Skattemelding",
  "Kontroller",
  "Innsending",
  "Innstillinger",
];
export function download(name: string, data: string | Uint8Array) {
  const url = URL.createObjectURL(
    new Blob([typeof data === "string" ? data : new Uint8Array(data)]),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
export function Upload({
  accept,
  label,
  read,
}: {
  accept: string;
  label: string;
  read: (file: File) => void;
}) {
  return (
    <label className="button">
      {label}
      <input
        type="file"
        accept={accept}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) read(f);
          e.target.value = "";
        }}
      />
    </label>
  );
}
export function Amount({
  value,
  label,
  set,
}: {
  value: string;
  label: string;
  set: (v: string) => void;
}) {
  const [draft, edit] = useState<string>();
  return (
    <input
      aria-label={label}
      inputMode="decimal"
      className="number"
      value={draft ?? fmt(cents(value))}
      onFocus={(e) => {
        edit(value.replace(".", ","));
        e.target.select();
      }}
      onChange={(e) => {
        const v = e.target.value;
        edit(v);
        try {
          set(decimal(cents(v)));
          e.target.setCustomValidity("");
        } catch {
          e.target.setCustomValidity("Oppgi et beløp med inntil to desimaler.");
        }
      }}
      onBlur={(e) => {
        if (!e.target.validity.valid) {
          e.target.reportValidity();
          e.target.focus();
        } else edit(undefined);
      }}
    />
  );
}
export function Table({
  data,
  prior,
  year,
  title,
}: {
  data: Report;
  prior?: Report;
  year: number;
  title: string;
}) {
  return (
    <table>
      <thead>
        <tr>
          <th>{title}</th>
          <th className="number">{year}</th>
          <th className="number">{year - 1}</th>
        </tr>
      </thead>
      <tbody>
        {data.map(([name, value], i) => (
          <tr
            key={name}
            className={
              /^(Sum |Årsresultat|Driftsresultat|Resultat før skatt|Differanse|Skattepliktig inntekt)/.test(
                name,
              )
                ? "total"
                : ""
            }
          >
            <td>{name}</td>
            <td className="number">{fmt(value)}</td>
            <td className="number">{prior?.[i] ? fmt(prior[i][1]) : "–"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
export function Tick({
  value,
  set,
  children,
}: {
  value: boolean;
  set: (v: boolean) => void;
  children: ReactNode;
}) {
  return (
    <label className="tick">
      <input
        type="checkbox"
        checked={value}
        onChange={(e) => set(e.target.checked)}
      />
      {children}
    </label>
  );
}
export function Ledger({
  b,
  r,
  prior,
  patch,
  read,
}: {
  b: Book;
  r: Result;
  prior?: Result;
  patch: (p: Partial<Book>) => void;
  read: (f: File) => void;
}) {
  function replace(accounts: Account[]) {
    patch({ accounts, reviewed: false });
  }
  function change(index: number, fields: Partial<Account>) {
    replace(b.accounts.map((a, i) => (i === index ? { ...a, ...fields } : a)));
  }
  const rows = b.accounts.map((a) => [
    a.code,
    a.name,
    cents(a.opening),
    cents(a.movement),
    cents(a.opening) + cents(a.movement),
  ]);
  return (
    <>
      <div className="tools">
        <button
          type="button"
          className="primary"
          onClick={() => {
            replace([...b.accounts, row()]);
            requestAnimationFrame(() =>
              document
                .querySelector<HTMLInputElement>("tbody tr:last-child input")
                ?.focus(),
            );
          }}
        >
          Ny konto
        </button>
        <Upload accept=".csv,.xlsx,.xml" label="Importer fil" read={read} />
        <button
          type="button"
          onClick={() =>
            download(
              "saldobalanse.xlsx",
              workbook([["Konto", "Navn", "IB", "Bevegelse", "UB"], ...rows]),
            )
          }
        >
          Excel
        </button>
        <button
          type="button"
          onClick={() =>
            download(
              "mal.csv",
              "Konto;Navn;IB;Bevegelse;UB\n1920;Bank;30000;0;30000\n2000;Aksjekapital;-30000;0;-30000",
            )
          }
        >
          CSV-mal
        </button>
      </div>
      <p>
        Debet er positivt. Kredit er negativt. Oppgi saldo før årets skatt og
        disponering.
      </p>
      <div className="scroll">
        <table className="ledger">
          <thead>
            <tr>
              {[
                "Konto",
                "Kontonavn",
                "Kobling",
                `UB ${b.year - 1}`,
                "IB",
                "Bevegelse",
                "UB",
                "",
              ].map((name, i) => (
                <th key={name} className={i > 2 ? "number" : ""}>
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {b.accounts.map((a, i) => (
              <tr key={i}>
                <td>
                  <input
                    aria-label="Konto"
                    value={a.code}
                    onChange={(e) =>
                      change(i, {
                        code: e.target.value,
                        line: suggest(e.target.value),
                      })
                    }
                  />
                </td>
                <td>
                  <input
                    aria-label="Kontonavn"
                    value={a.name}
                    onChange={(e) => change(i, { name: e.target.value })}
                  />
                </td>
                <td>
                  <select
                    aria-label="Kobling"
                    value={a.line}
                    onChange={(e) =>
                      change(i, { line: e.target.value as Line })
                    }
                  >
                    {keys.map((k) => (
                      <option key={k} value={k}>
                        {lines[k]}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="number">
                  {prior ? fmt(prior.closing.get(a.code) ?? 0n) : "–"}
                </td>
                <td>
                  <Amount
                    label="IB"
                    value={a.opening}
                    set={(opening) => change(i, { opening })}
                  />
                </td>
                <td>
                  <Amount
                    label="Bevegelse"
                    value={a.movement}
                    set={(movement) => change(i, { movement })}
                  />
                </td>
                <td className="number">
                  {fmt(cents(a.opening) + cents(a.movement))}
                </td>
                <td>
                  <button
                    type="button"
                    onClick={() =>
                      replace(b.accounts.filter((_, j) => i !== j))
                    }
                  >
                    Fjern
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th colSpan={4}>Sum</th>
              {[r.opening, r.movement, r.opening + r.movement].map((x, i) => (
                <th
                  className="number"
                  key={["opening", "movement", "closing"][i]}
                >
                  {fmt(x)}
                </th>
              ))}
              <th />
            </tr>
          </tfoot>
        </table>
      </div>
      <Tick value={b.reviewed} set={(reviewed) => patch({ reviewed })}>
        Jeg har kontrollert kontokoblingene og at årets skatt og disponering
        ikke er bokført.
      </Tick>
      <details>
        <summary>Importformat og begrensninger</summary>
        <p>
          CSV i UTF-8 eller XLSX, første ark uten formler. Kolonnene Konto,
          Navn, IB, Bevegelse og/eller UB. SAF-T Financial i XML med NOK,
          organisasjonsnummer, datointervall for hele året og hovedbokssaldoer.
          Maks 5 MB og 3 000 kontoer. Import erstatter hele saldobalansen.
        </p>
      </details>
    </>
  );
}
