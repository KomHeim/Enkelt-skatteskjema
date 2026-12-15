# Beregninger og avgrensning

Gjennomgått 15. desember 2026. Avgrensningen gjelder arbeidsgrunnlaget i versjon 0.1.0. Offisielle innsendingsformater er ikke implementert.

## Inntektsår

| Gyldighet | Ordinær selskapsskatt | Underskudd | Utsatt skatt i modellen |
| --- | --- | --- | --- |
| 01.01.2025–31.12.2025 | 22 % | Positiv alminnelig inntekt reduseres inntil tilgjengelig underskudd er brukt | 22 % |
| 01.01.2026–31.12.2026 | 22 % | Samme avgrensning | 22 % |

Kilder for begge år er [Finansdepartementets vedtatte satser](https://www.regjeringen.no/no/tema/okonomi-og-budsjett/skatter-og-avgifter/skatte-og-avgiftssatser/skattesatser-2026/id3121978/), [skatteloven § 14-6](https://lovdata.no/lov/1999-03-26-14/§14-6) og [Skatteetatens beskrivelse av underskudd i AS](https://www.skatteetaten.no/bedrift-og-organisasjon/skatt/skattemelding-naringsdrivende/fradrag/inntekt-formue-gjeld/inntekt-as/). Årsparametrene ligger i `src/model.ts`. Ingen automatisk videreføring av sats til nye inntektsår.

Modellen forutsetter uendret sats ved reversering, fullt fradragsberettiget underskudd, én skattejurisdiksjon og adgang til full utligning. Endrede satser ved reversering, gjeldsettergivelse, omorganisering, konsernbidrag, rentebegrensning, fritaksmetoden og delvis innregning av skattefordel krever særskilt behandling. La avgrensningen stå ubekreftet i slike tilfeller. Programmet kan ikke identifisere alle unntak fra en kontosaldo.

## Beregningsgang

- Beløp leses som desimaltall i tekst og regnes med heltall i øre. Satser avrundes til nærmeste øre, med halve øre bort fra null. Dette er en intern beregningskonvensjon. Avrunding i offentlige skjemaer må avklares per felt.
- UB = IB + bevegelse. Kredit har negativt fortegn. Resultat før skatt er negativ sum av resultatkontoene. Resultatkontoer skal ha null IB.
- Skattemessig resultat før underskudd = resultat før skatt + netto permanente tillegg + midlertidige forskjeller IB − midlertidige forskjeller UB. Underskudd holdes utenfor midlertidige forskjeller. Brukeren dokumenterer skattemessige verdier og permanente justeringer separat.
- Betalbar skatt = positivt grunnlag etter underskuddsfradrag × sats. Negativt resultat øker fremførbart underskudd.
- Netto utsatt skatt = (midlertidige forskjeller UB − resterende underskudd) × sats. Negativt beløp vises som mulig fordel. Standardvalget er å utelate netto skattefordel. For å balanseføre hele fordelen må brukeren vurdere utnyttelsen og dokumentere den. Se [NRS 8](https://www.regnskapsstiftelsen.no/regnskap/regnskapsstandarder/nrs-8-god-regnskapsskikk-for-sma-foretak/) og [desemberutgaven 2025](https://www.regnskapsstiftelsen.no/wp-content/uploads/2026/01/NRS-8-God-regnskapsskikk-for-sma-foretak-2025-desember.pdf), avsnittene om skatt.
- Skattekostnad = betalbar skatt + netto utsatt skatt UB − bokført netto utsatt skatt IB. Effektiv sats er skattekostnad delt på resultat før skatt. Ved null resultat vises ingen sats. Skatt ført direkte mot egenkapitalen og korreksjoner av tidligere års skatt er utenfor modellen.
- Årsresultatet fordeles på utbytte og endring i annen egenkapital eller udekket tap. Andre egenkapitalbevegelser oppgis separat for kontroll. Balansen inkluderer foreslåtte posteringer. Saldobalansen viser tallene før disse posteringene. Programmet skriver ikke bilag til et regnskapssystem.

## Import og sporbarhet

CSV er UTF-8 med semikolon eller komma. Første ark i en enkel XLSX-fil kan ha de samme kolonnene. Bruk verdier uten formler. Tall i Excel kan ha lavere presisjon enn heltallene i programmet.

```text
Konto;Navn;IB;Bevegelse;UB
1920;Bank;30000;0;30000
2000;Aksjekapital;-30000;0;-30000
```

[SAF-T Financial 1.30](https://github.com/Skatteetaten/saf-t/blob/master/SAF-T_Financial_1.3/Norwegian_SAF-T_Financial_Schema_v_1.30.xsd) leses fra GeneralLedgerAccounts med konto, beskrivelse og inngående og utgående debet- eller kreditsaldo. Krever NOK, samsvarende organisasjonsnummer og eksplisitte start- og sluttdatoer. Filen valideres strukturelt for dette utvalget. Transaksjoner og øvrige registre importeres ikke.

Kontonummer gir forslag til kobling. Brukeren må kontrollere hver linje. Det kan bare være én målkonto per sluttpostering. Fjorårets avsluttede tall brukes ved kontroll av IB. Uten fjorårsdata må sammenligningstall innhentes og kontrolleres manuelt. Historikktabellen lagrer forrige versjon ved endringer.

[Regnskapsloven kapittel 6 og 7](https://lovdata.no/lov/1998-07-17-56), [bokføringsloven §§ 4–6 og 13](https://lovdata.no/lov/2004-11-19-73), [bokføringsforskriften § 3-1](https://lovdata.no/forskrift/2004-12-01-1558) og [skatteforvaltningsloven § 8-2](https://lovdata.no/lov/2016-05-27-14/§8-2) er utgangspunkt for oppstilling, sporbarhet og opplysningsplikt. Hovedbok, bilagsdokumentasjon, oppbevaring og fullstendige spesifikasjoner må håndteres utenfor programmet. Kontroller også [Regnskapsregisterets krav](https://www.brreg.no/innsending-av-arsregnskap/hva-skal-arsregnskapet-inneholde/), inkludert noter, henvisninger, signaturer og eventuelle vedlegg.

## Offentlige tjenester

[Enhetsregisteret](https://data.brreg.no/enhetsregisteret/api/dokumentasjon/no/) brukes ved manuelt oppslag. Øvrige adaptere er lokale tester. XML-navnene i `server/test.xsd` tilhører kun testformatet. En testkvittering bekrefter lokal validering og brukerens bekreftelse. Den har ingen status hos myndighetene.

Før produksjon må leverandørtilgang, autentisering, fullmakter, versjonerte feltkoblinger, kodelister, offisielle XSD-er, ekstern validering, signering, kvitteringskontroll og feilhåndtering verifiseres i myndighetenes testmiljøer. Hver rapport må gjennomgås faglig.

- [Skattemelding upersonlig](https://skatteetaten.github.io/api-dokumentasjon/en/api/skattemeldingupersonlig) og [validering](https://skatteetaten.github.io/api-dokumentasjon/en/api/innrapportering-skattemelding-valider-innsending)
- [Aksjonærregisteroppgaven](https://skatteetaten.github.io/api-dokumentasjon/api/innrapportering-aksjonaerregisteroppgave)
- [Altinn 3 og systembruker](https://docs.altinn.studio/nb/authorization/getting-started/systemuser/)
- [Digdir, ID-porten og Maskinporten](https://docs.digdir.no/)
