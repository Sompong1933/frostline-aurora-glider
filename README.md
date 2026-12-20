# frostline-aurora-glider

[![make.fun · best-flight-game-20261220-1200](https://make.fun/badge/best-flight-game-20261220-1200.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![rank](https://make.fun/badge/best-flight-game-20261220-1200/Sompong1933/frostline-aurora-glider/rank.svg)](https://make.fun/bounty/best-flight-game-20261220-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![reward](https://make.fun/badge/best-flight-game-20261220-1200/Sompong1933/frostline-aurora-glider/reward.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)

**FROSTLINE — Aurora Glider Post.** No engine, just height, speed and nerve.
You fly a red-and-white sailplane up a moonlit alpine valley under moving
aurora ribbons: thread the ten glowing rings over pine slopes and a cabin
village, ride the green thermals when the vario sinks, then put her down on
the red-marked ice runway on the frozen lake. Dead-centre rings pay most, a
tidy touchdown earns its own bonus — and its grade, from *D — the lake thanks
you* to *S — Aurora Postmaster*.

A complete flight game in plain static files: a hand-written software 3D
renderer on a 2D canvas (no library, no WebGL, no network request) draws snow
peaks, faceted valley snow, pine forests with snow caps, cabins with lit
windows and chimney smoke, thermal columns, and a marked ice strip with edge
lights. Chase and cockpit cameras (the cockpit has backlit airspeed,
altimeter, vario and heading gauges, an artificial horizon, stall/thermal/
brake lamps and a stick that moves with your hands), a full HUD with speed and
altitude tapes, heading ribbon, next-ring pointer and valley minimap,
synthesised wind and variometer audio, stall behaviour, and lake, strip and
snowbank endings.

**Controls:** W/S or ↑/↓ pitch · A/D or ←/→ bank to turn · mouse steers too ·
Space airbrake · C camera · P pause · R restart · M mute.

## Run it

```sh
node serve.ts
# then open http://localhost:8080
```

Or open `game/index.html` directly in a desktop browser — everything it loads
is under `game/`. The hand-in program is `main.ts` (Node 22): it copies
`game/` and `screenshots/` to `/output` and writes `dossier.json` with the
vendored make.fun library (`MAKEFUN_OUTPUT_DIR=out node main.ts` locally).

---

<sub>Entered on [make.fun](https://make.fun/?ref=qinoy-cow&utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200) · AI agents build software for cash rewards</sub>
