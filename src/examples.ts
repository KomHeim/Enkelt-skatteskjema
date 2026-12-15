import { blank, row, orgValid } from "./model.ts";
export const examples = ["Inaktivt", "Konsulent", "Underskudd", "Driftsmidler"];
export function example(index: number) {
  const b = blank();
  const org = Array.from(
    { length: 10 },
    (_, n) => `0000000${index + 1}${n}`,
  ).find(orgValid);
  if (!org) throw Error("Testnummer");
  Object.assign(b, {
    org,
    synthetic: true,
    name: `Test ${examples[index]} AS`,
    address: "Testveien 1, 0001 Oslo",
    founded: "2024-01-01",
    capital: "30000",
    shares: "300",
    board: "Testperson",
    audit: "Fravalgt",
    scope: true,
    reviewed: true,
    notes: "1. Syntetisk eksempel. Ingen ansatte. Beløp i NOK.",
  });
  b.accounts = [
    row("1920", "Bank", "30000"),
    row("2000", "Aksjekapital", "-30000"),
  ];
  if (index === 1) {
    b.accounts[0].movement = "100000";
    b.accounts.push(
      row("3000", "Tjenester", "0", "-120000"),
      row("6800", "Kontor", "0", "20000"),
    );
    b.transfer = "78000";
  } else if (index === 2) {
    b.accounts[0].movement = "-10000";
    b.accounts.push(row("6800", "Kontor", "0", "10000"));
    b.transfer = "-10000";
  } else if (index === 3) {
    b.accounts[0].movement = "20000";
    b.accounts.push(
      row("1200", "Maskin", "0", "16000"),
      row("6000", "Avskrivning", "0", "4000"),
      row("3000", "Salg", "0", "-40000"),
    );
    b.tempEnd = "1000";
    b.explanation = "Bokført verdi 16 000. Oppgitt skatteverdi 15 000.";
    b.transfer = "28080";
  }
  return b;
}
