/**
 * CLI kasutaja loomise skript.
 * Kasutus: npm run create-user -w @toidu/api -- <kasutajanimi> <parool>
 */
import { prisma } from '@toidu/db';
import { hashPassword } from './auth.js';

const [username, password] = process.argv.slice(2);

if (!username || !password) {
  console.error('Kasutus: npm run create-user -w @toidu/api -- <kasutajanimi> <parool>');
  process.exit(1);
}

if (username.length < 2 || username.length > 30) {
  console.error('Kasutajanimi peab olema 2–30 tähemärki.');
  process.exit(1);
}

if (password.length < 4) {
  console.error('Parool peab olema vähemalt 4 tähemärki.');
  process.exit(1);
}

const existing = await prisma.user.findUnique({ where: { username } });
if (existing) {
  // Update password for existing user (useful for the migrated admin account)
  await prisma.user.update({
    where: { username },
    data: { passwordHash: hashPassword(password) },
  });
  console.log(`Kasutaja "${username}" parool uuendatud.`);
} else {
  await prisma.user.create({
    data: { username, passwordHash: hashPassword(password) },
  });
  console.log(`Kasutaja "${username}" loodud.`);
}

await prisma.$disconnect();
