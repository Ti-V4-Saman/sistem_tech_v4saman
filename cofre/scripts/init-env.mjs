import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const envPath = path.resolve(process.cwd(), '.env');

if (fs.existsSync(envPath)) {
  process.stdout.write('.env local ja existe. Nenhuma alteracao realizada.\n');
  process.exit(0);
}

const sessionSecret = crypto.randomBytes(32).toString('hex');
const vaultKey = crypto.randomBytes(32).toString('hex');

const content = [
  'APP_ENV=development',
  'APP_PORT=3000',
  'APP_ORIGIN=http://localhost:5173',
  'COFRE_DB_PATH=./data/cofre.db',
  `SESSION_SECRET=${sessionSecret}`,
  `VAULT_ENCRYPTION_KEY=${vaultKey}`,
  'ALLOW_PRIVATE_DB_HOSTS=true',
  '',
].join('\n');

fs.writeFileSync(envPath, content, { encoding: 'utf8', mode: 0o600 });
process.stdout.write('.env local gerado com chaves criptograficas aleatorias (ignorado pelo Git).\n');
