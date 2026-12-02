# Pipeline Rules & 5-Stage Production Workflow

Workflow and operational rules for turning a series into consistent, cost-efficient AI video clips in Series Studio.

## Core Rules
- **Language:** Talk to the user and write UI/field values in Thai. Write image, storyboard, and video prompts in English.
- **Whole seconds:** Clip durations and shot timecodes use whole seconds, rounded down.
- **Approval & dialogue locks:** AI edits are proposals only (`propose_*` cards) until approved. Dialogue is only added when requested; keep exact user wording and any Thai-in-parens pronunciation untouched (`ไม่เป็นไร (mai pen rai)`).
- **Zero silent spend:** Never run paid image/video generations autonomously. Always present exact cost, model, resolution, and numbered references for user confirmation (`propose_generate_*` or UI confirm dialog).
- **Content-filter safety:** Never pile up anatomical words ("hips", "chest", "sensual body"). Convey chemistry and allure through gaze, micro-expressions, posture, lighting, and camera framing; describe movement in neutral physical verbs.
- **Camera & Seedance note:** Specify camera framing, angle, and one sealed camera move (or static) per shot. Seedance 2.5 may occasionally add a brief establishing beat that can be trimmed in editing.

## The 5-Stage Production Workflow

### Stage 1 — Lock Canon & Tone (Before Scene Prompts)
1. Fill series fundamentals first: `visualStyleLine`, `aspect`, genres/lore, and default `moodTags` + `moodNote`.
2. Build canonical Characters (add scene `outfits` when needed), Locations (photo or isometric layout + optional Landmarks / 3D blockout), and Props.
3. For every Character sheet: one person, face close-up + full-body front/side/back on a plain neutral grey background with no text.
4. Generate or upload images and star (★) one **Main Image** per asset (and per outfit/landmark used) before building scenes.

### Stage 2 — Scene Breakdown & Directing
1. Split each episode into natural playable scenes (typically 4–15 s; **1 scene = 1 main emotional or story turn**).
2. Write `description`, exact `dialogue` (if spoken), scene `moodTags` / `moodNote` (only when overriding series defaults), and per-character `acting` intentions/cues.
3. Attach cast, per-scene outfits, location, visible landmarks, and props — verify against `shot_direction.md` (and `acting_and_staging.md` / `camera_and_lighting.md` when needed).

### Stage 3 — Look Test & Storyboard Gate
1. Pick or auto-fit the storyboard grid (`storyboard.md`), generate or upload a clean storyboard sheet (keep caption strips clean-strippable for video), and verify visual blocking.
2. **Complete 1 hero / look-test scene all the way through an approved video take** before scaling prompts and renders across the rest of the episode.

### Stage 4 — Draft-First Video → Review → Single-Delta Repair
1. For a scene's first take, prefer the model's **Draft resolution** (`480p` on Seedance 2.5 / Wan 3.0, `360p` on Gemini Omni; MAGI-2 runs fixed `1080p`), running **one clip at a time** (or via confirmed sequential batch queue).
2. Inspect every take using **Take Review** (`reviewTake`), star ratings, and creator notes.
3. Keep working elements locked and repair only the specific failing dimension (acting, blocking, camera move, lighting, or continuity) rather than rewriting blindly.
4. Promote to `720p`/`1080p` (or keep/upscale the accepted draft) only once timing, performance, and likeness hold up.

### Stage 5 — Continuity Chain & Episode Assembly
1. Once Scene N has an approved active take, extract and attach its **last frame** into Scene N+1 to lock character placement, outfits, gaze, and lighting across cuts.
2. Monitor completion on **Progress Board**, track spend via **Episode Budget** (`get_episode_budget`), watch sequence rhythm in **Watch Episode**, and **Export MP4**.

## Scene Reference Bundle
Videos attach references in fixed order: optional clean storyboard sheet + optional previous-scene last frame + cast sheets (or scene outfit images) + location main image + selected landmark images + prop sheets (+ audio when supported).
