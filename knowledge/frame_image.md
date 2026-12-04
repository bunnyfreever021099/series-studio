# Single-Frame & Start→End Keyframe Image Rules (`frame_image.md`)

Use these rules when writing an image prompt for a single keyframe (`Image` mode, `Start → End` mode start/end frame, or Canvas `frame` target) — NOT a multi-panel storyboard grid.

## 1. Frame Structure
- **One single full-bleed cinematic still frame** matching the series visual style.
- **No storyboard grid, no split panels, no gutters, no panel numbers, no borders, no captions, no text.**
- Describe the exact visual state of that single moment in time: camera angle, framing, subject poses, facial expressions, gaze direction, lighting, and environment.

## 2. Spatial Consistency Lock (Mandatory in Every Prompt)
Do **not** rely on vague abstractions like *"preserve fixed geometry"* or *"keep the same layout"* on their own — image models still pull objects away from their anchors, resize props/furniture, flip orientations, or place characters in impossible gaps. Inspect the attached location/landmark reference image(s) directly and state these **5 concrete physical relationships** tailored to that specific scene (indoor or outdoor):
1. **Object-to-Environment Contact & Clearance**: State exact contact or clearance between key scene objects and fixed structures (e.g., indoor: *"The rear edge of the round wooden dining table remains directly against the beige wall, with no visible gap. Do not pull the table away from the wall."*; outdoor: *"The parked sedan remains flush against the right-hand curb beside the streetlamp; do not shift it into the lane."*).
2. **Relative Scale Lock (Human-to-Architecture & Key Objects)**: Anchor character height and key object sizes realistically to architectural proportions visible in the reference (e.g., doorway height, counter height, upper cabinets, ceiling height, vehicles/railings) — never enlarge characters or furniture to fill the frame.
3. **Key Object Positions & Orientations**: State exact positions and facing directions of seats, counters, doors, vehicles, or landmarks (*"Both chairs remain on opposite sides of the table, facing each other."*).
4. **Character Placement & Physical Boundaries**: State which side each character sits/stands/faces relative to anchors, and forbid physically impossible placements (*"No character sits or stands between the table and the wall."*).
5. **Camera-Only Rule**: Always include *"Adjust only the camera, never the scene layout."*
- **Explicit Crop-Out (Match Background Scale to Shot Size)**: NEVER combine a wide-room background (ceiling + both distant side edges) with medium-shot or close-up characters — that shrinks the room like a dollhouse and makes characters look giant. In a medium shot, medium two-shot, or close-up (especially in vertical `9:16`), **explicitly state which distant architectural/environment elements are CROPPED OUT OF FRAME** (e.g., *"Because this is a closer 9:16 medium two-shot, the ceiling, balcony door, and kitchenette/cabinets are cropped out of frame — only the immediate cream wall behind the table is visible, with daylight entering from off-frame left"*). Only include full floor-to-ceiling or distant left-to-right landmarks in a true **wide shot** where characters are proportionally small.
- Keep the exact **left/right placement** of walls, doors, windows, stairs, roads, trees, or landmarks from the reference image (never mirror or flip horizontally). If an **isometric layout map** is attached, translate its exact geometry, materials, and object contact/placement into the requested camera perspective without inventing or moving objects.
- **Exact prop & character counts**: State exact counts and positions for key props (e.g., *"a single glass on the wooden table"*, *"only Character A in the frame"*). Do not leave counts ambiguous.

## 3. Start → End Pair Consistency (When Writing Start and End Frames)
- Treat the **Start Frame** and **End Frame** as two stills of the **same continuous camera setup or coherent shot**:
  - Keep the same room geometry, wall/window/furniture positions, lighting direction, color palette, and wardrobe across both frames.
  - Only change what physically moves or transforms between the start and end of the shot (character posture, position in the room, facial expression, prop state, or camera push/pan).
  - Explicitly state in the End Frame what stays identical to the Start Frame so the image generator does not re-roll the room or outfits.

## 4. Camera, Lens & Lighting
- State shot size + angle + height (e.g., *"medium close-up, eye-level, 50mm lens, shallow depth of field"*).
- Describe light sources, direction, color temperature, and shadows grounded in the scene's time of day and location fixtures.
- Describe **static visual state**, not video-playback instructions (avoid *"camera slowly pans"* or *"over 5 seconds"*; describe the exact composed frame).
