# Õhtusöögi soovitusäpp — tehniline plaan

## Kokkuvõte

Äpp soovitab kasutajale iga päev õhtusöögi retsepti. Süsteem õpib kasutaja hinnangutest (meeldib / ei meeldi) ning aja jooksul pakub üha rohkem seda, mis talle meeldib, jättes ~10-20% pakkumistest "avastamiseks" (uued/erinevad retseptid).

**Stack:**
- Frontend: React + TypeScript + Vite
- Andmete kogumine: Node.js + TypeScript scraper (eraldi CLI tööriist, käivitatakse käsitsi)
- Andmebaas: SQLite (Prisma ORM-i kaudu, et hiljem saaks vahetada Postgres/MySQL vastu ilma koodi ümber kirjutamata)
- Soovitusloogika: alguses reeglipõhine kaalusüsteem, hiljem ML-kiht peale

---

## 1. Projekti struktuur

```
toidu-app/
├── apps/
│   ├── web/              # React + TS + Vite frontend
│   └── scraper/          # Node + TS scraper CLI
├── packages/
│   └── db/                # Prisma schema + migratsioonid, jagatud web ja scraperi vahel
├── package.json           # monorepo root (npm/pnpm workspaces)
└── README.md
```

Kasuta monorepo struktuuri (npm workspaces või pnpm workspaces), sest scraper ja web app jagavad sama andmebaasi skeemi ja tüüpe (Prisma genereerib TS tüübid automaatselt).

---

## 2. Andmebaasi skeem (Prisma, SQLite provider)

```prisma
model Recipe {
  id              String   @id @default(cuid())
  sourceSite      String   // nt "rimi.ee"
  sourceUrl       String   @unique
  title           String
  imageUrl        String?
  prepTimeMinutes Int?
  difficulty      String?  // "Lihtne" | "Keskmine" | "Keeruline"
  mealType        String?  // "õhtusöök" | "lõunasöök" | jne
  cuisine         String?  // "eesti" | "aasia" | "mehhiko" | "vahemeri"
  mainIngredient  String?  // "kana" | "kala" | "sealiha" jne
  lifestyleTags   String?  // JSON-array stringina: ["vegan","gluteenivaba"]
  ingredients     String?  // JSON-array stringina
  instructions    String?  // pikk tekst
  scrapedAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt

  ratings         Rating[]
}

model Rating {
  id          String   @id @default(cuid())
  recipeId    String
  recipe      Recipe   @relation(fields: [recipeId], references: [id])
  userId      String   // esialgu kõva-kooditud "default-user", hiljem päris auth
  liked       Boolean  // true = meeldis, false = ei meeldinud
  createdAt   DateTime @default(now())
}

model UserProfile {
  id                String   @id @default(cuid())
  userId            String   @unique
  preferenceWeights String   // JSON: { "cuisine:aasia": 0.8, "mainIngredient:kana": 0.6, ... }
  updatedAt         DateTime @updatedAt
}
```

Miks JSON-stringid mõne välja jaoks: SQLite ei toeta natiivselt massiive/objekte, aga Prisma + SQLite lubab need salvestada tekstina ja parsida rakenduse poolel. Postgres'i peale kolides saab need hiljem päris JSON-tüübiks teha.

---

## 3. Scraperi spetsifikatsioon

### 3.1 Üldpõhimõte — adapter-muster

Iga sait saab oma "adapteri", mis implementeerib ühise liidese. Nii saab hiljem uusi lehti lisada ilma põhiloogikat puutumata.

```typescript
interface SiteAdapter {
  siteName: string;
  listingUrls: string[];              // nt kõik kategooriad, mida läbi käia
  parseListingPage(html: string): { url: string }[];  // leiab retseptilingid lehelt
  getNextPageUrl(html: string, currentUrl: string): string | null; // paginatsioon
  parseRecipePage(html: string, url: string): ParsedRecipe;         // detailandmed
}
```

### 3.2 Rimi.ee adapter (esimene implementatsioon)

- **Listing-lehed:** `https://www.rimi.ee/retseptid/ohtusook?page=1..50` (ja teised kategooriad hiljem: hommikusook, lounasook, jne)
- **Iga listing-lehelt kraabi:** retsepti pealkiri, link, valmistusaeg, raskusaste (need on juba HTML-is nähtaval, ei vaja alalehele minekut)
- **Iga retsepti alalehelt** (eraldi päring, mõõdukas kiirus) kraabi: koostisained, valmistusjuhised, pilt, kategooria-sildid (rahvusköök, põhikomponent, elustiil — need paistavad lehe vasakul filtrimenüüs, aga iga retsepti enda leheküljel peaks olema ka "breadcrumb" või sildid)

### 3.3 Tehniline teostus

- Kasuta **Cheerio** (mitte Playwright/Puppeteer) — Rimi listing-lehed tulevad kätte tavalise HTTP GET päringuga täieliku HTML-sisuga (kontrollitud), nii et raske brauseri-emuleerimine pole vajalik. See teeb scraperi kiiremaks ja lihtsamaks.
- **Viisakas käitumine (oluline):**
  - Päringute vahel delay (nt 1-2 sekundit)
  - Realistlik User-Agent header
  - Kontrolli enne käivitamist `https://www.rimi.ee/robots.txt` — kui `/retseptid` on `Disallow`, tuleb see plaan üle vaadata
  - Ära käivita paralleelselt kümneid päringuid korraga — jooksuta järjest
- **Vearobustsus:** kui üks lehekülg ebaõnnestub, logi viga ja jätka järgmisega (ära lase kogu scrape'i katkeda ühe vea pärast)
- **Idempotentsus:** kasuta `sourceUrl` unikaalset võtit — kui retsept on juba andmebaasis, tee `upsert` (uuenda), mitte duplikaati

### 3.4 CLI käivitamine

```bash
npm run scrape -- --site=rimi --category=ohtusook
npm run scrape -- --site=rimi --all-categories
```

Käsitsi käivitatav, **mitte** cron/automaatne. Hiljem, kui tahad, saab lisada `--dry-run` lipu (näitab, mida scrapitaks, ilma andmebaasi kirjutamata).

---

## 4. Soovitusloogika (v1 — reeglipõhine)

1. Igale retseptile on tunnused (cuisine, mainIngredient, difficulty, lifestyleTags, prepTime-vahemik)
2. `UserProfile.preferenceWeights` hoiab kaalu iga tunnuse väärtuse kohta (algväärtus 0.5 kõigile)
3. Kui kasutaja hindab retsepti:
   - Meeldis → tõsta selle retsepti tunnuste kaalu (nt +0.1, ülempiiriga 1.0)
   - Ei meeldinud → langeta kaalu (nt -0.1, alampiiriga 0.0)
4. Päeva soovitus = retseptid sorteeritud kogukaalu järgi (tunnuste kaalude summa/keskmine), millest:
   - ~80-85% valitakse kõrgeima skooriga hulgast (nt top 20%)
   - ~15-20% valitakse juhuslikult ülejäänute seast ("avastamine")
5. Väldi viimase N päeva jooksul juba pakutud retseptide kordamist

See loogika elab `apps/web` sees (või eraldi `packages/recommender` paketina, kui tahad seda hiljem ka scraperi kontekstis testida).

---

## 5. ML-kiht (v2 — hiljem)

Kui reeglipõhine süsteem töötab ja andmeid (hinnanguid) on piisavalt kogunenud:
- Asenda käsitsi kaalu-uuendus mõne lihtsa õppiva mudeliga (nt logistic regression tunnuste peal, või collaborative filtering kui kasutajaid on mitu)
- See on eraldi, hilisem etapp — praeguses plaanis pole vaja ette valmistada, piisab, kui andmemudel (Rating-tabel) juba kogub vajalikku treeningandmestikku

---

## 5.1 Uue saidi lisamise protseduur

Enne iga uue `SiteAdapter`-i kirjutamist tuleb kontrollida allolevad neli punkti.
Esimesed kolm on automatiseeritud:

```bash
npm run scrape -- --check=https://naputoit.ee/retseptid/
```

Käsk kontrollib robots.txt-i, renderdustüübi, WP REST API olemasolu, JSON-LD
Recipe toe ja paginatsiooni ning annab soovituse. Neljas punkt (autoriõiguse
iseloom) jääb käsitsi hinnata.

1. **Robots.txt** — kas `Disallow` reeglid keelavad ligipääsu retseptide sektsioonile.
   NB: mustreid tuleb sobitada tee algusest ja `*`/`$` metamärke arvestades — reegel
   nagu `/*add-to-cart=` ei tähenda kogu saidi keeldu (see viga oli algselt koodis sees)
2. **Renderdustüüp** — laadi lehekülg lihtsa HTTP GET-iga (nt `curl` või `fetch`) ja vaata, kas retseptide nimekiri on juba HTML-vastuses olemas:
   - **Kui jah** (enamik WordPress-põhiseid lehti) → Cheerio piisab
   - **Kui ei** (sisu laetakse JS/AJAX kaudu — nt nami-nami.ee, kus nimekiri näitas ainult "loading" platvormihoidjaid) → tuleb kas leida sisemine API-otspunkt (vaata brauseri Network-vahekaarti) või kasutada Playwright'i
   - **Vahepealne juhtum** (nt Lidl, Jamie Oliver): esimesed ~36 retsepti on HTML-is, ülejäänud tulevad "Load more" kaudu — HTML-ist saab ainult murdosa
3. **WordPressi REST API** — kui leht on WordPressil, kontrolli `/wp-json/wp/v2/types`.
   Peaaegu kõik Eesti retseptileheküljed on WordPressil ja **REST API on avatud**, mis
   annab puhta JSON-i koos paginatsiooniga (`per_page`, `page`, `X-WP-TotalPages` päis).
   See on HTML-i parsimisest oluliselt töökindlam — CSS-selektorid lagunevad kujundusmuudatustel,
   REST API mitte. Kui saidil on eraldi retseptitüüp (nt Umamil `recipe`), kasuta
   `/wp-json/wp/v2/recipe`, muidu `/wp-json/wp/v2/posts?categories=<id>`
4. **Autoriõiguse iseloom** — kas tegu on kaupluse/tootja lehega (nt Rimi, Valio, Lidl, Anora, Tallegg — üldjuhul mõeldud avalikuks levitamiseks turunduse eesmärgil) või isikliku toidublogiga (nt Miaspiration, Kreeta Maitsed — autoriõigus rangelt autoril). Isiklikuks kasutuseks madal risk mõlemal juhul, aga blogide sisu ära kunagi avalikult taaskasuta

**Üldine leid kõigi 20 lehe kohta:** ainult Rimi väljastab schema.org `Recipe`
JSON-LD-d. Kõigil ülejäänutel on oma HTML-struktuur (Umami kasutab WP Ultimate
Recipe pluginat, Naputoit WP Recipe Makerit, Tallegg ja E-Piim omaenda malle),
seega **ühist parserit teha ei saa** — iga adapter tähendab päris tööd. Just
seetõttu tasub WordPressi-lehtedel eelistada REST API-t HTML-i parsimisele.

## 5.2 Kõigi sihtlehtede nimekiri

Kõik 20 lehte on nüüd üle vaadatud (kontrollitud 11.08.2026). Ükski robots.txt ei
keela retseptide sektsiooni.

| # | Sait | URL | Renderdus | Soovitatav meetod | Iseloom |
|---|---|---|---|---|---|
| 1 | Rimi | https://www.rimi.ee/retseptid/ohtusook | Server | ✅ **Tehtud** — Cheerio + JSON-LD, `?page=N` | Kauplus |
| 2 | Nami-Nami | https://nami-nami.ee/ | JS/AJAX | Vajab API-otspunkti või Playwrighti | Kogukond |
| 3 | Retseptid24 | https://retseptid24.ee/ | Server (WP) | Cheerio, `/page/N` | Portaal |
| 4 | Tuuli Retseptid | https://tuuliretseptid.ee/category/retseptid/ | Server (WP) | **WP REST API** `/wp-json/wp/v2/posts?categories=139` | Isiklik blogi |
| 5 | Tallegg | https://tallegg.ee/retseptid/ | Server (WP) | Cheerio — oma `.recipe__*` markup, 71 linki | Tootja |
| 6 | Fitlap | https://fitlap.ee/retseptid | JS (api.fitlap.ee) | ⚠️ Tasuline teenus — **jäta vahele** | Äriteenus |
| 7 | Perenaine | https://perenaine.ee/ | Server (WP) | WP REST API; retseptid on ajakirja sisu seas | Meediaväljaanne |
| 8 | Lidl retseptid | https://retseptid.lidl.ee/koik-retseptid | Osaline | 36/281 HTML-is, ülejäänu "Load more" — vajab API-t | Kauplus |
| 9 | Valio | https://www.valio.ee/retseptid/ | JS | ⚠️ robots.txt keelab `/api/` — **jäta vahele** | Tootja |
| 10 | Miaspiration | https://www.miaspiration.com/retseptid/ | Server (WP) | Cheerio | Isiklik blogi |
| 11 | Kreeta Maitsed | https://www.kreetamaitsed.ee/retseptid/ | Server (WP) | WP REST API; pood+blogi segamini | Isiklik blogi |
| 12 | Umami | https://umami.ee/retseptid/ | Server (WP) | ✅ **Tehtud** — WP REST API `/wp-json/wp/v2/recipe`, **513 retsepti** | Toiduportaal |
| 13 | E-Piim | https://www.epiim.ee/retseptid/ | Server (WP) | ⭐ **WP REST API** `/wp-json/wp/v2/retseptid`; HTML-is ka `.recipe_time`, `.recipe_difficulty` | Tootja |
| 14 | Balbiino | https://www.balbiino.ee/kategooriad_retseptid2/koik-retseptid/ | Server (WP) | WP REST API; magustoidud/jäätis | Tootja |
| 15 | Foodstudio | https://foodstudio.ee/tooted/recipes/ | Server (WP) | Cheerio — 241 linki ühel lehel, paginatsiooni pole | Tootja |
| 16 | Anora | https://anora.ee/retseptid | Server (Magento) | Cheerio — 183 pealkirja lehel | Tootja (joogid) |
| 17 | Retseptisahtel | https://retseptisahtel.ee/ | Server (WP) | WP REST API | Isiklik blogi |
| 18 | Naputoit | https://naputoit.ee/retseptid/ | Server (WP) | ⭐ WP REST API + **WP Recipe Maker** (struktureeritud) | Blogi + pood |
| 19 | Elusväli | https://elusvali.ee/kategooria/retseptid/ | Server (WP) | WP REST API | Pood + blogi |
| 20 | Jamie Oliver | https://www.jamieoliver.com/recipes/all | Osaline | Vt märkust allpool | Kommertsbränd (UK) |

**Soovitatav järjekord adapterite kirjutamiseks:**

1. ~~**Umami**~~ — tehtud. Kinnitust leidsid: `course`/`cuisine`/`ingredient` taksonoomiad tulevad
   `?_embed`-iga kaasa, seega koostisained saab API-st. Ainult valmistusjuhised tuleb
   retsepti lehelt juurde korjata (kaks küljendust: `.single-recipe-content` ja
   `.entry-content`). Valmistusaega ega raskusastet Umami ei avalda.
2. **E-Piim** (oma `retseptid` post type REST API-s — sama muster mis Umamil)
3. **Naputoit** (WP Recipe Maker annab koostisained ja sammud struktureeritult)
4. **Tallegg**, **Foodstudio**, **Anora** — server-renderdatud tootjalehed, madal õiguslik risk, aga iga adapter vajab oma selektoreid
5. Isiklikud blogid (Tuuli, Kreeta, Retseptisahtel, Miaspiration, Elusväli) — tehniliselt lihtsad, aga autoriõigus rangelt autoril: ainult isiklikuks kasutuseks
6. **Jäta vahele:** Fitlap (tasuline teenus), Valio (API robots-keelatud), Nami-Nami / Lidl (vajavad Playwrighti või API-uurimist ebaproportsionaalselt palju)

Kokku **20 unikaalset lehte** (kaks duplikaati algsest 20-URL-i nimekirjast eemaldatud: `tuuliretseptid.ee` ja `retseptisahtel.ee` esinesid kumbki kaks korda).

### Märkus Jamie Oliveri lehe kohta

- **Tehniline pool:** esimesed ~36 retsepti tulevad kätte tavalise HTML-vastusega (kokku lubab leht 3914 retsepti), aga edasised laetakse "Load More" nupu kaudu — see viitab AJAX/API-põhisele paginatsioonile, mida tuleb eraldi uurida (brauseri Network-vahekaardilt), mitte lihtsalt `?page=N` URL-idega.
- **Autoriõiguse/ToS pool:** see on suur kommertsbränd (Jamie Oliver Enterprises Limited) koos selgete kasutustingimustega (`jamieoliver.com/terms/`). Suurte kommertsmeedialehtede puhul on scrapimisvastased ToS-sätted tavapärasem kui väiksematel Eesti lehtedel — **enne selle lehe scrapimist tasub kasutustingimused otseselt läbi lugeda**, mitte ainult robots.txt-i kontrollida. Kuna leht on ka inglise keeles, sobib see pigem eraldi "rahvusvaheline inspiratsioon" kategooriasse, mitte samasse voogu Eesti retseptidega, kui plaanid hiljem sisu kuidagi kombineerida.

---

## 6. Õiguslik/eetiline märkus

- Kontrolli `robots.txt` enne scrape'imist
- See on isiklikuks kasutamiseks mõeldud tööriist, mitte äriline andmete taaskasutus/avaldamine
- Ära kopeeri retseptipilte ilma allikaviiteta, kui plaanid neid kunagi avalikult näidata; isiklikus äpis (ainult sinu enda kasutuses) on risk minimaalne, aga tasub meeles pidada

---

## 7. Tegevuskava Claude Code'ile (järjekord)

1. Seadista monorepo (npm/pnpm workspaces) baasstruktuuriga
2. Loo Prisma skeem + esimene migratsioon (SQLite)
3. Ehita `SiteAdapter` liides + Rimi adapter (listing-lehtede läbimine, paginatsioon)
4. Lisa retsepti-alalehe parser (koostisained, juhised, sildid)
5. Ehita CLI (`scrape` skript argumentidega saidi/kategooria valimiseks)
6. Testi väikese mahuga (1-2 lehekülge) enne täismahus käivitamist
7. Ehita React frontend: päeva soovituse vaade + "meeldib/ei meeldi" nupud
8. Ehita soovitusloogika (kaalusüsteem) `packages/recommender` paketina
9. Ühenda frontend andmebaasiga (kas otse Prisma kliendi kaudu, kui frontend jookseb serveris/Vite SSR, või väikese lokaalse API kaudu)

---

## 8. Lahtised küsimused edaspidiseks (pole praegu takistuseks)

- Kas äpp jookseb ainult lokaalselt (üks kasutaja, sinu masin) või vajab kunagi serverit/hostingut?
- Kas mitu kasutajat (pere) peaks saama eraldi profiile?
- Kuidas käib toidupiltide kuvamine — otse Rimi URL-idelt (hotlinking) või laed pildid ka alla?
