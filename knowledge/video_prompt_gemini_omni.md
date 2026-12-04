# Video prompt rules — Gemini Omni Flash 1.2 (google/gemini-omni-1.2-flash)

Source: Runware docs, "Prompting" and "Reference images and videos" guides for Gemini Omni Flash 1.2
(snapshots in knowledge/sources/gemini-omni-prompting.md and gemini-omni-reference-driven-video.md).
Used instead of video_prompt_rules.md whenever the video model in Settings is Gemini Omni.

## How this model reads a prompt
- Plain English prose. NO 【】 headings, NO @img tags, NO numbered placeholders. Seedance format does not apply here.
- There is no negative prompt and no audio switch: the prompt carries every decision. Anything you leave out, the model decides.
- Do not write resolution or frame rate in the prompt. You MAY state the clip duration pacing and target aspect ratio framing (`16:9`, `9:16`, `1:1`, `4:3`, `3:4`, `21:9`, etc.) so the prompt works standalone in external generators too.
- Every clip has sound. With reference images attached (this app always attaches some), the clip is 3–10 seconds.

## Build every prompt from seven layers
Write them as full sentences, in this order:
1. **References** — one sentence per attached image, naming it in plain words by what it shows and saying what to keep
   (see "Reference images" below).
2. **Subject, Spatial Blocking & Continuity Lock** — who is in the shot, by story name, their exact **Spatial Blocking & 180° Axis** (side, distance from table/chairs, body angle, eyeline, no position swapping), and **Prop & Tabletop Continuity** (exact count and `0s` starting placement of every interactive prop, plate, cup, and object in the scene, with natural hand/finger contact and no floating, clipping, multiplying, or vanishing).
3. **Action (Sequential Timeline, Inline Dialogue & Start/End State)** — state the opening `0s` state, separate physical actions and inline quoted dialogue into sequential beats (writing each spoken line + Voice Direction ONCE inline here; never repeating it again in Audio), include an explicit `0.5–1s` silent registration pause before any reply, and specify the exact closing End state.
4. **Setting** — where, time of day, weather; the landmarks used in this scene (only when the location has a landmark
   list — otherwise name what the location image visibly shows, never invented landmarks).
5. **Camera** — target aspect ratio framing (`16:9`, `9:16`, `1:1`, `4:3`, `3:4`, `21:9`, etc.), shot size, angle, height, equivalent lens focal length (e.g. `35mm` — no brand names), depth of field (naming exact faces/hands/props kept sharp), focus behavior (`fixed focus throughout; no focus hunting or rack focus`), and the one move of each shot.
6. **Lighting / look** — light direction and quality, palette, film look in words (never a camera or film brand name:
   the model draws brand names as logos).
7. **Audio** — music (genre + mood) or "No music", ambience and sound effects, plus the lip-sync and listener-mouth-closed locks (do NOT repeat the quoted dialogue sentences already written inline in Action).
Close with the exclusions.

## Reference images (what the app attaches)
The app sends, in this order: the pencil-sketch storyboard sheet (when the scene uses one), then the main image of each
character, the location, then each prop. Up to 10 images. Each image gets ONE job and ONE sentence:
- Storyboard: "Use the pencil-sketch storyboard sheet only for the order of shots and the composition of each
  shot; do not show the sheet, its panels or its pencil-sketch style in the video." Then say how its panels (read left to
  right, top to bottom) map to the timecodes — a shot may cover several consecutive panels.
- **Character:** ALWAYS include `<one distinctive visible feature, e.g. hair/outfit>` for EVERY character — never write just `"the character sheet for <Name>"` without a visible cue so two characters never swap:
  `"<Name> is the <woman/man> in the character sheet with <visible hair/outfit feature>; keep <her/his> face, hair and outfit."` The feature tells two similar sheets apart; the name is how the rest of the prompt refers to the person.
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

## Layout of the prompt text
- Separate every block with ONE BLANK LINE (a real paragraph break), never one run-on block. Blocks in order: references;
  Spatial Lock; overview (duration, aspect, pace, shot count, 0 s and end state); each shot on its own paragraph
  (`[0-2s] …`); setting; lighting and look; audio; exclusions.
- Inside a block use plain sentences; no markdown, bullets or headings.

## Fidelity to the storyboard (hard rules)
- **One shot per distinct camera setup.** Merge consecutive panels only when their shot size, angle and axis are identical.
  Never merge panels with different angles into one invented composition; use more shots instead (up to 4 in 10 s). Write
  "hard cut" at each change of setup, and "no cut" inside a shot.
- **Timing is per shot, not per frame.** Give each shot one whole-second range. Inside a shot, write the action as an
  ordered sequence ("first… then… finally…"). No sub-second timestamps (0.5s, 1.2s, 6.6s).
- **One Spatial Lock paragraph.** Copy the storyboard's Spatial Lock in full, in one block, right after the references:
  relative positions, sizes and heights, gaps, what is between objects, and what is cropped out of frame. Never drop items.
- **Describe facing by room geometry, not by frame direction.** Say who faces which real object (the wall, the foot of the
  bed, the balcony door), then say how the camera sees it ("seen from the room side, so the cat's face points at the
  background wall"). Never combine "faces the wall" with "faces frame-right" for the same subject; if the storyboard does,
  keep the room geometry and let the camera decide the side.
- **Reference priority.** When references disagree, add one sentence: storyboard for shot order and composition, the
  location/landmark images for layout, the character sheets for faces and outfits, the prop image for the prop.
- **Pace budget.** A 3 s shot holds at most two actions. If the last shot has more, cut or merge actions rather than speed
  them up, and keep "slow, still pace" consistent with that.
- **Focus.** Say which faces stay sharp per shot; "fixed focus" means no rack focus, so the focus plane may follow a moving subject.

## Dialogue and voice
- Use ONLY the dialogue the user wrote, word for word, inside double quotes, and direct the **Voice** concretely (timbre, volume, emotion, natural unhurried Thai conversational rhythm):
  Lea pauses for a beat, smiles softly, and says to Nina in a warm, natural unhurried Thai voice: "มาแล้วเหรอ"
- **Dialogue Control & Lip-Sync:** explicitly state `accurate phoneme-level lip synchronization; mouth movements begin and end cleanly with the spoken audio; only the active speaker's lips move while listeners keep their mouths completely closed and silent; no voice swapping or off-screen dialogue`.
- Keep lines short enough to say naturally in the shot (about 2–3 words per second at most).
- Voiceover: "A calm female voiceover says: "…". <Person on screen> does not speak."
- Put ambience "in the background" behind speech so it does not compete.
- No dialogue written by the user → write "No dialogue." (and the characters do not speak).

## Exclusions (write them as sentences at the end)
- Always: "No flickering, facial morphing, texture warping, hand/finger distortion, floating or clipping objects, exposure shifts, or background deformation. No subtitles. No on-screen text." (the editor adds captions later).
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
- Ends with the exclusions; no resolution/frame rate (duration pacing & target aspect ratio allowed); no brand names; all 10 Production Locks from `shot_direction.md` enforced.
