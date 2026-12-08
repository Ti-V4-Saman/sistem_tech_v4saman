import crypto from 'node:crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function normalizeBase32Secret(input: string): string | null {
  const cleaned = input.replace(/[\s-]+/g, '').toUpperCase().replace(/=+$/, '');
  if (cleaned.length < 16 || cleaned.length > 128) {
    return null;
  }
  for (const ch of cleaned) {
    if (!BASE32_ALPHABET.includes(ch)) {
      return null;
    }
  }
  return cleaned;
}

function decodeBase32(base32: string): Buffer {
  let bits = 0;
  let value = 0;
  const output: number[] = [];

  for (const ch of base32) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx < 0) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  return Buffer.from(output);
}

/**
 * Gera código TOTP RFC 6238 (6 dígitos, período 30s) quando o segredo fornecido
 * for uma chave Base32 válida (ex.: Google Authenticator / Authy).
 * Retorna null se o conteúdo for texto livre (ex.: códigos de recuperação).
 */
export function generateTotpIfValidSecret(
  rawSecret: string,
  nowMs: number = Date.now(),
): { code: string; remainingSeconds: number } | null {
  const normalized = normalizeBase32Secret(rawSecret);
  if (!normalized) {
    return null;
  }

  const key = decodeBase32(normalized);
  if (key.length < 10) {
    return null;
  }

  const stepSeconds = 30;
  const epochSeconds = Math.floor(nowMs / 1000);
  const counter = Math.floor(epochSeconds / stepSeconds);
  const remainingSeconds = stepSeconds - (epochSeconds % stepSeconds);

  const counterBuf = Buffer.alloc(8);
  counterBuf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  counterBuf.writeUInt32BE(counter >>> 0, 4);

  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = (hmac[hmac.length - 1] ?? 0) & 0x0f;
  const binary =
    (((hmac[offset] ?? 0) & 0x7f) << 24) |
    (((hmac[offset + 1] ?? 0) & 0xff) << 16) |
    (((hmac[offset + 2] ?? 0) & 0xff) << 8) |
    ((hmac[offset + 3] ?? 0) & 0xff);

  const code = String(binary % 1_000_000).padStart(6, '0');
  return { code, remainingSeconds };
}
