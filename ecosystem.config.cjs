/**
 * pm2 seadistus: `pm2 start ecosystem.config.cjs`
 *
 * Tee tuleb `__dirname`-ist, seega fail töötab ükskõik kus repo asub.
 * Saladused (DATABASE_URL, AUTH_PASSWORD_HASH, SESSION_SECRET) loeb rakendus
 * ise repo juures olevast `.env` failist — siin hoiame ainult jooksuparameetrid.
 */
module.exports = {
  apps: [
    {
      name: 'toidu-api',
      cwd: __dirname,
      script: 'npm',
      args: 'run start -w @toidu/api',
      env: {
        NODE_ENV: 'production',
        PORT: '3001',
      },
      max_restarts: 10,
      // SQLite kannatab ainult ühte kirjutajat — seega üks protsess, mitte cluster.
      instances: 1,
    },
  ],
};
