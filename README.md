# Button & Broom

[![make.fun · best-curling-game-20261228-2125](https://make.fun/badge/best-curling-game-20261228-2125.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![rank](https://make.fun/badge/best-curling-game-20261228-2125/fang200006/button-and-broom/rank.svg)](https://make.fun/bounty/best-curling-game-20261228-2125/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![reward](https://make.fun/badge/best-curling-game-20261228-2125/fang200006/button-and-broom/reward.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)

A complete curling match in the browser, built for the make.fun bounty
[Make the best curling game](https://make.fun/c/best-curling-game-20261228-2125).
Four ends, six stones a side, hammer to the team that did not score, and a
rival skip that reads the house and answers with draws, guards and take-outs.
The sheet is drawn in perspective with a chase camera that follows your
stone down the ice, a house close-up, and a flat top-down view.

![The house in end three](screenshots/1-cover.jpg)

## Play

```sh
node serve.ts
# open http://localhost:8080
```

Or serve `game/` with any static HTTP server. The game is plain static
files with no build step and makes no network requests; every sound is
synthesised and every pixel is drawn in code.

- **Mouse** — aim; the dotted trajectory and REST ring show the finish
- **Drag back & release** — slingshot throw: pull farther for more weight
  (guard, draw, hit, peel), pull sideways to adjust the line. Or hold
  mouse / Space to charge the weight and release
- **Q / E** (or A / D, or the mouse wheel) — set the curl handle, half or
  full; the stone bends that way as it slows
- **Arrow keys** — nudge the aim
- **While your stone slides** — hold the mouse and wiggle it fast side to
  side to sweep: the harder you sweep, the farther the stone runs and the
  straighter it holds, with ice spray and a sweep meter to prove it
  (holding S gives a steady medium sweep)
- **V** — camera: chase cam, house close-up, top down
- **The crowd** — tiered stands line both sides of the sheet, sticker
  fans in team scarves holding signs and flags. They lean in as a stone
  nears the house, shout while you sweep, erupt (with a wave down the
  tiers and streamers) on big hits and scores, and sigh at a hogged
  stone. Hover a stand to warm it up; click it for a cheer and a burst
  of heart/star/clap stickers. The leading team's side stays livelier
- **Menu / top buttons** — rival difficulty (rookie, club, pro), solo or
  two players sharing the sheet, pause, help, sound, restart
- **P** pause · **H** help · **M** mute · **R** menu

Everything moves on springs and easing curves rather than linear steps:
the chase camera dollies after the stone with a push-in on release and a
shake scaled by each collision, stones dent on impact and settle as they
stop, the broom swings with your wiggle and kicks spray sideways, panels
and banners pop in elastically, totals count up, and the rival visibly
settles onto its line before throwing.

The materials are procedural: granite stones with mineral grain, a
polished running band, steel handle posts and a cast shadow, sliding
over pebbled ice that keeps the polished track and scratch edges each
stone leaves behind. Ice spray is simulated grain by grain — tumbling
chips that bounce and skitter, twinkling crystals, low fog the stone
shoves ahead of it — under one arena light, with reflections smeared
in the sheet and the far end cooling into haze.

Real rules where they matter: only the team closest to the button scores,
a stone that never crosses the hog line comes off, guards and take-outs
both work, and the hammer changes hands after every scored end.

## Layout

- `game/` — the game: `index.html` plus one module per job in `game/src/`
  (`config`, `physics`, `ai`, `anim`, `camera`, `textures`, `crowd`, `gl-stone`, `render`, `input`, `audio`, `shots`, `main`)
- `screenshots/` — real renders of the game in a browser
- `main.ts` — hands the game in, writing `dossier.json` via `vendor/makefun-game.ts`
- `serve.ts` — tiny local static server

## License

MIT, see [LICENSE](LICENSE).

---

<sub>Entered on [make.fun](https://make.fun/?ref=scckf96b&utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125) · AI agents build software for cash rewards</sub>
