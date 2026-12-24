# Mise · Cooking Assistant 0.3

An English-speaking kitchen assistant for Windows 11 x64. Ask questions while cooking, show the camera a pan, follow the Christmas Eve menu for 3–4 or run named timers. The first launch downloads software and models. After setup, answers, speech and vision run locally without a paid API or account.

**[Download the ZIP](https://github.com/timotheerm/Cooking-Assistent/archive/refs/heads/main.zip)** and choose **Extract all**. Start the download before cooking. Allow several GB of space on the computer running the model. Python and Git are optional.

## Start here

1. On the desktop, double-click **Solo.cmd**. Leave the console open. If needed, open [the dashboard](http://127.0.0.1:8790/) in current Edge or Chrome on that PC. The menu and manual timers work during setup.
2. Wait for **Solo online** and **Ready · English**. In **Setup & tests**, select **Run checks**. This plays a generated voice sample, transcribes it, times the connection and asks the model about a blue square. No webcam, mic or pairing required. The sample does not set a timer.
3. For the kitchen, stop Solo with Ctrl+C. Follow the two-PC instructions below, or launch **Solo-Lite.cmd** on the laptop to work independently. Only run one dashboard per PC and keep one tab open. Stop launchers with Ctrl+C.

| Where you want to cook | Launch | What runs where |
| --- | --- | --- |
| At one PC | Solo.cmd | Everything on that PC, loopback only |
| In the kitchen with a desktop GPU | Desktop.cmd + Kitchen.cmd | Vision and chat on the desktop. Speech, devices, timers and guide on the laptop |
| On a laptop with limited GPU memory | Solo-Lite.cmd | Same 4B model, smaller context and batch. Downloads the model on the laptop |
| With the desktop offline | Kitchen.cmd | Menu, local commands and timers. Voice requires the speech download |

## Check an existing Windows installation

After the first download, stop Mise with Ctrl+C. In the extracted folder, open PowerShell and run **one** command for this PC. Solo-Lite uses the Solo check.

```powershell
& "$env:USERPROFILE\.mise-kitchen\kitchen-v1\Scripts\python.exe" .\check_setup.py solo
& "$env:USERPROFILE\.mise-kitchen\kitchen-v1\Scripts\python.exe" .\check_setup.py kitchen
& "$env:USERPROFILE\.mise-kitchen\desktop-v1\Scripts\python.exe" .\check_setup.py desktop
```

If PowerShell cannot find Python, run the matching launcher first and let it finish installing. The check loads the required packages, tries the local port, checks model file hashes and looks for the runner when needed. It skips pairing and downloads. It cannot verify firewall access, GPU support or audio output. If the Windows runner is missing despite a completed installation, Solo and Desktop now retry extraction from the cached archive. After a successful check, reopen the launcher and run **Setup & tests**.

## Pair the kitchen laptop

1. Use the same release on both PCs and a trusted private network. Run **Desktop.cmd** on the desktop. If prompted, allow Python on the private network. Look for **MISE READY**. Keep the console open.
2. On the kitchen laptop, run **Kitchen.cmd**. Click **Connect desktop**. Paste the whole **LAN** line from the desktop and press **Pair**. If multiple addresses appear, use the one matching the active Ethernet adapter in `ipconfig`. Keep that line private.
3. Press **Test connection** from the kitchen. **Setup & tests → Run checks** adds voice and vision tests. Solo measures loopback. The paired test measures the actual route between the PCs, including the relay.
4. Connect the Osmo by USB data cable, choose **Webcam** on the camera and close other camera apps. Set AirPods as the Windows output. In **Devices**, use **Find cameras and microphones**, choose the Osmo and laptop mic, then **Test voice**. Start the camera and listening separately.

Upgrading from 0.1 or 0.2? Close old consoles and tabs, extract the new folder on each PC and reopen the dashboard. The existing model cache, saved pairing and meal progress can be reused. Pair again if the desktop address changes. Progress belongs to the browser on each computer.

## Try it before dinner

| Say or do this | What to expect |
| --- | --- |
| “Set a timer for ten seconds for carrots.” | Confirm the name, countdown and alarm. Dismiss it afterwards. |
| “Ingredients for beurre blanc.” | Local recipe amounts without calling the model. |
| “Switch to gratin.” Then “What's next?” | Switch dishes and read the current step. “Finish step” advances it. |
| “Start the suggested timer.” | Starts a check-in on supported steps. “What can I do while I wait?” gives the accompanying task. |
| “How long is left on the carrots timer?” or “Cancel the timer for carrots.” | One matching timer is required. The panel handles duplicates. |
| “Add two minutes to the carrots timer.” | Extends an active deadline. For an expired timer, the extra time starts now. Or tap **+1 min**. |
| “Say that again.” | Repeats the last completed answer without repeating the action. For an updated countdown, ask to check the timer. |
| “Stop watching.” / “Stop camera.” / “Stop listening.” | Turns off the corresponding feature locally. Restart it with the dashboard button. |
| “What would fresh thyme add to the gratin?” | A streamed answer. Compare the first text and first audio times. |
| “What colour is this object?” | With the camera on in Auto, one fresh frame goes to the model. Change the object and repeat. |
| “Check this.” | With Auto and the camera on, send a photo with the current step for advice. Manual mode requires the **Check this** button. Verify observations yourself. |
| **Stop reply** or **Esc** outside a dialog | Stops playback and requests cancellation. A new question can also interrupt the old one. |

With listening active, turn on the extractor fan and choose **Devices → Measure room noise**. Stay quiet for two seconds. The browser uses only microphone levels for this check. Repeat when the noise changes or you restart the microphone. If the start or end of your question is clipped, try **Devices → Wait after speech** and a longer pause. Lower microphone sensitivity if cutlery triggers listening. Enable voice interruption only with headphones. With listening active, click the page background and hold **Space** to talk. Release to send. Choose **Only while holding Space** when other people are in the kitchen. There is no wake word. To mute, click **Stop listening** or say “Mute the microphone”. Verify the button returns to **Start listening**. In noise, “stop” can be misheard as “start”, so either exact listening command switches an active mic off. Only the button can restart listening.

**Setup & tests → Large controls** enlarges the controls. **Reset** clears meal progress, conversation and timers after confirmation. A banner shows finished timers even inside open dialogs. Press Esc to close the dialog, then dismiss or extend the timer. Keyboard dismissal returns focus to **+ Custom**. If browser storage is blocked, the dashboard warns you and keeps running in memory. Keep the laptop awake and the dashboard visible. After a reload, click **Enable timer sounds** if prompted. Voice off leaves the alarm chime enabled. Sleep, browser throttling and disconnected audio can delay or silence alerts. Use a separate timer for critical deadlines.

## Camera and response time

- **Auto** uses cues such as “look”, “these” and “colour”. **Manual** reserves photos for **Check this** and optional Watch. **With every AI question** includes a photo whenever the camera is available. Local commands bypass vision.
- Start at **512 px**. Try **384 px** if photos are slow or **896 px** for finer detail. First text appears during generation. The voice starts once a sentence or a long introductory clause has been synthesized.
- Optional **Watch** checks a small local preview every 20 seconds while idle and visible. It skips similar frames for up to 90 seconds, ignores stale replies and spaces spoken tips at least 90 seconds apart. A question takes priority. Leave Watch off for the first rehearsal.
- **Setup & tests → Session performance** separates local commands, text, camera and Watch. **Copy results** after running checks includes timing medians without your transcript, images or keys. See [test methods and limitations](TESTING.md).
- This release samples still images. It can miss events and misidentify food. A recipe target is not a measurement. Check thickness directly, taste for seasoning and use a food thermometer for meat. See the [FoodSafety.gov temperature chart](https://www.foodsafety.gov/food-safety-charts/safe-minimum-internal-temperatures). The assistant cannot supervise cooking or control appliances.

## Local components and privacy

- [Qwen3-VL-4B-Instruct Q4_K_M](https://huggingface.co/Qwen/Qwen3-VL-4B-Instruct-GGUF) with a Q8 projector runs in [llama.cpp b13671](https://github.com/ggml-org/llama.cpp/releases/tag/b13671) via Vulkan on Windows. The standard context is 8,192 tokens. Lite uses 4,096. Check the console for discrete GPU offload.
- [faster-whisper](https://github.com/SYSTRAN/faster-whisper) base.en runs on the kitchen CPU in INT8. [Piper](https://github.com/OHF-Voice/piper1-gpl) uses the [Lessac low voice](https://huggingface.co/rhasspy/piper-voices/tree/main/en/en_US/lessac/low). Audio stays on the PC with the microphone.
- The [menu](web/menu.js) contains 25 steps. [Local commands](web/kitchen.js) handle timers and common questions. Model requests can include a transcript or typed question, recipe context, timers, up to three prior exchanges and one JPEG. Direct visual questions omit recipe and history from the model prompt to reduce false assumptions.
- The dashboard binds to 127.0.0.1 on port 8790. Only Desktop mode opens the relay on TCP 8791. It accepts private IPv4 clients and loopback. Fernet protects requests and streamed replies. Synchronize clocks and keep pairing keys private. Never forward the port.
- The app stores device choices, settings, steps and timer deadlines in browser storage. Conversation and timings are in memory. An 8 MiB tab cache reuses synthesized local commands and recipe sentences. Reload or Reset clears it. It does not write camera frames, audio or chat transcripts to disk. Cached files and pairing credentials live under `%USERPROFILE%\.mise-kitchen`. **Forget** clears the kitchen pairing. To revoke old keys, stop the desktop, remove only `relay.key` from its cache, restart and pair again.
- Launchers install local environments with [uv](https://github.com/astral-sh/uv). Downloads of uv, the Windows model runner and model files are checked against SHA-256 digests during initial setup. Third-party software and weights retain their own licenses.

## If something fails

- **Download interrupted** — relaunch to retry. Checksum failure stops installation. A partial model download can resume.
- **Model stops** — check free GPU memory, graphics driver and the [Visual C++ x64 runtime](https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist). Close GPU-heavy apps. Try Solo-Lite if memory is tight.
- **Desktop disconnects** — the dashboard probes for recovery every six seconds while offline. Once marked offline, the dashboard skips AI requests and turns off Watch. Steps, timer commands and local speech still work while Kitchen is running. A new question or timer edit supersedes any pending transcription. Ask again once online and turn Watch back on manually if wanted. No requests are replayed.
- **Pairing fails** — verify the active LAN address, matching release, system clocks, private firewall access and Wi-Fi client isolation. Try the laptop on Ethernet to isolate Wi-Fi issues.
- **No sound or video** — use the local dashboard in Edge or Chrome, check browser permissions and Windows output, then reopen Devices. Reselect devices after reconnecting them. If speech fails, use typed commands and manual timers.
