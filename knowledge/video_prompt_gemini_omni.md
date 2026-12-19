# Video prompt rules — Gemini Omni Flash 1.2 (google/gemini-omni-1.2-flash)

Sources: Google's own docs (Gemini API "Gemini Omni Flash prompt guide", DeepMind Omni prompt guide, Google Cloud video
best practices — notes in knowledge/sources/google-omni-official-notes.md) and the app's own Flow tests
(a 12 s test clip: two characters, one line of dialogue). Used instead of video_prompt_rules.md whenever
the video model in Settings is Gemini Omni.

## From Google's docs
- Plain English prose. No `【】` headings, no `@img` / `<IMAGE_REF>` tags. Say in words how each attached image is used.
- Left alone, Omni cuts between several shots and invents a story: always decide the cuts.
- It makes sound by default: say what sound you want ("No music", "No dialogue" when wanted).
- Timing: `[0-4s] …` timecode lines, or plain words ("after four seconds").
- Clip 3–15 s, aspect 16:9 or 9:16, up to 6 reference images. Do not write resolution or frame rate.

## Proven in the Flow tests
- **When the storyboard is split by the shot count, it is one panel per shot.** Say: "The storyboard sheet has N panels, read left to right; each panel is the
  first frame of one shot. Follow it for staging; never show the sheet." Then one timecode line per shot that opens with
  "Hard cut to the Nth panel." (the first shot: "First panel."). With six panels for three shots, the third shot was
  lost twice; with three panels for three shots, all three cuts happened.
- **Short.** The prompt that worked was about 150 words. Do not re-describe what the panels already show; each shot line
  carries only the action, the change and the dialogue.
- **Mention only images that are really attached.** Naming a location sheet or landmark photos that were not attached
  left the model to invent the place.
- **One line of invariants for this clip** (they change every clip; find them like this):
  - every object seen in more than one shot (a bench, a table, a car) → "One marble bench only, beside the greenhouse."
  - every character → "Lea appears once per shot, never twice."
  - every posture that must carry across cuts → "Lea sits on it and never stands."
  Without these lines the tests produced an extra empty bench, a second Lea in the background and Lea standing up.
- **Dialogue inside the shot where it is spoken**, never in the closing audio line:
  `[8-12s] Hard cut to the third panel. Lea, still seated, smiles and says softly in Thai: "มาแล้วเหรอ (maa laew rer)". Nina stays silent.`
  Use only the user's words. No dialogue written → "No dialogue."

## Shape (one blank line between blocks)
1. Storyboard sentence (above).
2. One short line per character: name + one visible cue (hair, outfit). If a character image is attached, say it:
   "Lea is the woman in the character image with waist-length black hair."
3. Invariants line(s).
4. `12 seconds, 16:9, N shots, hard cuts.` then one timecode line per shot, whole seconds, 0 → clip length, no gaps.
5. One line of look: light and palette in plain words (no camera or film brand names).
6. Sound in one line, then `No subtitles. No on-screen text.`

## Example (the prompt that worked, 3-panel storyboard attached alone)
The storyboard sheet has three panels, read left to right; each panel is the first frame of one shot. Follow it for staging; never show the sheet. Lea: waist-length black hair, white one-shoulder top. Nina: shoulder-length black hair, pale blue shirt.

One marble bench only, beside the greenhouse. Lea sits on it and never stands. Lea appears once per shot, never twice.

12 seconds, 16:9, three shots, hard cuts.
[0-4s] First panel. Nina pushes the gate open and walks in along the path. No bench and no one else in view.
[4-8s] Hard cut to the second panel. Lea trims flowers on the bench at left. Nina stops at right, surprised. Lea looks up.
[8-12s] Hard cut to the third panel. Lea, still seated, smiles and says softly in Thai: "มาแล้วเหรอ (maa laew rer)". Nina stays silent. They hold eye contact.

Moonlit night, warm lantern glow, photoreal film look.

Gate creak, footsteps on stone, fountain trickle. No music. No subtitles. No on-screen text.

## Checklist
- One timecode line per storyboard panel; shot count = panel count.
- Invariants line present; dialogue inside its shot.
- Only attached images are mentioned; nothing the panels already show is re-described.
- Ends with `No subtitles. No on-screen text.`; no resolution, frame rate or brand names.
