import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  blank,
  bookSchema,
  cents,
  decimal,
  lines,
  orgValid,
  row,
  type Book,
  type Account,
} from "./model.ts";
import { calculate } from "./calculate.ts";
import { example, examples } from "./examples.ts";
import { Amount, Ledger, Table, Tick, Upload, download, pages } from "./ui.tsx";
import { workbook } from "./excel.ts";
import "./style.css";

type State = {
  revision: number;
  books: Book[];
  history: {
    revision: number;
    at: string;
    book: string;
    action: string;
    receipt: string | null;
  }[];
};
async function request<T>(path: string, data?: unknown): Promise<T> {
  const binary = data instanceof File;
  const res = await fetch(
    `/api/${path}`,
    data === undefined
      ? {}
      : {
          method: "POST",
          headers: {
            "X-Local": "1",
            "Content-Type": binary
              ? "application/octet-stream"
              : "application/json",
          },
          body: binary ? data : JSON.stringify(data),
        },
  );
  const json = await res.json();
  if (!res.ok) throw Error(json.error);
  return json;
}
function App({ initial }: { initial: State }) {
  const [state, update] = useState(initial);
  const [b, set] = useState<Book>(() => initial.books.at(-1) ?? blank());
  const [page, go] = useState(0),
    [dirty, mark] = useState(false),
    [busy, wait] = useState(false);
  const [notice, tell] = useState(""),
    [service, choose] = useState("tax"),
    [output, show] = useState("");
  const { revision, books } = state;
  const previous = books.find(
    (x) => x.org && x.org === b.org && x.year === b.year - 1,
  );
  const prior = previous ? calculate(previous) : undefined;
  const r = calculate(b, previous);
  const errors = r.checks.filter((x) => x.level === "Feil").length;
  const companies = [
    ...new Map(
      [...books.filter((x) => x.id !== b.id), b].map((x) => [x.org || x.id, x]),
    ).values(),
  ];
  const years = [
    ...new Set([
      2025,
      2026,
      b.year,
      ...books.filter((x) => x.org === b.org).map((x) => x.year),
    ]),
  ].sort();
  function patch(p: Partial<Book>) {
    set({ ...b, ...p });
    mark(true);
    tell("");
    show("");
  }
  function select(next: Book, fresh = false) {
    if (busy) return;
    if (dirty && !confirm("Forkaste ulagrede endringer?")) return;
    set(next);
    mark(fresh);
    tell("");
    show("");
    go(0);
  }
  function year(y: number) {
    if (
      dirty &&
      !books.some(
        (x) => x.id === b.id || (x.org && x.org === b.org && x.year === y),
      )
    ) {
      patch({ year: y });
      return;
    }
    const found = books.find((x) => x.org && x.org === b.org && x.year === y);
    if (found) {
      select(found);
      return;
    }
    const next = {
      ...blank(y),
      name: b.name,
      org: b.org,
      capital: b.capital,
      shares: b.shares,
      address: b.address,
      founded: b.founded,
      board: b.board,
      audit: b.audit,
      synthetic: b.synthetic,
    };
    if (b.year + 1 === y && !r.blocked && !dirty) {
      next.recognize = b.recognize;
      next.tempStart = b.tempEnd;
      next.loss = decimal(r.lossEnd);
      next.accounts = [...r.closing].map(([code, v]) => {
        const original = b.accounts.find((a) => a.code === code);
        return original
          ? { ...original, opening: decimal(v), movement: "0" }
          : row(code, lines[row(code).line], decimal(v));
      });
    }
    select(next, true);
  }
  async function run(task: () => Promise<void>) {
    if (busy || document.querySelector("input:invalid")) return;
    wait(true);
    tell("");
    try {
      await task();
    } catch (e) {
      tell(e instanceof Error ? e.message : "Handlingen mislyktes.");
    } finally {
      wait(false);
    }
  }
  function save() {
    return run(async () => {
      if (
        books.some(
          (x) => x.id !== b.id && x.org && x.org === b.org && x.year === b.year,
        )
      )
        throw Error("Selskapet er allerede registrert for dette året.");
      if (!bookSchema.safeParse(b).success)
        throw Error("Kontroller feltlengder og beløp.");
      const next = await request<State>("save", { revision, book: b });
      update(next);
      mark(false);
      tell("Lagret lokalt.");
    });
  }
  useEffect(() => {
    function leave(e: BeforeUnloadEvent) {
      if (dirty) {
        e.preventDefault();
        e.returnValue = true;
      }
    }
    function key(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key === "s") {
        e.preventDefault();
        if (!document.querySelector("input:invalid")) void save();
      }
    }
    window.addEventListener("beforeunload", leave);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("beforeunload", leave);
      window.removeEventListener("keydown", key);
    };
  });
  function field(
    key:
      | "name"
      | "org"
      | "address"
      | "board"
      | "shares"
      | "founded"
      | "explanation",
    title: string,
  ) {
    return (
      <label>
        {title}
        <input
          type={key === "founded" ? "date" : "text"}
          value={b[key]}
          maxLength={300}
          onChange={(e) => patch({ [key]: e.target.value })}
        />
      </label>
    );
  }
  function amount(
    key:
      | "capital"
      | "permanent"
      | "loss"
      | "tempStart"
      | "tempEnd"
      | "transfer"
      | "dividend"
      | "capitalChange",
    title: string,
  ) {
    return (
      <div className="money">
        {title}
        <Amount
          label={title}
          value={b[key]}
          set={(value) => patch({ [key]: value })}
        />
      </div>
    );
  }
  function table(
    key: "balance" | "income" | "taxes" | "reconciliation",
    title: string,
  ) {
    return (
      <Table title={title} data={r[key]} prior={prior?.[key]} year={b.year} />
    );
  }
  function read(file: File) {
    void run(async () => {
      const format = file.name.split(".").pop()?.toLowerCase();
      const accounts = await request<Account[]>(
        `import?${new URLSearchParams({ year: String(b.year), org: b.org, format: format ?? "" })}`,
        file,
      );
      if (
        confirm(
          `Erstatt saldobalansen med ${accounts.length} kontoer fra ${file.name}?`,
        )
      ) {
        patch({
          accounts: accounts.map((a) => ({
            ...a,
            line: b.accounts.find((old) => old.code === a.code)?.line ?? a.line,
          })),
          reviewed: false,
        });
        tell("Importert. Kontroller koblingene før lagring.");
      }
    });
  }
  function restore(file: File) {
    void run(async () => {
      if (file.size > 8000000) throw Error("For stor sikkerhetskopi.");
      const backup = JSON.parse(await file.text());
      const data = bookSchema.safeParse(backup.book);
      if (!data.success || backup.format !== 1)
        throw Error("Ugyldig sikkerhetskopi.");
      if (
        !confirm(
          `Gjenopprett ${data.data.name} (${data.data.year})? Lagret periode erstattes og ulagrede endringer forkastes.`,
        )
      )
        return;
      const next = await request<State>("restore", { backup, revision });
      update(next);
      set(
        next.books.find(
          (x) => x.org === data.data.org && x.year === data.data.year,
        ) ?? data.data,
      );
      mark(false);
      go(0);
      show("");
      tell("Gjenopprettet.");
    });
  }
  const reportNames = {
    income: "Resultatregnskap",
    balance: "Balanse",
    reconciliation: "Egenkapitalavstemming",
    taxes: "Skatteberegning",
  };
  function exportSheet() {
    const sheets = (
      Object.keys(reportNames) as (keyof typeof reportNames)[]
    ).flatMap((key) => [
      [reportNames[key], String(b.year), String(b.year - 1)],
      ...r[key].map(([k, v], i) => [k, v, prior?.[key][i]?.[1] ?? "–"]),
    ]);
    download(
      `aarsoppgjor-${b.year}.xlsx`,
      workbook([
        ["UTKAST", b.name, b.org],
        ...sheets,
        ["Noter"],
        ...b.notes.split("\n").map((n) => [n]),
      ]),
    );
  }
  const exports = (
    <div className="tools noPrint">
      <button type="button" onClick={() => window.print()}>
        Skriv ut / PDF
      </button>
      <button type="button" onClick={exportSheet}>
        Excel-rapport
      </button>
    </div>
  );
  const notes = (
    <>
      <h2>Noter</h2>
      <div className="notes">{b.notes || "Ingen noter registrert."}</div>
    </>
  );
  function test(confirmed: boolean) {
    void run(async () => {
      if (
        confirmed &&
        !confirm(
          "Jeg bekrefter personlig at dette er en lokal test. Opprett testkvittering?",
        )
      )
        return;
      const response = await request<{
        xml: string;
        receipt?: object;
        state?: State;
      }>("test", { id: b.id, revision, service, confirmed });
      if (response.state) update(response.state);
      show(
        `Lokal XSD godkjent\n${response.xml}${response.receipt ? `\nTestkvittering\n${JSON.stringify(response.receipt, null, 2)}` : ""}`,
      );
    });
  }
  function content() {
    switch (page) {
      case 0:
        return (
          <>
            <h2>Foretak</h2>
            <div className="form">
              <div className="lookup">
                {field("org", "Organisasjonsnummer")}
                <button
                  type="button"
                  disabled={!orgValid(b.org) || b.synthetic}
                  onClick={() =>
                    run(async () => {
                      const values = await request<Partial<Book>>("lookup", {
                        org: b.org,
                      });
                      if (confirm(`Bruk opplysningene fra ${values.name}?`))
                        patch(values);
                    })
                  }
                >
                  Hent fra Brønnøysund
                </button>
              </div>
              {field("name", "Selskapsnavn")}
              {field("address", "Forretningsadresse")}
              {field("founded", "Stiftelsesdato")}
            </div>
            <h2>Kapital og ledelse</h2>
            <div className="form">
              {amount("capital", "Aksjekapital (kr)")}
              {field("shares", "Antall aksjer")}
              {field("board", "Styremedlemmer")}
              <label>
                Revisjonsstatus
                <select
                  value={b.audit}
                  onChange={(e) =>
                    patch({ audit: e.target.value as Book["audit"] })
                  }
                >
                  <option value="">Velg status</option>
                  <option>Revisjon</option>
                  <option>Fravalgt</option>
                </select>
              </label>
            </div>
            <h2>Regnskapsperiode</h2>
            <p>1. januar – 31. desember {b.year} · NOK</p>
            <Tick value={b.scope} set={(scope) => patch({ scope })}>
              Lite norsk AS med kalenderår og enkle forhold. Ingen
              konsernregnskap, finansforetak, aksjeinvesteringer, særskatt eller
              andre forhold utenfor modellen.
            </Tick>
            <div className="end">
              <button type="button" onClick={() => go(1)}>
                Gå til saldobalanse →
              </button>
            </div>
          </>
        );
      case 1:
        return <Ledger b={b} r={r} prior={prior} patch={patch} read={read} />;
      case 2:
        return (
          <>
            {exports}
            {table("income", "Resultatpost")}
          </>
        );
      case 3:
        return (
          <>
            {exports}
            {table("balance", "Balansepost")}
            <h2>Egenkapital</h2>
            {table("reconciliation", "Avstemming")}
          </>
        );
      case 4:
        return (
          <>
            <p>
              Oppgi netto permanente tillegg med positivt fortegn og fradrag med
              negativt. Midlertidige forskjeller er positive ved fremtidig
              skatteøkning. Oppgi underskudd separat.
            </p>
            <div className="form">
              {amount("permanent", "Permanente forskjeller")}
              {amount("loss", "Fremførbart underskudd IB")}
              {amount("tempStart", "Midlertidige forskjeller IB")}
              {amount("tempEnd", "Midlertidige forskjeller UB")}
              {field("explanation", "Grunnlag og vurdering")}
            </div>
            <Tick value={b.recognize} set={(recognize) => patch({ recognize })}>
              Balansefør netto skattefordel. Jeg har dokumentert forventet
              utnyttelse og vurdert utligning.
            </Tick>
          </>
        );
      case 5:
        return (
          <>
            {exports}
            <p>
              Selskapsskatt {String(r.rate)} % · Effektiv skattesats{" "}
              {r.effective}
            </p>
            {table("taxes", "Beregning i kroner")}
            <p>
              Skattekostnad = betalbar skatt + endring i netto utsatt skatt.
              Beregnet til nærmeste øre.
            </p>
          </>
        );
      case 6:
        return (
          <>
            <div className="form">
              {amount("dividend", "Foreslått utbytte")}
              {amount("transfer", "Til annen egenkapital / dekning av tap")}
              {amount("capitalChange", "Andre egenkapitalbevegelser, netto")}
              <button
                type="button"
                onClick={() =>
                  patch({ transfer: decimal(r.net - cents(b.dividend)) })
                }
              >
                Overfør rest til egenkapital
              </button>
            </div>
            {table("reconciliation", "Egenkapitalavstemming")}
            <h2>Foreslåtte balanseposteringer</h2>
            <Table
              title="Debet (+) / kredit (−)"
              data={r.postings}
              year={b.year}
            />
            <p>
              Utbyttegrunnlag og forsvarlig egenkapital må vurderes separat.
            </p>
          </>
        );
      case 7:
        return (
          <>
            <p>
              Nummerer notene og angi tilhørende regnskapspost. Vurder blant
              annet prinsipper, ansatte, aksjer, sikkerhetsstillelser, lån og
              fortsatt drift. Innholdet må kontrolleres manuelt.
            </p>
            <label>
              Notetekst
              <textarea
                rows={18}
                maxLength={30000}
                value={b.notes}
                onChange={(e) => patch({ notes: e.target.value })}
              />
            </label>
          </>
        );
      case 8:
        return (
          <>
            {exports}
            <h2>
              {b.name} · {b.org}
            </h2>
            <p>
              {b.address} · Regnskapsår {b.year} · NOK · Utkast
            </p>
            {table("income", "Resultatregnskap")}
            {table("balance", "Balanse")}
            {table("reconciliation", "Egenkapitalavstemming")}
            {notes}
            <h2>Styret</h2>
            <p>{b.board}</p>
          </>
        );
      case 9:
        return (
          <>
            {exports}
            <p>
              Arbeidsgrunnlag for næringsspesifikasjonen. Ingen offisiell
              feltkobling.
            </p>
            {table("income", "Resultat")}
            {table("balance", "Balanse")}
            {table("taxes", "Forskjeller og skatt")}
            <p>{b.explanation}</p>
          </>
        );
      case 10:
        return (
          <>
            {exports}
            <p>
              Utkast for {b.name} · {b.org}. Inntekt og skatt. Andre
              opplysninger må vurderes separat.
            </p>
            {table("taxes", "Skattegrunnlag")}
            <button
              type="button"
              disabled={!b.synthetic}
              onClick={() =>
                run(async () =>
                  show(
                    `Syntetisk forhåndsutfylling · konsulentselskap\n${JSON.stringify(await request("prefill"), null, 2)}`,
                  ),
                )
              }
            >
              Hent testdata
            </button>
            {output && <pre>{output}</pre>}
          </>
        );
      case 11:
        return (
          <>
            <table>
              <thead>
                <tr>
                  <th>Status</th>
                  <th>Kontroll</th>
                  <th>Grunnlag</th>
                </tr>
              </thead>
              <tbody>
                {[...r.checks]
                  .sort(
                    (a, b) =>
                      ["Feil", "Advarsel", "Info"].indexOf(a.level) -
                      ["Feil", "Advarsel", "Info"].indexOf(b.level),
                  )
                  .map((c, i) => (
                    <tr key={c.name + c.detail + i}>
                      <td className={c.level}>{c.level}</td>
                      <td>
                        <button
                          type="button"
                          className="link"
                          onClick={() => go(c.page)}
                        >
                          {c.name}
                        </button>
                      </td>
                      <td>{c.detail}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
            <p>
              Alle beløpsavvik gir feil. XML kontrolleres separat under
              Innsending.
            </p>
          </>
        );
      case 12:
        return (
          <>
            <p className="warning">
              Produksjonsinnsending er sperret. Kun lokale eksempler kan testes.
              Ingen data sendes til myndighetene.
            </p>
            <div className="tools">
              <select
                aria-label="Tjeneste"
                value={service}
                onChange={(e) => {
                  choose(e.target.value);
                  show("");
                }}
              >
                <option value="tax">
                  Skattemelding med næringsspesifikasjon
                </option>
                <option value="accounts">Regnskapsregisteret</option>
                <option value="shares">Aksjonærregisteroppgaven</option>
              </select>
              <button
                type="button"
                disabled={!b.synthetic || r.blocked || dirty}
                onClick={() => test(false)}
              >
                Valider test-XML
              </button>
              <button
                type="button"
                disabled={
                  !b.synthetic ||
                  r.blocked ||
                  dirty ||
                  !output.startsWith("Lokal XSD")
                }
                onClick={() => test(true)}
              >
                Bekreft lokal test
              </button>
            </div>
            <p>
              Velg et eksempelselskap i Innstillinger, rett eventuelle feil og
              lagre først. Testformatet er internt.
            </p>
            {output && <pre>{output}</pre>}
          </>
        );
      case 13:
        return (
          <>
            <h2>Sikkerhetskopi per regnskapsår</h2>
            <p>
              Kopien inneholder hele den valgte perioden i klartekst.
              Endringslogg og kvitteringer er kun i SQLite.
            </p>
            <div className="tools">
              <button
                type="button"
                onClick={() =>
                  download(
                    `backup-${b.year}.json`,
                    JSON.stringify({ format: 1, book: b }),
                  )
                }
              >
                Last ned kopi
              </button>
              <Upload accept=".json" read={restore} label="Gjenopprett" />
            </div>
            <h2>Syntetiske selskaper</h2>
            <div className="tools">
              {examples.map((name, i) => (
                <button
                  type="button"
                  key={name}
                  onClick={() => {
                    const data = example(i);
                    const existing = books.find(
                      (x) => x.org === data.org && x.year === data.year,
                    );
                    select(existing ?? data, !existing);
                  }}
                >
                  {name}
                </button>
              ))}
            </div>
            <h2>Endringslogg · siste 100 hendelser</h2>
            <table>
              <thead>
                <tr>
                  <th>Nr.</th>
                  <th>Tid (UTC)</th>
                  <th>Periode</th>
                  <th>Handling</th>
                </tr>
              </thead>
              <tbody>
                {state.history.map((h) => {
                  const x = books.find((v) => v.id === h.book);
                  return (
                    <tr key={h.revision}>
                      <td>{h.revision}</td>
                      <td>{h.at}</td>
                      <td>
                        {x?.name} {x?.year}
                      </td>
                      <td>
                        {h.action}
                        {h.receipt && (
                          <details>
                            <summary>Vis testkvittering</summary>
                            <pre>{h.receipt}</pre>
                          </details>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </>
        );
    }
  }
  return (
    <>
      <header>
        <fieldset disabled={busy}>
          <strong>Aarsoppgjor</strong>
          <select
            aria-label="Selskap"
            value={b.id}
            onChange={(e) => {
              const x = books.find((v) => v.id === e.target.value);
              if (x) select(x);
            }}
          >
            {companies.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name || "Nytt selskap"}
              </option>
            ))}
          </select>
          <select
            aria-label="Regnskapsår"
            value={b.year}
            onChange={(e) => year(Number(e.target.value))}
          >
            {years.map((y) => (
              <option key={y}>{y}</option>
            ))}
          </select>
          <button type="button" onClick={() => select(blank(b.year))}>
            Nytt selskap
          </button>
          <span>
            {b.synthetic ? "Testdata · " : ""}
            {dirty ? "Ulagret" : "Lokal database"}
          </span>
          <button type="button" disabled={busy} onClick={save}>
            Lagre
          </button>
        </fieldset>
      </header>
      <div className="workspace">
        <nav>
          {pages.map((name, i) => (
            <button
              type="button"
              key={name}
              aria-current={i === page ? "page" : undefined}
              onClick={() => {
                go(i);
                tell("");
                show("");
              }}
            >
              {name}
              {i === 11 && errors > 0 && <b>{errors}</b>}
            </button>
          ))}
        </nav>
        <main key={b.id}>
          <div className="title">
            <h1>{pages[page]}</h1>
            <span>
              {b.year} · {b.synthetic ? "Testdata · " : ""}Utkast
            </span>
          </div>
          {notice && <p role="status">{notice}</p>}
          {r.blocked && page !== 11 && (
            <div className="status">
              <button type="button" className="link" onClick={() => go(11)}>
                {errors} kontrollfeil
              </button>{" "}
              · Innsending sperret
            </div>
          )}
          <fieldset disabled={busy}>
            {!r.rate && page > 1 && page < 11
              ? "Mangler regelsett for dette året."
              : content()}
          </fieldset>
        </main>
      </div>
    </>
  );
}
const root = createRoot(document.getElementById("root") as HTMLElement);
request<State>("state")
  .then((initial) => root.render(<App initial={initial} />))
  .catch(() => root.render("Kunne ikke åpne lokal database."));
