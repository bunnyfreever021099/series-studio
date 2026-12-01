# Video prompt rules — Wan 3.0 (alibaba/wan-3.0)

Source: Alibaba Cloud Model Studio, "wan3.0 Video Generation Prompt Guide" and "Wan3.0 Video Generation API Reference"
(read 2026-12-01). Used instead of video_prompt_rules.md whenever the video model in Settings is Wan 3.0.

## How this model reads a prompt
- English (or Chinese) prose. NO 【】 headings and NO @img tags — the Seedance format does not apply here.
- Attached images are cited as **Image 1, Image 2, …** in the order the app sends them (the reference list the app
  gives you). The number must match that order, or the wrong picture is used. Up to 10 images.
- With one image you may say "the reference image"; with two or more always use the number.
- One image can be cited in several places (appearance in one sentence, its outfit in another).
- Max 20,000 characters. Resolution, aspect ratio and clip length are set by the app; stating the length and the
  pacing in the overall description is fine ("8 seconds, calm then sudden").

## Prompt formula (skip any part you do not need, keep this order)
1. **Overall description** — one or two sentences: genre, theme, point of view, overall pacing and mood.
2. **Reference citations** — say what each image is for, one clause per image:
   "Lea's face, hair and outfit reference Image 2; the café references Image 3."
3. **Shots** — "Shot 1 [0-3s] …", "Shot 2 [3-6s] …". Whole seconds, back to back from 0, the last one ending at the
   clip length, each shot 2–5 seconds. For one take write "Generate single shot." on the first line instead.
   Per shot: shot size and lens, camera move in plain words (static, push in, pull out, orbit, handheld follow), subject,
   action and expression, setting details. End a shot with "hard cut" or "dissolve" when the change matters.
4. **Dialogue** — `Lea says: "…"` / `Nina whispers: "…"`, one line per speaker, only the words the user wrote. Add
   "Lip sync." when the mouth must match. When nobody speaks write "No dialogue." (otherwise the model may invent speech).
5. **Sound** — describe ambience and effects by what happens in the frame; music as "BGM: …" or "No background music."
6. **Style / mood** — art style, colour tone, mood (keywords or a sentence).
7. **Negative list** — only what must not appear, e.g. "No subtitles, no watermark, no extra characters, no face
   distortion, no costume changes." Do not repeat the positive prompt.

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
