# Music Video (MV) & Lip-Sync Prompt Rules

Use these rules whenever the project is a **Music Video (`มิวสิกวิดีโอ (MV)`)** or when the scene attaches a **Song / Vocals (`เพลงมาสเตอร์ / เสียงร้อง (Song / Vocals)`)** audio reference.

## Core MV Principles (Concise, Complete, Clear)
1. **Attached Song = Master Audio Authority:**
   - When an audio track is attached (`<Audio 1>` in HappyWan, `@Audio1` in MAGI-2), declare it in the prompt as the **exact master song & vocal track** playing verbatim from `0s` to the clip duration at its **original tempo, pitch, and mix** — driving pacing, cuts, and lip-sync.
   - Never describe a master track containing vocals merely as *"music intro beneath the whisper"* or instruct the model to invent speech on top of it.
2. **Forbid Competing Audio & Synthesized Speech:**
   - Explicitly state: `"Play <Audio 1> verbatim from 0s to Ns at original tempo, pitch and mix as the sole soundtrack and singing vocal track. Do not generate new music, remixes, spoken dialogue, or loud sound effects."` (use `@Audio1` for MAGI-2).
3. **Singing & Lip-Sync (when the clip has lyrics/vocals):**
   - Treat the scene's lyrics lines as **already sung in `<Audio 1>` / `@Audio1`** — never treat them as casual spoken dialogue.
   - Use singing & lip-sync phrasing inside the shot beats: `"begins singing softly and lip-syncs word-for-word to the vocal in <Audio 1>: \"...\""` — avoid spoken-drama cues (`speaks`, `concerned spoken tone`) or closing the singer's mouth early before the vocal phrase finishes.
   - Keep non-singing characters' mouths naturally closed (`Only <Singer> sings and lip-syncs to <Audio 1>; other mouths stay closed.`).
4. **Instrumental / Non-Vocal Beats (when the clip has no lyrics):**
   - State `"Instrumental section of <Audio 1>; no singing or spoken dialogue; all mouths stay naturally closed."` Direct beat-synced movement, camera moves, choreography, and atmosphere.
5. **Models Without Reference Audio (Seedance / Wan / Gemini / I2V):**
   - Even when the video model does not take `reference_audios`, keep the performance faithful to MV pacing (`sings / lip-syncs softly to the music beat`, match mood/tempo, end cleanly) so the final clip aligns smoothly when mixed with the master song at export.
