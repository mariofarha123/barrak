import { randomBytes, scrypt as derive, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(derive);
const options = { N: 2 ** 15, r: 8, p: 3, maxmem: 48 * 1024 * 1024 };
const verifierPattern = /^([a-f0-9]{32})\.([a-f0-9]{64})$/;
const emptySalt = Buffer.alloc(16);

export function customerPassword(value, creating) {
  if (typeof value !== 'string' || value.length > 256 || !value.trim()) return '';
  const password = value.normalize('NFC');
  const length = Array.from(password).length;
  if (length > 128 || (creating && length < 15)) return '';
  return password;
}

export async function createCustomerVerifier(password) {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, 32, options);
  return `${salt.toString('hex')}.${hash.toString('hex')}`;
}

export async function customerPasswordMatches(password, verifier) {
  const stored = typeof verifier === 'string' && verifierPattern.exec(verifier);
  const salt = stored ? Buffer.from(stored[1], 'hex') : emptySalt;
  const hash = await scrypt(password, salt, 32, options);
  return Boolean(stored && timingSafeEqual(hash, Buffer.from(stored[2], 'hex')));
}
