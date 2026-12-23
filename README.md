# Mise · Cooking Assistant v0.1

A local, two-PC cooking assistant for a Christmas Eve dinner for 3–4. A kitchen laptop handles the webcam, speech and timers. A desktop answers questions using a quantized vision model. The first run downloads software and models. Cooking requires no cloud API, account or token budget.

## First run on Windows 11 x64

1. [Download the project ZIP](https://github.com/timotheerm/Cooking-Assistent/archive/refs/heads/main.zip) on both computers. **Extract all** before launching. Use a trusted private network. Keep both computers plugged in and awake. No preinstalled Python or Git required.
2. On the desktop, run **Desktop.cmd**. Allow Python on your private network if Windows asks. The launcher fetches the Vulkan build of llama.cpp and roughly 3 GB of Qwen weights. Wait for **MISE READY**. Keep the console open. If there are multiple LAN lines, use the IPv4 address of the active Ethernet adapter shown by `ipconfig`. Copy the address, slash and key as one string, excluding the label LAN. Keep it private.
3. On the laptop, run **Kitchen.cmd**. If the browser does not open, visit [the local dashboard](http://127.0.0.1:8790/) in Edge or Chrome on that computer. The recipes work while speech downloads. Wait for **Ready · English** before testing the microphone.
4. Choose **Connect desktop**, paste the pairing string, press **Pair**, then **Test connection**. You can also run both commands on a single desktop and use the “Same PC only” line for a first test.
5. Connect a DJI Osmo Action 4 with a USB data cable and select **Webcam** on the camera. Close OBS or any app already using it. Select AirPods for Windows audio output. Under **Devices**, grant camera and microphone permission, choose the Osmo and microphone, and press **Test voice**. Start the camera and listening separately.

Keep the kitchen console and tab open. The dashboard requests a screen wake lock after interaction when supported. Minimized windows, power saving and sleep can delay alerts. Use a separate kitchen timer for critical deadlines. Press Ctrl+C in each console to stop the services.

## Three-minute rehearsal

- Say “Set a timer for ten seconds.” Verify the label, countdown, chime and spoken reminder. Voice off silences spoken replies, while timer chimes stay enabled.
- Say “What’s next?” to hear the current step. “Finish step” or “Next step” advances. “Previous step” goes back. Select a different dish at any time. Use **Reset** after rehearsal to clear progress and timers.
- Hold an object in frame. Ask “What colour is the object in the centre?” Check the answer against the live preview. Try **Check this** while slicing potatoes. Compare **Last response** with and without the camera. Keep the desktop GPU log and timing numbers for tuning. Never share a screenshot containing the pairing key.
- Test once with the extraction fan on. If transcription is poor, try the laptop microphone and AirPods for output. Use the text box or manual timers if the room is noisy.
- With a timer running, close Desktop.cmd. The timer, local English speech commands and meal guide should still work on the laptop. Relaunch Desktop.cmd to restore AI. Re-pair if its address changes.

## How it works

The first version uses one camera and English speech. The kitchen runs [faster-whisper](https://github.com/SYSTRAN/faster-whisper) base.en in CPU INT8 and [Piper](https://github.com/OHF-Voice/piper1-gpl) with the [Lessac low voice](https://huggingface.co/rhasspy/piper-voices/tree/main/en/en_US/lessac/low). A browser volume threshold starts an utterance, then Whisper filters silence. There is no wake word. Nearby conversation can trigger commands. Pause listening around guests. Listening pauses during processing and playback. **Stop reply** discards the pending answer or stops playback. A request already running on the GPU may still finish.

With the camera on, each AI question sends **one current JPEG** (long edge up to 704 pixels), relevant recipe notes, progress, timers and up to three prior exchanges. Local commands skip the desktop. **Watch** is off by default. When enabled with a visible idle tab, it checks at 20-second intervals. It discards stale results and spaces tips at least 90 seconds apart. Toggle it off for fast question-and-answer sessions. It can miss events and misinterpret scenes. No continuous recording, automatic doneness checks or control of appliances.

The desktop runs [Qwen3-VL-4B-Instruct Q4_K_M](https://huggingface.co/Qwen/Qwen3-VL-4B-Instruct-GGUF) with a Q8 projector on [llama.cpp b13671](https://github.com/ggml-org/llama.cpp/releases/tag/b13671). It requests GPU offload. Verify that Vulkan selected the discrete GPU in the desktop startup log. An older server and a second camera are outside v0.1.

The [menu](web/menu.js) contains 25 steps. Treat cooking times as estimates. Check duck with a food thermometer. The guide uses the [FoodSafety.gov minimum temperature chart](https://www.foodsafety.gov/food-safety-charts/safe-minimum-internal-temperatures). If the model contradicts reliable food safety guidance, ignore it.

## Privacy and troubleshooting

- The browser talks only to the local kitchen service at 127.0.0.1:8790. The relay accepts private IPv4 clients on TCP 8791. Requests and replies use Fernet authenticated encryption with replay checks and require synchronized clocks. llama.cpp listens only on desktop loopback. Keep the relay on a trusted LAN. Do not forward ports or disable the firewall.
- A failed connection usually means the desktop is still loading, the wrong adapter was selected, the clocks differ, the network isolates Wi-Fi clients, or private network access is blocked. The test measures application round trips and effective laptop-to-desktop upload including encryption. It does not measure internet speed.
- Recipes and timer deadlines persist in browser local storage. Conversation is in memory until reload or reset. The app does not save images, audio or transcripts to disk. Both pairing files and cached downloads live under `%USERPROFILE%\.mise-kitchen`. **Forget** drops the laptop pairing. To revoke old keys, stop the desktop, remove only `relay.key` from its cache, restart and pair again.
- If the model process exits, check the Radeon driver and the [Microsoft Visual C++ x64 runtime](https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist). If a download fails, relaunch to retry. Checksum failure stops installation. Launcher and model downloads are pinned by SHA-256. Dependencies and Python install into user-local environments via [uv](https://github.com/astral-sh/uv). Third-party software and weights retain their own licenses.
- The kitchen console can run with no desktop. Spoken timers use whole seconds, minutes or hours. Try “Set a timer for five minutes for carrots.” Confirm important timers on screen. Cancel or dismiss via the dashboard.

## Development

Use Python 3.12. Install `desktop.txt` for the relay or `kitchen.txt` for both roles. Run `python app.py desktop` and `python app.py kitchen` in different terminals. On Linux set `MISE_LLAMA` to an existing llama-server binary. Override the cache with `MISE_HOME` and suppress browser launch with `MISE_NO_BROWSER=1`.

Run `python -m unittest discover -s tests -v`. The optional browser smoke test needs Playwright and Chromium. Run `python tests/browser_smoke.py`. It uses a synthetic camera and stub model, and does not download model weights. Set `MISE_CHROME` to an existing Chromium executable if needed.
