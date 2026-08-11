# Muudatuste logi

Kõik märkimisväärsed muudatused selles projektis.

Vorming järgib [Keep a Changelog](https://keepachangelog.com/et/1.1.0/) põhimõtteid.

---

## [Avaldamata]

### Lisatud

- **Umami adapter** (`--site=umami`) — 448 retsepti WordPressi REST API kaudu
  (`/wp-json/wp/v2/recipe`). Üks päring toob 50 retsepti koos pealkirja, pildi,
  koostisainete, `course`- ja `cuisine`-taksonoomiaga, seega kogu kataloogi
  läbimiseks kulub 11 päringut HTML-i kraapimise 513 asemel.
- **`JsonSiteAdapter` liides** — adapterid jagunevad nüüd kaheks:
  - `HtmlSiteAdapter` — `parseListingPage` / `getNextPageUrl` / `parseRecipePage` (Rimi)
  - `JsonSiteAdapter` — `fetchPage(url)` toob korraga terve lehetäie valmis retsepte,
    valikuline `enrichFromHtml` täiendab neid retsepti enda lehelt (Umami)

  `scrape.ts` hargneb ühes kohas; upsert, vearobustsus, `--limit`, `--dry-run`
  ja `--skip-existing` on mõlemal teel ühised.
- `fetchResponse()` HTTP-abiline, mis tagastab terve vastuse — vajalik
  paginatsiooni päiste (`X-WP-TotalPages`) lugemiseks.
- 6 uut testi Umami kaardistusloogikale (toidukord, köök, põhikomponent,
  API-vastuse teisendus). Kokku 17 scraperi testi.

### Muudetud

- **Päeva soovitus on nüüd õhtusöögi-põhine.** `GET /api/recommendation` jätab
  vaikimisi välja `magustoit`, `jook` ja `suupiste`; tundmatu toidukorraga
  retseptid jäävad sisse. Ilma selleta oleks äpp hakanud õhtusöögiks kooki
  pakkuma — 493 retseptist on 142 magustoit, 56 suupiste ja 22 jook.
  Ülekirjutatav parameetritega `?mealType=magustoit` või `?all=1`.
- Umami `course`-taksonoomia kaardistatakse meie `mealType`-väljale: põhiroad →
  `õhtusöök`, koogid ja magustoidud → `magustoit`, `Taimetoidud` muutub
  `taimetoit` elustiilisildiks (aga loeb üksinda seistes ikkagi õhtusöögiks).
- Umami köökidest eelistatakse täpsemat laiale piirkonnale ("Euroopa + Itaalia"
  → `itaalia`) ja `Vahemeremaad` ühtlustatakse Rimi sõnavaraga (`vahemeri`), et
  õpitud kaalud kanduks saitide vahel üle.

### Teadaolevad piirangud

- Umami API teatab 513 retsepti, andmebaasi jõuab 448. 30 artikli-URL-i jagavad
  94 eraldi `recipe`-postitust (nt üks artikkel viie smuutiretseptiga), mis
  `sourceUrl @unique` tõttu liituvad üheks kirjeks. Lahendatav, kui lisada
  URL-ile postituse ID.
- ~13% Umami retseptidest ei ole koostisainete taksonoomiat täidetud —
  koostisained on sel juhul artikli tekstis, mis salvestub `instructions`-välja.
- Umami ei avalda valmistusaega ega raskusastet; need jäävad `null`-iks.

---

## [0.1.0] — 2026-08-11

Esimene töötav versioon: äpp soovitab iga päev õhtusöögi ja õpib hinnangutest.

### Lisatud

- **Monorepo** npm workspaces baasil: `apps/web`, `apps/api`, `apps/scraper`,
  `packages/db`, `packages/recommender`.
- **Andmebaas** — Prisma + SQLite, mudelid `Recipe`, `Rating`, `UserProfile`.
  Lisaks plaanis kirjeldatule `Suggestion` (kasutaja + päev + retsept), ilma
  milleta ei saa täita nõuet "väldi viimase N päeva jooksul pakutud retsepte"
  ja päeva soovitus muutuks igal lehe värskendusel.
- **Rimi adapter** — Cheerio + schema.org `Recipe` JSON-LD (stabiilsem kui
  CSS-selektorid, mis jäävad varuvariandiks). Kategooriate läbimine,
  paginatsioon, 61 Rimi kategooriasildi kaardistamine meie väljadeks.
- **Scraperi CLI** — `--site`, `--category`, `--all-categories`, `--pages`,
  `--limit`, `--delay`, `--dry-run`, `--skip-details`, `--skip-existing`.
  Viisakas käitumine: robots.txt kontroll enne iga jooksu, järjestikused
  päringud 1,5 s pausiga, realistlik User-Agent. Üks vigane leht ei katkesta
  jooksu; salvestus on idempotentne `sourceUrl` peal.
- **`--check=<url>`** — uue saidi eelkontroll (plaani p. 5.1): robots.txt,
  renderdustüüp, WordPressi REST API olemasolu, JSON-LD tugi, paginatsioon.
- **Soovitaja** (`packages/recommender`) — tunnuspõhine kaalusüsteem
  (algväärtus 0.5, meeldis +0.1, ei meeldinud −0.1, piirid 0…1), skoor on
  tunnuste kaalude keskmine, ~82% valikutest top 20% hulgast ja ~18%
  "avastamiseks". Testitav ilma andmebaasita.
- **API** (Express) — `/api/recommendation`, `/api/ratings`, `/api/profile`,
  `/api/recipes`, `/api/health`. Kasutaja on `default-user`, aga kõik
  endpointid võtavad juba `?userId=`, nii et pere-profiilid ei nõua hiljem
  andmemudeli muutmist.
- **Veebiliides** (React + TS + Vite) — päeva soovitus, meeldib/ei meeldi,
  ajalugu, maitse-profiil. Nupp "Miks see soovitus?" näitab skoori ja iga
  tunnuse kaalu, nii et õppimine on nähtav. Iga retsepti juures on allikaviide.
- Testid: 10 soovitaja + 11 scraperi testi, ilma võrguühenduse ja andmebaasita.

### Parandatud

- **robots.txt mustrite sobitamine** — reegleid võrreldi ainult prefiksina kuni
  esimese tärnini. Reegel `/*add-to-cart=` (esineb Umamil, Naputoidul, Kreeta
  Maitsetel, Elusväljal) andis prefiksiks `/`, mistõttu **kogu sait loeti
  keelatuks**. Nüüd sobitatakse muster tee algusest, arvestades `*` ja `$`
  metamärke. Rimit see viga ei mõjutanud, aga oleks blokeerinud iga uue saidi.
- API teatab pordikonfliktist inimloetavalt koos vabastamiskäsuga, varasema
  käsitlemata `EADDRINUSE` stack trace'i asemel.

### Uuritud

- Kõik 20 kandidaatlehte plaani p. 5.2 nimekirjast on üle vaadatud (robots.txt,
  renderdustüüp, autoriõiguse iseloom). Peamised leiud: ainult Rimil on
  schema.org `Recipe` JSON-LD, seega ühist parserit teha ei saa; enamik Eesti
  retseptilehti on WordPressil avatud REST API-ga, mis on HTML-i parsimisest
  töökindlam.
- Jamie Oliveri leht jäetakse välja: robots.txt keelab `/partials` ja `/api`
  (just need, mida "Load more" vajab), blokeerib nimeliselt AI-roomajad ning
  sisaldab selgesõnalist õiguste reservatsiooni EL-i autoriõiguse direktiivi
  (2019/790) artikli 4 alusel.
