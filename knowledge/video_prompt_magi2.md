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

## Structure — Seedance-style headings (Concise, Complete, Clear)
Keep each section to 1–3 crisp sentences (no padding or re-describing outfits/rooms already shown in `@ImageN`). Every `【heading】` on its own line, with one blank line between sections, in this order (drop an optional section if unneeded):
- `【Generation Goal】`: one-line summary of the clip, duration pacing, and target aspect ratio framing (`16:9`, `9:16`, etc.).
- `【Visual Style】`: look, key lighting direction, palette, and one lens/depth feel (never write camera/film brand names like ARRI, Sony, Canon, Kodak).
- `【Reference Asset Roles】`: one asset per line starting with `@Image1`, `@Image2`, … (state what to keep and ignore).
- `【Subjects and Relationships】`: map every character to `@ImageN`, state fixed screen side/eyeline (180° axis), and list only key interactive props.
- `【Event Script】`: one whole-second range per line (`0-3s - ...`, `3-8s - ...`), continuous from `0` to exact clip length. Give each beat one main action + one camera move (or static), opening (`0s`) and closing pose, and observable micro-expressions.
- `【Emotion】`: emotional arc in visible behaviour.
- `【Sound】`: dialogue once in quotes or `{ }` with natural speaker delivery and `@AudioN` if attached (or state no speech); when 2+ speakers appear, keep listeners' mouths closed; plus Foley, ambience, and music mood.
- `【Maintain Consistency】`: brief lock for identities, outfits, prop continuity, and screen direction; end with `No subtitles. No on-screen text.`
- `【Final Tone】`: one short sentence of mood.

## Limits
- Maximum 15,000 characters.
- Up to 10 reference images.
- Do not write resolution or frame rate inside the prompt (duration pacing and the target aspect ratio such as `16:9`, `9:16`, `1:1`, `4:3`, `3:4`, `21:9` may be written explicitly so the prompt works standalone).
