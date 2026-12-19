# Location sheet rules (isometric cutaway or atmosphere picture + landmarks)

Method: one isometric cutaway sheet of the whole place, then point at landmarks inside it (a common AI-video technique),
plus the `locations` skill (`sources/locations.SKILL.md`). Optional: a plain photo of the place works too (see video_prompt_rules.md).

Idea: generate the WHOLE place once as one isometric cutaway (every floor / room / zone the story uses),
then in video prompts point at landmarks inside it instead of using it as a background.

## The sheet image

- One isometric cutaway (diorama) view of the entire place, slightly from above, roof/front walls cut away so every area is visible. A house with 3 floors → all 3 floors; a village street → the whole street.
- EMPTY: no people, no animals unless they are part of the set.
- Each landmark clearly readable and distinct (sofa by the window, counter, stairs, fountain, boat pier…). Landmarks are where characters will be placed.
- Consistent style, materials, colour palette and lighting matching the series visual style (photoreal diorama render for Realistic).
- No text, labels, numbers, arrows or legends in the image.
- 16:9.
- When a reference photo is given: extract its style, materials, colours and furniture; design the parts the photo does not show in the same style (other walls, other rooms). Honour anything the user listed as must-have / must-not-have.

## Prompt shape to write (English)

"One isometric cutaway diorama of <place>, seen from slightly above with the front walls and roof cut away so every area is visible: <zone 1 with its landmarks>, <zone 2 …>, <…>.
Style and materials: <style>, <materials>, <palette and light>.
Clearly distinct landmarks: <landmark 1>, <landmark 2>, …
Empty set: no people. No text, no labels, no numbers. 16:9, <style line>."

## Atmosphere picture (the location's look picture)

A location can have both pictures: the isometric map above (its shapes and layout) and an atmosphere picture (its look):
a normal view of the place that may be used as it looks. The user generates each one from its own tab. For an atmosphere picture write the prompt as one view of the
place as a camera inside it would see it, with the landmarks the story uses in view. The general rules above still
apply: empty set (no people), no text or labels, 16:9, style/materials/palette matching the series, and the same
handling of a reference photo. Do not write "isometric", "cutaway" or "diorama" in it.

## Landmark list

Landmarks are optional. When used, return them as short names the user can tick in a scene, in the user's language (e.g. "โซฟาติดหน้าต่าง", "เคาน์เตอร์บาร์", "บันไดไม้ขึ้นชั้นสอง").

## How video prompts use it (see video_prompt_rules.md)

"@imgN is the layout reference for <place> only, not a background plate …" + "<Name> sits on the sofa next to the window shown in @imgN".
Never "use as background" — the model would paste the isometric picture in as the backdrop.
Limit: accuracy is lower than pre-made per-angle backgrounds; small details may drift. It is the fast/easy method.
