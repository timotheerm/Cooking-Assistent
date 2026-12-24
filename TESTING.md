# Testing Mise

## Measure the real kitchen

Use the same build and browser throughout. Plug both computers in, keep the dashboard visible and start with Watch off. Run **Setup & tests → Run checks**. This stops listening and Watch. Re-enable them manually afterwards. Close the dialog to stop a long model check.

1. Establish a baseline with Solo on the desktop. Repeat once after warm-up.
2. Run Desktop on that PC and Kitchen on the laptop in the kitchen. Pair, then repeat the checks. The network result uses 10 round trips and a roughly 1 MB upload through the application. This includes encryption and software overhead.
3. Start the microphone. Try a short timer, a step command and a question about thyme. Repeat with the extractor fan on. Confirm the transcript before relying on an alarm.
4. Start the camera. Ask about a coloured object, move it and ask again. Keep the scene and lighting similar across trials. Change **Image detail** to compare latency. Always check the **Camera** label. Auto can miss visual intent.
5. After a few attempts, open **Setup & tests → Session performance**. **Copy results** collects the checks and the latest session medians. Share those figures without the desktop pairing line. Reload between experiments to clear timings. Reload keeps timers, so dismiss old test alarms.

### Read the timings

| Field | Includes | What to try |
| --- | --- | --- |
| Speech in / STT | Local transcription after capture ends | Check mic placement, fan noise and CPU use. Try push-to-talk. |
| First text | Capture submission or typed send through the first generated text | For slow text and vision, check GPU offload and other GPU workloads. For slow vision alone, reduce image detail. |
| First audio | Time to scheduling the first synthesized audio in the browser | This excludes Bluetooth and speaker latency. Compare with first text and full text. |
| Full text | Completion of the response stream | Long replies can continue after speaking begins. |
| Model | Desktop time spent requesting and reading generation | Compare with full text after accounting for speech recognition and transfer. |
| Speed | Token generation rate when llama.cpp reports it | Compare the same type of request on the same hardware. |

Hands-free timing starts **after** the end-of-speech pause, normally 480 ms. Built-in checks use a synthetic voice and chart. A successful result does not verify physical devices. Medians use up to 30 completed requests in this tab, grouped by type. Missing timings are skipped. A warm repeated prompt or identical photo can benefit from caching.

## 0.3 measurements and regressions

On a shared Linux CPU, Chromium sent six different typed local recipe commands through the dashboard using real Piper speech. Each pass stopped playback after first audio. The comparison used the 0.2 checkout and the 0.3 changes in succession. A second 0.3 run used the included test script.

| Median time to first audio | 0.2 | 0.3 | 0.3 repeat experiment |
| --- | ---: | ---: | ---: |
| Six commands on first use | 1,850 ms | 290 ms | 485 ms |
| Same six again | 1,640 ms | 4.5 ms | 2 ms |
| Same six a third time | 1,490 ms | 3.5 ms | 2.5 ms |

The browser now speaks local instructions one sentence at a time and prepares only one sentence ahead. Repeats can reuse decoded audio within an 8 MiB tab cache. These figures measure scheduling of browser playback. Speech recognition, OS output and wireless latency are excluded. Results vary with CPU load. Backend changes to Piper thread counts showed no consistent advantage in a small trial, so the existing default remains.

A 12-phrase Piper-to-Whisper test with clean and noisy versions matched 23 of 24 keyword checks. The noisy “Stop listening” became “Start listening”. Both now turn off an active microphone locally. The browser test verifies that repeating the phrase cannot reactivate it. This handles that one confusion, not all possible transcription errors. Check the microphone button.

A separate real Solo run with synthetic devices set a five-minute timer from speech. A camera question reached first audio in 17.26 s. A generated answer about thyme began speaking in 22.11 s and finished generating in 26.57 s. Cancellation and a follow-up question both worked. This shows why local recipe timing cannot predict open-ended vision or chat performance. Check the actual GPU and camera.

Network tests use shorter deadlines to exercise healthy slow generation, stalled links, cancellation on a broken stream and reconnection. After a successful ping between 0.3 peers, the desktop sends an encrypted heartbeat every two seconds of silence. The kitchen uses a three-second connection timeout and a nine-second read timeout. The 95-second read timeout remains for older peers before negotiation. An interrupted request is never replayed automatically.

Browser tests exercise named extensions, simultaneous expiry, reload with expired alarms, replay without repeating actions, corrupt or blocked browser storage, noise measurement, RGB changes, manual frame privacy, speech order and cancellation. The audio test uses silent buffers. The optional latency test uses local Piper.

## What was exercised during 0.2 development

- Python transport tests cover pairing, request origin, replay rejection, partial responses, interruption, cancellation and another request after cancellation.
- Chromium tests cover a fake webcam, synthetic microphone, two local services, local commands and timers, recovery from malformed storage and changes of device state. The clock test advances 36,000 half-second ticks over five simulated hours. Two alarms expire together. It does not test laptop sleep or five hours of live audio.
- An automated axe-core scan of the dashboard and four dialogs reported no violations under the selected WCAG 2.0 and 2.1 A/AA tags. Default and large layouts were checked for horizontal overflow at 17 widths from 320 to 1,920 px. Screen-reader and keyboard testing by people remains useful.
- With Piper and Whisper, all 16 synthetic phrase keyword checks matched in one CPU run. Median transcription was 1.48 s. The eight phrases were repeated with generated noise and hum. Silence, hum and white noise alone produced empty text. This is a small regression set, not an accuracy estimate.
- With the real Qwen 4B model, a blue, red and green square were identified in sequence. An earlier prompt led the model to invent potatoes on a red square when asked about slice thickness. After separating direct photos from the meal notes, it reported no potatoes. The dashboard also handles common measurement questions locally. Watch and step checks still use recipe context. False observations remain possible.
- A CPU-only Linux browser run using Solo, real inference and synthetic devices recognized a spoken timer. One camera question reached first text in 11.51 s and first audio in 13.64 s. A follow-up text answer after cancellation reached first audio in 15.59 s and completed in 18.35 s. These are individual observations on a shared machine. Load, response length and prompt caching vary.
- Windows launcher execution, GPU acceleration, Bluetooth audio, the physical Osmo and home Wi-Fi have not been verified by these tests.

## Reproduce from a development checkout

Use Python 3.12. Install `desktop.txt` for standard tests or `kitchen.txt` for all roles. Browser tests also need Playwright and its Chromium build. For an existing compatible Chromium, set `MISE_CHROME` to the executable.

```sh
python -m pip install -r kitchen.txt
python -m unittest discover -s tests -v
python -m pip install playwright
python -m playwright install chromium
python tests/browser_smoke.py
python tests/browser_flow.py
python tests/browser_audio.py
```

The above commands use local fixtures and require no model downloads. These optional tests load real models and can download several GB. Run one at a time with the regular assistant stopped. Review the printed results as well as the exit code.

```sh
python tests/check_latency.py
python tests/check_speech.py
python tests/check_vision.py
python tests/check_vision.py --light
```

Start the app with `python app.py solo`, `python app.py solo --light`, or separate `python app.py desktop` and `python app.py kitchen` processes. Linux requires `MISE_LLAMA` pointing to an existing llama-server executable for vision tests or inference. Use `MISE_HOME` to override the cache and `MISE_NO_BROWSER=1` to suppress automatic browser launch.
