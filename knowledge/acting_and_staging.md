# Acting Direction and Spatial Staging

Model-agnostic performance and blocking guide for Series Studio scenes, storyboards, and AI video clips. Use this alongside `shot_direction.md` whenever dialogue feels stiff, characters lack emotional connection, or multi-person staging risks teleporting across cuts.

---

## 1. Plan Performance Before Choosing Camera Shots

Think of acting as **action in pursuit of something**, not displaying a label. A character trying to *hide panic while pouring tea cleanly* reads real; telling a model *"she looks nervous"* produces flat, repetitive twitches.

### Compact Performance Plan (For Planning & Chat Proposals)
Fill this out when designing an emotionally important scene (keep the deep analysis in planning/notes; pass only the **observable physical cues** into the video prompt):

- **Scene event:** What actually changes between these people by the end of the scene?
- **Given knowledge:** What happened right before Frame 0, and what does each person know vs suspect?
- **Objective & obstacle:** What concrete response does each character want from their partner (or task), and what stops them?
- **Tactic:** How they try to get it (*testing, deflecting, delaying with chores, pressing gently, stonewalling*).
- **Physical channel:** Where the effort leaks visibly (*eyes avoiding contact, thumb rubbing a strap, steady voice over tightened jaw, deliberately slow pouring*).
- **Listening task:** What the non-speaker does while hearing each line (*freezes mid-reach, watches the speaker's hands, keeps wiping the table to avoid answering*).
- **State carryover (`0s → end`):** Emotional and physical posture entering Frame 0 (carried from the previous scene) and the shifted state held through the final beat.

### Economical Handoff Into Video Prompts
Do not dump backstory or theme into the video prompt. Compress each cast member's plan into 1–2 concrete cues matching the `acting` field:
- **Trigger:** exact spoken word, gesture, or silence that lands
- **Pursuit & physical channel:** what their eyes, hands, breath, and posture do toward the partner or prop
- **Response / restraint:** what they hold back and where they settle

---

## 2. Beat Structure, Carryover, and Quiet Restraint

### Micro-Beat Chain
Strong emotion builds rather than snapping on at `0.0s`:
1. **Entering state:** carry warmth, fatigue, guard, or breathlessness from the prior clip — never reset a character to blank neutral.
2. **Trigger lands:** eyes react first (micro-glance, blink pause, stillness), ahead of head turns or dialogue.
3. **Attempt / shift:** voice pace, weight shift, or prop handling adjusts as the tactic holds or pivots.
4. **Partner response:** listener registers the impact visibly or withholds reaction on purpose.
5. **Ending breath:** hold 1–2 seconds after the last word or decision so the audience feels the aftermath.

### Respect Quiet & Observational Scenes
Not every dramatic moment needs tears, raised voices, or an immediate reaction close-up:
- Two people folding clothes, walking side by side, or sitting across a silent table can carry huge weight in a **held wide or medium two-shot**.
- Restraint reads through **spacing, eye-line discipline, rhythm of pauses, and unfinished gestures** — say explicitly what the character *does not* do (e.g., `"does not look up; voice stays flat; hands pause briefly on the cup"`).

---

## 3. Acting Repair Checklist

Diagnose flat, robotic, or melodramatic takes before rewriting prompts or re-generating:

| Symptom in take / prompt | Likely cause | Smallest targeted fix |
|---|---|---|
| **Speaker looks emotional at camera/empty air, not connected to partner** | Prompt asked for an internal feeling without an interpersonal target | Name what the speaker wants from the partner in this line (`watches X's eyes to test whether X lies`, `leans slightly closer waiting for an answer`) |
| **Listener stands frozen like a mannequin until their turn to speak** | Only the speaker got action verbs | Add a continuous listening track (`while X speaks, Y stops drying the glass, jaw tightening slightly, eyes fixed on the table`) |
| **Every beat plays at the same loud/intense level** | Different emotional triggers were written identically | Separate the early guarded beat from the single turning point; keep early posture controlled and save the physical shift for one moment |
| **Repetitive blinking, head-bobbing, or fidgeting** | Prompt stacked generic nervous-emotion buzzwords | Strip vague adjectives (`nervous`, `anxious`); tie hands and posture to one deliberate physical task or stillness |
| **Shock/tears happen instantaneously before information arrives** | Emotion started at Frame 0 instead of following a trigger | Specify neutral/guarded opening state → audible/visual trigger → 0.5–1s pause → gradual visible shift |
| **Quiet wide shot feels empty or lifeless** | Framing pulled back without living spatial cues | Keep subtle secondary movement (steam, light shift, curtain breeze) and crisp silhouette/spacing separation between partners |
| **Thai dialogue sounds rushed or unnatural** | Too many words packed into short clip without breath anchors | Preserve the creator's exact lines verbatim; increase breathing pauses, lengthen reaction hold, or split beats across clips instead of compressing speech |

---

## 4. Spatial Blocking & Preventing Style Bleed

### Viewer-Space Blocking Locks
Models maintain continuity when spatial geometry is unambiguous:
- Define starting geometry at Frame 0 in **screen space**: `frame left / center / right`, depth layer (`foreground table edge / midground booth / background café window`), seated vs standing, body angle, and exact **eyeline direction** (`A faces frame right looking toward B; B sits frame right three-quarter profile looking back left`).
- Anchor every relocation to an **explicit trigger** (`only after setting the envelope down, B stands and walks two steps toward the window on frame right`) — otherwise characters jump seats between shot sizes.
- Lock immobile anchors: `"A stays seated at the left side of the table throughout; only the two women occupy the room."`

### Preventing Reference / Storyboard Style Bleed
When attaching storyboard sketches or spatial layout sheets alongside character and location references:
- **Positive visual grounding wins:** describe photorealistic textures, practical lighting, wardrobe materials, and real camera lens look positively, and explicitly bind visual style to the character/location/mood references.
- **Avoid negative-style prompt traps:** repeating banned-style words (`"no sketch, no pencil lines, no grid, no wireframe, no black borders"`) can accidentally prime those exact tokens. Instead describe clean cinematic reality directly (`"continuous live-action footage matching the real café lighting and character photography"`).
- **Keep clean crops:** rely on Series Studio's clean stripped storyboard (captions/panel labels removed before video generation) and verify corner crops/first frames in take review if line-art or borders ever bleed through.
