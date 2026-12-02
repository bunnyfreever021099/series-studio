# Camera Language, Lighting, Color & Pacing

On-demand directing reference for Series Studio scenes, storyboards, video prompts, and AI planning.
Camera grammar, look-alike pairs, templates, cheat sheets, space/time principles, and cut review checklists are adapted from MIT-licensed `AustinZ21/cinematic-skills` (`shot-director`, with camera guide origins in Adrian Punk's AI video camera notes), paired with original physical lighting, color palette, and pacing recipes tailored for Series Studio's image-to-video pipeline.

---

## 1. Six Layers of a Shot & Prompt Order

Design every shot across six explicit layers before writing a prompt:
1. **Subject & blocking:** who is where, posture, facing, eyeline, and when they move/stop.
2. **Shot size:** extreme wide, wide, medium, close-up, extreme close-up.
3. **Angle & height:** eye level, low angle, high angle, overhead, ground level.
4. **Lens & focus:** wide (exaggerates foreground depth), normal/long (compresses background), shallow DoF, deep focus, rack focus.
5. **Camera move:** one sealed move (or two joined by an explicit trigger) — see the 6-part rule in `shot_direction.md`.
6. **Pace, holds & limits:** speed, smooth vs restrained handheld, start → end framing, what stays fixed (size, distance, focal length).

**Recommended English phrasing order:**
> `[shot size] + [angle / height] + [lens / focus] + [subject blocking & action] + [camera move + direction/speed/target] + [start → end frame] + [stability & holds] + [physical light & color palette]`

---

## 2. The 9 Look-Alike Camera Pairs (Never Mix)

| Pair | Physical difference | Prompt check |
|---|---|---|
| **Pan vs Truck** | Pan rotates in place (head turn); Truck slides sideways through space (strong foreground parallax). | Never write "pan right alongside her walking"; use *truck right*. |
| **Tilt vs Pedestal** | Tilt pitches up/down in place; Pedestal raises/lowers the whole camera with lens level. | Shoes-to-face = *tilt up*; rising over a counter keeping eyes level = *pedestal rise*. |
| **Zoom vs Dolly / Push** | Zoom changes focal length (camera fixed, image scales flatly); Push/Dolly travels through space (parallax shifts). | Walking toward someone = *push in*; camera stays put while lens enlarges = *zoom in*. |
| **Handheld vs Gimbal** | Same route, different texture: Handheld carries breathing/footsteps; Gimbal glides with smooth inertia. | Name intensity (*restrained breathing drift* vs *smooth gimbal glide*) plus distance. |
| **Crane / Jib vs Pedestal** | Crane arcs in height + distance + downward angle together; Pedestal lifts/drops straight vertically. | Opening a vast space = *crane up*; clearing a foreground obstacle = *pedestal up*. |
| **POV vs FPV** | POV is character eyesight (hands/shoulders at edges, never full hero face unless mirrored); FPV is fast flight along waypoints. | Specify eyeline/hands for POV; specify waypoints + bank limit for FPV. |
| **Barrel roll vs Dutch angle** | Barrel roll rotates horizon continuously around lens axis; Dutch angle tilts horizon once and holds. | Roll needs direction, angle (`15°`, `90°`, `180°`), and settle state. |
| **Dolly zoom vs Zoom** | Dolly zoom pushes/pulls camera opposite to lens zoom so subject size stays constant while background stretches/compresses. | Requires centered subject + deep background corridors/pillars; state size locked. |
| **Long take vs Slow motion** | Long take avoids cuts (`single continuous shot, no cuts`); Slow motion stretches playback speed (≥2 s). | Keep stage waypoints explicit on long takes; state explicit speed curve on slow motion. |

---

## 3. The 22 Camera Moves Catalog (+ Production Mounts)

### 12 Basic Moves — Camera Stays in Place (1–6)
1. **Static / Locked-off:** position, angle, focal length hold steady; actors, light, weather carry all motion. Best default for dialogue, nuance, and heavy impact.
2. **Pan:** horizontal turn from fixed point (*reveal pan*, *follow pan*, *survey pan*). Always seal start object, direction, and stopping target.
3. **Whip pan:** ultra-fast horizontal turn creating motion blur between two subjects; best for comic snap, shock reaction, or disguised cuts.
4. **Tilt:** vertical pitch up or down from a fixed pivot (*shoes-to-face reveal*, *down to clue*). State start detail and ending frame.
5. **Zoom:** optical focal change with stationary camera (*slow creep in*, *crash zoom*). Use for clinical observation, suspense detail, or comic punch.
6. **Rack focus:** shift sharp focus plane from foreground to background (or reverse) while camera holds still; connects clue and reaction without cutting.

### 12 Basic Moves — Camera Travels Through Space (Real Parallax, 7–12)
7. **Push in (Dolly in):** camera travels physically closer (*slight push* for dialogue turns, *slow push* for emotional dread/realisation, *wide-to-closeup*). Hold focal length fixed.
8. **Pull out (Pull back):** camera retreats from tight to wide, revealing surroundings, isolation, or end of a scene. Seal exact ending wide frame.
9. **Truck (Lateral track):** camera slides sideways parallel to motion (`foreground objects flick past while background drifts slowly`).
10. **Pedestal:** camera elevates/lowers vertically with level lens (`rises from behind counter to reveal room at eye level`).
11. **Tracking / Follow:** sustained travel behind, beside, or backing away in front (`lead shot holding two metres ahead of actor`).
12. **Orbit / Arc:** camera circles subject (`quarter orbit` from profile to front, `half orbit` reversing power dynamic, or circling a tense pair).

### 10 Advanced Moves (+ Mounts & Staging Tools)
13. **Handheld:** operator-held presence (*restrained* breath drift for intimacy, *documentary* reframing, brief *chasing urgency*). Always keep faces readable.
14. **Gimbal follow:** stabilized smooth path able to swing from rear follow around to front reaction cleanly in one take.
15. **Crane / Jib:** wide mechanical arc lifting from ground intimacy to sweeping overhead geography (or descending onto one person).
16. **Drone / Aerial:** high altitude flight, top-down symmetry, rising reveal over ridges/buildings, or wide landmark orbit.
17. **POV (First-person eyes):** character sightline (`hands/cuffs enter lower frame; head turns right to notice door`). Never show hero's own face unmirrored.
18. **FPV (Flight route):** high-speed agile traverse through explicit 3–4 spatial waypoints (`through archway, low over water, bank ≤25°, settle on pier; no object clipping`).
19. **Barrel roll:** lens-axis horizon rotation (`slow 15° tilt for unease`, `90° threshold shift`, `180° inversion` during falls/dreams).
20. **Dolly zoom (Vertigo shot):** push in while zooming out (space opens) or pull out while zooming in (space crushes inward), subject head-and-shoulders locked center over corridor/tree depth lines.
21. **Long take:** `single continuous shot, no cuts, no teleporting`, pre-blocking both actor route and camera path so geography stays intact.
22. **Combined move:** two moves linked by an explicit story trigger (`Stage 1 trucks beside her to the window; when rain hits, Stage 2 settles and pushes slowly in`).

*Also use when fitting:* **Dutch angle** (held canted horizon for unease), **Vehicle / Body mount** (camera bolted to car/actor so world blurs past while subject holds steady), **Insert** (tight cut to hand/clock/latch carrying scene stakes), **Shot–reverse shot** (conversing partners shot consistently from one side of the 180° line with matching eyelines).

---

## 4. Cheat Sheets & Fill-In Templates

### Choose by Mood / Feeling (16 Feelings)
| Feeling | First choice | Key guardrail |
|---|---|---|
| Calm, restrained, objective | Static | Hold still if blocking/dialogue is already dense |
| Intimate, tender, empathetic | Slow push-in | Keep small; stop cleanly on emotional beat |
| Tense, pressured, suspicious | Slow push, zoom, or small orbit | Choose ONE; never combine all three in one short clip |
| Lonely, lost, aftermath, goodbye | Slow pull-out | End wide enough for space to surround the subject |
| Curious, waiting, suspense | Pan, tilt, or rack focus | Keep reveal target hidden until the settle beat |
| Sudden shock, surprise, comedy | Whip pan, fast push, crash zoom | Clear start + abrupt settle immediately after snap |
| Free, shared journey | Tracking / truck | Hold fixed side distance; layer foreground elements |
| Awe, scale, stature | Tilt up, pedestal up, crane, orbit | Include a human/door/vehicle scale ruler |
| Raw, documentary, present | Restrained handheld | Start with gentle breath/footstep; never random wobble |
| Smooth, unhurried, guided | Gimbal follow | Maintain natural inertia without weightless float |
| Immersed, personal discovery | POV | Drive turn with character eyeline + body edges |
| Speed, soaring flight | FPV | Specify exact route waypoints and bank limits |
| Liberation, vast openness | Crane / drone | State altitude climb and final wide hold |
| Vertigo, unhinged drift, falling | Barrel roll / subtle Dutch angle | Small degree (`10–15°`) for unease; larger only for falls |
| Dread, danger closing in | Dolly zoom | Lock subject size over deep architectural lines |
| Trapped in real time | Single continuous long take | Choreography first; trigger every camera shift |

### Choose by Scene Task (18 Tasks)
| Scene task | Default move | Stronger upgrade |
|---|---|---|
| Monologue / key confession line | Static | Gentle push-in only on the turning word |
| Two-person conversation | Static / gentle pan / shot–reverse | Rack focus across depth planes between speaker & listener |
| Walking across room/street | Lateral truck | Side track with foreground pillars/trees for parallax |
| Walking down corridor/path | Follow from behind | Lead backward in front to capture facial reaction |
| Discovering a clue or object | Rack focus, slow pan/tilt | Fast push for shock discovery; slow push for realization |
| Establishing new place & scale | Static wide / slow pan / tilt | Pull-out from character into wide space; pedestal over barrier |
| Important prop / product hero | Static / rack focus / small orbit | Slow zoom for fine surface detail |
| Chase, dance, physical action | Parallel track / truck | Whip pan at direction changes |
| Hero arrival / tall structure | Tilt up / pedestal up | Quarter orbit sweeping light across background |
| Closing beat / departure | Static / slow pull-out | Hold camera 1–2s after subject exits or stops |
| Live news / urgent crisis | Restrained handheld | Controlled shoulder drift keeping eyes readable |
| Walk-and-talk exposition | Gimbal follow | State lead/side position and constant 2 m spacing |
| Grand reveal / ceremony | Crane / jib | Low-to-high arc ending on centered wide frame |
| Landscape / city geography | Drone | Specify altitude, downward angle, target, speed |
| Operating gear / sneaking | POV | Frame hands/sleeve edges + deliberate head-turn reveals |
| Racing / through-window transition | FPV | Limit roll/bank; forbid clipping walls/glass |
| Sudden panic / world shifts | Dolly zoom | Centered chest-up subject + receding corridor lines |
| Unbroken confrontation | Long take / combined move | Two stages max separated by concrete blocking trigger |

### 9 Fill-In Prompt Templates
1. **Single move:** `[shot size], [angle/height], [lens/DoF]. [Subject blocking]; camera executes [move] [direction] at [speed], starting on [start frame] and settling on [end frame] when [trigger]. [Smooth/restrained handheld]; [distance/size/focal length] stay fixed.`
2. **Follow (constant size):** `[shot size]; camera tracks [subject] from [front/behind/side] holding [distance] at their exact pace so head-to-frame size stays steady. Natural background parallax; single continuous travel.`
3. **Reveal:** `Shot begins locked on [known detail/subject] and moves via [pan/tilt/truck/pedestal/pull-out] [direction, speed], passing [mid element] to reveal and settle cleanly on [key target] once uncovered.`
4. **Handheld presence:** `[shot size, angle], restrained documentary handheld keeping slight footstep bob and breathing drift while tracking [subject] from [angle/distance]; face stays sharp and readable, no wild whip or zoom.`
5. **Gimbal follow:** `Smooth continuous gimbal follow behind/beside [subject] through [waypoint 1]; as [trigger] occurs, glide seamlessly around to [new angle] without cuts, maintaining steady spacing and natural inertia.`
6. **FPV route:** `First-person FPV glide starting [height/spot], flying [direction/speed] through [waypoint 1], banking max 20° past [waypoint 2], decelerating smoothly to hover on [end frame]; no passing through obstacles.`
7. **Dolly zoom:** `Deep symmetrical [corridor/street], [subject] centered chest-up. Camera pulls back [or pushes in] smoothly while lens zooms opposite, holding [subject]'s head-and-shoulders size fixed while background lines rush closer [or stretch away]. No orbit.`
8. **Long take:** `Single continuous shot, no cuts, no teleporting. Stage 1: start on [opening frame] and [move 1] with [subject] to [mark]; when [trigger], Stage 2 transitions smoothly to [move 2], settling on [closing frame]. Light and screen direction stay continuous.`
9. **Choreography spec (for planning notes):** `Main move: [primary path] | Secondary move: [triggered shift] | Trigger: [observable action/mark] | Holds: [subject size, eyeline, focus plane, 180° side, light baseline].`

---

## 5. Physical Lighting Setups (Paired Still + Video Cues)

Always name the **physical light source, angle, softness, and contrast** — keep the same setup across storyboard/location assets and video prompts so illumination never flips between steps:

| Lighting setup | Still / Storyboard / Location cue | Matching Video Prompt phrase |
|---|---|---|
| **Golden hour (physical low sun)** | Low late-afternoon sunlight angled 30° from frame left, long warm rim shadows across floor/hair. | `Warm low-angle afternoon sunlight streaming from frame left, casting soft elongated shadows and amber rim highlights on hair and dust motes.` |
| **Soft window key** | Single diffused daylight window off frame right casting gentle falloff onto shadowed cheek. | `Soft directional daylight from an off-screen window on frame right, natural gentle facial falloff, shadow side unlit by fill.` |
| **Rim / Backlight** | Strong rear light behind subject outlining shoulders/hair silhouette while face stays softly bounced. | `Crisp backlight tracing hair and shoulder edges against darker interior depth; face lit solely by subtle warm ambient bounce.` |
| **Hard chiaroscuro / Rembrandt** | Single crisp overhead/side practical cutting sharp diagonal shadow and triangular cheek highlight. | `High-contrast single directional tungsten source carving deep shadows across half the face and strong floor shadow shapes.` |
| **Night practicals + moonlight** | Cool dim moonlight edge outside window paired with one warm desk lamp / streetlamp practical near actors. | `Cool dim moonlight grazing from the window contrasted against one warm practical lamp lighting faces up close; shadows remain deep.` |
| **Neon / Urban practicals** | Colored magenta/cyan shopfront signage reflecting across wet pavement and one cheek edge. | `Realistic colored practical spill from roadside neon signs glancing off skin and wet asphalt, shifting subtly only as actors pass.` |
| **Silhouette / Contre-jour** | Bright doorway or overcast sky directly behind subject, reducing foreground figures to clean crisp silhouettes. | `Strong bright daylight behind the doorway holds figures in readable near-silhouette with fine rim glare and minimal front detail.` |
| **Timed light cue (in-shot)** | Establish baseline darkness/lamp first; trigger light change on one physical action. | `Dim room lit by monitor glow until 3s when the hall door opens wide, spilling a sudden warm shaft of light across her turned face.` |

---

## 6. Color Palettes, Pacing & Cross-Shot Rhythm

### Meaning-Driven Color Palettes
Choose palette separately from physical lamp placement, reflecting **Mood & Tone** or **Point of View**:
- **Intimate / Nostalgic:** warm cream highlights, amber wood/skin midtones, gentle lifted blacks, low-saturation greens.
- **Tense / Isolated / Clinical:** cool slate shadows, steel-blue ambient fill, restrained skin saturation, clean crisp specular highlights.
- **Noir / Suspicion:** deep uncrushed charcoal shadows, warm sodium practical pools against cool ambient slate.
- **Overcast Melancholy:** muted desaturated earth tones, soft slate overcast highlights, delicate cool mist depth.
- **Memory vs Present Shift:** shift color warmth distinctly between present-day scenes and flashback beats while keeping costume/face anchors unchanged.

### Pacing, Time Treatments & Transitions
- **Vary duration purposefully:** never make every clip 5 seconds; group brisk 3–4s exchange beats before a **held 2–3s silent beat** ahead of a reveal so stillness makes the next cut hit hard.
- **Time treatments:** use *slow motion* (≥2 s, explicit speed enter/exit) only once per sequence for decisive emotion/impact; *speed ramp* (`normal speed decelerating sharply as hand touches latch`); *time-lapse* (`static frame watching daylight slant across table over hours`); *freeze* only if camera/narrative turns on halted time.
- **Cross-shot glue:** use **match cuts** (matching curved cup rim into moon/round window, matching downward glance across two locations) and **J/L sound bridges** (next scene's rain/kettle/voice starts 1s under prior close-up, or current voice rings briefly over reaction cut).

---

## 7. Shot & Sequence Review Checklist

### Shot-Level Red Flags
1. Too many moves stacked in one short clip (`push + orbit + zoom` collapses geometry).
2. Subject and camera colliding without fixed distance (`walking forward while pushing in`).
3. Unsealed move (`pan left` without naming start target, settle frame, and end hold).
4. Accidental mix of push/dolly with zoom.
5. Every shot moving constantly without a static anchor to reset spatial reference.
6. Gear name with no path (`drone shot`, `gimbal shot` without height/route/stop frame).
7. POV prompt asking to see the hero's face straight-on without a mirror/reflection.
8. Long take wording missing `"single continuous shot, no cuts, no teleporting"`.

### Sequence-Level Red Flags
1. **Screen-direction / 180° flip:** character walking left-to-right suddenly enters right-to-left next clip without an on-screen turn.
2. **Missing geography:** conflict erupts before showing where doors, threat, and partners stand relative to one another.
3. **Missing scale ruler:** giant room or building shown in wide frame with no person, doorway, or vehicle to measure scale.
4. **Uniform flat pacing:** every cut identical length from start to finish.
5. **No still beat:** zero quiet hold before the climax or ending line.
6. **Decoration shots:** clips that reveal neither new story fact nor emotional shift — cut or merge them.
7. **Beat/music mismatch:** cuts drifting off musical rhythm or emotional cadence.
8. **Weak Frame 0:** opening on black, blank sky, or mid-blink blur instead of a clear poster frame.
