# Storyboard sheet rules (for the image model)

Storyboard sheets are black-and-white line art or pencil by default, but the app can also ask for a photorealistic full-colour board (the opening sentence it gives you says which). The video model takes shot order and composition from the sheet without copying its look.

- ONE image per clip/scene: a grid of panels in the layout the app gives you (columns × rows). Use EXACTLY that many
  panels — no empty, merged or extra panels. Layouts: 2×1 (2), 3×1 (3), 2×2 (4), 3×2 (6), 4×2 (8), 3×3 (9), 5×3 (15).
- **When the storyboard is split by the shot count** (the user sets the shot count in the scene tab "บทและองค์ประกอบ" and picks "อัตโนมัติ – ตามจำนวนช็อต") — **one panel = one shot** (any video model; tested with Gemini Omni in Flow: six panels for three shots lost the third shot twice;
  three panels for three shots gave all three cuts). The number of panels is the number of shots. Each panel is the FIRST
  FRAME of its shot and shows only what that shot sees at its start: no object or person that should not be in that shot
  yet (a bench drawn in the gate shot became an extra empty bench and a second Lea in the video). Every object or
  character that recurs keeps the same single copy and the same place in every panel.
- **When the storyboard is split by length or by a grid the user picks**: a panel is one key moment (beat) of the clip, in time order. One video shot may cover several
  consecutive panels (e.g. the start and the end of a camera move); a cut to a new shot always starts a new panel.
  Spread the panels evenly over the clip: with a 12-second clip and 6 panels, each panel is about 2 seconds.
- Style follows the active video model's own example (the app gives you the exact opening sentence and `Panel N:` line format):
  - **Seedance 2.5**: clean black-and-white line art inside thin black boxes with white gutters, and a narrow printed English camera strip at the bottom of each box (`Shot: … · Angle: … · Composition: … · Camera: …`).
  - **Wan 3.0**: soft pencil sketch with light grey shading inside thin black frames with white gutters; no text, letters, numbers or captions anywhere.
  - **Gemini Omni**: loose pencil sketch with light hatching inside thin black frames, and one short handwritten English story caption line directly under each frame with clear white space before the next row.
  - **Photoreal (when the opening sentence says photorealistic)**: every panel is a real full-colour cinematic film still (real people, natural skin and fabrics, true lighting and lens depth of field) — NEVER a drawing, sketch or line art, and no black-and-white. Match the series Visual Style and each character's real face, hair and outfit from the attached reference images. Thin black frames with white gutters; a printed camera strip only if the app's panel format includes one.
  - Always follow the exact opening sentence (`gridLine`) and `Panel N:` format given by the app.
- Panels separated by thin white gutters, read left to right, top to bottom. Every panel has the clip's aspect ratio
  and the same size.
- How many panels the video models follow: Seedance 2.5 up to 15 (more can freeze or play out of order); Wan 3.0 and
  Gemini Omni have no stated limit — 9 (3×3) is the largest the app offers for them.
- Each panel shows the framing (shot size, camera angle), who is in the frame and where they stand/sit, their facing direction and eyeline, key props, and where in the place they are — by its landmarks when the location has a landmark list, otherwise by what the location image visibly shows (window, counter, doorway). Never invent named landmarks.
- Inside the drawn pictures themselves: ABSOLUTELY NO text, letters, numbers, arrows with labels, speech bubbles or panel numbers (video models copy visible text).
- Caption strips under panels: ONLY when the active video model's style asks for them (Seedance camera strip / Gemini story line — never for Wan), kept to ONE short English line outside/under the picture separated by the panel border line so the app can crop them off before sending the sheet to the video model.
- (Line-art / pencil styles) Characters drawn simply but distinguishable by hairstyle and outfit silhouette; keep each character the same across panels.
  Describe each silhouette concretely from the character fields (e.g. "waist-length straight hair, ankle-length long-sleeved dress"). If a character has no hair/outfit fields, invent a simple distinct silhouette and keep it.
- The app attaches the MAIN IMAGE of every character, the location and every prop in the scene (uploaded or generated, whichever the user starred), plus the picture of each chosen landmark that has one, and puts a numbered legend above your prompt automatically ("Image 1: character …"). So: do not write image numbers or a legend yourself, and still describe silhouettes concretely (an asset may have no main image, and in line-art / pencil styles the drawing must not copy colour or shading from the photos; in the photoreal style DO copy each character's real face, hair, outfit and colours).
- State screen direction for every panel ("she looks toward the left of the frame") — image models mirror eyelines otherwise.

## Prompt shape to write (English)

Start with the exact opening sentence (`gridLine`) the app gives you, word for word, then one line per panel in the exact `Panel N:` format given by the app:

"<exact opening sentence supplied by the app>
Panel 1: <shot size>, <camera angle>; <who, where, facing, action>; <landmark/props>. [plus Caption: … when the app's panel format includes one]
Panel 2: …
Characters: <Name> = <hair + outfit silhouette>; …
Spatial Lock: <concrete object-to-environment contact/gaps, relative scale vs. characters, key object positions/orientations, character placement & physical boundaries observed from the location/landmark reference>. Adjust only the camera, never the scene layout.
Consistent style matching the opening sentence (black-and-white, no colour for line art / pencil; full colour and photorealistic for the photoreal style)."

## Spatial Consistency, Landmark & Prop Locks (Must-Follow)
Do **not** rely on vague phrases like *"preserve fixed geometry"* alone — inspect the attached location/landmark image(s) directly and state concrete physical relationships tailored to that scene (indoor or outdoor) so every panel keeps the exact same spatial layout even when camera angles change:
- **Object-to-environment contact & clearance**: Explicitly state when key objects touch or keep fixed distance from walls, curbs, counters, or landmarks (e.g., indoor: *"the rear edge of the round table stays directly against the beige wall with no visible gap; do not pull it away"*; outdoor: *"the bench stays flush along the stone railing"*).
- **Relative scale, human proportions & perspective**: Anchor EVERY adult (leads and background extras) to realistic human proportions and consistent physical scale relative to chairs, tables, counters, doorways, and ceilings/railings — neither enlarged nor shrunk. Apparent size must reflect physical distance from the camera (never make closer extras tiny next to furniture, and never describe adults as *"small"*, *"tiny"*, or *"miniature"* — make extras unobtrusive through distance and quiet background placement, not reduced body size).
- **Explicit crop-out & `9:16` headroom**: NEVER combine a wide-room background (ceiling + both distant side edges) with medium/close-up characters — that shrinks the room like a dollhouse and distorts character-to-furniture scale. In medium/close-up panels (especially in `9:16`), explicitly state which distant elements (ceiling, far doorways, side counters/cabinets, distant edges) are cropped out of frame and never push subjects into only the lower half of vertical panels with excessive empty ceiling on top; reserve full room breadth for true wide shots.
- **Key object positions & facing**: State exact positions and facing directions of seats, counters, doors, vehicles, or landmarks (*"both chairs remain on opposite sides of the table, facing each other"*).
- **Character placement & physical boundaries**: State which side each character sits/stands/faces and forbid impossible placements (*"no character sits or stands between the wall-flush table and the wall"*).
- **Camera-only rule**: Include *"Adjust only the camera, never the scene layout."* in the `Spatial Lock:` line.
- **Anchor every panel to landmarks & left/right layout**: State where the camera and characters stand relative to the reference layout (never mirror or flip horizontally). If an isometric layout map is attached, translate its exact geometry and object contact into each panel's camera angle.
- **Exact prop & character counts & continuity**: State exact counts and placement for key props (e.g., *"only one glass on the table"*) and keep scene geometry, wardrobe, and prop positions consistent from Panel 1 through the last panel.
