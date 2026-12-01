# Video prompt rules — Gemini Omni Flash 1.2 (google/gemini-omni-1.2-flash)

Source: Runware docs, "Prompting" and "Reference images and videos" guides for Gemini Omni Flash 1.2
(snapshots in knowledge/sources/gemini-omni-prompting.md and gemini-omni-reference-driven-video.md).
Used instead of video_prompt_rules.md whenever the video model in Settings is Gemini Omni.

## How this model reads a prompt
- Plain English prose. NO 【】 headings, NO @img tags, NO numbered placeholders. Seedance format does not apply here.
- There is no negative prompt and no audio switch: the prompt carries every decision. Anything you leave out, the model decides.
- Do not write aspect ratio, resolution, frame rate or clip length in the prompt — the app sets them.
- Every clip has sound. With reference images attached (this app always attaches some), the clip is 3–10 seconds.

## Build every prompt from seven layers
Write them as full sentences, in this order:
1. **References** — one sentence per attached image, naming it in plain words by what it shows and saying what to keep
   (see "Reference images" below).
2. **Subject** — who is in the shot, by story name, plus only what no image shows (expression, state, what they hold).
3. **Action** — what happens, in order, concrete and physical.
4. **Setting** — where, time of day, weather; the landmarks used in this scene (only when the location has a landmark
   list — otherwise name what the location image visibly shows, never invented landmarks).
5. **Camera** — framing, angle, height and the one move of each shot.
6. **Lighting / look** — light direction and quality, palette, film look in words (never a camera or film brand name:
   the model draws brand names as logos).
7. **Audio** — music (genre + mood) or "No music", ambience and sound effects, and every spoken word quoted.
Close with the exclusions.

## Reference images (what the app attaches)
The app sends, in this order: the pencil-sketch storyboard sheet (when the scene uses one), then the main image of each
character, the location, then each prop. Up to 10 images. Each image gets ONE job and ONE sentence:
- Storyboard: "Use the pencil-sketch storyboard sheet only for the order of shots and the composition of each
  shot; do not show the sheet, its panels or its pencil-sketch style in the video." Then say how its panels (read left to
  right, top to bottom) map to the timecodes — a shot may cover several consecutive panels.
- Character: "<Name> is the <woman/man> in the character sheet with <one distinctive visible feature, e.g. waist-length
  straight black hair>; keep <her/his> face, hair and outfit." The feature tells two similar sheets apart; the name is how
  the rest of the prompt refers to the person.
- Location SHEET (isometric layout): "Use the <place> in the location sheet as the location, keeping its layout and
  landmarks; it is a layout reference, so build a real place from it rather than showing the cutaway drawing."
- Location PHOTO (a normal picture of the place): "Use the <place> in the location photo as the location; keep its look,
  layout and light." (the Runware example "Use the bathroom photo as the location"). Do not call it a sheet.
- Prop: "The <prop> is the one in the prop image; keep its shape, material and markings exactly."
Then do NOT re-describe what the images already supply (hair colour, outfit, label). Spend the words on what no image
shows: framing, action, acting, the lines and the sound.

## Shots and cuts
- Left alone, the model may cut between several shots. Decide it explicitly.
- One take: write "Single continuous shot with no scene cuts" in the same sentence as the camera move
  ("…, the camera slowly pushing in at eye level").
- Several shots: one timecode per line, back to back from 0 to the clip length, whole seconds:
  [0-3s] Wide shot …
  [3-6s] Medium close-up …
  [6-8s] …
  The last range must end exactly at the clip length. Keep shots ≥ 2 s; at most 4 shots in 10 s.
- Plain cues ("After three seconds, cut to …", "For the last two seconds, …") are fine for one or two moments inside a
  single shot.

## Dialogue and voice
- Use ONLY the dialogue the user wrote, word for word, inside double quotes, and say who says it and how:
  Lea smiles and says softly to Nina, in Thai: "มาแล้วเหรอ"
- Keep lines short enough to say naturally in the shot (about 2–3 words per second at most).
- Voiceover: "A calm female voiceover says: "…". <Person on screen> does not speak."
- Put ambience "in the background" behind speech so it does not compete.
- No dialogue written by the user → write "No dialogue." (and the characters do not speak).

## Exclusions (write them as sentences at the end)
- Always: "No subtitles. No on-screen text." (the editor adds captions later).
- "No dialogue." when nobody speaks; "No music." when the scene should be room sound only.
- Never write an exclusion that contradicts a layer you asked for (no "No dialogue" with a voiceover).

## Example (fictional placeholders — two characters, location, storyboard attached, 8 s, three shots)
Use the pencil-sketch storyboard sheet only for the order of shots and the composition of each shot; do not show the sheet, its panels or its pencil-sketch style in the video. Lea is the woman in the character sheet with waist-length straight black hair; keep her face, hair and outfit. Nina is the woman in the character sheet with shoulder-length black hair and a light blue shirt; keep her face, hair and outfit. Use the moonlit garden in the location sheet as the location, keeping its stone path, small fountain and iron gate; build a real garden from it rather than showing the cutaway drawing.
[0-3s] Wide shot at eye level from inside the garden: Nina pushes the old iron gate open and steps onto the stone path, looking around in wonder.
[3-6s] Medium shot, the camera slowly tracking beside Nina as she walks past the small fountain and slows down when she notices someone.
[6-8s] Medium close-up on Lea sitting on the stone bench, looking up from her pruning shears; she smiles and says softly to Nina, in Thai: "มาแล้วเหรอ"
Cool silver-blue moonlight from above with a warm golden rim on their hair, soft mist low over the flowers, photoreal live-action look with gentle film grain.
Audio: crickets and a light breeze in the background, the creak of the gate, footsteps on stone, a slow music-box melody with a mysterious, tender mood, Lea's voice soft and close. No subtitles. No on-screen text.

## Checklist before returning
- Every attached image has its one sentence, named in plain words; no @img, no 【】.
- Every story character in the shot is introduced by name in a reference sentence.
- Camera decided: single continuous shot, or timecodes 0 → clip length with no gaps.
- Audio layer present; all spoken words are the user's, quoted.
- Ends with the exclusions; no aspect/resolution/length; no brand names.
