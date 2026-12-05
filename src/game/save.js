// Saving and loading, in localStorage. A save is plain JSON: party and storage as creature data,
// items, what the journal has recorded, story flags, where the apprentice stands and the hour.
// Three slots (2026-11-07); the active one is what the game loads at boot and what autosave writes.
// Each save carries a small summary (lead creature, area, play time) for the slot list, and can be
// exported to / imported from a .json file.
const VERSION = 1;
export const SLOTS = [1, 2, 3];
const key = (n) => `wildbond.save.${n}`;
const ACTIVE = 'wildbond.slot';

// The single save from before slots becomes slot 1.
try {
  const old = localStorage.getItem('wildbond.save');
  if (old && !localStorage.getItem(key(1))) localStorage.setItem(key(1), old);
  if (old) localStorage.removeItem('wildbond.save');
} catch { /* storage blocked */ }

// Older saves are brought up to VERSION one step at a time (save-systems playbook: keep every step
// forever - deleting one strands every save of that version). MIGRATIONS[v] turns a version-v save
// into a version-(v+1) one. None yet: version 1 is the first shipped schema.
const MIGRATIONS = {};

/**
 * Reads one stored string: { save, status }. status 'ok', 'empty' (nothing stored), 'damaged'
 * (unreadable or not a Wildbond save) or 'newer' (written by a later build - refused, never
 * half-loaded). A save without a version is version 1.
 */
function parse(raw) {
  if (!raw) return { save: null, status: 'empty' };
  let d;
  try { d = JSON.parse(raw); } catch { return { save: null, status: 'damaged' }; }
  if (!d || typeof d !== 'object') return { save: null, status: 'damaged' };
  let v = Number(d.version ?? 1);
  if (!Number.isInteger(v) || v < 1) return { save: null, status: 'damaged' };
  if (v > VERSION) return { save: null, status: 'newer' };
  try {
    while (v < VERSION) { d = MIGRATIONS[v](d); v += 1; d.version = v; }
  } catch { return { save: null, status: 'damaged' }; }
  const ok = Array.isArray(d.party) && typeof d.savedAt === 'string';
  return ok ? { save: d, status: 'ok' } : { save: null, status: 'damaged' };
}

const getRaw = (k) => { try { return localStorage.getItem(k); } catch { return null; } };

/** Slot n: its save and status; a damaged primary falls back to the backup copy ('restored'). */
function inspect(n) {
  const main = parse(getRaw(key(n)));
  if (main.status !== 'damaged') return main;
  const bak = parse(getRaw(key(n) + '.bak'));
  return bak.save ? { save: bak.save, status: 'restored' } : main;
}

const read = (n) => inspect(n).save;

/** Every slot in order: { slot, save (or null), status } - a damaged or newer slot is NOT empty. */
export function listSaves() { return SLOTS.map((n) => ({ slot: n, ...inspect(n) })); }

/** A slot's status (see listSaves). */
export function slotStatus(n = activeSlot()) { return inspect(n).status; }

/** The slot in play: the last one chosen, else the most recently saved, else 1. */
export function activeSlot() {
  let n = null;
  try { n = Number(localStorage.getItem(ACTIVE)); } catch { /* storage blocked */ }
  if (SLOTS.includes(n)) return n;
  const latest = listSaves().filter((s) => s.save).sort((a, b) => b.save.savedAt.localeCompare(a.save.savedAt))[0];
  return latest ? latest.slot : 1;
}

export function setActiveSlot(n) { try { localStorage.setItem(ACTIVE, String(n)); } catch { /* storage blocked */ } }

export function readSave() { return read(activeSlot()); }

export function writeSave(game) {
  const p = game.player.position;
  const lead = game.party[0];
  const data = {
    version: VERSION,
    savedAt: new Date().toISOString(),
    party: game.party,
    storage: game.storage,
    inventory: game.inventory,
    seen: [...game.seen],
    caught: [...game.caught],
    flags: game.flags,
    player: { x: p.x, z: p.z, facing: game.player.facing },
    hour: game.sky.hour,
    playSeconds: Math.round(game.playSeconds ?? 0),
    summary: {
      lead: lead ? { name: lead.nickname || game.roster.species(lead.speciesId).name, level: lead.level } : null,
      zone: game.field.zoneAt(p.x, p.z)?.name ?? null,
    },
  };
  const k = key(activeSlot());
  try {
    // Keep the last good save as .bak (a damaged primary falls back to it). A primary we cannot read
    // (damaged, or from a newer build) is set aside as .broken instead of being overwritten.
    const prev = localStorage.getItem(k);
    if (prev) localStorage.setItem(parse(prev).status === 'ok' ? k + '.bak' : k + '.broken', prev);
    localStorage.setItem(k, JSON.stringify(data));
    return true;
  } catch {
    return false;   // storage full or blocked: game.save() tells the player
  }
}

export function deleteSave(n) { try { for (const k of [key(n), key(n) + '.bak', key(n) + '.broken']) localStorage.removeItem(k); } catch { /* storage blocked */ } }

/** Clears the active slot (a new game in it). */
export function clearSave() { deleteSave(activeSlot()); }

/** Downloads slot n as a .json file; returns the file name. */
export function exportSave(n) {
  const data = read(n);
  if (!data) return null;
  const name = `wildbond-slot${n}-${data.savedAt.slice(0, 10)}.json`;
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return name;
}

/** Asks for a .json file and stores it in slot n; resolves true if it was a Wildbond save, 'newer' if a later build wrote it, false if not, null if cancelled. */
export function importSave(n) {
  return new Promise((resolve) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.json,application/json' });
    input.addEventListener('change', async () => {
      try {
        const { save, status } = parse(await input.files[0].text());
        if (!save) { resolve(status === 'newer' ? 'newer' : false); return; }
        deleteSave(n);
        localStorage.setItem(key(n), JSON.stringify(save));
        resolve(true);
      } catch {
        resolve(false);
      }
    });
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}
