/** Abiskript: `npm run hash-password -w @toidu/api -- "parool"` */
import { hashPassword } from './auth.js';

const password = process.argv[2];
if (!password) {
  console.error('Kasutus: npm run hash-password -w @toidu/api -- "sinu-parool"');
  process.exit(1);
}

console.log(`AUTH_PASSWORD_HASH="${hashPassword(password)}"`);
