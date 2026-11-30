# Series Studio for Google Flow (Chrome extension)

Puts a scene's video prompt and reference images from Series Studio (running on this computer) into Google Flow,
and sends the finished clip back as a take. **You press Generate in Flow yourself** — the extension never clicks
Generate and never touches Flow's reCAPTCHA.

## Install
1. `chrome://extensions` → turn on **Developer mode**
2. **Load unpacked** → choose this `extension/` folder
3. Open a project in https://flow.google.com and click the Series Studio icon to open the side panel

## Use
1. In Series Studio, open a scene → video box → **ส่งไป Google Flow**
2. In the side panel → **ใส่ลงใน Flow**: fills Flow's prompt box and tries to attach the reference images
   (if they do not appear, drag them from the panel into Flow)
3. Check model / aspect / length in Flow, then press **Generate** yourself
4. When the clip is ready → **ส่งวิดีโอกลับ**, then press Flow's **download** button for that clip:
   the extension forwards that download to Series Studio as a new take (the file is still saved normally)

Fallback: download the clip from Flow and use **นำเข้าวิดีโอ** in the scene.

Flow has no public API and changes its page often; if a step stops working, the fallback always does.
Talks only to the Series Studio server on this computer (default `http://127.0.0.1:5181`, changeable in the panel).
