#!/usr/bin/env node
/**
 * Esmane seadistus serveris (ja ka uuel arvutil):
 *
 *   npm run setup -- --user=toidu --password="sinu-parool"
 *   npm run setup            # ilma paroolita: täidab ainult SESSION_SECRETi
 *
 * Loob `.env` faili `.env.example` põhjal, genereerib SESSION_SECRETi ja
 * räsib parooli. Olemasolevaid väärtusi ei kirjutata üle (v.a --force).
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { repoRoot } from './db-url.mjs';

const args = process.argv.slice(2);
const value = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const force = args.includes('--force');

const envFile = path.join(repoRoot, '.env');
const examplefile = path.join(repoRoot, '.env.example');

if (!fs.existsSync(envFile)) {
  fs.copyFileSync(examplefile, envFile);
  console.log('Loodud .env (.env.example põhjal).');
}

let text = fs.readFileSync(envFile, 'utf8');

/** Asendab või lisab rea `KEY="value"`. Tühja väärtuse kirjutab alati üle. */
function setValue(key, val) {
  const line = `${key}="${val}"`;
  const pattern = new RegExp(`^${key}=.*$`, 'm');
  const current = text.match(pattern)?.[0].slice(key.length + 1).replace(/^(['"])(.*)\1$/s, '$2');

  if (current && !force) {
    console.log(`${key}: juba täidetud, jätan puutumata.`);
    return;
  }

  text = pattern.test(text) ? text.replace(pattern, line) : `${text.trimEnd()}\n${line}\n`;
  console.log(`${key}: seatud.`);
}

setValue('SESSION_SECRET', crypto.randomBytes(32).toString('hex'));

const user = value('user');
if (user) setValue('AUTH_USER', user);

const password = value('password');
if (password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  setValue('AUTH_PASSWORD_HASH', `scrypt:${salt.toString('hex')}:${hash.toString('hex')}`);
} else {
  console.log('AUTH_PASSWORD_HASH: paroolit ei antud — lisa hiljem');
  console.log('  npm run setup -- --password="sinu-parool" --force');
}

fs.writeFileSync(envFile, text);
console.log(`\nValmis: ${envFile}`);
