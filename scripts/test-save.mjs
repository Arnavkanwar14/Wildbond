// Save robustness (save-systems playbook "Check it"): round trip, .bak fallback after a damaged
// write, a newer save refused (not empty, not overwritten), a version-less save read as version 1,
// a failed write reported. localStorage is a Map shim.   node --test scripts/test-save.mjs
import test from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
let full = false;
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => { if (full) throw new Error('QuotaExceededError'); store.set(k, String(v)); },
  removeItem: (k) => store.delete(k),
};
const S = await import('../src/game/save.js');

const game = (hp) => ({
  party: [{ speciesId: 'zephling', level: 5, hp }], storage: [], inventory: {}, seen: new Set(), caught: new Set(), flags: {},
  player: { position: { x: 1, z: 2 }, facing: 0 }, sky: { hour: 8 }, playSeconds: 60,
  roster: { species: () => ({ name: 'Zephling' }) }, field: { zoneAt: () => ({ name: 'Emberwick' }) },
});

test('round trip and .bak fallback', () => {
  store.clear(); S.setActiveSlot(1);
  assert.equal(S.writeSave(game(7)), true);
  assert.equal(S.writeSave(game(4)), true);            // the hp 7 save is now the .bak
  assert.equal(S.readSave().party[0].hp, 4);
  store.set('wildbond.save.1', '{"version": 1, "pa');   // a truncated primary
  assert.equal(S.slotStatus(1), 'restored');
  assert.equal(S.readSave().party[0].hp, 7);
  S.writeSave(game(3));                                  // the damaged primary is set aside, not lost
  assert.equal(store.get('wildbond.save.1.broken'), '{"version": 1, "pa');
  assert.equal(JSON.parse(store.get('wildbond.save.1.bak')).party[0].hp, 7);
});

test('a newer save is refused, listed, and never overwritten', () => {
  store.clear(); S.setActiveSlot(2);
  const newer = JSON.stringify({ version: 99, savedAt: 'x', party: [] });
  store.set('wildbond.save.2', newer);
  assert.equal(S.readSave(), null);
  assert.equal(S.listSaves().find((s) => s.slot === 2).status, 'newer');
  S.writeSave(game(5));
  assert.equal(store.get('wildbond.save.2.broken'), newer);
});

test('damaged with no backup is damaged, not empty; no version means 1; delete clears copies', () => {
  store.clear();
  store.set('wildbond.save.3', 'not json');
  assert.equal(S.slotStatus(3), 'damaged');
  assert.equal(S.slotStatus(1), 'empty');
  store.set('wildbond.save.1', JSON.stringify({ savedAt: '2026-01-01', party: [] }));
  assert.equal(S.slotStatus(1), 'ok');
  store.set('wildbond.save.1.bak', 'x');
  S.deleteSave(1);
  assert.equal(store.has('wildbond.save.1') || store.has('wildbond.save.1.bak'), false);
});

test('a failed write returns false', () => {
  store.clear(); S.setActiveSlot(1); full = true;
  assert.equal(S.writeSave(game(1)), false);
  full = false;
});
