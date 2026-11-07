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

const valid = (d) => d && d.version === VERSION && Array.isArray(d.party);

function read(n) {
  try {
    const raw = localStorage.getItem(key(n));
    const data = raw && JSON.parse(raw);
    return valid(data) ? data : null;
  } catch {
    return null;   // storage blocked or the save is unreadable
  }
}

/** Every slot's save (or null), in slot order. */
export function listSaves() { return SLOTS.map((n) => ({ slot: n, save: read(n) })); }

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
  try {
    localStorage.setItem(key(activeSlot()), JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

export function deleteSave(n) { try { localStorage.removeItem(key(n)); } catch { /* storage blocked */ } }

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

/** Asks for a .json file and stores it in slot n; resolves true if it was a Wildbond save, false if not, null if cancelled. */
export function importSave(n) {
  return new Promise((resolve) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.json,application/json' });
    input.addEventListener('change', async () => {
      try {
        const data = JSON.parse(await input.files[0].text());
        if (!valid(data)) { resolve(false); return; }
        localStorage.setItem(key(n), JSON.stringify(data));
        resolve(true);
      } catch {
        resolve(false);
      }
    });
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}
