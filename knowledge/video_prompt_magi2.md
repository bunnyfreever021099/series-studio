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
- `【Generation Goal】`: one-line summary of the clip.
- `【Visual Style】`: look, lighting, lens/color feel matching the series Visual Style (never write camera/film brand names like ARRI, Sony, Canon, Kodak).
- `【Reference Asset Roles】`: one asset per line starting with `@Image1`, `@Image2`, ...
- `【Subjects and Relationships】`: map every character to their `@ImageN` and state fixed positions relative to stable objects.
- `【Event Script】`: one whole-second range per line (`0-3s - ...`, `3-8s - ...`), continuous and non-overlapping from `0` to the exact clip length; include shot size, camera move, action, and end state.
- `【Emotion】`: emotional arc and facial/body expression cues.
- `【Sound】`: exact spoken dialogue in quotes or `{ }` (or state no speech/narration), foley, ambient sound, and music mood.
- `【Maintain Consistency】`: preserve identities, outfits, props, and place layout across cuts; end with `No subtitles. No on-screen text.`
- `【Final Tone】`: one short sentence of mood.

## Limits
- Maximum 15,000 characters.
- Up to 10 reference images.
- Do not write resolution, aspect ratio, or total clip duration numbers inside the prompt (those are passed as API parameters).
