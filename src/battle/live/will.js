// Your creature's own will in the live fight. OWNER: the foe-brains agent (with data/live-foes.json `will`).
//
// makeWill(F) returns hooks the core calls:
//   onZone(zone)  a new foe zone was thrown (bark a warning before a big one: F.emit({ type: 'bark', ... }))
//   onHold(dt)    a locked foe zone is out and the apprentice is NOT stepping: return a unit
//                 direction { x, z } to make the creature dash that way on its own (high Bond), or null to hold
// The default creature has no will: it barks at nothing and always holds.
export function makeWill(F) {
  void F;
  return {
    onZone() {},
    onHold() { return null; },
  };
}
