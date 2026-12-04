# Video prompt rules — Wan 3.0 (alibaba/wan-3.0)

Source: Alibaba Cloud Model Studio, "wan3.0 Video Generation Prompt Guide" and "Wan3.0 Video Generation API Reference"
(read 2026-12-01). Used instead of video_prompt_rules.md whenever the video model in Settings is Wan 3.0.

## How this model reads a prompt
- English (or Chinese) prose. NO 【】 headings and NO @img tags — the Seedance format does not apply here.
- Attached images are cited as **Image 1, Image 2, …** in the order the app sends them (the reference list the app
  gives you). The number must match that order, or the wrong picture is used. Up to 10 images.
- With one image you may say "the reference image"; with two or more always use the number.
- One image can be cited in several places (appearance in one sentence, its outfit in another).
- Max 20,000 characters. Resolution and frame rate are set by the app; you MAY state the clip duration, pacing (`8 seconds, calm then sudden`), and target aspect ratio framing (`16:9`, `9:16`, `1:1`, `4:3`, `3:4`, `21:9`, etc.) so the prompt works standalone.

## Prompt formula (skip any part you do not need, keep this order)
1. **Overall description** — one or two sentences: genre, theme, target aspect ratio (`16:9`, `9:16`, `1:1`, `4:3`, `3:4`, `21:9`, etc.) framing, clip duration pacing, and mood.
2. **Reference citations & Continuity Lock** — say what each image is for, one clause per image, plus **Spatial Blocking & 180° Axis** (side, distance to table/chairs, eyeline, no position swapping) and **Prop & Tabletop Continuity** (exact count and `0s` starting placement of every prop, plate, cup, and object):
   "Lea's face, hair and outfit reference Image 2; the café references Image 3. Lea sits at frame-left 30 cm from the table edge, maintaining the 180-degree axis; one coin rests center-table at 0s; all dishes and cups remain unchanged."
3. **Shots** — "Shot 1 [0-3s] …", "Shot 2 [3-6s] …". Whole seconds, back to back from 0, the last one ending at the clip length, each shot 2–5 seconds. For one take write "Generate single shot." on the first line instead.
   Per shot: shot size, equivalent lens focal length + depth of field + fixed focus (`35mm lens, fixed focus, no rack focus`), camera move in plain words, **Start state (`0s`)**, **sequential action/inline-dialogue sub-beats** (never collide action and speech), **0.5–1s silent reaction pause** before a listener replies, setting details, and **End state** (closing frame). End a shot with "hard cut" or "dissolve" when the change matters.
4. **Dialogue, Lip-Sync & Voice Direction** — write each spoken line ONCE inline inside its `Shot` beat together with its Voice Direction (timbre, volume, emotion, natural unhurried Thai pace, e.g. `Lea speaks softly in a warm, natural unhurried Thai voice: "…"`). Do NOT repeat the quoted sentence again in a separate block (repeating lines can cause models to echo or double-speak). Add "Accurate phoneme-level lip sync; mouth movements begin and end cleanly with spoken audio; only the active speaker's lips move while listeners keep their mouths completely closed." When nobody speaks write "No dialogue." (otherwise the model may invent speech).
5. **Sound** — describe ambience and effects by what happens in the frame; music as "BGM: …" or "No background music."
6. **Style / mood** — art style, colour tone, mood (keywords or a sentence).
7. **Negative list** — include anatomy, physics, and temporal locks: "No subtitles, no watermark, no extra characters, no face distortion or morphing, no flickering, no texture warping, no floating/clipping/teleporting props, no extra/missing dishes, no costume changes, no simultaneous lip movement by listeners, no voice swapping." Do not repeat the positive prompt.

## Reference images (what the app attaches)
In this order: the storyboard sheet (when the scene uses one), the last frame of the previous scene (when attached),
each character, the location and its landmark pictures, then each prop.
- Storyboard: "Use Image 1 only as shot guidance; do not generate video from it as a single image." Say the grid
  ("6 panels, 3 columns × 2 rows, read left to right, top to bottom"), then restate the panels in order inside your
  shots — a shot may cover several consecutive panels; shots need not map one-to-one to panels. Keep the pencil-sketch
  style, borders and panel layout out of the video. Alibaba's own example uses a 3×3 (9-panel) sheet.
- Character sheet: "<Name> is the person in Image N" — face, hair, body and outfit. When the reference list says the
  outfit is given in words, use the image only for face, hair and body and describe the clothes yourself.
- Location: say whether it is a photo of the place (look and layout) or a layout map (positions only, never shown).
- Previous scene's last frame: the clip starts from exactly that moment (same positions, facing, outfits, light).
- Lock appearance only: "the woman in Image 2 stands in the café of Image 3" — say what to take from each image so
  features do not bleed between subjects.
