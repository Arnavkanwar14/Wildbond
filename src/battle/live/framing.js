// The live fight's camera framing, as a pure function. OWNER: the controls agent (with data/live-camera.json).
//
// frame(s, cfg, dt) -> { yaw, pitch, distance } or null (null = keep today's behaviour in liveMode.frame()).
//   s = { apprentice: {x,z}, ally: {x,z,rad}, foe: {x,z,rad}, zones: F.view().zones,
//         cam: { yaw, pitch, distance }, lookAgo: seconds since the mouse last turned the camera,
//         reduced: the "reduced camera motion" setting }
//   cfg = data/live-camera.json
// Yaw follows the follow camera's convention (src/actors/followCamera.js): the camera sits behind
// the apprentice at yaw, looking along it. The mouse always wins: while lookAgo is small, return null.
export function frame(s, cfg, dt) {
  void s; void cfg; void dt;
  return null;
}
