import {
  assets,
  cents,
  decimal,
  equity,
  fmt,
  keys,
  liabilities,
  lines,
  operating,
  orgValid,
  profit,
  rules,
  type Line,
  type Book,
} from "./model.ts";

export type Report = [string, bigint][];
export type Check = {
  level: "Feil" | "Advarsel" | "Info";
  name: string;
  detail: string;
  page: number;
};
function ratio(n: bigint, d: bigint) {
  if (d < 0n) return ratio(-n, -d);
  return n < 0n ? -((-n + d / 2n) / d) : (n + d / 2n) / d;
}
export function calculate(b: Book, previous?: Book) {
  const rule = rules[b.year as keyof typeof rules];
  const totals = Object.fromEntries(keys.map((k) => [k, 0n])) as Record<
    Line,
    bigint
  >;
  const checks: Check[] = [];
  function check(
    ok: boolean,
    name: string,
    detail: string,
    page: number,
    severity: "Feil" | "Advarsel" = "Feil",
  ) {
    checks.push({ level: ok ? "Info" : severity, name, detail, page });
  }
  const closing = new Map<string, bigint>();
  let opening = 0n,
    movement = 0n,
    startEquity = 0n;
  const codes = new Set<string>();
  const prior = previous ? calculate(previous) : undefined;
  const byCode = new Map(b.accounts.map((a) => [a.code, a]));
  check(!!rule, "Regelsett", String(b.year), 0);
  check(
    b.scope,
    "Avgrensning",
    "Bekreft foretaksform, kalenderår og enkle forhold.",
    0,
  );
  check(orgValid(b.org), "Organisasjonsnummer", b.org || "Mangler", 0);
  const date = new Date(b.founded);
  check(
    !!(
      b.name.trim() &&
      b.address.trim() &&
      b.board.trim() &&
      b.audit &&
      /^\d{4}-\d\d-\d\d$/.test(b.founded) &&
      Number.isFinite(+date) &&
      date.toISOString().startsWith(b.founded) &&
      b.founded <= `${b.year}-12-31` &&
      /^[1-9]\d*$/.test(b.shares) &&
      cents(b.capital) > 0n
    ),
    "Selskapsopplysninger",
    "Kontroller navn, adresse, stiftelse, styre, revisjon og aksjer.",
    0,
  );
  check(
    b.accounts.length > 0 && b.reviewed,
    "Kontokobling",
    "Bekreft alle koblinger og saldo før sluttposteringer.",
    1,
  );
  for (const a of b.accounts) {
    const ib = cents(a.opening),
      change = cents(a.movement);
    const result = profit.includes(a.line);
    opening += ib;
    movement += change;
    totals[a.line] += ib + change;
    if ((a.line === "deferred" || a.line === "benefit") && change !== 0n)
      check(false, "Bokført endring i utsatt skatt", a.code, 1);
    if (equity.includes(a.line)) startEquity -= ib;
    if (!result) closing.set(a.code, ib + change);
    if (
      !/^\d{3,12}$/.test(a.code) ||
      codes.has(a.code) ||
      !a.name.trim() ||
      a.line === "unknown" ||
      (result && ib !== 0n) ||
      /^8[3-9]/.test(a.code)
    )
      check(
        false,
        "Kontroll av konto",
        `${a.code} ${a.name} · ${lines[a.line]} · sjekk nummer, duplikat, IB og sluttposteringer.`,
        1,
      );
    codes.add(a.code);
  }
  check(
    opening === 0n,
    "Debet og kredit ved årets start",
    `Differanse ${fmt(opening)}`,
    1,
  );
  check(
    movement === 0n,
    "Debet og kredit i perioden",
    `Differanse ${fmt(movement)}`,
    1,
  );
  check(
    opening + movement === 0n,
    "Debet og kredit ved årets slutt",
    `Differanse ${fmt(opening + movement)}`,
    1,
  );
  if (prior) {
    for (const code of new Set([...prior.closing.keys(), ...codes])) {
      const current = byCode.get(code);
      const diff =
        cents(current?.opening ?? "0") - (prior.closing.get(code) ?? 0n);
      if (diff)
        check(
          false,
          "IB mot fjorårets UB",
          `${code} · differanse ${fmt(diff)}`,
          1,
        );
    }
    check(!prior.blocked, "Fjorårets grunnlag", String(previous?.year), 1);
    check(
      prior.lossEnd === cents(b.loss) &&
        previous !== undefined &&
        cents(previous.tempEnd) === cents(b.tempStart),
      "Skatteposisjoner fra i fjor",
      `Underskudd ${fmt(prior.lossEnd)} · midlertidige forskjeller ${previous?.tempEnd ?? ""}`,
      4,
    );
  } else
    check(
      b.founded.startsWith(String(b.year)) &&
        b.accounts.every((a) => !cents(a.opening)),
      "Sammenligningstall",
      "Ingen foregående periode registrert.",
      1,
      "Advarsel",
    );
  const sum = (list: Line[]) => list.reduce((v, k) => v + totals[k], 0n);
  const before = -sum(profit),
    permanent = cents(b.permanent),
    start = cents(b.tempStart),
    end = cents(b.tempEnd),
    loss = cents(b.loss);
  const base = before + permanent + start - end;
  // biome-ignore lint/complexity/useMathMinMax: Math.min does not accept bigint.
  const used = base <= 0n || loss <= 0n ? 0n : loss < base ? loss : base;
  const taxable = base > 0n ? base - used : 0n;
  const lossEnd = loss - used + (base < 0n ? -base : 0n);
  const payable = ratio(taxable * (rule?.rate ?? 0n), 100n);
  const potential = ratio((end - lossEnd) * (rule?.reversal ?? 0n), 100n);
  const deferred = potential < 0n && !b.recognize ? 0n : potential;
  const booked = -totals.deferred - totals.benefit;
  const expectedOpening = ratio((start - loss) * (rule?.rate ?? 0n), 100n);
  check(
    (booked === expectedOpening || (expectedOpening < 0n && booked === 0n)) &&
      totals.deferred <= 0n &&
      totals.benefit >= 0n &&
      !(totals.deferred && totals.benefit),
    "Utsatt skatt ved årets start",
    `Bokført netto ${fmt(booked)} · beregnet før eventuell utelatelse av fordel ${fmt(expectedOpening)}`,
    4,
  );
  const tax = payable + deferred - booked,
    net = before - tax;
  const transfer = cents(b.transfer),
    dividend = cents(b.dividend),
    change = cents(b.capitalChange);
  const postings: Report = [];
  // A single target per closing entry makes next year's opening balances reproducible.
  function post(line: Line, defaultCode: string, delta: bigint) {
    if (!delta) return;
    const targets = b.accounts.filter((a) => a.line === line);
    const code = targets[0]?.code ?? defaultCode;
    check(
      targets.length <= 1 && (targets.length > 0 || !codes.has(code)),
      `Sluttpostering ${lines[line]}`,
      `${code} · ${fmt(delta)}`,
      1,
    );
    totals[line] += delta;
    closing.set(code, (closing.get(code) ?? 0n) + delta);
    postings.push([`${code} ${lines[line]}`, delta]);
  }
  post("due", "2500", -payable);
  post("deferred", "2120", -(deferred > 0n ? deferred : 0n) - totals.deferred);
  post("benefit", "1070", (deferred < 0n ? -deferred : 0n) - totals.benefit);
  post("dividend", "2800", -dividend);
  const available = -totals.retained - totals.deficit + transfer;
  post(
    "retained",
    "2050",
    -(available > 0n ? available : 0n) - totals.retained,
  );
  post("deficit", "2080", (available < 0n ? -available : 0n) - totals.deficit);
  const totalAssets = sum(assets),
    totalEquity = -sum(equity),
    debt = -sum(liabilities);
  const expected = startEquity + change + net - dividend;
  check(
    transfer + dividend === net && dividend >= 0n,
    "Resultatdisponering",
    `Årsresultat − disponert = ${fmt(net - transfer - dividend)}`,
    6,
  );
  check(
    totalAssets === totalEquity + debt,
    "Balanse",
    `Eiendeler − egenkapital − gjeld = ${fmt(totalAssets - totalEquity - debt)}`,
    3,
  );
  check(
    expected === totalEquity,
    "Egenkapital",
    `Forventet ${fmt(expected)} · faktisk ${fmt(totalEquity)}`,
    6,
  );
  check(
    -totals.capital === cents(b.capital),
    "Aksjekapital",
    `Balanse ${fmt(-totals.capital)} · registrert ${b.capital}`,
    0,
  );
  check(
    totalEquity >= 0n,
    "Egenkapitalens størrelse",
    fmt(totalEquity),
    6,
    "Advarsel",
  );
  check(
    loss >= 0n &&
      taxable - lossEnd === base - loss &&
      tax === payable - totals.deferred - totals.benefit - booked,
    "Skatteavstemming",
    `Grunnlag ${fmt(base)} · skatt ${fmt(tax)}`,
    5,
  );
  check(
    !(permanent || start || end || loss || b.recognize) ||
      !!b.explanation.trim(),
    "Dokumentasjon av skatteposisjoner",
    "Oppgi grunnlag og vurdering av eventuell skattefordel.",
    4,
  );
  check(!!b.notes.trim(), "Noter", "Kontroller innhold og henvisninger.", 7);
  const group = (list: Line[], sign = 1n): Report =>
    list.map((k) => [lines[k], totals[k] * sign]);
  const income: Report = [
    ...group(operating, -1n),
    ["Driftsresultat", -sum(operating)],
    ...group(["interest", "cost"], -1n),
    ["Resultat før skatt", before],
    ["Skattekostnad", -tax],
    ["Årsresultat", net],
  ];
  const balance: Report = [
    ...group(assets),
    ["Sum eiendeler", totalAssets],
    ...group(equity, -1n),
    ["Sum egenkapital", totalEquity],
    ...group(liabilities, -1n),
    ["Sum gjeld", debt],
    ["Sum egenkapital og gjeld", totalEquity + debt],
  ];
  const taxes: Report = [
    ["Resultat før skatt", before],
    ["Permanente forskjeller", permanent],
    ["Midlertidige forskjeller IB", start],
    ["− Midlertidige forskjeller UB", -end],
    ["Skattemessig resultat før underskudd", base],
    ["Fremførbart underskudd IB", loss],
    ["Benyttet underskudd", -used],
    ["Fremførbart underskudd UB", lossEnd],
    ["Skattepliktig inntekt", taxable],
    ["Betalbar skatt", payable],
    ["Utsatt skatt (+) / mulig fordel (−)", potential],
    ["Balanseført netto utsatt skatt IB", booked],
    ["Balanseført netto utsatt skatt UB", deferred],
    ["Skattekostnad", tax],
  ];
  const reconciliation: Report = [
    ["Egenkapital IB", startEquity],
    ["Andre egenkapitalbevegelser", change],
    ["Årsresultat", net],
    ["Utbytte", -dividend],
    ["Forventet egenkapital UB", expected],
    ["Bokført inkl. disponering", totalEquity],
    ["Differanse", expected - totalEquity],
  ];
  return {
    totalAssets,
    checks,
    blocked: checks.some((c) => c.level === "Feil"),
    income,
    balance,
    taxes,
    reconciliation,
    postings,
    closing,
    net,
    lossEnd,
    base,
    before,
    payable,
    taxable,
    tax,
    opening,
    movement,
    rate: rule?.rate,
    effective: before
      ? `${decimal(ratio(tax * 10000n, before)).replace(".", ",")} %`
      : "–",
  };
}
export type Result = ReturnType<typeof calculate>;
