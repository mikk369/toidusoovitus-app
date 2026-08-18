# Serverisse paigaldamine

Äpp jookseb serveris **ühe protsessina**: sama Node-protsess serveerib nii API-t
kui valmis ehitatud veebi. Eraldi veebiserverit pole vaja (nginx ainult siis,
kui tahad domeeni ja HTTPS-i — vt lõpust).

Retsepte **ei kraabita serveris**. Kraabid kodus, teed baasist puhta koopia ja
laed selle FTP-ga serverisse kausta `db/`.

---

## 1. Esmane paigaldus (üks kord)

```bash
mkdir -p ~/toidu && cd ~/toidu
git clone <repo-url> toidusoovitus-app
cd toidusoovitus-app

npm install
npm run setup -- --user=toidu --password="sinu-parool"   # loob .env
npm run build                                            # Prisma klient + veeb
npm run db:deploy                                        # loob db/toidu.db
```

Käivitamine pm2-ga (jääb tööle ka pärast väljalogimist ja taaskäivitust):

```bash
npm install -g pm2          # kui pm2 veel puudub
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup                 # trükib käsu, mille pead root-ina käivitama
```

Äpp on nüüd aadressil `http://<serveri-ip>:3001`.

Ilma pm2-ta (test): `npm start`.

## 2. Retseptide baas kodust serverisse

**Kodus:**

```bash
npm run scrape -- --site=umami          # kraabi nii palju kui tahad
npm run db:export                       # -> db/upload/recipes.db
```

`db:export` teeb baasist puhta koopia, kus on **ainult retseptid** — sinu
hinnangud ja õpitud maitse-kaalud jäetakse välja.

**FTP-ga:** laadi `db/upload/recipes.db` serverisse nimega

```
~/toidu/toidusoovitus-app/db/incoming.db
```

**Serveris:**

```bash
cd ~/toidu/toidusoovitus-app
npm run db:import
```

Retseptid liidetakse olemasolevasse baasi (võti on `sourceUrl`): uued lisatakse,
tuttavad uuendatakse. **Serveris antud hinnangud, õpitud kaalud ja soovituste
ajalugu jäävad puutumata**, seega seda võib teha nii tihti kui tahad.

| Käsk | Mida teeb |
| --- | --- |
| `npm run db:import` | liidab `db/incoming.db` retseptid |
| `npm run db:import -- --dry-run` | näitab, mis juhtuks, ei kirjuta |
| `npm run db:import -- --file=db/x.db` | muu sisendfail |
| `npm run db:import -- --replace` | asendab **kogu** baasi (varukoopia tehakse, hinnangud kaovad) |

## 3. Uuenduste paigaldamine

```bash
cd ~/toidu/toidusoovitus-app
npm run deploy
```

See teeb: `git pull` → `npm ci` → `npm run build` → `npm run db:deploy` →
`pm2 startOrReload`. Andmebaasi ega `.env`-i ei puutu.

## Andmebaasi asukoht

Fail on `db/toidu.db` repo juures. Kaust `db/` on `.gitignore`-s, seega
`git pull` ega `npm run deploy` ei kirjuta seda **kunagi** üle.

`.env` rida `DATABASE_URL="file:./db/toidu.db"` on repo juure suhtes, seega
sama rida töötab nii sinu arvutis kui serveris — muuta pole vaja midagi.

Varukoopia: `cp db/toidu.db db/backup-$(date +%F).db` (või tõmba FTP-ga alla).

## Nginx + HTTPS (valikuline)

```nginx
server {
    server_name toit.sinu-domeen.ee;

    location / {
        proxy_pass http://127.0.0.1:3001;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Seejärel `sudo certbot --nginx -d toit.sinu-domeen.ee`.

## Tõrkeotsing

| Sümptom | Põhjus / lahendus |
| --- | --- |
| "Veebi build puudub" logis | jooksuta `npm run build` |
| Leht avaneb, aga sisu ei tule | vaata `pm2 logs toidu-api` |
| `Port 3001 on juba kasutuses` | `pm2 delete toidu-api` või muuda porti `ecosystem.config.cjs`-is |
| Sisselogimine ei õnnestu | `npm run setup -- --password="uus" --force` ja `pm2 restart toidu-api` |
| `db:import` ei leia faili | FTP peab laadima faili täpselt kausta `db/` nimega `incoming.db` |
