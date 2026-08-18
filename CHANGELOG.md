# Muudatuste logi

Kõik märkimisväärsed muudatused selles projektis.

Vorming järgib [Keep a Changelog](https://keepachangelog.com/et/1.1.0/) põhimõtteid.

---

## [Avaldamata]

### Lisatud

- **Serverisse paigaldamine ühe käsuga** ([`DEPLOY.md`](./DEPLOY.md)) — voog on nüüd
  `git clone` → `npm install` → `npm run setup` → `npm run build` → `npm run db:deploy`
  → `pm2 start ecosystem.config.cjs`. Uuendamiseks `npm run deploy`
  (`scripts/deploy.sh`: git pull → npm ci → build → migratsioonid → pm2 reload).
- **Üks protsess serveerib kogu äppi** (`apps/api/src/server.ts`) — kui
  `apps/web/dist` on olemas, serveerib API ka valmis ehitatud veebi ja annab
  tundmatute teede peale `index.html` (SPA-fallback), API-marsruute varjutamata.
  Serveris pole seega eraldi veebiserverit vaja ja `/api` päringud lähevad
  samale hostile. Arenduses käitub kõik nagu enne (Vite :5173 proksib :3001).
- **`npm run setup`** (`scripts/setup.mjs`) — loob `.env` faili `.env.example`
  põhjal, genereerib `SESSION_SECRET`-i ja räsib parooli
  (`--user=`, `--password=`, `--force`). Olemasolevaid väärtusi ei kirjutata üle.
- **`npm run db:export`** (kodus) — teeb baasist `VACUUM INTO`-ga järjepideva
  koopia `db/upload/recipes.db`, millest hinnangud, õpitud kaalud ja soovituste
  ajalugu on eemaldatud. Nii saab kraapida kodus ja tulemuse FTP-ga üles laadida.
- **`npm run db:import`** (serveris) — liidab FTP-ga laaditud `db/incoming.db`
  retseptid elavasse baasi (`upsert` võtmega `sourceUrl`), **hinnanguid, kaalusid
  ja soovituste ajalugu puutumata**. Lipud: `--dry-run`, `--file=`, `--replace`
  (asendab kogu baasi, teeb enne varukoopia).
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
- **Paroolikaitse** (`apps/api/src/auth.ts`) — üks jagatud konto, et avalikku
  URL-i leidnud võõras ei saaks toite hinnata. Väliseid teeke ei lisandunud:
  Node `crypto` teeb nii parooliräsi (scrypt, juhuslik sool) kui ka
  seansiküpsise allkirja (HMAC-SHA256). Küpsis on `httpOnly`, produktsioonis
  `secure`, kehtib 30 päeva; parooli- ja allkirjavõrdlus käivad
  `timingSafeEqual`-iga. Sisselogimiskatseid on lubatud 10 IP kohta 15 minutis.
- **Uued endpointid** `/api/me`, `/api/login`, `/api/logout`. Need
  registreeritakse enne väravat `app.use('/api', requireAuth)`, millest edasi on
  kõik ülejäänud lukus.
- **Sisselogimisvorm** veebiliideses koos "Logi välja" nupuga. 401 ükskõik
  millisest päringust viskab kasutaja vormi tagasi, nii et aegunud seanss ei
  näita katkiseid vaateid.
- **`packages/db/src/env.ts`** — loeb repo juurest `.env` faili (~20 rida, ilma
  `dotenv`-ita). Juba seatud keskkonnamuutujaid üle ei kirjutata, seega pm2 või
  süsteemi keskkond võidab alati faili. Elab `@toidu/db` sees, sest kõik
  protsessid käivad sellest paketist läbi.
- **`npm run hash-password -w @toidu/api -- "parool"`** — genereerib
  `AUTH_PASSWORD_HASH`-i väärtuse, et avatekstis parool ei peaks kuhugi jääma.
- **`.env.example`** — serveri seadistuse mall (`AUTH_USER`,
  `AUTH_PASSWORD_HASH`, `SESSION_SECRET`, `DATABASE_URL`).
- **`npm run db:deploy`** ja **`npm run db:status`** — juurpaketti lisatud
  `prisma.schema` viide, seega migratsioone saab jooksutada repo juurest ilma
  `--schema packages/db/prisma/schema.prisma` liputa. Juur on ka ainus koht,
  kust Prisma CLI leiab `.env` faili.
- **`ecosystem.config.cjs`** — pm2 seadistus (`pm2 start ecosystem.config.cjs`).
  Tee tuleb `__dirname`-ist, seega faili ei pea serveri kausta järgi muutma.
  `instances: 1`, sest SQLite kannatab ainult üht kirjutajat.

### Muudetud

- **Andmebaas kolis `packages/db/prisma/dev.db` → `db/toidu.db`** repo juurde.
  Kaust `db/` on `.gitignore`-s, seega `git pull` ega deploy ei kirjuta baasi
  kunagi üle ja FTP-ga laaditud failidel on kindel koht.
  Olemasoleva baasi saab kaasa võtta: `cp packages/db/prisma/dev.db db/toidu.db`.
- **`DATABASE_URL` suhtelised teed käivad nüüd repo juure suhtes**
  (`packages/db/src/index.ts`), seega `file:./db/toidu.db` töötab ühtmoodi
  arvutis ja serveris — absoluutseid teid `.env`-i enam vaja pole.
  Prisma CLI käib sama loogika jaoks läbi ümbrise `scripts/prisma.mjs`
  (`db:migrate`, `db:deploy`, `db:status`, `db:studio`), sest Prisma ise
  lahendaks suhtelise tee skeemi kausta suhtes.
- **`app.set('trust proxy', 'loopback')`** (`apps/api/src/server.ts`) — reverse
  proxy taga paistis iga päring tulevat aadressilt `127.0.0.1`, mistõttu
  sisselogimiskatsete piirang (10 katset 15 min jooksul IP kohta) kehtinuks
  kõigi külastajate peale korraga. `X-Forwarded-For`-i usaldatakse ainult
  loopback-aadressilt tulnud päringu puhul, st meie enda proxy'lt.
- Root `package.json`: uued skriptid `setup`, `start`, `deploy`, `db:export`,
  `db:import`.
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
- **Vaikimisi kasutaja on nüüd `toidu`** (varem `default-user`), seatav
  `AUTH_USER`-iga. Varasemad `default-user` alla salvestatud hinnangud jäävad
  andmebaasi alles, aga uue kasutaja ajaloos neid ei näe — soovi korral saab
  need üle tõsta `UPDATE Rating SET userId='toidu'` (sama `UserProfile` ja
  `Suggestion` tabelites).
- `cors` sõltuvus eemaldatud. Frontend ja API on nginxi taga sama päritolu,
  varasem `app.use(cors())` lubas aga igal võõral saidil API-t kutsuda.

### Parandatud

- **Scraper ja API võisid sattuda eri andmebaasidele.** `.env` lugemine oli
  algselt `apps/api` sees, seega ainult API nägi `DATABASE_URL`-i; scraper
  kukkus tagasi vaikimisi failile `packages/db/prisma/dev.db`. Praktikas
  tähendas see, et serveris kraabitud retseptid läksid ühte faili ja API luges
  teist — äpp oleks paistnud tühi. Loogika kolis `@toidu/db` paketti, millest
  käivad läbi kõik protsessid.

### Turvalisus

- **Kasutaja tuvastatakse ainult allkirjastatud seansiküpsisest.** Varem luges
  `userIdOf()` väärtuse päringu parameetrist või kehast
  (`?userId=` / `body.userId`), mis tähendas, et igaüks sai kirjutada suvalise
  kasutaja profiili alla või jõuda `default-user`-ini lihtsalt parameetrit ära
  jättes. Nüüd tuleb `userId` üksnes küpsisest ja päringu parameetrit ei
  usaldata.
- `/api/health` on samuti värava taga — see avaldas retseptide arvu ja
  andmebaasifaili absoluutse tee.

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
