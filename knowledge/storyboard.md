# Storyboard sheet rules (for the image model)

Black-and-white sketch / line-art storyboard sheets (not photoreal boards): the video model takes shot order and composition from them without copying a look.

- ONE image per clip/scene: a grid of panels in the layout the app gives you (columns × rows). Use EXACTLY that many
  panels — no empty, merged or extra panels. Layouts: 2×1 (2), 2×2 (4), 3×2 (6), 4×2 (8), 3×3 (9), 5×3 (15).
- A panel is one key moment (beat) of the clip, in time order. One video shot may cover several consecutive panels
  (e.g. the start and the end of a camera move); a cut to a new shot always starts a new panel.
- Spread the panels evenly over the clip: with a 12-second clip and 6 panels, each panel is about 2 seconds.
- Style follows the active video model's own example (the app gives you the exact opening sentence and `Panel N:` line format):
  - **Seedance 2.5**: clean black-and-white line art inside thin black boxes with white gutters, and a narrow printed English camera strip at the bottom of each box (`Shot: … · Angle: … · Composition: … · Camera: …`).
  - **Wan 3.0**: soft pencil sketch with light grey shading inside thin black frames with white gutters; no text, letters, numbers or captions anywhere.
  - **Gemini Omni**: loose pencil sketch with light hatching inside thin black frames, and one short handwritten English story caption line directly under each frame with clear white space before the next row.
  - Always follow the exact opening sentence (`gridLine`) and `Panel N:` format given by the app.
- Panels separated by thin white gutters, read left to right, top to bottom. Every panel has the clip's aspect ratio
  and the same size.
- How many panels the video models follow: Seedance 2.5 up to 15 (more can freeze or play out of order); Wan 3.0 and
  Gemini Omni have no stated limit — 9 (3×3) is the largest the app offers for them.
- Each panel shows the framing (shot size, camera angle), who is in the frame and where they stand/sit, their facing direction and eyeline, key props, and where in the place they are — by its landmarks when the location has a landmark list, otherwise by what the location image visibly shows (window, counter, doorway). Never invent named landmarks.
- Inside the drawn pictures themselves: ABSOLUTELY NO text, letters, numbers, arrows with labels, speech bubbles or panel numbers (video models copy visible text).
- Caption strips under panels: ONLY when the active video model's style asks for them (Seedance camera strip / Gemini story line — never for Wan), kept to ONE short English line outside/under the picture separated by the panel border line so the app can crop them off before sending the sheet to the video model.
- Characters drawn simply but distinguishable by hairstyle and outfit silhouette; keep each character the same across panels.
  Describe each silhouette concretely from the character fields (e.g. "waist-length straight hair, ankle-length long-sleeved dress"). If a character has no hair/outfit fields, invent a simple distinct silhouette and keep it.
- The app attaches the MAIN IMAGE of every character, the location and every prop in the scene (uploaded or generated, whichever the user starred), plus the picture of each chosen landmark that has one, and puts a numbered legend above your prompt automatically ("Image 1: character …"). So: do not write image numbers or a legend yourself, and still describe silhouettes concretely (an asset may have no main image, and the line art must not copy colour or shading from the photos).
- State screen direction for every panel ("she looks toward the left of the frame") — image models mirror eyelines otherwise.

## Prompt shape to write (English)

Start with the exact opening sentence (`gridLine`) the app gives you, word for word, then one line per panel in the exact `Panel N:` format given by the app:

"<exact opening sentence supplied by the app>
Panel 1: <shot size>, <camera angle>; <who, where, facing, action>; <landmark/props>. [plus Caption: … when the app's panel format includes one]
Panel 2: …
Characters: <Name> = <hair + outfit silhouette>; …
Consistent black-and-white style matching the opening sentence, no colour."
