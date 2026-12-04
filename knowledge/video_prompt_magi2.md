# MAGI-2 Reference-to-Video Prompt Rules

For `sand-ai/magi-2/reference-to-video` on WaveSpeed AI (1080p, 4–30 seconds, native synchronized audio).

## Reference Citations
- Cite attached images in send order as `@Image1`, `@Image2`, ... (never use Seedance `@img` tags).
- Cite attached audio clips (up to 5) in send order as `@Audio1`, `@Audio2`, ... in `【Reference Asset Roles】` and `【Sound】` (e.g. `@Audio1 is the character's voice reference`, `match speech tone/rhythm to @Audio1`).
- Assign one clear role per line for every attached image:
  - **Storyboard**: state clearly to use `@ImageN` only as shot/blocking guidance and not to copy its pencil-sketch style, panel borders, or layout.
  - **Previous frame**: state that the clip continues directly from `@ImageN` with matching positions, facing, outfits, and lighting.
  - **Character**: bind the character's face, hair, body, and outfit to `@ImageN` (or specify the scene outfit in words if the main sheet has different clothes).
  - **Location / Landmark / Prop**: state how `@ImageN` defines the architecture, lighting, spot details, or object shape/material.

## Structure — Seedance-style headings
Every `【heading】` on its own line, with one blank line between sections, in this order (drop a section only if it has nothing to say):
- `【Generation Goal】`: one-line summary of the clip, including target clip duration pacing and target aspect ratio (e.g. `16:9`, `9:16`, `1:1`, `4:3`, `3:4`, `21:9`) framing goal.
- `【Visual Style】`: look, lighting, equivalent lens focal length (e.g. `35mm`), depth of field, fixed focus (no focus hunting/rack focus), and target aspect ratio orientation (never write camera/film brand names like ARRI, Sony, Canon, Kodak).
- `【Reference Asset Roles】`: one asset per line starting with `@Image1`, `@Image2`, ...
- `【Subjects and Relationships】`: map every character to their `@ImageN`, state fixed **Spatial Blocking & 180° Axis** (side, distance to table/chairs, body angle, eyeline, no position swapping), and lock **Prop & Tabletop Continuity** (exact count and `0s` starting placement of every prop, dish, cup, and object in frame).
- `【Event Script】`: one whole-second range per line (`0-3s - ...`, `3-8s - ...`), continuous and non-overlapping from `0` to the exact clip length. Separate physical actions and inline dialogue into **sequential sub-beats**; explicitly write **Start state (`0s`)**, **0.5–1s silent reaction pauses** before replies, and **End state** (closing frame matching storyboard/End Frame).
- `【Emotion】`: emotional arc and observable facial/body expression cues.
- `【Sound】`: exact spoken dialogue in quotes or `{ }` (or state no speech/narration) with **Voice Direction** (timbre, volume, emotion, natural unhurried Thai conversational rhythm) and **Lip-Sync / Dialogue Control** (phoneme-level lip sync beginning and ending with spoken audio; only active speaker's lips move; listeners keep mouths closed; no voice swapping), plus foley, ambient sound, and music mood.
- `【Maintain Consistency】`: lock identities, outfits, chair/table distances, 180° screen direction, exact prop counts, tabletop/food items, natural hand/finger anatomy, surface contact, and temporal stability (`no flickering, facial morphing, texture warping, floating, clipping, or background deformation`); end with `No subtitles. No on-screen text.`
- `【Final Tone】`: one short sentence of mood.

## Limits
- Maximum 15,000 characters.
- Up to 10 reference images.
- Do not write resolution or frame rate inside the prompt (duration pacing and the target aspect ratio such as `16:9`, `9:16`, `1:1`, `4:3`, `3:4`, `21:9` may be written explicitly so the prompt works standalone).
