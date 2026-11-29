# 跨浏览器验收 / Browser acceptance test

使用 Python 3.10+ 在独立测试机上安装 Playwright，先运行本地项目或打开可供测试的部署。此脚本打开五个相互隔离的 Chromium 浏览器会话，通过实际页面创建房间、加入、认人、投票、执行任务并完成刺杀。它对本次创建的测试房间执行真实操作，并可输出截图。

Use Python 3.10+ on a test machine. Start the local app or provide an existing staging URL. The script opens five isolated Chromium profiles and creates a real game through the UI. One profile uses a phone viewport. For private hosting the supplied URL must be accessible to fresh profiles; public staging and localhost need no host login.

```sh
python -m pip install "playwright>=1.50,<2"
python -m playwright install chromium
python test/browser/table.py http://localhost:8787/ --screenshots test-results
```

Use the complete GitHub Pages project URL for a hosted run. Screenshots contain only synthetic test-player names and are saved locally. The Node integration tests separately cover denied actions, visibility, simultaneous writes, database recovery and independent rooms.

The repository's **Browser acceptance** GitHub Actions workflow provisions Chromium on a fresh Linux runner, starts an ephemeral local game with an in-memory database and runs this script on pushes to `main`, pull requests or manual dispatch. The workflow uploads synthetic screenshots for seven days. Its result appears in Actions after the repository is connected and the workflow actually runs. Alternatively pass `--chromium /path/to/chromium` when a compatible browser is already installed.

## Managed-browser fallback

Run `npm run dev` and open `http://localhost:8787/__test/runner` (use the actual loopback port assigned by your dev host). Click **Run full game**. The runner mounts five copies of the actual UI, each with a separate storage namespace and its own seat from the real API. It uses a 390 px phone viewport for one seat. **Pause for screenshots** adds checkpoints at the hall, full waiting room, midgame and final reveal. This checks rendered multi-client behavior inside one browser; the Playwright workflow additionally uses five independent browser profiles.

The harness and storage shim are served only on loopback hostnames by the explicitly enabled local development server. They are outside `public/`, GitHub Pages and both production Workers. The test reads role information only through each participant's rendered card.

## iPhone WebKit

The `mobile-webkit` job uses Playwright WebKit and its iPhone 13 touch profile. It checks the bilingual lobby and room, phone layout, four AI seats, difficulty settings, private role confirmation, and the ability to type while microphone capture is unavailable. On WebRTC-capable builds it joins a real local room as a listener, verifies that joining makes zero capture requests, then exercises the missing-device response and speaker controls. If the WebKit build lacks WebRTC, the job checks its bilingual fallback and names that limitation in the run summary. The test uses no physical iPhone, incoming audio or speech services.

```sh
python -m playwright install --with-deps webkit
python test/browser/mobile_webkit.py http://localhost:8787/
```
