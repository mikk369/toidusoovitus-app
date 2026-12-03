# Õhtusöögi soovitusäpp

Iga päev üks õhtusöögi soovitus, mis õpib sinu hinnangutest. Retseptid kraabitakse
rimi.ee, umami.ee ja nami-nami.ee lehekülgedelt, soovitusloogika on reeglipõhine kaalusüsteem
(~15-20% pakkumistest on "avastamine").

Teostatud vastavalt failile [`toidu-app-plaan.md`](./toidu-app-plaan.md).
Muudatused: [`CHANGELOG.md`](./CHANGELOG.md).
Serverisse paigaldamine: [`DEPLOY.md`](./DEPLOY.md).

## Struktuur

```
toidu-app/
├── apps/
│   ├── web/          React + TS + Vite frontend
│   ├── api/          Express API (Prisma ei saa brauseris joosta)
│   └── scraper/      Node + TS scraper CLI (Cheerio)
├── packages/
│   ├── db/           Prisma skeem + migratsioonid + klient
│   └── recommender/  soovitusloogika (kaalud, skoorimine, avastamine)
├── scripts/          setup, deploy, andmebaasi eksport/import
├── db/               SQLite-fail (repost väljas, vt DEPLOY.md)
└── package.json      npm workspaces root
```

## Alustamine

```bash
npm install
npm run setup               # loob .env ja genereerib SESSION_SECRETi
npm run db:migrate          # loob db/toidu.db
npm run create-user -w @toidu/api -- kasutajanimi parool   # loo kasutaja
npm run scrape -- --site=rimi --category=ohtusook --pages=5
npm run dev                 # API :3001 + veeb :5173
```

Ava http://localhost:5173.

## Kasutajate haldus

Kasutajad hoitakse andmebaasis (`User` tabel). Uue kasutaja loomiseks:

```bash
npm run create-user -w @toidu/api -- <kasutajanimi> <parool>
```

Paroolid salvestatakse scrypt-räsina. `.env` failis pole enam `AUTH_USER` ega
`AUTH_PASSWORD_HASH` väärtusi — sisselogimine käib ainult andmebaasi kaudu.

Kui `npm run dev` kahte protsessi korraga ei käivita, käivita eraldi:
`npm run api` ja `npm run web`.

## Scraper

Käsitsi käivitatav, mitte cron. Kontrollib enne alustamist `robots.txt`-i,
teeb päringud järjest (vaikimisi 1,5 s pausiga), realistliku User-Agentiga.
Üks vigane leht ei katkesta jooksu. Salvestus on idempotentne `sourceUrl` peal —
uuesti jooksutamine uuendab olemasolevaid kirjeid, ei tekita duplikaate.

```bash
npm run scrape -- --help
npm run scrape -- --site=rimi --category=ohtusook
npm run scrape -- --site=rimi --all-categories
npm run scrape -- --site=umami                  # kogu Umami kataloog (513 retsepti)
npm run scrape -- --site=umami --skip-details   # kiire: ainult API, ilma juhisteta
npm run scrape -- --site=nami-nami --pages=2000 --delay=500          # kogu nami-nami (~19 000 retsepti)
npm run scrape -- --site=nami-nami --pages=2000 --delay=300 --skip-details  # kiire: ainult pealkirjad (~10 min)
npm run scrape -- --site=nami-nami --pages=100 --limit=50 --dry-run  # test
npm run scrape -- --site=rimi --category=ohtusook --pages=1 --limit=5 --dry-run
```

**Allikad:**

| `--site` | Meetod | Maht |
| --- | --- | --- |
| `rimi` | HTML + schema.org JSON-LD, kategooriate kaupa | 449 õhtusööki |
| `umami` | WordPress REST API (`/wp-json/wp/v2/recipe`) + juhised HTML-ist | 513 retsepti |
| `nami-nami` | POST-põhine AJAX (`/recipes/getRecipes`) + detailid HTML-ist | ~19 000 retsepti |

| Argument | Tähendus |
| --- | --- |
| `--check=<url>` | Uue saidi eelkontroll, vt allpool |
| `--site=<nimi>` | Adapter (praegu `rimi`) |
| `--category=<nimi>` | Üks kategooria, nt `ohtusook`, `lounasook`, `supid`, `pasta` |
| `--all-categories` | Adapteri vaikimisi kategooriad |
| `--pages=<n>` | Mitu listing-lehte maksimaalselt (vaikimisi 50) |
| `--limit=<n>` | Retseptide ülempiir kategooria kohta |
| `--delay=<ms>` | Paus päringute vahel |
| `--dry-run` | Näita tulemust, ära kirjuta andmebaasi |
| `--skip-details` | Ainult listingu andmed, alalehte ei laeta |
| `--skip-existing` | Juba salvestatud retseptid jäetakse vahele |

### Uue saidi lisamine

Kõigepealt eelkontroll (plaani p. 5.1) — robots.txt, renderdustüüp, WP REST API,
JSON-LD tugi ja paginatsioon:

```bash
npm run scrape -- --check=https://umami.ee/retseptid/
```

Seejärel implementeeri sobiv adapter (`apps/scraper/src/types.ts`) ja registreeri
see failis `apps/scraper/src/adapters/index.ts`. Põhiloogikat (`scrape.ts`)
puutuda pole vaja. Adaptereid on kaht liiki:

- **`HtmlSiteAdapter`** — `parseListingPage` / `getNextPageUrl` / `parseRecipePage`.
  Nii töötab Rimi.
- **`JsonSiteAdapter`** — `fetchPage(url)` toob korraga terve lehetäie valmis
  retsepte (nt WordPressi REST API) ja valikuline `enrichFromHtml` täiendab neid
  retsepti enda lehelt. Nii töötab Umami: 513 retsepti tuleb 11 API-päringuga,
  HTML-i kraapides kuluks 513. Nami-nami kasutab samuti seda liidest, kuna
  tema AJAX-endpoint vajab POST-päringut (mitte tavalist GET-lehekülge).

Kõik 20 kandidaatlehte on üle vaadatud — tulemused ja soovitatav järjekord on
plaani punktis 5.2. Lühidalt: ainult Rimil on schema.org `Recipe` JSON-LD, seega
iga uus adapter vajab oma selektoreid. Enamik Eesti retseptilehti on WordPressil
avatud REST API-ga (`/wp-json/wp/v2/...`), mis on HTML-i parsimisest töökindlam.

Testid ilma võrguühenduseta: `npm test -w @toidu/scraper`.

Rimi lehed on tavaline server-renderdatud HTML, seega Cheerio piisab —
Playwrightit/Puppeteeri pole vaja. Retseptide alalehtedel on schema.org
`Recipe` JSON-LD, mida parser eelistab CSS-selektoritele (stabiilsem);
selektorid on varuvariandiks alles.

## Soovitusloogika

`packages/recommender`, testitav ilma andmebaasita: `npm test -w @toidu/recommender`.

- Retseptist tuletatakse tunnused kujul `cuisine:aasia`, `mainIngredient:kana`,
  `difficulty:lihtne`, `prepTime:21-40`, `lifestyle:vegan`.
- `UserProfile.preferenceWeights` hoiab iga tunnuse kaalu, algväärtus 0.5.
- Meeldis → +0.1 (lagi 1.0), ei meeldinud → −0.1 (põrand 0.0).
- Retsepti skoor = tema tunnuste kaalude keskmine.
- Valik: ~82% ajast top 20% hulgast, ~18% ajast juhuslikult ülejäänute seast.
- Viimase 14 päeva soovitusi ja juba hinnatud retsepte ei korrata.
- Päeva soovitus on õhtusöök, seega `magustoit`, `jook` ja `suupiste` jäävad
  vaikimisi välja (tundmatu toidukorraga retseptid jäävad sisse). Umami kataloogis
  on 154 magustoitu ja 42 jooki — ilma selle filtrita pakuks äpp õhtusöögiks kooki.

Rakenduses näitab nupp "Miks see soovitus?" retsepti skoori ja iga tunnuse kaalu,
nii et süsteemi õppimine on nähtav.

## API

| Endpoint | Kirjeldus |
| --- | --- |
| `GET /api/recommendation` | Päeva soovitus (`?refresh=1` sunnib uue, `?mealType=magustoit` või `?all=1` muudab valikut) |
| `POST /api/ratings` | `{ recipeId, liked }` — salvestab hinnangu ja uuendab kaalusid |
| `GET /api/ratings` | Hinnangute ajalugu |
| `GET /api/profile` | Õpitud kaalud + statistika |
| `GET /api/recipes` | Retseptide nimekiri (`?search=`) |
| `GET /api/health` | Retseptide arv ja andmebaasi asukoht |

Kasutajad autentitakse andmebaasi `User` tabeli kaudu (scrypt-räsi).
Seanss hoitakse HMAC-allkirjastatud küpsises (30 päeva).

## Andmebaas

SQLite Prisma kaudu: `db/toidu.db` repo juures (`.env`: `DATABASE_URL="file:./db/toidu.db"`,
tee käib repo juure suhtes). Kaust `db/` on `.gitignore`-s, seega `git pull` ei
kirjuta baasi kunagi üle — ka serveris mitte.

Kraabitud retseptid kodust serverisse: `npm run db:export` teeb puhta koopia
(`db/upload/recipes.db`, ilma hinnanguteta), laed selle FTP-ga serverisse
`db/incoming.db`-ks ja seal `npm run db:import` liidab retseptid, hinnanguid
puutumata. Täpsemalt: [`DEPLOY.md`](./DEPLOY.md).
Postgresile kolimiseks piisab `schema.prisma` `provider`-i vahetusest ja uuest
migratsioonist — JSON-stringidena hoitavad väljad (`ingredients`,
`lifestyleTags`, `preferenceWeights`) saab siis päris `Json`-tüübiks teha.

`npm run db:studio` avab andmete sirvimise.

Plaani skeemile on lisatud üks mudel: `Suggestion` (kasutaja + päev + retsept).
Ilma selleta ei saa täita nõuet "väldi viimase N päeva jooksul juba pakutud
retsepte" ja päeva soovitus muutuks igal lehe värskendusel.

## Õiguslik märkus

Isiklikuks kasutamiseks. `robots.txt` lubab hetkel `/retseptid` kraapimist
(keelatud on `/admin/`, `/search?q=*`, `/checkout`, `/account`, `/cart/`) —
scraper kontrollib seda igal käivitusel ja katkestab, kui reeglid muutuvad.
Pilte ei laeta alla, viidatakse Rimi URL-idele, ja iga retsepti juures on
allikaviide.
