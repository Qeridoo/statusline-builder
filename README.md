# Statusline Builder

**English** · [Deutsch](README.de.md)

Compose a Claude Code status line in the browser: pick segments, order them, style
them, and export a runnable script, a handover prompt for Claude, or a config you
can read back in later. The interface is available in English and German.

**[Open the builder →](https://qeridoo.github.io/statusline-builder/)**

![The builder](docs/media/builder.png)

Or open `index.html` by double-clicking it. There is no build step, no server, and
no network access: everything is inlined into that one file.

## Composing a line

- **Labels** — every row has a label field. Leave it empty and nothing is printed;
  type into it and that exact text is used, so `ctx` can become `context` or `c`.
  The emoji field behaves the same way: empty means no emoji.
- **Blocks** — `+ Block` adds a segment that is just free text. Unlike a real
  segment it always prints, so it works as a fixed divider between groups. Drag it
  wherever you want the break.
- **Separators per line** — each line has its own separator field, with the common
  ones offered as suggestions and anything else accepted as free text.
- **Tooltips** — hovering or focusing a segment explains what its number means and
  which payload field it comes from.
- **Loading an existing line** — the **Load** tab reads a `statusline.js` this tool
  generated (it pulls the `CFG` block back out) or a saved config JSON, from a paste
  or a file. A hand-written bash status line cannot be imported; the app says so
  rather than failing quietly.
- **Display forms** — a segment that measures something (context, the limits, the
  cache, effort) can be drawn instead of only printed: as a bar in six glyph sets, as
  a one-glyph gauge, or, for the five-hour, weekly and spend windows, as a pace bar.
  The cell count is set per row.
- **Palettes** — Default, Catppuccin Mocha and Latte, Dracula, Nord, Tokyo Night,
  Gruvbox and Rosé Pine. Switching swaps every colour that plays a role in the
  palette, so colours you picked by hand stay. The preview takes on the palette's
  background.
- **Presets** — six starting layouts: Classic, Minimal, Budget & limits, Cache-aware,
  Context focus and a three-line Dashboard. Picking one replaces the layout; *undo
  preset* takes it back until the next change.

Everything is kept in `localStorage`, so the page reopens where you left it.

## Bars, gauges and the pace bar

```
🎯 ▰▰▰▱▱▱▱▱ 32%      bar
🎯 ██▋      32%      smooth bar, eighth-cell steps on a solid track
🎯 ◔ 32%             gauge
🎯 ▀▀▀▀▀▀▀▀ 32%      pace bar
```

The pace bar packs two bars into one row of `▀` cells. The upper half of each cell
is how much of the window is used, in the segment's colour; the lower half, its
background, is how much of the window has passed. Where the coloured top runs past
the grey bottom, usage is ahead of the clock.

Bars draw their unfilled part in the track colour, the pace bar its elapsed half in a
second one. Both live in the config as `meterTrack` and `meterElapsed` and follow the
palette.

## The cheat sheet

The **Cheat sheet** tab renders your line with a caption on every segment, as an SVG
or PNG to keep or share.

![The cheat sheet](docs/media/cheatsheet.png)

Callouts alternate above and below the line and are packed into as few rows as fit
without overlapping, so the layout holds whether you run five segments or fifteen.

## Why Node and not jq

Most status line scripts shell out to `jq` for every field. That is slow — twenty
`jq` processes per render — and it fails silently when `jq` is not installed: every
field resolves to empty and the status line renders as a blank line.

The generated script is plain Node with no dependencies. Measured on Windows 11:

| Approach | Cost per render |
|---|---|
| Node, one process | ~80 ms |
| `bash` alone, before any `jq` call | ~68 ms |
| PowerShell | ~250–400 ms |

## Install

The app's install block walks through this with the right commands for your
platform; pick Windows, macOS or Linux at its top. The steps are:

**1. Copy the script.** Use the **Copy script** button in the install block, not the
copy button above the tabs. It always takes the generated script, whichever tab
happens to be open — copying the **Config** tab by mistake writes a JSON file that
Node cannot run.

**2. Write it to the file.** No download needed; these read the clipboard directly:

| Platform | Command |
|---|---|
| Windows (PowerShell) | `Get-Clipboard -Raw \| Set-Content -Encoding utf8 "C:\Users\<you>\.claude\statusline.js"` |
| macOS | `pbpaste > "$HOME/.claude/statusline.js"` |
| Linux (X11) | `xclip -selection clipboard -o > "$HOME/.claude/statusline.js"` |

On Wayland, `wl-paste` replaces `xclip -selection clipboard -o`.

**3. Point `~/.claude/settings.json` at it.**

```json
"statusLine": {
  "type": "command",
  "command": "node \"C:/Users/<you>/.claude/statusline.js\"",
  "refreshInterval": 10
}
```

The builder adds `refreshInterval` when the line shows something that moves with the
clock — a countdown, the cache timer, a pace value. Claude Code otherwise redraws the
line only on events, so in an idle session those would stand still. With `vim_mode`
in the line it also sets `hideVimModeIndicator`, so the mode is not shown twice.

On macOS and Linux `node ~/.claude/statusline.js` is enough — the command runs
through a shell, which expands the tilde. On Windows it does not, so use the full
path there.

The command must start with `node`. Coming from a `bash …/statusline.sh` entry, it
is easy to change only the path and leave `bash` in place; then the old script keeps
running and the line stays blank. The `.sh` itself can stay where it is — once
`settings.json` points elsewhere, nothing calls it.

**4. Check it.** The first line of the file must be `#!/usr/bin/env node`:

```bash
head -1 ~/.claude/statusline.js                                   # macOS, Linux
Get-Content "C:\Users\<you>\.claude\statusline.js" -TotalCount 1  # Windows
```

A leading `{` means the Config tab was copied instead of the script.

Everything configurable in the generated file lives in the `CFG` object at the top,
so it stays editable by hand — and the **Load** tab reads it back in.

## Limit log

Claude Code hands `rate_limits` to the status line command only, and only while a
session runs — once the line is drawn, the numbers are gone. Tick **Log the rate
limits** in the install block and the script appends one JSON line per call to a file
(`~/.claude/usage-log.jsonl` unless you change it), which a dashboard or a later
analysis can read:

```json
{"ts":1786442400000,"five":{"p":1.2,"r":1786460040},"seven":{"p":32.4,"r":1786788000},"model":"Opus 5","ctx":10.4,"repo":{"host":"github.com","owner":"example","name":"statusline"},"v":"2.1.311"}
```

`p` is `used_percentage`, `r` is `resets_at` in epoch seconds; behind a gateway
a `spend` entry follows. Calls without `rate_limits` write nothing. Past 5 MB the
file is renamed to `.1.jsonl` and a new one started. `~` means the home directory
on Windows too, and missing folders are created.

The line is printed first and the file written after, inside a `try`: a full disk
or a locked file never delays or blanks the status line. In the config the setting
is `usageLog` — `false`, or the path.

## The payload

Field names follow the schema documented in the Claude Code binary, version
2.1.311. Optional keys are marked `?`.

```
session_id, transcript_path, cwd, prompt_id, permission_mode, agent_id, agent_type
effort?: { level }                      low | medium | high | xhigh | max
session_name?
model: { id, display_name }
workspace: { current_dir, project_dir, added_dirs[], git_worktree?,
             repo?: { host, owner, name } }
version
output_style: { name }
cost: { total_cost_usd, total_duration_ms, total_api_duration_ms,
        total_lines_added, total_lines_removed }
context_window: { total_input_tokens, total_output_tokens, context_window_size,
                  current_usage: { input_tokens, output_tokens,
                                   cache_creation_input_tokens,
                                   cache_read_input_tokens },
                  used_percentage, remaining_percentage }
exceeds_200k_tokens, fast_mode
thinking: { enabled }
rate_limits?: { five_hour?:   { used_percentage, resets_at },
                seven_day?:   { used_percentage, resets_at },
                spend_limit?: { used_percentage, resets_at, used_usd?, limit_usd?,
                                period?: daily | weekly | monthly } }
prompt_cache?: { warm, caching_observed, ttl: 5m | 1h, expires_at, requests,
                 misses, expected_rebuilds, hit_ratio, cache_write_tokens,
                 miss_recache_tokens, last_miss_at, last_miss_cause?: { causes[] },
                 miss_causes, recache_tokens_if_cold }
vim?:      { mode }
agent?:    { name, type? }
remote?:   { session_id }
pr?:       { number, url, review_state?, kind? }
worktree?: { name, path, branch, original_cwd, original_branch }
```

There are two subscription buckets, `five_hour` and `seven_day` — there is no
five-day bucket — and, behind a Claude gateway, `spend_limit`, whose window follows
its period. `resets_at` is accepted as epoch seconds, epoch milliseconds, or an ISO
string. `workspace.repo` is an object; a plain string, as older versions sent, is
read too.

`prompt_cache` is only read when `caching_observed` is true. A provider that reports
no cache tokens would otherwise look permanently cold.

## Derived metrics

Some values in the catalogue are not in the payload. Four are computed from the
weekly bucket, where `U` is `seven_day.used_percentage`, `R` is `resets_at`, and `f`
is the elapsed fraction of the seven-day window.

| Segment | Example | Formula |
|---|---|---|
| `weekly_even_burn` | `▼10` | `U − f·100`, rendered `▼` under the line and `▲` over it |
| `weekly_pace` | `17%/d` | `(100 − U) / daysLeft` — what you can spend per day from here |
| `weekly_today_left` | `73%t` | day index `d = ⌊f·7⌋`, slice `s = 100/7`, used today `U − d·s`, result `(s − usedToday)/s · 100` |
| `mood` | `😼` | the worst of context %, 5h % and 7d %, mapped through an emoji ladder |

`weekly_today_left` is capped at 100 but may go negative — below zero means today has
started eating tomorrow's share.

It is also an **approximation**. The payload carries no history, so the calculation
assumes usage before today tracked the even-burn line. If you burned a lot on Monday
and nothing since, it will read low. `weekly_even_burn` is exact and is the better
number to trust for the week as a whole.

The others come from the remaining buckets and the session:

| Segment | Example | Formula |
|---|---|---|
| `limit_5h_burn` | `⇡10` | `U − f·100` for the five-hour window: points ahead of (`⇡`) or behind (`⇣`) the clock |
| `run_out` | `5h 37m` | per bucket, once ten minutes are gone: full at `now + (100 − U) · elapsed / U`; shown when that comes before the reset, earliest bucket wins |
| `cost_rate` | `$4.91/h` | `total_cost_usd` per hour of `total_duration_ms`, from the first minute on |
| `cache_timer` | `36m`, `cold` | `expires_at − now` while `warm`; coloured by the share of the 5m or 1h TTL left |
| `spend_usd` | `$19/$50` | `used_usd` and `limit_usd`, coloured by `used_percentage` |

`run_out` is stateless like the others: its rate is the average since the window
opened, not the last few minutes.

## Development

```bash
npm test        # node --test — 208 tests
node build.js   # regenerates index.html from src/
./test.sh path/to/statusline.js   # pipes sample-payload.json through a generated script
```

Source layout:

| File | Responsibility |
|---|---|
| `src/i18n.js` | every interface string, in English and German |
| `src/format.js` | value formatters; every one returns `null` for input it cannot show |
| `src/derive.js` | the burn and run-out maths, the cache timer, spend and PR values |
| `src/color.js` | static, threshold and gradient colours, plus ANSI wrapping |
| `src/catalog.js` | the segment catalogue — all 55 segments as data, with explanations |
| `src/presets.js` | colour palettes and the starting layouts |
| `src/render.js` | config plus payload to terminal output or preview markup, bars and gauges included |
| `src/cheatsheet.js` | callout layout and the annotated SVG |
| `src/runtime.js` | the standalone engine that ships inside the generated script |
| `src/generate.js` | the export formats and the readers that undo them |
| `src/state.js` | one state object, persisted to `localStorage` |
| `src/ui.js`, `src/ui-export.js` | catalogue, builder rows, preview, export panel |
| `build.js` | strips imports and exports, concatenates into `index.html` |

### On the duplicated runtime

`src/runtime.js` repeats the logic of `format.js`, `derive.js`, `color.js` and
`render.js` as a string, because the generated file lives in `~/.claude` and has to
stand alone. That duplication is guarded rather than trusted: `test/generate.test.js`
renders the same config through both paths — once via `renderAnsi`, once by actually
executing the generated script as a subprocess — and asserts the two outputs are
byte-identical, across every segment in the catalogue. `test/widgets.test.js` does
the same for every display form and bar style, including full, empty and missing
windows. Changing one path without the other fails the suite.

The generated script honours `SL_NOW` (epoch milliseconds) so those comparisons are
reproducible.

### Testing the interface without a browser

`test/ui-smoke.test.js` runs the built bundle against a small DOM shim in `node:vm`.
The element ids come from `index.template.html` rather than a hand-kept list, so a
typo in either file makes `getElementById` return `null` and `mount()` throw.

That shim checks behaviour, not rendering — it happily reports an element as hidden
when CSS would still show it. Layout, overlap and visibility need a real browser.

## Acknowledgements

The display forms, the pace bar, the palettes and the presets follow ideas from
[CCometixLine](https://github.com/Haleclipse/CCometixLine) (MIT), a status line for
Claude Code written in Rust.

## Licence

MIT
