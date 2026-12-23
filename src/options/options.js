import { getSettings, saveSettings, coachKey, connected, MODELS, DEPTHS } from '../lib/settings.js';
import { cleanServer, serverHost, askAccess, connect, disconnect, serverStatus } from '../lib/server.js';
import { verifyKey, cleanNotes } from '../lib/coach.js';
import { clearAllGames } from '../lib/store.js';
import { isExtension } from '../lib/ext.js';
import { checkForUpdate, reloadIfUpdated, currentVersion, setUpdateBadge } from '../lib/update.js';

const $ = (id) => document.getElementById(id);

function fillSelect(el, items, valueKey, labelKey) {
  el.innerHTML = '';
  for (const it of items) {
    const o = document.createElement('option');
    o.value = String(it[valueKey]);
    o.textContent = it[labelKey];
    el.appendChild(o);
  }
}

function setResult(el, text, kind) {
  el.textContent = text;
  el.className = 'small ' + (kind === 'err' ? 'cls-blunder' : kind === 'ok' ? 'cls-best' : 'muted');
}

function readForm() {
  return {
    apiKey: $('apiKey').value.trim(),
    model: $('model').value,
    depth: Number($('depth').value),
    autoCoach: $('autoCoach').checked,
    openIn: $('openIn').value,
    checkUpdates: $('checkUpdates').checked,
    chesscomUser: $('chesscomUser').value.trim(),
    lichessUser: $('lichessUser').value.trim(),
    coachNotes: cleanNotes($('coachNotes').value),
  };
}

async function init() {
  fillSelect($('model'), MODELS, 'id', 'label');
  fillSelect($('depth'), DEPTHS, 'value', 'label');
  const s = await getSettings();
  $('apiKey').value = s.apiKey;
  $('model').value = s.model;
  $('depth').value = String(s.depth);
  $('autoCoach').checked = s.autoCoach;
  $('openIn').value = s.openIn === 'tab' ? 'tab' : 'panel';
  $('chesscomUser').value = s.chesscomUser;
  $('lichessUser').value = s.lichessUser;
  $('checkUpdates').checked = s.checkUpdates !== false;
  $('coachNotes').value = s.coachNotes || '';
  const countNotes = () => { $('notesCount').textContent = String($('coachNotes').value.length); };
  $('coachNotes').addEventListener('input', countNotes);
  countNotes();

  let saved = JSON.stringify(readForm());
  const status = $('status');
  const markDirty = () => {
    const dirty = JSON.stringify(readForm()) !== saved;
    status.textContent = dirty ? 'Unsaved changes' : '';
  };
  document.querySelectorAll('input, select, textarea').forEach((el) => el.addEventListener('input', markDirty));
  document.querySelectorAll('input[type=checkbox], select').forEach((el) => el.addEventListener('change', markDirty));

  $('save').addEventListener('click', async () => {
    const next = readForm();
    if (next.apiKey && !next.apiKey.startsWith('sk-ant-')) {
      status.textContent = "That doesn't look like an Anthropic API key (they start with sk-ant-). Saved anyway.";
    } else {
      status.textContent = 'Saved.';
    }
    const before = JSON.parse(saved);
    await saveSettings(next);
    saved = JSON.stringify(next);
    if (next.checkUpdates !== before.checkUpdates) {
      if (next.checkUpdates) checkForUpdate().then((u) => { renderUpdate(u); return setUpdateBadge(u); }).catch(() => {});
      else setUpdateBadge(null).catch(() => {});
    }
  });

  $('showKey').addEventListener('click', () => {
    const k = $('apiKey');
    const show = k.type === 'password';
    k.type = show ? 'text' : 'password';
    $('showKey').textContent = show ? 'Hide' : 'Show';
  });

  $('testKey').addEventListener('click', async () => {
    const out = $('keyResult');
    const { model } = readForm();
    const apiKey = coachKey({ ...(await getSettings()), apiKey: readForm().apiKey });
    if (!apiKey) return setResult(out, 'Enter a key first.', 'err');
    $('testKey').disabled = true;
    setResult(out, 'Checking…');
    try {
      const name = await verifyKey(apiKey, model);
      setResult(out, `Key works. ${name} is available.`, 'ok');
    } catch (e) {
      setResult(out, e.message.replace(' Check it in Settings.', ' Check that you copied the whole key.'), 'err');
    } finally {
      $('testKey').disabled = false;
    }
  });

  $('clearGames').addEventListener('click', async () => {
    if (!confirm('Delete all saved games, analyses and coach reviews? Settings are kept. This cannot be undone.')) return;
    const n = await clearAllGames();
    $('clearStatus').textContent = ` Deleted ${n} saved game${n === 1 ? '' : 's'}.`;
  });

  initUpdates().catch(() => {});
  initHub().catch(() => {});

  window.addEventListener('beforeunload', (e) => {
    if (JSON.stringify(readForm()) !== saved) e.preventDefault();
  });
}

// The coach server card: the address is typed here, never built in. See lib/server.js.
async function initHub() {
  const out = $('hubResult');
  const render = async () => {
    const s = await getSettings();
    const on = connected(s);
    $('hubOff').hidden = on;
    $('hubOn').hidden = !on;
    $('keyNote').textContent = on ? '(not used while a coach server is connected)' : '';
    $('notesHub').hidden = !on;
    if (!on) {
      $('hubServer').value = s.hubServer;
      // Connected by a version that had the address built in.
      if (s.hubToken && !s.hubServer) setResult(out, 'GrayCoach needs your server address now. Type it and press Connect once.');
      return;
    }
    $('hubHost').textContent = serverHost(s.hubServer);
    $('hubName').textContent = s.hubUser || 'your account';
    $('notesLink').href = s.hubServer + '/';
    $('hubStatus').textContent = '';
    $('hubStatus').textContent = await serverStatus(s).catch((e) => e.message || String(e));
  };
  $('hubForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!isExtension) return setResult(out, 'This only works in the installed extension.', 'err');
    let server;
    let access;
    try {
      server = cleanServer($('hubServer').value);
      access = askAccess(server); // before any await: the browser only asks during the click
    } catch (err) {
      return setResult(out, err.message, 'err');
    }
    $('hubConnect').disabled = true;
    setResult(out, 'Connecting…');
    try {
      if (!(await access)) throw new Error(`GrayCoach can't connect until you let it reach ${serverHost(server)}. Press Connect to be asked again.`);
      await connect(server);
      setResult(out, '');
      await render();
    } catch (err) {
      setResult(out, err.message || String(err), 'err');
      if (err.signIn) {
        const a = document.createElement('a');
        Object.assign(a, { href: server + '/', target: '_blank', rel: 'noopener', textContent: 'Open it' });
        out.append(' ', a);
      }
    } finally {
      $('hubConnect').disabled = false;
    }
  });
  $('hubDisconnect').addEventListener('click', async () => {
    await disconnect();
    render();
  });
  await render();
}

// While the update steps show, look every few seconds whether the updater has put the new files in.
let watching = 0;
function watchFolder(on) {
  clearInterval(watching);
  watching = on && isExtension ? setInterval(reloadIfUpdated, 3000) : 0;
}

// The Updates card: installed version, and the steps when a newer one is out.
function renderUpdate(u) {
  const newer = !!u?.newer;
  $('updSteps').hidden = !newer;
  watchFolder(newer);
  if (!newer) return;
  $('newVer').textContent = u.latest;
  $('relNotes').href = u.url;
  $('zipLink').href = u.zip || u.url;
}

async function initUpdates() {
  $('curVer').textContent = (await currentVersion()) || 'unknown';
  if (isExtension) $('reloadExt').addEventListener('click', () => chrome.runtime.reload());
  else {
    // dev page: only the extensions-page route applies
    $('reloadExt').hidden = true;
    $('reloadAlt').textContent = "Press the reload arrow ↻ on GrayCoach in your browser's extensions page.";
  }

  const out = $('checkResult');
  const lastChecked = (u) => `Last checked ${new Date(u.at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}.`;
  $('checkNow').addEventListener('click', async () => {
    const btn = $('checkNow');
    btn.disabled = true;
    setResult(out, 'Checking…');
    try {
      const u = await checkForUpdate({ force: true });
      renderUpdate(u);
      setResult(out, u.newer ? `Version ${u.latest} is out (steps above).` : `You're up to date (${u.current}).`, 'ok');
      if ($('checkUpdates').checked) await setUpdateBadge(u);
    } catch (e) {
      setResult(out, e.message || String(e), 'err');
    } finally {
      btn.disabled = false;
    }
  });

  try {
    const u = await checkForUpdate();
    renderUpdate(u);
    if (u && !u.newer) setResult(out, lastChecked(u));
    else if (!u && !$('checkUpdates').checked) setResult(out, 'Daily checks are off.');
  } catch { /* the Check now button still works */ }
  if (location.hash === '#updates') $('updates').scrollIntoView({ block: 'start' });
}

init();
