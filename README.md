# Aarsoppgjor

Lokalt årsoppgjør for små norske aksjeselskaper med kalenderår. Beregner resultat, balanse, skatt og disponering for 2025 og 2026. Rapportene er utkast. Produksjonsinnsending er sperret.

## Oppstart

```sh
docker compose up
```

Alternativt med Node.js 24.12 eller nyere og npm.

```sh
npm ci
npm start
```

Åpne [localhost:3000](http://localhost:3000). Velg **Innstillinger** for å prøve et eksempelselskap. Lagre med Ctrl+S. SQLite ligger i `data/books.sqlite` ved direkte kjøring og i volumet `accounts` med Compose. Disse databasene er separate. Bruk sikkerhetskopi per periode for å flytte tall mellom dem.

## Arbeidsflyt

1. Registrer foretak og år. Bare et aktivt oppslag sender organisasjonsnummeret til Enhetsregisteret.
2. Legg inn saldo før årets skatt og disponering. Debet er positivt. Importer CSV, XLSX eller et begrenset utvalg SAF-T Financial. Kontroller hver kobling.
3. Registrer forskjeller, underskudd og disponering. Skriv noter og gjennomgå kontrollene. Lagre før du oppretter neste år.
4. Eksporter Excel eller velg PDF i utskriftsdialogen.

Avgrenset til enkle forhold. Ingen konsern, særskatt, finansforetak, aksjeinvesteringer eller automatisk beregning av skattemessige avskrivninger. Ingen fullstendig kontroll av noteplikt, signering, utbytte eller skatteopplysninger. Se [beregninger og kilder](REGLER.md).

## Kontroll

`npm run check` kjører lint, typekontroll, Vitest og produksjonsbygg. Testene dekker beregninger, import, SQLite og lokal testinnsending. Offentlige mottak er ikke verifisert.

[MIT](LICENSE) · Paul Kjønnøy
