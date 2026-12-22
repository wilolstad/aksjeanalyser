# Aksjeanalyser

Verdsettelse av aksjer med DCF, omvendt DCF og multipler. Regnskap og kurser hentes automatisk.
Alle kan lese publiserte analyser. Bare eieren kan hente selskaper, endre og lagre.

## Kjør lokalt

```bash
npm run dev
```

Åpne http://localhost:8788 og trykk **Logg inn**. Lokalt trengs ingen konto. Analysene lagres i `.local/dev.sqlite`.

```bash
npm test
```

## Slik regnes verdien

- **FCFF, full modell:** EBIT etter skatt + avskrivninger − capex − økt arbeidskapital.
- **FCFF, enkel modell:** kontantstrøm fra drift − capex + renter etter skatt − aksjebasert lønn, med vekst i to faser.
- **Tid:** bare den delen av regnskapsåret som gjenstår på kursdatoen teller. Kontantstrømmen diskonteres midt i året.
- **Terminalverdi:** Gordon Growth eller exit-multippel. Den andre vises som kontroll.
- **WACC:** CAPM med Blume-justert beta fra regnearket. Rente i samme valuta som regnskapet.
- **Omvendt DCF:** finner tallet som gir dagens kurs, med alt annet låst. IRR gjelder hele selskapet.

## Datakilder

| Hva | Kilde |
|---|---|
| Regnskap, ca. 4 år, og kurser | Yahoo Finance (uoffisielt, kan endres uten varsel) |
| Eldre regnskap | SEC, for selskaper som rapporterer dit |
| Risikofri rente | Tiårs statsrente i valutaen regnskapet føres i: Yahoo (USD), Norges Bank, Bundesbank, Riksbanken, OECD (GBP, JPY, CHF, CAD, AUD m.fl.) |

Listen over SEC-selskaper ligger i `worker/src/sec-tickers.js` og oppdateres med `npm run tickers`.

SEC-årene brukes bare når omsetningen stemmer med Yahoo i årene begge har.

## Publiser

Du trenger en gratis Cloudflare-konto. Kjør kommandoene i mappen `worker`.

1. Logg inn og lag databasen. Lim `database_id` inn i `wrangler.toml`.
   ```bash
   npx wrangler login
   npx wrangler d1 create aksjeanalyser
   npx wrangler d1 execute aksjeanalyser --remote --file schema.sql
   ```
2. Publiser serveren og noter adressen (`https://aksjeanalyser.<navn>.workers.dev`).
   ```bash
   npx wrangler deploy
   ```
3. Lag en OAuth-app på https://github.com/settings/developers. Homepage er adressen til siden, og callback er `<serveradressen>/auth/callback`.
4. Legg inn hemmelighetene. Lim dem bare inn når kommandoen spør, aldri i en fil. `SESSION_SECRET` lages med `openssl rand -hex 32`.
   ```bash
   npx wrangler secret put GITHUB_CLIENT_ID
   npx wrangler secret put GITHUB_CLIENT_SECRET
   npx wrangler secret put SESSION_SECRET
   ```
5. Velg **Settings → Pages → Source: GitHub Actions** i repoet, og legg til variabelen `PUBLISER` med verdien `ja` under **Settings → Secrets and variables → Actions → Variables**.
6. Sett serveradressen i `site/js/config.js` og i `connect-src` i `site/index.html`, og last opp endringen. Da publiseres siden.

**Hvor du redigerer:** GitHub Pages-siden er bare til lesing. «Logg inn» tar deg til serverens egen adresse, og der logger du inn og redigerer. Grunnen er at alle GitHub Pages-sidene til en konto deler lagring i nettleseren, så en feil i en annen side kunne ellers lest innloggingen.

**Logge ut alle enheter:** kjør `openssl rand -hex 32 | npx wrangler secret put SESSION_SECRET` på nytt.

Bytter du reponavn eller konto, må `SITE_URL` og `OWNER_ID` i `wrangler.toml` endres.
