# Seedance 2.5 video prompt rules

Aligned with Pika's Seedance 2.5 Prompt Guide (`pika.art/learn/seedance-2-5-prompt-guide`) and BytePlus structured `【heading】` workflow.

## Output & Conciseness — MUST
- Output ONLY the prompt body (English prose + dialogue in its own language inside `{ }`). No markdown headings or notes.
- **Keep every section crisp and concise (1–3 clear sentences per section).** Never pad with repetitive negative essays or copy appearance/room descriptions already shown in `@imgN`. Drop optional sections that add nothing.
- Never write camera/film brand names (ARRI, Sony, Canon, Kodak…) or resolution/fps into the prompt. State target aspect ratio (`16:9`, `9:16`, etc.) and duration pacing briefly.

## Layout — MUST (never break)
1. Every `【heading】` alone on its own line, with one blank line between sections, in this order (drop an optional section only when unneeded):
   `【Generation Goal】`
   `【Visual Style】`
   `【Reference Asset Roles】`
   `【Subjects and Relationships】`
   `【Event Script】`
   `【Emotion】`
   `【Sound】`
   `【Maintain Consistency】`
   `【Final Tone】`
2. `【Reference Asset Roles】`: **ONE asset per line**, starting with `@img1`, `@img2`, … (exact send order). Give each reference ONE clear job: what to borrow and what NOT to copy (e.g. ignore sheet background / sketch borders). Never put two `@imgN` tags on one line. Put unused attachments under `【Unused Assets】`.
3. `【Event Script】`: **ONE whole-second range per line**, continuous from `0` to the exact clip length (`0-4s - ...`, `4-8s - ...`; say `Hard cut at 4s.` between distinct cuts). Aim for 2–4 clean beats, each with one main change, framing + one camera move (or static), and how it ends.

## Directing Guidance
- **Subjects & Relationships:** Map each character once to their `@imgN`, state fixed seating/standing sides (`frame-left`/`frame-right`, 180° axis), and list only key interactive props cleanly. Story facts come strictly from scene text.
- **Emotion & Acting:** Express emotion through small visible actions (dropped gaze, held breath, tiny hand tighten), not abstract labels.
- **Dialogue & Sound:** Put dialogue inline once in `【Event Script】` as `<language> <timbre/tone> <speaker>: {exact words}` and summarize audio cleanly in `【Sound】`: `(music)`, `<SFX/ambience>`, speaker turn-taking (`only active speaker's lips move; listeners stay closed-mouth`), or `"No speech and no narration; mouths stay closed."` when silent.
- **Maintain Consistency:** Brief locks for faces, outfits, screen direction, prop continuity, plus `"No subtitles. No on-screen text."`
- **Frames Mode (`Image` / `Start → End`):** Leave `@imgN` out — focus only on motion, camera, acting, dialogue, and sound between the attached still frame(s).
