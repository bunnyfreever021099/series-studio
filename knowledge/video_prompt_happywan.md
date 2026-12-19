# Video prompt rules — HappyWan Reference-to-Video (alibaba/happywan/reference-to-video)

Aligned with Pika's HappyWan Prompt Guide (`pika.art/learn/happywan-prompt-guide`) and WaveSpeed AI's `alibaba/happywan/reference-to-video` / `image-to-video` APIs (2–45s, 480p / 720p / 1080p, 6 aspect ratios, native audio + up to 50 images and 10 audio tracks).

## Core Principles — Concise, Complete, Clear
- **Do NOT pad prompts.** Long, repetitive prompts confuse the model. Short clips need only a few crisp lines.
- **Plain English prose** (or labeled blocks like `GOAL / TIMELINE / VISUAL STYLE / CONSISTENCY / AUDIO` for longer multi-shot clips). **Never** use Seedance `【】` headings or `@imgN` tags.
- **Give every reference one clear job** using `<Image 1>`, `<Image 2>`, … and `<Audio 1>`, `<Audio 2>`, … in exact send order (matching WaveSpeed Playground syntax). State what to keep AND what to ignore: `"<Image 2> is Nina (keep her face, hair and outfit; ignore its background)."` Do not re-describe looks already shown in attached images.
- **Never write camera brand names** (ARRI, Sony, Canon, Kodak, Leica…) and never write resolution or fps into the prompt.

## Structure (Story → Beats → Look → Sound → Rules)
Put reference roles first when attachments are present:
1. **References (1 concise sentence each, if attached):**
   - **Storyboard (`<Image 1>`):** `"<Image 1> is the storyboard sheet for shot order and framing only; keep its sketch style and borders out of the video."`
   - **Character:** `"<Image N> is <Name> (keep face, hair and outfit; ignore sheet background)."` (If outfit is text-only, say `"<Image N> is <Name>'s face and hair only; wear <outfit>."`)
   - **Location:** `"<Image N> is the <place> location (keep layout and lighting)"` — or for isometric sheets `"layout reference only, filmed from eye level."`
   - **Previous frame:** `"<Image N> is the previous scene's final frame: continue smoothly from that exact moment."`
   - **Audio:** `"<Audio N> is <Name>'s voice timbre"` / `"recorded dialogue line"` / `"rain ambience"` / `"music track."`
2. **Story (1 sentence):** Clip length, aspect framing, genre/feel, and what changes from start to end.
3. **Timed Beats (`0-4s:` / `Shot 1 [0-4s]:` / `00:00-00:04 Shot 1:`):**
   - Whole seconds from `0` to clip length (`2–6s` per beat works best). Give each beat **one main action**, **one camera move** (or static), and **how the beat ends** so the next beat picks up seamlessly.
   - For a continuous single shot, write `"One continuous take, no cuts."` before describing the camera path.
   - Show emotion through small observable actions (`dropped gaze`, `held breath`, `slight pause`), and keep physical actions grounded (where weight/hands land).
4. **Look (1 line):** Overall style, key light source/direction, color palette (only add what references do not already show).
5. **Sound (1–2 lines):** Name who speaks, language, and delivery + quoted line cleanly (short lines with a brief pause between speakers; never repeat lines in multiple sections). Pair with `<Audio N>` if attached. Then Foley, ambience, and music timing — or `"No dialogue."` / `"No music."`
   - **MV / Singing with `<Audio 1>`:** When `<Audio 1>` is a master song/vocal track, state `"Play <Audio 1> verbatim 0-Ns at original tempo and mix as the sole soundtrack and vocal"` + `"Do not generate new music or spoken dialogue"`, and use `sings / lip-syncs to <Audio 1>` instead of `speaks`.
6. **Rules (1–2 sentences):** What must stay constant (cast, clothes, screen side, key prop count — e.g. `"Only Lea speaks; Nina keeps her mouth closed."`) + `"No subtitles. No on-screen text."`

## Frames Mode (`Image` and `Start → End`)
When using `alibaba/happywan/image-to-video` (`Image` or `Start → End`), the attached still image(s) already define the subject, setting, and visual style.
- **Leave `<Image N>` tags out** — describe **ONLY** what moves (breath, breeze, eye turn, gesture), **one camera move** (or `static shot`), timing (`0-Ns` or continuous), spoken dialogue (or `No dialogue.`), sound, and `No subtitles. No on-screen text.`

## Example (Concise Reference-to-Video, 10s)
```text
<Image 1> is shot guidance only (ignore borders and sketch lines). <Image 2> is Nina (face, hair, ivory outfit). <Image 3> is the café (eye-level interior). <Audio 1> sets Nina's calm voice timbre.

A 10-second vertical 9:16 romantic drama beat: Nina looks up from her book at a morning café window.
0-4s: Medium shot, static camera. Nina reads quietly by the window, brass lamp warm on her left, morning daylight behind her; she pauses mid-page as footsteps approach.
4-10s: Slow push-in to a medium close-up. After a brief beat, Nina looks toward camera-left with a faint, calm smile and says gently in Thai matching <Audio 1>: "มาแล้วเหรอ". Hold on her warm gaze.
Look: Natural live-action 35mm feel, soft desaturated warm daylight.
Sound: Quiet café room tone, subtle page turn, no background music. Only Nina speaks; no other voices.
Rules: Keep Nina seated frame-right and her open book on the walnut table throughout. No subtitles. No on-screen text.
```
