# Video prompt rules — Wan 3.0 (alibaba/wan-3.0)

Aligned with Pika's Wan 3.0 Prompt Guide (`pika.art/learn/wan-3-0-prompt-guide`) and Alibaba Model Studio's Wan 3.0 API reference (up to 30s, 480p / 720p / 1080p, up to 10 reference images).

## Core Principles — Concise, Complete, Clear
- **Do NOT pad prompts.** Long, repetitive prompts or long negative-keyword essays confuse the model. Keep prompts tight, vivid, and under 3,500 chars whenever possible (API limit 20,000 chars).
- **English prose only.** NO `【】` headings and NO `@img` tags.
- **Cite attached images as `Image 1`, `Image 2`, …** in send order (each gets ONE clear job: what to keep and what to ignore). With one image, `"the reference image"` or `Image 1` works; keep active speaking characters concise (ideally ≤ 2).
- **Never write camera brand names** (ARRI, Sony, Canon, Kodak…) or resolution/fps into the prompt.

## Structure (Overview → References → Shots → Audio → Style → Consistency)
1. **Overview (1–2 sentences):** Target aspect framing (`16:9`, `9:16`, etc.), clip length/pacing, and the core story beat.
2. **References (1 crisp sentence per attached `Image N`):**
   - **Storyboard:** `"Use Image 1 only as shot guidance; do not show its sketch style, borders or panel layout."`
   - **Character:** `"Image N is <Name> (keep face, hair and outfit; ignore sheet background)."`
   - **Location:** `"Image N is <place> (keep layout, materials and light)."` (Add `"film at eye level"` if isometric sheet.)
   - **Previous frame:** `"Image N is the previous scene's final frame; open directly from it."`
3. **Shots (`Shot 1 [0-4s]:` or `0-4s:`):**
   - Whole seconds from `0` to clip length (`2–5s` per shot). Give each beat **one clear action**, **framing + one camera move** (or static), and where the shot settles.
   - To avoid unwanted cuts, write `"Generate a single shot, one continuous take."` explicitly.
   - Show emotion through observable behaviour (gaze, breath, posture), and lock key spatial positions/props once.
4. **Audio:** Name voice (speaker, language, emotion, pace, timbre) + quoted line once (`"..."`), sound effects (object + action), ambience, and music mood (say when music starts/stops). Explicitly write `"No dialogue."` / `"No background music."` if unwanted so Wan does not invent them. With 2+ speakers, state turn-taking and that listeners keep mouths closed.
5. **Style & Rules (1–2 sentences):** Light, palette, film look (no brands), what stays consistent, and end cleanly with `"No subtitles. No on-screen text."`

## Frames Mode (`Image` and `Start → End`)
The still image(s) already define the subject, setting, and style — **omit `Image N` tags** and describe ONLY movement (breath, hair/cloth breeze, eye/hand motion, speed), camera (`static shot` or one move), and sound.

## Example (Concise Format, 8s)
```text
Generate an 8-second, 16:9 drama scene with subtle natural film grain: Nina enters a quiet morning book café and spots Lea reading by the window.
Use Image 1 only as shot guidance (no sketch lines or borders). Image 2 is Nina (face, hair, outfit). Image 3 is Lea (face, hair, outfit). Image 4 is the sunlit café interior.
Shot 1 [0-4s]: Medium wide shot, gentle handheld follow from the doorway. Nina steps inside holding her canvas tote and pauses mid-step, glancing frame-left toward the window.
Shot 2 [4-8s]: Hard cut to medium close-up, static 35mm framing on Lea by the window. Lea turns one page of her book, briefly lifts her eyes, and says softly in calm Thai: "มาแล้วเหรอ". Hold on her gaze.
Audio: Quiet café room tone, soft footsteps, page turn; no background music. Only Lea speaks; Nina keeps her mouth closed.
Consistency: Keep the same cast, outfits, and café layout throughout. No subtitles. No on-screen text.
```
