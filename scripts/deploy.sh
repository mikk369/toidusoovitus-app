#!/usr/bin/env bash
#
# Uuendab serveris jooksva äpi. Käivita repo juurest:
#
#   npm run deploy
#
# Sammud: git pull -> sõltuvused -> Prisma klient + veebi build -> migratsioonid
# -> pm2 restart. Andmebaasi (db/) ega .env-i ei puutu.
set -euo pipefail

cd "$(dirname "$0")/.."
echo "==> $(pwd)"

if [ -d .git ]; then
  echo "==> git pull"
  git pull --ff-only
fi

echo "==> sõltuvused"
if [ -f package-lock.json ]; then
  npm ci
else
  npm install
fi

echo "==> build (Prisma klient + veeb)"
npm run build

echo "==> andmebaasi migratsioonid"
npm run db:deploy

if command -v pm2 >/dev/null 2>&1; then
  echo "==> pm2 restart"
  pm2 startOrReload ecosystem.config.cjs --update-env
  pm2 save
else
  echo "pm2 puudub — käivita äpp käsitsi: npm start"
fi

echo "==> valmis"
