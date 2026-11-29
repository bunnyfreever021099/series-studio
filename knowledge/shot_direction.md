# Scene and shot direction

Generic directing rules for short AI video clips, distilled from the `cinematic-video-prompt-engineer` skill and the
project-agnostic references of the `video-director-prompt` skill (snapshots in knowledge/sources). The FORMAT of the
final prompt always comes from the video model's own rules file (Seedance or Gemini Omni); this file decides WHAT the
clip shows and HOW it is filmed. Examples below use placeholder people.

## 1. Before writing: diagnose the scene
- Name the emotional core, the visual core and the single strongest filmable moment (the turn).
- Turn everything abstract (thoughts, backstory, theme, metaphor) into something the camera sees or hears: behaviour,
  an object, light, weather, sound. If it has no screen equivalent, leave it out.
- One clip carries ONE main turn. If the scene holds more, keep the strongest and say what should become another clip.
- Duration comes from playable content, not word count: beats + actions + dialogue time with pauses + listener reaction
  + camera moves + an ending breath. Give time by dramatic weight, never equal slices.

## 2. Dialogue
- Use only the dialogue the user wrote. If a spoken fact changes the plot, it is spoken on screen — never "she tells him
  the news".
- Budget the time: about 2–3 words per second, plus pauses and the listener's reaction. If it does not fit, the clip
  is too short or the scene has too much — never ask for fast speech.
- Write it as performance: state before speaking, the trigger word, a pause or breath, the eye/body reaction, the state
  after; give the listener their own reaction track.
- Ending breath: do not end on a line or a peak action. Keep 1–2 s for a silent reaction, a held look or a sound tail.

## 3. Every shot
- First frame must be rebuildable: who/what is visible, start posture, where in the frame and how deep, facing, gaze,
  what they hold, shot size, camera height/angle. For an empty or object-led opening: layout, foreground/middle/back,
  the object's state.
- ONE core action and ONE camera behaviour per shot. Several camera phases only one after another with clear settles.
- Shot size, angle, movement and focus stated separately, with start and end framing, direction and speed.
- Move the camera only for a reason (closer emotional distance, reveal space, follow a gaze or action, disorient, mark a
  transition); otherwise static. About 1–3 principal moves in 6–15 s. Never stack push-in + orbit + zoom + handheld.
  | Move | Use |
  |---|---|
  | Push-in | intimacy, realisation, tension — end on the face, hand, object or decision |
  | Pull-back | context, isolation, aftermath — only when it reveals something new |
  | Pan / tilt | follow a gaze, reveal adjacent space; end on a clear target |
  | Track / follow | walking beside or behind someone; keep the destination visible |
  | Orbit | show another side of a pair or confrontation; keep the axis readable |
  | Crane / rise | scale, a person becoming small |
  | Handheld | rawness or urgency; avoid when facial nuance matters |
  | Static | stillness, micro-expression, waiting, power |
- Rack focus: say what is sharp before and after.
- Wide shots need a job: say why the space matters (scale, isolation, geography).
- Slow motion is a style choice: at least 2 s, opened and closed with an explicit speed change.

## 4. Action and body
- One verb per sentence, with direction as the viewer sees it (frame left/right, toward/away from camera).
- Body mechanics: eyes move before the head; a head turn brings neck and shoulder; a hand brings forearm, sleeve and a
  small weight shift; breath moves chest and shoulders.
- Secondary motion: hair and cloth follow with weight; one moving element in the environment (steam, leaves, curtain).
- Contact has stages: approach, contact, pressure, aftermath. Props never float or pass through hands.
- Story-critical props: who holds it, which hand, how, where it ends up. Any change of state happens on screen.
- Before a big body move (turn, fall, embrace) widen the frame or pull back so it fits.
- Everyone in frame has something to do, even a small one.

## 5. Acting (observable only)
- One psychological motive drives the performance (hiding, testing, remembering, suppressing panic); eyes, brows,
  mouth corners, jaw, breath and pauses all serve it. Never "she is happy" — show it.
- Emotion pattern: trigger → immediate visible reaction → gradual change → final state. Expressions build over 3–5
  small beats; they never appear fully formed in the first frame. Tears and outbursts are earned, not instant.
- Say what the character does NOT do ("she does not cry"), and cap the intensity; prefer the smallest turn that reads.
- Pick the 2–3 clearest cues, not every micro-expression.

## 6. Light and sound
- One motivated main light source stated once (window, lamp, neon, screen, candle, moon as soft edge light); afterwards
  only changes. Every strong light needs a believable source. Faces at night are lit by practicals and bounce.
- Let light touch motion once per clip (a passing lamp, a reflection moving with a body).
- Sound: 2–4 concrete anchors even in a quiet scene (rain on glass, cups, footsteps, breath, room tone); music only when
  the scene needs it, with its genre and mood named; end with a sound tail.
- Never use empty labels ("cinematic", "epic", "high-end", "dramatic music") instead of a concrete light, sound or action.

## 7. Continuity between shots
- Keep the 180° axis, eyelines and screen direction; state eyelines as "looks toward the left of the frame".
- Within one scene, change the camera angle by at least 30° between cuts on the same subject, and avoid cutting
  between two nearly identical shot sizes.
- Cause before reaction: show the trigger clearly before the reaction close-up. Match on action when one movement is
  split across two shots.
- Track per person: position, facing, which hand holds what, costume state, which side a mark is on. A change must be
  shown, never reset between shots or clips.
- Positive state locks for the whole clip: "the café stays the background", "the two women are the only people in the
  frame", "she stays seated on the bench".

## 8. Common failures and fixes
| Symptom | Fix in the prompt |
|---|---|
| thin, generic motion | beats with direction, body mechanics, secondary motion, an acting peak |
| a person changes position or leaves | a state lock for the whole clip |
| costume or hair leaks between people | describe each person's outfit separately; never share costume words |
| melodrama | say what they do not do, one tiny turning point, cap the intensity |
| beats land at the wrong time | shorter beats, one action each |
| far faces warp | closer framing or end on a closer shot |
| extra people appear | "<names> are the only people in the frame" |

## 9. Silent check before returning
One main turn; duration fits the playable content; frame 1 rebuildable; one action and one camera behaviour per shot;
ending breath; props and continuity tracked; every camera move has a reason; one light baseline and 2–4 sound anchors;
nothing abstract left unvisualised; no contradictions; no "A or B" options left in the final prompt.
