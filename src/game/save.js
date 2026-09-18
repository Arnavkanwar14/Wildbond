// Saving and loading, in localStorage. A save is plain JSON: party and storage as creature data,
// items, what the journal has recorded, story flags, where the apprentice stands and the hour.
const KEY = 'wildbond.save';
const VERSION = 1;

export function readSave() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    return data && data.version === VERSION ? data : null;
  } catch {
    return null;   // storage blocked or the save is unreadable: start fresh
  }
}

export function writeSave(game) {
  const p = game.player.position;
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
  };
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

export function clearSave() {
  try { localStorage.removeItem(KEY); } catch { /* storage blocked */ }
}
