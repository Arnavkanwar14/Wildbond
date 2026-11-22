// The apprentice's own actions in the live fight. OWNER: the controls agent (with data/live-controls.json).
//
// makeControls(F) returns { step(input, dt) }, called each step after commands and presses. Input
// fields it may read (all optional, absent = not pressed this step):
//   input.roll    fight time of a dodge-roll press   -> F.app.iUntil (invulnerable until), roll events
//   input.seal    fight time of a Seal Card throw    -> a catch roll on the foe (formulas.js catchChance), F.end('sealed') on a catch
//   input.recall  true when Recall was pressed       -> the creature drops its move and comes to heel (and guards)
// F.app = { at, downUntil, iUntil }: the core keeps `at` from input.apprentice and knocks him down
// (downUntil = time + cfg.controls.knockdown.seconds) when a foe zone that targets 'apprentice'
// lands on him outside his invulnerable time; a knockdown cancels the creature's move.
// The default apprentice does nothing extra.
export function makeControls(F) {
  void F;
  return {
    step() {},
  };
}
