# Storyboard sheet rules (for the image model)

Line-art storyboard sheets (not photoreal boards): the video model takes shot order and composition from them without copying a look.

- ONE image per clip/scene, a grid of panels, at most 15 panels. One panel = one shot of the Event Script, in the same order.
- Style: simple, clean black-and-white line art on white, like a director's thumbnail storyboard. No colour, no shading beyond simple hatching.
- Panels separated by thin white gutters, read left to right, top to bottom. Grid shape fits the panel count (2 = 2×1, 3 = 3×1, 4 = 2×2, 6 = 3×2, 9 = 3×3 …). Each panel has the clip's aspect ratio.
- Each panel shows the framing (shot size, camera angle), who is in the frame and where they stand/sit, their facing direction and eyeline, key props, and where in the place they are — by its landmarks when the location has a landmark list, otherwise by what the location image visibly shows (window, counter, doorway). Never invent named landmarks.
- ABSOLUTELY NO text, letters, numbers, arrows with labels, captions, speech bubbles or panel numbers anywhere in the image (Seedance copies them).
- Characters drawn simply but distinguishable by hairstyle and outfit silhouette; keep each character the same across panels.
  Describe each silhouette concretely from the character fields (e.g. "waist-length straight hair, ankle-length long-sleeved dress"). If a character has no hair/outfit fields, invent a simple distinct silhouette and keep it.
- The app attaches the MAIN IMAGE of every character, the location and every prop in the scene (uploaded or generated, whichever the user starred), plus the picture of each chosen landmark that has one, and puts a numbered legend above your prompt automatically ("Image 1: character …"). So: do not write image numbers or a legend yourself, and still describe silhouettes concretely (an asset may have no main image, and the line art must not copy colour or shading from the photos).
- State screen direction for every panel ("she looks toward the left of the frame") — image models mirror eyelines otherwise.

## Prompt shape to write (English)

"A clean black-and-white line-art storyboard sheet, N panels in a <cols>×<rows> grid with thin white gutters, read left to right, top to bottom, each panel <aspect>. No text, no numbers, no captions anywhere.
Panel 1: <shot size>, <camera angle>; <who, where, facing, action>; <landmark/props>.
Panel 2: …
Characters: <Name> = <hair + outfit silhouette>; …
Simple consistent line drawing, no colour."
