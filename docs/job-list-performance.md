# Job-list performance

## 3G benchmark (#151)

The target for For you (W-01) and Browse jobs (W-02) is a visible job within 3 seconds in three consecutive runs per screen. The lab profile uses Chrome's DevTools Protocol at 750 kbit/s download, 250 kbit/s upload and 300 ms added latency. Each sample opens a fresh 360 × 800 browser context with HTTP caching disabled. Throttling starts before the first page loads, because the menu loads pages ahead and they share the connection. For each screen, a signed-in worker starts on Profile and timing runs from the actual click on the menu link through the first visible job heading and two animation frames. Three more runs start on `/`, which opens For you, and are timed from the account request. The download of the app itself is not part of that time. The fixture grants Browse device location in Cape Town, so this test includes the app's location flow with a ready fix. First launch, permission prompts, real GPS acquisition, CPU throttling and hosted network or database latency require separate measurements.

The loopback fixture uses the same API handlers as the app with 24 in-memory jobs, a verified worker with a matching offering and 2,000-character descriptions. The benchmark checks the 20-row page and opens the first job to verify its description loads. It reports JSON body sizes and counts job-detail and media requests before the first job is visible. The current job records have no photo or clip attachments. If job attachments are added later, the card route will need thumbnail links and the detail route can supply originals after selection.

From the repository root with Node 22, the workspace dependencies installed and Chrome available, run these in separate terminals.

```sh
# Terminal 1. Local synthetic API with in-memory repositories.
PORT=4101 WEB_ORIGIN=http://localhost:3101 pnpm --filter api exec tsx src/jobs/job-list-perf.fixture.ts

# Terminal 2. The production web bundle against the fixture API.
NEXT_PUBLIC_API_URL=http://localhost:4101 pnpm --filter web build
pnpm --filter web start -p 3101 -H localhost

# Terminal 3. Benchmark without adding a workspace dependency.
jobBenchTools=$(mktemp -d)
npm install --prefix "$jobBenchTools" --no-package-lock --no-save playwright@1.66.0
PLAYWRIGHT_MODULE="$jobBenchTools/node_modules/playwright/index.mjs" node scripts/measure-job-list.mjs
```

Pass a directory argument to the final command to save light and dark screenshots. The command exits with failure if a sample takes 3 seconds or more, receives a page other than 20 cards, or requests a detail route or media before the first job is visible.

### Results on 2026-12-27, with the headline typeface (#366)

Chrome 159.0.8154.113 on the same workstation, with a production web build and the loopback API. Before is `develop` at `6b8ace8` with the Confirm hire change of #362, which does not touch these screens.

| Screen | Before (seconds) | After, first round (seconds) | After, second round (seconds) |
| --- | --- | --- | --- |
| For you, from the menu | 1.166, 1.174, 1.205 | 1.178, 1.175, 1.172 | 1.175, 1.171, 1.169 |
| Browse jobs, from the menu | 1.196, 1.179, 1.203 | 1.277, 1.531, 1.253 | 1.166, 1.175, 1.167 |
| For you, as the first screen | 1.531, 1.516, 1.518 | 1.619, 1.600, 1.597 | 1.605, 1.610, 1.601 |

The second round was run because Browse jobs was slower in the first. The two font files (52 kB together) make the first screen about 0.08 seconds slower. From the menu there is no lasting difference. All samples received 20 cards, with no job-detail or media requests before the first visible job.

### Results on 2026-12-26, with the menu (#361)

Chrome 159.0.8154.113 on the same workstation, with a production web build and the loopback API.

| Screen | Three runs (seconds) | JSON body (bytes) |
| --- | --- | --- |
| For you, from the menu | 1.221, 1.175, 1.171 | 5,781 |
| Browse jobs, from the menu | 1.143, 1.191, 1.161 | 4,460 |
| For you, as the first screen | 1.566, 1.552, 1.562 | 5,781 |

Loading the menu's pages ahead did not make the lists slower. All nine samples received 20 cards, with no job-detail or media requests before the first visible job.

### Results on 2026-12-14

Chrome 158.0.8127.108 on the local workstation, with a production web build and the loopback API.

| Screen | Before (seconds) | After (seconds) | JSON body before → after (bytes) |
| --- | --- | --- | --- |
| For you | 1.648, 1.666, 1.779 | 1.538, 1.442, 1.197 | 47,941 → 5,781 |
| Browse jobs | 1.650, 1.581, 2.053 | 1.200, 1.127, 1.113 | 46,618 → 4,458 |

Timings use the production web bundle from `develop` at `9e19574` for the baseline. The first exploratory For you run took 3.469 seconds. The three repeatable samples in each row use the revised measurement of request timing. All six after samples received 20 cards and recorded zero job-detail or media requests before the first visible job. The job detail loaded its full description after each selection. The API fixture uses rules-based recommendation reasons and in-memory repositories.

### Offering clip upload

As of 2026-12-14, the local API accepted a 30.00-second MP4 and a 2.00-second MOV generated with FFmpeg. It rejected a 30.04-second MOV with `422 validation_failed` and `details.field = clip_duration`. The automated endpoint check also covers an in-limit movie duration paired with an over-limit track, missing metadata, fragmented input and storage writes on accepted clips only. The cap is read from the uploaded file's presentation headers and checked before saving.

## Android floor-device check (#150)

On 2026-12-14, the Sprint 11 review checkout ran in Expo Go on an Android 8.0
(API 26) AOSP emulator configured with 2 GB of RAM. Four For you swipes
produced 282 frames, with 17 janky frames (6.03%), p95 of 17 ms and p99 of
32 ms. Android reported total PSS of 325,393 KB. The cached For you list opened
offline, the app reconnected, and a Settings notification switch saved. Browse
jobs could not get a location fix on the AOSP image.

The installed Expo config reports SDK 58. React Native 0.88.1 declares
`minSdk = 24` in `gradle/libs.versions.toml`. The release APK manifest, cold
startup, memory and frame measurements on a physical 2 GB handset, and the
full workflow and crash capture remain open.

Use a release APK pointed at an isolated test environment with synthetic records and provider test mode. Connect the Android 8, 2 GB handset and verify the device, installed package and APK manifest. A matching emulator is suitable for preliminary profiling. Use the handset for signoff.

```sh
adb devices -l
export jeekerPackage=YOUR_INSTALLED_JEEKER_PACKAGE
export jeekerApk=/absolute/path/to/jeeker-release.apk
adb shell getprop ro.product.model
adb shell getprop ro.build.version.release
adb shell getprop ro.build.version.sdk
adb shell head -n 1 /proc/meminfo
adb shell pm path "$jeekerPackage"
aapt dump badging "$jeekerApk" | rg '^(package:|sdkVersion:|targetSdkVersion:)'
```

With the device idle, cold-start the installed app three times and record `TotalTime`, `WaitTime` and when the first screen is usable. Use the same launch account and state across samples. Disable developer performance overlays during measurement.

```sh
adb shell am start -S -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -p "$jeekerPackage"
```

Before each run, reset frame statistics and note the start timestamp. Record total and janky frames from `gfxinfo` and collect the `framestats` output to compare scroll passes. Read total PSS in KiB immediately after launch, after Job lists and after the core loop. The time-filtered crash and events buffers help confirm app crashes and ANRs during the run.

```sh
jeekerRunStart=$(adb shell date '+%m-%d %H:%M:%S.000' | tr -d '\r')
adb shell dumpsys gfxinfo "$jeekerPackage" reset
adb shell dumpsys meminfo "$jeekerPackage"
# Walk and scroll the flows below, then capture the results.
adb shell dumpsys gfxinfo "$jeekerPackage" framestats > jeeker-frames.txt
adb shell dumpsys meminfo "$jeekerPackage" > jeeker-memory.txt
adb logcat -b crash -b events -d -T "$jeekerRunStart" > jeeker-crashes.txt
```

Walk sign-in, For you, Browse jobs and several result pages. Open a job, apply and send a message. Switch to the client to post a job, review applications, hire using test checkout, then exercise mark done and completion confirmation with both roles. Record freezes, process restarts, crashes, screen transitions and the worst scroll pass. Repeat the affected flow after each fix. Mobile now virtualizes job rows and memoizes their unchanged contents. Its effect on the floor handset and the rest of the core loop remain open.
