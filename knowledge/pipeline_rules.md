# Pipeline rules (workflow for an AI-generated series)

General working rules for turning a series into AI video clips (character / location / prop sheets → storyboard → one clip at a time).

- Talk to the user in their language (this app's interface is Thai). Prompts for image/video models are written in English.
- Clip lengths and shot times are whole seconds, rounded down.
- Dialogue written by the AI is only a proposal; the user approves it before it goes into a prompt. For lip-sync, keep non-English lines in their own script and add a simple English-letter pronunciation in parentheses when the user writes one (e.g. ไม่เป็นไร (mai pen rai)); never change the user's spelling.
- References for a clip: one line-art storyboard sheet + one character sheet per person + the location's main image (an isometric location sheet OR a plain photo of the place — landmarks optional) + prop sheets (+ voice or music audio when the model accepts it).
- Generate ONE clip at a time, never batch. Show the cost and get approval before every spend.
- Prefer a cheap low-resolution draft first; an accepted draft is the final take and can be upscaled later (re-generating at a higher resolution changes the content).
- Content filters: piling up body words ("hips", "chest", "sensual body") gets prompts refused. Carry attraction through eyes, smiles and camera; describe dance or movement in neutral movement terms.
- Define camera angle AND camera movement clearly for every shot (framing, height, one named move or static).
- Seedance 2.5 is somewhat creative and may add its own establishing shot; that can be fixed in editing.
- Every character sheet: one person, face close-up + full body front/side/back, plain grey background, no text.
