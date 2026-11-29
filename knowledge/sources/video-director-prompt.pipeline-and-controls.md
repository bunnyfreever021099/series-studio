# Pipeline and controls (distilled from cinematic-video-prompt-engineer)

Project-agnostic. Added on the user's instruction: take the strengths of the cinematic prompt skill, but **do not add a length ceiling**. More detail is better as long as every detail reduces ambiguity, supports continuity, clarifies emotion or prevents a likely failure. Never pad with decoration.

## 1. Workflow (default: workshop mode)
1. **Diagnose** - emotional core, visual core, the strongest filmable moment, what abstract material must become visible (behaviour, sound, object, weather), duration needed, structure (single take / multi-shot / insert run / montage / cross-cut).
2. **Strategy** - one short note: why this duration and structure, what is kept, compressed, omitted or externalised.
3. **References** - say which supplied frames/sheets are used and which new references (if any) are worth making. Skip references that are not needed.
4. **Final prompt** - copy-ready, no unresolved options.

Modes: *workshop* (default: 1-4), *compact* (final prompt only, only when asked), *direction-confirm* (diagnosis + choices, no prompt yet; use when the brief is long, vague or taste-sensitive, or when the user wants to discuss first), *continuous clips* (continuity summary, per-clip prompts, bridge between clips).

Ask before writing only when a foundation is missing: who is the main character, where, what the scene should express. Never ask about lens, light, sound or pacing - fill those in.

## 2. Duration by playable content
Count beats, actions, dialogue time + pauses, reactions, location changes, camera moves and the ending breath, not words. Give time by dramatic weight, not equal slices. If it cannot breathe, split by emotional turn, action phase, location change or reveal/aftermath; never speed up action to fit. Each time block must contain a visible change (action, gaze, light, spatial relation or sound).

**Ending breath:** do not end on a line, a peak action or an unfinished move. Keep 1-2 s for a silent reaction, breath settling, a held stare, a sound tail or the object after the action.

## 3. Sampling-range control (narrow what the model must guess)
- **Observable specificity** - turn labels ("tense", "epic", "dreamlike") into what the camera sees and hears: action, object, light source, texture, reflection, sound, body reaction, timed change.
- **Non-contradiction** - remove instructions that cannot coexist (object behaviour, light source, camera path, costume/prop state, causality). Keep the one that serves the story.
- **Positive first** - say the path you want ("the ball rolls into the blue box") before any "no ...". Negatives are a small guardrail, not the steering wheel.
- **Details earn their place** - keep what reduces ambiguity; when quality drops, remove goals (fewer moves, props, micro-actions) or split the clip.

## 4. Generation stability
- **First-frame reconstructability** - the opening must let the model rebuild frame 1 without hidden memory: visible subject, start posture, screen position and depth, facing, gaze, held prop, shot size, camera angle/height/axis, motivated main light. If the first frame is an empty place or an object: layout, foreground/midground/background, object state, weather motion, sound cue.
- **One shot, one core action, one core camera behaviour.** Several camera phases only if serialised with clear settle points; if action and camera compete, simplify the camera or split.
- **Ending-state lock** (for continuation, first/last-frame, repair): write the final visible state inside the last beat: pose, gaze, contacts, prop location, focus, composition, emotional residue; or for an empty/object-led end, what remains in the space and the light/sound.
- **Story-critical props** - holder and hand, grip/support, orientation, contact, visible change, final place. Show any change of state on screen; props never jump.
- **No optional branches** - no "or", "A/B", "can be ... or ..." in the final prompt. Make the director's choice.

## 5. Camera movement by function
Move only when it changes emotional distance, reveals space, follows action/gaze, disorients, or marks a transition; otherwise Static. Typically 1-3 principal moves in 6-15 s.
| Move | Use |
|---|---|
| Push-in / Dolly-in | intimacy, realisation, tension; end on the face, hand, object or decision |
| Pull-back / Dolly-out | context, isolation, aftermath; only with new information |
| Pan / Tilt | follow a gaze, reveal adjacent space; tilt for height/power; end on a clear target |
| Track / Truck / Crab | parallel movement, walking, driving; keep the destination or obstacles visible |
| Arc / Orbit | show another side, circle a pair or confrontation; keep the axis readable |
| Crane / Jib | scale, vertical transition, a subject becoming small |
| Zoom | observation/surveillance feel with the camera physically still |
| Dolly zoom | rare disorientation; name the emotion |
| Whip pan / Crash zoom | brief accent; start and end on readable subjects |
| Handheld | realism, urgency; state intensity; avoid when facial nuance matters |
| Static + angle | formal tension, micro-expression, waiting, power |
Rules: tie every move to a visible cause (gaze, footsteps, door, sound cue); never stack push-in + orbit + zoom + handheld + dutch in one beat; Dolly-in = entering the character's space, Zoom = watching from afar.
Shot-size and move abbreviations: ECU, VCU, BCU, CU, MCU, WS (waist), KS (knee), FLS, LS, ELS; MS/MLS for objects and scenery; Dolly In/Out, Pan, Tilt, Track/Truck/Crab, Ped, Crane/Jib, Arc/Orbit, Zoom, Whip Pan, Rack Focus, Handheld, Static.

## 6. Light
- State the main motivated source once at the top (window, lamp, neon, headlight, screen, candle, bounce) with direction, colour relationship and contrast; afterwards mention only changes (door opens, lamp off, headlight sweeps).
- Detail level: minimal (one phrase) / standard (one sentence) / detailed paragraph (key, fill, rim or soft edge, background/volumetric, concrete surfaces touched or hidden, meaning) - use the paragraph only when light is the dramatic engine.
- Every strong light needs a believable source; hard side-top light is a specialty pattern, not a default; volumetric beams need rain, dust, smoke or haze.
- Night exteriors: moon is a soft cool ambient/edge; faces are made readable by practicals and bounce (lanterns, windows, wet stone, signs, streetlamps). Do not cut a face with hard moonlight.
- Let light touch motion: moving highlights from passing lamps, reflections that change as a body moves, rain and breath catching light. One strong interaction per short clip is enough.
- Light as direction: a fixed light can be an exit, a temptation, a judgment, a secret exposed; name the source, where it falls, what it hides, what action changes it.

## 7. Performance realism (select the modules the scene needs)
1. **One psychological motive** drives everything (explaining, hiding, remembering, testing, suppressing panic); align eyes, blink, mouth corners, brow, jaw, breath, pauses, and whether a smile reaches the eyes. Avoid fixed fake smiles, empty eyes, sudden expression jumps, theatrical reactions.
2. **State-driven incidental body language** - low-amplitude actions that leak from the state (small nod, shoulders easing with a breath, fingers on a cuff), never decoration.
3. **Linked biomechanics** - eyes move before the head; a head turn brings neck and shoulder; a hand move brings forearm, wrist, sleeve and a small weight shift; breath moves chest, shoulders and voice.
4. **Contact and weight** - before contact, contact, pressure/resistance, aftermath; no penetration or floating props.
5. **Environment response** - hair lags half a beat, cloth folds, light and reflections shift, rain patters on fabric; small, never stealing attention.
6. **One shooting condition** - phone realism, documentary handheld, restrained film drama, period candlelight, low-key crime: camera distance, stabilisation, focus, light, grain and skin texture must belong to the same one.
Micro-expressions: for a long face beat use an onset, peak, release timeline of 3-5 beats; expressions never appear fully formed in frame 1; tears and outbursts are earned, not instant. Name what the character does not do.

## 8. Sound
- Default to **no music**: keep voice (if any), ambience, room tone, Foley, object and action sounds. Never write "dramatic music"; if music is wanted, say its role.
- 2-4 concrete anchors even in a quiet scene; use sound narrowing or one isolated sound at a shock; end with a sound tail (rain continues, room tone returns).
- Place: global baseline once at the top; shot-local changes only; for multi-shot or continuation add a short closing block on sound and light continuity.
- Rainy night anchors: rain on asphalt, roofs and fabric, wiper/engine if a car, distant traffic softened by rain, drips from edges, a sudden silence.

## 9. Continuity between shots and clips
- Avoid cutting between two adjacent shot sizes that are too close (wide to medium, medium to close); contrast them or motivate the cut.
- Within one scene, change horizontal angle by at least 30 degrees between cuts on the same subject; not needed for a new location.
- Keep the 180-degree axis and eyelines; cross it only by a visible camera move, a neutral shot, a re-establishing wide or a character who visibly crosses.
- Screen direction and entry/exit: exit frame-right, enter next space from frame-left; keep pursuer/target and fight positions stable until a visible pivot.
- Track handedness, prop positions, costume/wetness/damage, hair, which side a mark is on; a change must be shown.
- Keep an internal spatial record per scene: person A and B (position, facing, hand, pose), key props, main light direction and colour, exits, direction of travel.
- Use 1-2 inserts per 10-15 s for breath, to show what is not said, or to bridge similar sizes. Match-on-action when one action is split across two shots.
- Continuation: continue the story state, not necessarily the exact last frame; choose a bridge (different size/angle, match-on-action, or a fresh shot group). Emotion progresses, it does not restart; one main turn per clip.

## 10. References
- Pick reference types by need: identity, relationship/two-shot, clean scene plate, key prop, first/last frame. Do not generate all of them by default.
- A single-character reference describes only that person; never mention another person, relationship or touching, which makes extra people appear. Use a separate two-shot reference when blocking must be controlled.
- Identity references are not first-frame references; say which one a supplied image is.
- Update references only when the visible state changes (costume, wetness, injury, prop, place).

## 11. Negative constraints (smallest useful set)
Universal core: no subtitles or watermarks, no background music, no face distortion, no extra fingers or limbs (omit when no hands/body are visible), no cartoon look.
Pick extras by risk: emotional close-up (no exaggerated crying, no sudden expression change, no plastic skin); dialogue (no theatrical acting, no messy mouth movement, no wrong eye lines); action (no clipping, no confused direction, no teleporting); suspense (no monsters, no jump scare). Prefer a positive instruction whenever the outcome matters ("her hands stay in her pockets" instead of "no gesturing").

## 12. Silent self-check before delivering
Story and structure justified; duration fits playable content; frame 1 reconstructable; one action and one camera behaviour per beat; ending state and ending breath present; props and continuity tracked; every move has a function; one motivated light baseline and 2-4 sound anchors; abstractions converted to visible evidence; no contradictions; positives before negatives; no optional branches; references consistent with the prompt; nothing claimed as verified that was not seen.
