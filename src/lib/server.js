// The coach server: an optional site that runs the Claude coach for its own accounts, so the player doesn't
// need an API key. No address is built in. The player types it in Settings, and the browser asks for access to
// that one site. Connecting gets a token from it with the sign-in the player already has there; GrayCoach never
// sees the password.
import { getSettings, saveSettings } from './settings.js';

export const EXAMPLE = 'https://coach.example.com';
const TOKEN = /^gch_[0-9a-f]{64}$/;
const isLocal = (h) => h === 'localhost' || h === '127.0.0.1';

/** Tidies a typed address ("coach.example.com" gets https://), or throws saying what's wrong. */
export function cleanServer(input) {
  let s = String(input ?? '').trim();
  if (!s) throw new Error(`Type the server address first, like ${EXAMPLE}`);
  if (!/^[a-z][a-z\d+.-]*:\/\//i.test(s)) s = 'https://' + s;
  let u;
  try { u = new URL(s); } catch { throw new Error(`That isn't a web address. Type one like ${EXAMPLE}`); }
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && isLocal(u.hostname))) throw new Error('The address has to start with https://');
  if (!/^[a-z\d-]+(\.[a-z\d-]+)*$/i.test(u.hostname) || (!u.hostname.includes('.') && !isLocal(u.hostname))) {
    throw new Error(`That isn't a web address. Type one like ${EXAMPLE}`);
  }
  if (u.username || u.password) throw new Error('Leave the user name and password out of the address.');
  return (u.origin + u.pathname).replace(/\/+$/, '');
}

export const serverHost = (s) => { try { return new URL(s).host; } catch { return String(s || ''); } };
const accessPattern = (s) => { const u = new URL(s); return `${u.protocol}//${u.hostname}/*`; };

/** Asks the browser for access to the server. Call it straight from a click, before any await. */
export const askAccess = (server) => chrome.permissions.request({ origins: [accessPattern(server)] });

const dropAccess = (server) => chrome.permissions.remove({ origins: [accessPattern(server)] }).catch(() => {});

/** Gets a token from the server and saves it. The error has .signIn when the player isn't signed in there. */
export async function connect(server) {
  let r;
  try {
    r = await fetch(`${server}/api/coach/token`, {
      method: 'POST', credentials: 'include', cache: 'no-store', headers: { 'content-type': 'application/json' }, body: '{}',
    });
  } catch {
    throw new Error(`Couldn't reach ${serverHost(server)}. Check the address and your connection.`);
  }
  const d = await r.json().catch(() => null);
  if (r.status === 401) throw Object.assign(new Error(`Sign in on ${serverHost(server)} first, then press Connect again.`), { signIn: true });
  if (r.ok ? !TOKEN.test(d?.token || '') : typeof d?.error !== 'string') throw new Error(`${serverHost(server)} isn't a GrayCoach server. Check the address.`);
  if (!r.ok) throw new Error(d.error);
  const before = await getSettings();
  await saveSettings({ hubServer: server, hubToken: d.token, hubUser: String(d.username || '').slice(0, 40) });
  if (before.hubServer && accessPattern(before.hubServer) !== accessPattern(server)) await dropAccess(before.hubServer);
}

/** Forgets the token here and on the server, and gives up access to the site. The address stays filled in. */
export async function disconnect() {
  const s = await getSettings();
  await saveSettings({ hubToken: '', hubUser: '' });
  if (!s.hubServer) return;
  // If the server can't be reached the token still stops working here.
  if (s.hubToken) await fetch(`${s.hubServer}/api/coach/token`, { method: 'DELETE', headers: { 'x-api-key': s.hubToken } }).catch(() => {});
  await dropAccess(s.hubServer);
}

/** One line about the connection: today's use, or what's wrong. */
export async function serverStatus(s) {
  const r = await fetch(`${s.hubServer}/api/coach/status`, { headers: { 'x-api-key': s.hubToken } });
  const d = await r.json();
  if (!r.ok) throw new Error(d.error?.message || `${serverHost(s.hubServer)} said ${r.status}.`);
  const ai = d.ai || {};
  if (!d.claude) return "The server doesn't have Claude set up yet.";
  if (ai.enabled === false) return 'AI is turned off for this account.';
  return ai.limit ? `${ai.used} of ${ai.limit} AI uses today.` : '';
}
