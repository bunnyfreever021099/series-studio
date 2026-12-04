# Seedance 2.5 video prompt rules

Summarised from the `sd25-pe` skill (full text: `sources/sd25-pe.SKILL.md`) plus strict prompt-style rules
that keep Seedance 2.5 output predictable.
This file is sent to the AI every time it writes a video prompt.

## Output

- Output ONLY the prompt body. No markdown headings, no code fences, no notes before or after.
- English prompt text. Dialogue stays in its own language inside `{ }` (Thai dialogue = the phonetic spelling the user wrote).
- Never write resolution, frame rate or the sound switch into the prompt. You MAY state the clip duration and target aspect ratio (e.g. `16:9`, `9:16`, `1:1`, `4:3`, `3:4`, `21:9`) in `【Generation Goal】` / `【Visual Style】` so the prompt works standalone in external generators too.
- No analysis, no reasons for changes, no model names, no keys.

## Layout — MUST (never break)

1. Every 【heading】 on its own line. One blank line between sections.
2. Sections, in this order (drop a section only if it has nothing to say):
   【Generation Goal】
   【Visual Style】
   【Reference Asset Roles】
   【Subjects and Relationships】
   【Event Script】
   【Emotion】
   【Sound】
   【Maintain Consistency】
   【Final Tone】
3. 【Reference Asset Roles】: ONE asset per line. Each line starts with its mention (`@img1`, `@img2`, …) and says exactly what to take from it and what NOT to take. Never one line for two subjects ("A and B reference @img1 and @img2" is forbidden).
4. 【Event Script】: ONE time range per line, whole seconds only, continuous and non-overlapping, starting at 0 and ending exactly at the clip length. Format: `0-4s - SHOT 1, <SHOT SIZE> ... ` and later shots say `Hard cut at 4 s.`
5. Never one long paragraph.

## Asset roles (the app numbers the assets; keep the given numbers)

- Storyboard sheet: say how many panels and the grid (e.g. "6 panels, 3 columns × 2 rows"), the reading order (left to right, top to bottom), which panels each shot covers (a shot may span several consecutive panels, e.g. "0-4s = panels 1-2"), "use it only for shot order and approximate composition", and "do not adopt its line-art style, borders, numbers or panel layout; the video is one full-frame shot at a time".
- Character sheet: "@imgN is <Name>'s character sheet: one person shown from several angles. Use it only for her/his face, hair, outfit and accessories. She/he appears as one person; the grey sheet background never appears." One sheet = one character. Never let one sheet define two characters.
- Location sheet (isometric cutaway): "@imgN is the layout reference for <place> only, not a background plate: use its architecture, materials, colours, lighting and where its landmarks are. Film it from a normal eye-level camera inside the place, never from the isometric bird's-eye view, and never show the cutaway walls." Then place people by landmark: "Lea sits on the sofa next to the window shown in @imgN".
- Location PHOTO (a normal picture of the place, the app says which): "@imgN is <place>: keep its look, architecture, materials, colours and light; frame every shot inside this place, from eye level, and it may serve as the background." Do not call it a layout sheet.
- Landmarks are optional. When the location has no landmark list, never invent named landmarks; place people by what the image visibly shows ("by the window", "at the counter", "in the doorway").
- Prop sheet: "@imgN is the <prop>: use only its shape, material and colour; there is exactly one; it belongs to <owner>."
- Every asset the app attaches has a role. Do not invent extra @img numbers. If an attached asset is not used, list it under 【Unused Assets】 right after 【Reference Asset Roles】.

## Subjects and relationships

- Name every character and map them one by one to their sheet.
- **Spatial Blocking & 180° Axis:** State fixed chair/character positions, side, distance relative to stable objects (e.g., `seated on the left side of the table, 30 cm from the edge, facing frame-right toward ...`), body angle, eyeline, and lock screen direction (`no position swapping or crossing the 180-degree axis`).
- **Prop & Tabletop Continuity Lock:** State the exact count and `0s` starting placement of every key prop and tabletop/background item (plates, food portions, cups, coins, decor) so nothing multiplies, vanishes, or shifts on its own.
- Story facts (names, relationships, events) come from the scene text only. Never turn a guess from an image into a story fact.

## Event Script

- About 3 strong beats per clip; keep each range short and simple. Merge minor events instead of adding ranges.
- Each range: shot size, equivalent lens focal length + depth of field + fixed focus (e.g. `35mm lens, moderate depth of field keeping both faces and hands sharp, fixed focus with no rack focus`), camera move, **Start state (`0s` / opening frame)**, **sequential sub-beats** (separate physical action before/after speech; place spoken lines inline at their beat), **0.5–1s silent reaction pause** before a listener replies, and **End state** (closing pose/framing matching the storyboard's end panel).
- Show the cause before the reaction.
- **Dialogue Control, Lip-Sync & Voice Direction:** `<language> <timbre/volume/emotion, natural unhurried Thai pace> <speaker>: {exact words}` written once. Only the words the user wrote — never invent full sentences. Explicitly lock phoneme-level lip sync (`mouth movements begin and end cleanly with spoken audio; only the active speaker's lips move; every listener keeps their mouth completely closed and silent; no voice swapping or off-screen dialogue`).
- Never describe a character's body parts in a sensual way (filter risk); carry allure through eyes, smile, camera.

## Sound

- Music `( )`, sound effect `< >`, dialogue `{ }`. Each line once, no per-word direction (prevents subtitles).
- No dialogue in the scene → "There is no speech and no narration; mouths stay closed."
- Always: no subtitles or on-screen text unless the scene asks for it.

## Maintain Consistency / Final Tone

- Same faces, hair, outfits, prop counts and ownership, tabletop items, place layout, and 180° screen direction across all shots.
- Anatomically natural hands and fingers with true surface contact (`no floating, clipping, teleporting, flickering, facial morphing, texture warping, or background deformation`).
- No subtitles, captions, numbers or on-screen text (incl. phone screens, book covers). No cartoon / 3D-render look when the style is photoreal.
- 【Final Tone】: one short sentence of mood.

## Visual Style — no brand names

Never write camera, lens or film brand names (ARRI, RED, Sony, Canon, Kodak, Fuji, Panavision, Cooke, Zeiss …) in any section.
Known failure: a camera brand in the look line (e.g. "ARRI 35mm look") can make video models draw that brand as a logo in the frame.
Describe the look instead: "large-format 35mm cinema camera look, natural film grain, soft highlight roll-off".
If the series Visual Style line contains a brand, rewrite that part this way and keep the rest.

## Self-check before answering

- Every 【heading】 alone on its line, blank line between sections.
- One asset per line in roles; every given asset used once or listed as unused.
- Time ranges whole seconds, 0 → clip length, continuous.
- No resolution / frame rate words (duration pacing & target aspect ratio framing allowed).
- All 10 Production Locks from `shot_direction.md` enforced (Start/End state, spatial distance, prop/tabletop lock, reaction pause, speaker-only lips, natural Thai voice).
- Dialogue exactly as written by the user.
