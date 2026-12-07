# Scene and shot direction

Directing rules for AI video clips and agent planning, combining acting, continuity, light, sound, and camera grammar adapted from MIT-licensed `cinematic-skills` (`shot-director`, AustinZ21) alongside our existing directing references (`knowledge/sources`).
The FORMAT of the final prompt always comes from the selected video model's own rules file; this file decides WHAT the clip shows and HOW it is filmed. For deep catalogs on demand, read `camera_and_lighting.md` (22 camera moves, 9 look-alike pairs, templates, lighting setups, color palettes, pacing & cut review) and `acting_and_staging.md` (performance plans, acting repairs & spatial blocking).

## 1. Before writing: diagnose the scene
- Name the emotional core, the visual core and the single strongest filmable moment (the turn).
- Turn everything abstract (thoughts, backstory, theme, metaphor) into something the camera sees or hears: behaviour, an object, light, weather, sound. If it has no screen equivalent, leave it out.
- One clip carries ONE main turn. If the scene holds more, keep the strongest and split the rest into another clip.
- Duration comes from playable content, not word count: beats + actions + dialogue time with pauses + listener reaction + camera moves + an ending breath. Give time by dramatic weight, never equal slices.

## 1.5. Ten-Point Production Lock (MUST enforce in every video prompt)
Every video prompt — whether Reference, Image, or Start → End, and whether run inside Series Studio or copied to an external generator — MUST explicitly lock all 10 items below:
1. **Duration & Pacing:** State the clip length and budget time realistically (~1.0s per physical beat, ~0.12s per Thai character / 2–3 words per second, `0.5–1.0s` silent reaction pause between turns, and `1.0s` ending breath). Never rush speech or pack more lines than fit naturally; if the scene's duration is too tight for all actions and dialogue, keep actions minimal and note the recommended clip length in `notes`.
2. **Aspect Ratio, Lens & Focus Lock:** State the scene's target aspect ratio (e.g., `16:9`, `9:16`, `1:1`, `4:3`, `3:4`, `21:9`) and compose framing/depth for that orientation. Also specify **equivalent focal length** (e.g., `35mm` or `50mm` full-frame equivalent — no brand names), **depth of field** (naming the exact faces, hands, and props kept sharp), and **focus behavior** (`fixed focus throughout; no focus hunting or rack focus` unless scripted).
3. **Sequential Timeline & Inline Dialogue:** Separate physical action and dialogue into distinct, ordered sub-beats inside each shot, and **place the exact spoken line inline at its timestamp beat** (e.g., `0.0-1.0s: action → 1.0-2.8s: A speaks "..." → 2.8-3.3s: 0.5s silent beat → 3.3-4.5s: B replies "..."`). Never let action and dialogue collide simultaneously unless intentionally overlapping.
4. **Spatial Blocking & 180° Axis Lock:** Lock exact furniture/character geometry relative to stable landmarks at `0s`: which side of the table/counter each person occupies, chair position and distance from the table edge, body angle, and eyeline direction (`A remains frame-left 30 cm from the table edge, facing frame-right toward B; maintain consistent screen direction and the 180-degree axis — no position swapping or mirrored composition`).
5. **Prop Continuity:** Lock the exact count, `0s` starting placement, hand ownership (left/right), natural finger articulation/surface contact, and final resting position of every interactive prop (`there is exactly one coin resting flat on the table center at 0s; A slides it with her right index finger; no floating, clipping, teleporting, or morphing`).
6. **Environment & Tabletop Continuity:** Lock all background/tabletop items visible in the scene (plates, food portions, cups, utensils, lamps, decor) as fixed state (`all dishes, cups, and props on the table remain in the exact same count, portion, and position throughout unless directly touched`), plus temporal stability (`no flickering, facial morphing, texture warping, exposure shifts, or background deformation`).
7. **Reaction Timing:** Always write an explicit `0.5–1s` silent registration pause (eyes/breath/stillness) after a trigger or line ends before the partner begins speaking or acting. Never cut or reply instantaneously.
8. **Dialogue Control & Lip-Sync:** Enforce strict turn-taking and audio-mouth sync: name the exact active speaker whose lips move for each line, require **accurate phoneme-level lip synchronization** (`mouth movements begin and end cleanly with the spoken audio; no voice swapping or off-screen dialogue`), and explicitly state that every non-speaking listener keeps their mouth completely closed and silent.
9. **Voice Direction:** Direct every spoken line with concrete vocal traits: voice age/character timbre, volume (soft/normal/firm), emotional tone, and **natural unhurried Thai conversational rhythm** (no robotic or sped-up delivery).
10. **Start / End State:** Explicitly state both the opening state at `0s` (matching Panel 1 / Start Frame) and the exact closing state at the final second (matching the final Panel / End Frame) so the clip begins and ends cleanly on target.

## 2. Dialogue
- Use only the dialogue the user wrote. If a spoken fact changes the plot, speak it on screen — never summarise ("she tells him the news").
- Budget the time: about 2–3 words per second, plus pauses and the listener's reaction. If it does not fit, trim action or split clips — never ask for fast speech.
- Write it as performance: state before speaking, trigger, pause or breath, eye/body reaction, state after; give the listener an active reaction track.
- Ending breath: never cut on the last word or peak action. Keep 1–2 s for a silent reaction, held look, or sound tail.

## 3. Every shot
- First frame (**Frame 0**) is the poster/thumbnail: open on a composed frame with clear blocking (who/what, posture, placement, depth, facing, gaze, held props, shot size, angle/height) — never open on black.
- **6-part sealed camera move:** state ONE main move (two at most, joined by an explicit trigger) and seal all six parts: **(1) move name, (2) direction, (3) speed, (4) subject/target, (5) start → end framing, (6) stability & holds** (what never changes: distance, height, subject size, focal length). Never write an unsealed "pan right" or vague "cinematic camera".
- Write subject blocking alongside the camera move, or subject and camera fight or drift together.
- **Look-alike pairs (never mix):**
  - **Pan vs Truck:** Pan turns in place (head turn); Truck slides sideways (strong foreground parallax).
  - **Tilt vs Pedestal:** Tilt pitches up/down in place; Pedestal raises/lowers the whole camera with lens level.
  - **Zoom vs Dolly/Push:** Zoom changes focal length (camera fixed, image scales evenly); Dolly/Push travels through space (parallax). Only oppose both for a **dolly zoom**.
  - **Crane vs Pedestal:** Crane arcs in height + distance; Pedestal moves straight vertical.
  - **Handheld vs Gimbal:** Handheld carries footstep/breath texture; Gimbal smooths travel with natural inertia.
  - **POV vs FPV:** POV sees through a character's eyes (hands/edges, never full hero front); FPV flies an explicit route with waypoints and bank limits.
  - **Barrel roll vs Dutch angle:** Barrel roll rotates the horizon continuously; Dutch angle tilts once and holds.
  - **Long take vs Slow motion:** Long take means "single continuous shot, no cuts"; Slow motion is playback speed (≥2 s, explicit speed change).
- **Mood / Task → First-Choice Move** (default **Static** first if action/dialogue is already dense):
  | Mood / Scene task | First-choice move | Goal & guardrails |
  |---|---|---|
  | Calm, restrained, objective, dialogue | Static | Let performance and composition carry; hold frame & focal length |
  | Intimate, tender, realisation | Slow push-in | Shrink emotional distance; stop on the face/hand/decision beat |
  | Tense, pressured, suspicious pair | Slow push / small orbit / rack focus | Pick ONE; do not stack push + orbit + zoom + handheld |
  | Lonely, lost, aftermath, goodbye | Slow pull-out | Close to wide so the space swallows them; stop on symmetrical/wide frame |
  | Suspense, delayed reveal, clue | Pan / tilt / rack focus | Start on what is known or foreground blurred; settle firmly on target |
  | Sudden shock, surprise, comic beat | Whip pan / fast push / crash zoom | Snap between named start and end targets; settle cleanly |
  | Journey, walking, together | Tracking / truck | Match speed & distance; use foreground layers for parallax |
  | Awe, scale, tall structure, entrance | Tilt up / pedestal up / crane | Tilt shows height; pedestal clears foreground cover; crane opens wide space |
  | Documentary, raw, immediate urgency | Restrained handheld | Subtle footstep/breathing drift; keep faces readable |
  | Psychological shock, dread closing in | Dolly zoom | Keep head-and-shoulders size locked while background stretches/compresses |
  | Relentless real-time immersion | Single continuous long take | Route stages with explicit triggers; forbid cuts/teleporting |
- **Aspect ratio & framing:** `9:16` vertical favors tilts, pedestals, cranes, and depth staging while lateral pans/trucks feel cramped (protect top/bottom caption & UI safe zones); `16:9` and `21:9` reward lateral travel and landscape scale.

## 4. Action and body
- One verb per sentence, with direction in viewer space (`frame left/right`, `toward/away from camera`).
- Body mechanics: eyes move before the head; head turns bring neck and shoulders; a reach brings forearm and weight shift; breath moves chest and shoulders; hair and cloth lag naturally, plus one subtle environmental motion (steam, curtain, leaves).
- Contact & props: stage approach → contact → grip/weight → aftermath; state who holds each critical prop, which hand, and where it ends. Widen/pull back before large body turns, falls, or embraces. Give everyone in frame a small active task.

## 5. Acting (observable only)
- Drive performance with **objective/tactic + physical channel** (what a character tries to get from their partner or physical task — e.g. delaying departure while folding cloth, hiding panic while steadying a cup — never abstract labels like "she is sad").
- **Active listening:** a listener never waits blankly for their line; give them an observable registration beat, decision, eye/posture shift, or deliberate refusal to respond.
- Build visible emotion cleanly (`trigger → immediate physical reaction → gradual turn over 3–5 beats → final state`); state what they do NOT do and cap intensity to prevent melodrama.
- **State carryover & quiet restraint:** carry emotional and physical state across cuts (do not reset characters to neutral at 0s). Quiet/observational scenes may hold a steady wide or medium frame without forcing tears, abrupt reversals, or mandatory close-ups.

## 6. Light, color and sound
- Keep **physical lighting** distinct from **color palette/grade**:
  - **Lighting:** one motivated main light source (window, practical lamp, neon, fire, moonlight rim) stated once with direction and hard/soft contrast; add at most one timed light cue per clip (lamp click, door spill, passing headlight). Repeat the exact same light setup across storyboard/location prompts and video prompts so look stays locked.
  - **Color palette/grade:** choose palette for meaning and Mood & Tone (warm amber for intimacy/home, cold slate for distance/isolation, moody contrast for suspicion, distinct look for memory vs present).
- **Sound:** give 2–4 concrete acoustic anchors (rain on glass, ceramic clink, footsteps, breath, room tone); add music only when needed (name genre + mood) and end with a sound tail. Avoid empty fluff ("cinematic", "epic", "dramatic music").

## 7. Continuity, space and pacing
- **Scale & geography:** every wide shot needs a human/known **scale ruler** (figure, doorway, vehicle) so huge spaces read big. Establish spatial layout (subject, threat, exit) before tight cuts, and build frames in **3 depth layers** (foreground / midground / background) so motion produces parallax.
- **Screen direction & eye lines:** maintain the 180° axis and consistent travel direction across clips; change camera angle ≥30° on same-subject cuts without jumping to nearly identical shot sizes. Track position, facing, hand/prop state, and costume per person.
- **Pacing & cross-shot links:** vary shot lengths deliberately (never uniform slices), tighten toward a climax, and **hold one still/quiet beat longer than comfortable before a big reveal**. Link cuts cleanly via cause → reaction, match on action, **match cut** (shape/motion/sound), or **J/L sound bridges**.
- Positive state locks: name who stays seated, who are the only people in frame, and keep the setting fixed.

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
| flat, emotionally detached cast/place | match each person's micro-expression, gaze, posture, lighting temperature, color grade, and ambient sound directly to the scene mood |
| camera drifts or fights subject | seal start/end framing, hold a fixed distance, and write subject blocking alongside the camera move |
| zoom and dolly mixed | choose one: camera pushes forward (background parallax) or lens zooms in (camera fixed); combine opposite only for dolly zoom |
| listener waits blankly for cue | give the listener a concrete registration beat, task, or intentional stillness while the speaker talks |
| repetitive nervous gestures | remove generic emotion ticks; anchor hands/posture to the character's task or tactic |
| flat pacing / reveal feels weak | vary beat lengths, shorten into the turn, and hold a quiet beat before the reveal |
| lighting or color shifts from image to video | repeat the same physical light source direction and color palette words in both storyboard and video prompts |
| people look tiny or break perspective vs furniture | remove "small/tiny" for adults; lock realistic human-to-furniture scale & camera-distance perspective, crop excess ceiling in `9:16`, and de-emphasize extras via defocus rather than reduced physical size |

## 9. Silent check before returning
All 10 Production Locks verified: (1) Duration & pacing fit natural Thai speech (~2–3 words/s + pauses); (2) Target aspect ratio, equivalent lens focal length, depth of field, and fixed focus stated; (3) Action and inline dialogue split into sequential sub-beats; (4) Spatial blocking (side, distance to table/chairs, angle, eyeline) & 180° axis locked; (5) Interactive prop count, 0s start, hand/finger contact, and end position locked; (6) Tabletop/environment inventory & temporal stability locked (no flickering, morphing, warping, floating, or clipping); (7) Explicit `0.5–1s` silent reaction pause before replies; (8) Phoneme lip-sync & speaker-only lip movement lock (listeners' mouths closed, no voice swapping); (9) Natural Thai voice direction (timbre, volume, emotion, unhurried pace); (10) Start (`0s`) and End state match storyboard / Start-End frames; zero contradictions or unvisualised abstractions.
