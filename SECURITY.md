# Sikkerhet

Programmet er beregnet på én bruker på en lokal maskin. Det har ingen innlogging. Andre med tilgang til samme maskin kan lese eller endre data. Behold bindingen til localhost. Ikke publiser tjenesten via proxy eller del Docker-nettverket med uvedkommende.

SQLite, tidligere revisjoner, sikkerhetskopier, PDF og regneark inneholder ukrypterte data. Bruk diskbeskyttelse og begrens tilgangen til eksportmappen. Ved full sikkerhetskopi må tjenesten stoppes før hele datakatalogen eller volumet kopieres. Test gjenoppretting på en separat kopi. Ikke bruk `docker compose down -v` på et volum med regnskap.

Kun oppslag i Enhetsregisteret foretar eksterne kall fra applikasjonen. Testadapterne bruker ingen legitimasjon. Ikke legg nøkler, regnskapsdata eller personopplysninger i Git, feilrapporter eller logger. Bruk kun filer fra kjente kilder. Importkontrollene er begrenset til de støttede formatene.

Meld sårbarheter privat til vedlikeholderen. Oppgi versjon, konsekvens og trinn med syntetiske data.
