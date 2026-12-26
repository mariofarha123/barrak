import { randomBytes, scrypt as derive, timingSafeEqual } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { promisify } from 'node:util';

const starterPassword = 'barrak123';
const minPasswordLength = 8;
const sessionSeconds = 8 * 60 * 60;
const scrypt = promisify(derive);
const scryptOptions = { N: 2 ** 15, r: 8, p: 3, maxmem: 48 * 1024 * 1024 };
const isPassword = value => typeof value === 'string' && value.length > 0 && value.length <= 256;
const sessionToken = cookie => /(?:^|;\s*)barrak_staff=([a-f0-9]{64})(?:;|$)/.exec(cookie)?.[1];

async function passwordRecord(password, mustChangePassword) {
  const salt = randomBytes(16).toString('hex');
  const hash = (await scrypt(password, Buffer.from(salt, 'hex'), 32, scryptOptions)).toString('hex');
  return { salt, hash, mustChangePassword };
}

async function matches(password, record) {
  if (!isPassword(password)) return false;
  const hash = await scrypt(password, Buffer.from(record.salt, 'hex'), 32, scryptOptions);
  return timingSafeEqual(hash, Buffer.from(record.hash, 'hex'));
}

async function readRecord(file) {
  const record = JSON.parse(await readFile(file, 'utf8'));
  if (!/^[a-f0-9]{32}$/.test(record?.salt) || !/^[a-f0-9]{64}$/.test(record?.hash) ||
      typeof record.mustChangePassword !== 'boolean') {
    throw new Error('The server’s admin credentials file is invalid.');
  }
  return record;
}

async function loadRecord(file, starter, allowStarter) {
  let record;
  try {
    record = await readRecord(file);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    const password = starter || (allowStarter ? starterPassword : '');
    if (!isPassword(password) || password.length < minPasswordLength ||
        (password === starterPassword && !allowStarter)) {
      throw new Error('Set a strong BARRAK_STAFF_ACCESS password for the first run, or provide the existing admin credentials file.');
    }
    record = await passwordRecord(password, password === starterPassword);
    await mkdir(dirname(file), { recursive: true, mode: 0o700 });
    try {
      await writeFile(file, JSON.stringify(record), { flag: 'wx', mode: 0o600 });
    } catch (writeError) {
      if (writeError.code !== 'EEXIST') throw writeError;
      record = await readRecord(file);
    }
  }
  if (record.mustChangePassword && !allowStarter) {
    throw new Error('Change the temporary admin password on the local server before using this credentials file on a public site.');
  }
  return record;
}

async function saveRecord(file, record) {
  const temporary = `${file}.${randomBytes(12).toString('hex')}.tmp`;
  try {
    await writeFile(temporary, JSON.stringify(record), { flag: 'wx', mode: 0o600 });
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
}

export async function createStaffAuth({ file, starter, allowStarter, secure, gatewayKey }) {
  let record = await loadRecord(file, starter, allowStarter);
  const sessions = new Map();
  let attemptWindow = 0;
  let attempts = 0;
  let changingPassword = false;

  function staffCookie(token, age) {
    return `barrak_staff=${token}; Path=/api/barrak; HttpOnly; SameSite=Strict; Max-Age=${age}${secure ? '; Secure' : ''}`;
  }

  function active(token) {
    return sessions.get(token) > Date.now();
  }

  function limitReached() {
    const now = Date.now();
    if (now - attemptWindow >= 60000) {
      attemptWindow = now;
      attempts = 0;
    }
    if (attempts >= 12) return true;
    attempts += 1;
    return false;
  }

  function session(token) {
    const signedIn = active(token);
    return { signedIn, mustChangePassword: signedIn && record.mustChangePassword };
  }

  function issueSession(previous) {
    for (const token of sessions.keys()) if (!active(token)) sessions.delete(token);
    sessions.delete(previous);
    const token = randomBytes(32).toString('hex');
    sessions.set(token, Date.now() + sessionSeconds * 1000);
    return { result: session(token), cookie: staffCookie(token, sessionSeconds) };
  }

  async function request(method, args, cookie = '') {
    const token = sessionToken(cookie);
    if (method === 'staffSession') return { result: session(token) };
    if (method === 'signOutStaff') {
      sessions.delete(token);
      return { result: true, cookie: staffCookie('', 0) };
    }
    if (method === 'signInStaff') {
      if (limitReached()) return { status: 429, error: 'Wait a minute before trying again.' };
      const [username, password] = args;
      const expected = record;
      if (!(await matches(password, expected)) || username !== 'admin' || expected !== record) {
        return { status: 403, error: 'The username or password is incorrect.' };
      }
      return issueSession(token);
    }
    if (method === 'changeStaffPassword') {
      if (!active(token)) return { status: 401, error: 'Sign in as staff to continue.' };
      if (changingPassword || limitReached()) return { status: 429, error: 'Wait a moment before trying again.' };
      const [current, next] = args;
      if (!isPassword(next) || next.length < minPasswordLength || next === starterPassword || next === current || next === gatewayKey) {
        return { status: 400, error: `Choose a different password with at least ${minPasswordLength} characters.` };
      }
      changingPassword = true;
      try {
        if (!(await matches(current, record))) return { status: 403, error: 'The current password is incorrect.' };
        if (!active(token)) return { status: 401, error: 'Sign in as staff to continue.' };
        const updated = await passwordRecord(next, false);
        await saveRecord(file, updated);
        record = updated;
        sessions.clear();
        return issueSession(token);
      } finally {
        changingPassword = false;
      }
    }
    return null;
  }

  return {
    request,
    allowed: (cookie = '') => active(sessionToken(cookie)) && !record.mustChangePassword
  };
}
