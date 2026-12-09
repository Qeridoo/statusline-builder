# Statusline Builder

[English](README.md) · **Deutsch**

Die Claude-Code-Statusline im Browser zusammenstellen: Segmente wählen, sortieren,
gestalten — und als lauffähiges Skript, als Übergabe-Prompt für Claude oder als
Config exportieren, die sich später wieder einlesen lässt. Die Oberfläche gibt es
auf Deutsch und Englisch.

**[Builder öffnen →](https://qeridoo.github.io/statusline-builder/)**

![Der Builder](docs/media/builder.png)

Alternativ `index.html` per Doppelklick öffnen. Kein Build-Schritt, kein Server,
keine Netzwerkzugriffe: alles steckt in dieser einen Datei.

## Eine Zeile bauen

- **Labels** — jede Zeile hat ein Label-Feld. Leer lassen heißt: es wird nichts
  gedruckt; steht etwas drin, wird genau dieser Text verwendet. Aus `ctx` kann so
  `kontext` oder `k` werden. Das Emoji-Feld verhält sich genauso: leer heißt kein
  Emoji.
- **Blöcke** — `+ Block` fügt ein Segment ein, das nur freier Text ist. Anders als
  ein echtes Segment wird es **immer** gedruckt und eignet sich damit als fester
  Trenner zwischen Gruppen. Per Drag & Drop an die gewünschte Stelle ziehen.
- **Trenner je Zeile** — jede Zeile hat ihr eigenes Trennerfeld, mit den üblichen
  Zeichen als Vorschlag und beliebigem Freitext.
- **Tooltips** — beim Überfahren oder Fokussieren eines Segments erscheint, was der
  Wert bedeutet und aus welchem Payload-Feld er kommt.
- **Bestehende Zeile laden** — der Tab **Laden** liest ein von diesem Werkzeug
  erzeugtes `statusline.js` (der `CFG`-Block wird herausgelöst) oder eine gesicherte
  Config-JSON, eingefügt oder als Datei. Eine handgeschriebene Bash-Statusline lässt
  sich nicht übernehmen; die App sagt das, statt still zu scheitern.
- **Darstellung** — Segmente, die etwas messen (Kontext, die Limits, der Cache,
  Effort), lassen sich zeichnen statt nur drucken: als Balken in sechs Zeichensätzen,
  als Füllstands-Glyphe oder, für das 5-Stunden-, Wochen- und Ausgabenfenster, als
  Tempo-Balken. Die Zellenzahl wird je Zeile eingestellt.
- **Paletten** — Standard, Catppuccin Mocha und Latte, Dracula, Nord, Tokyo Night,
  Gruvbox und Rosé Pine. Beim Wechsel wird jede Farbe getauscht, die in der Palette
  eine Rolle spielt; von Hand gewählte Farben bleiben. Die Vorschau übernimmt den
  Hintergrund der Palette.
- **Vorlagen** — sechs Start-Layouts: Klassisch, Minimal, Budget & Limits, Cache im
  Blick, Fokus Kontext und ein dreizeiliges Dashboard. Eine Vorlage ersetzt das
  Layout; *Vorlage zurücknehmen* holt es zurück, bis zur nächsten Änderung.

Alles liegt im `localStorage`, die Seite öffnet also dort, wo du aufgehört hast.

## Balken, Füllstand und Tempo-Balken

```
🎯 ▰▰▰▱▱▱▱▱ 32%      Balken
🎯 ██▋      32%      glatter Balken, in Achtelzellen auf durchgehender Spur
🎯 ◔ 32%             Füllstand
🎯 ▀▀▀▀▀▀▀▀ 32%      Tempo-Balken
```

Der Tempo-Balken packt zwei Balken in eine Reihe `▀`-Zellen. Die obere Hälfte jeder
Zelle zeigt, wie viel vom Fenster verbraucht ist, in der Farbe des Segments; die
untere Hälfte, ihr Hintergrund, wie viel vom Fenster verstrichen ist. Läuft das
farbige Oben über das graue Unten hinaus, ist der Verbrauch der Uhr voraus.

Balken zeichnen ihren ungefüllten Teil in der Spurfarbe, der Tempo-Balken seine
verstrichene Hälfte in einer zweiten. Beide stehen in der Config als `meterTrack` und
`meterElapsed` und folgen der Palette.

## Das Cheatsheet

Der Tab **Cheatsheet** rendert deine Zeile mit einer Erklärung an jedem Segment, als
SVG oder PNG zum Aufheben oder Teilen.

![Das Cheatsheet](docs/media/cheatsheet-de.png)

Die Beschriftungen wechseln sich über und unter der Zeile ab und werden in so wenige
Reihen gepackt, wie überschneidungsfrei möglich ist — das Layout hält also bei fünf
Segmenten genauso wie bei fünfzehn.

## Warum Node und nicht jq

Die meisten Statusline-Skripte rufen für jedes Feld `jq` auf. Das ist langsam —
zwanzig `jq`-Prozesse pro Render — und es scheitert lautlos, wenn `jq` nicht
installiert ist: jedes Feld bleibt leer und die Statusline rendert eine leere Zeile.

Das erzeugte Skript ist reines Node ohne Abhängigkeiten. Gemessen unter Windows 11:

| Ansatz | Kosten pro Render |
|---|---|
| Node, ein Prozess | ~80 ms |
| `bash` allein, vor dem ersten `jq`-Aufruf | ~68 ms |
| PowerShell | ~250–400 ms |

## Installation

Der Installationsblock in der App führt mit den passenden Befehlen für deine
Plattform durch die Schritte; oben Windows, macOS oder Linux wählen.

**1. Skript kopieren.** Dafür den Knopf **Skript kopieren** im Installationsblock
nehmen, nicht den Kopieren-Knopf über den Tabs. Er nimmt immer das erzeugte Skript,
egal welcher Tab gerade offen ist — kopierst du versehentlich den **Config**-Tab,
landet eine JSON-Datei in der Datei, die Node nicht ausführen kann.

**2. In die Datei schreiben.** Ohne Download; diese Befehle lesen die Zwischenablage
direkt:

| Plattform | Befehl |
|---|---|
| Windows (PowerShell) | `Get-Clipboard -Raw \| Set-Content -Encoding utf8 "C:\Users\<du>\.claude\statusline.js"` |
| macOS | `pbpaste > "$HOME/.claude/statusline.js"` |
| Linux (X11) | `xclip -selection clipboard -o > "$HOME/.claude/statusline.js"` |

Unter Wayland tritt `wl-paste` an die Stelle von `xclip -selection clipboard -o`.

**3. `~/.claude/settings.json` darauf zeigen lassen.**

```json
"statusLine": {
  "type": "command",
  "command": "node \"C:/Users/<du>/.claude/statusline.js\"",
  "refreshInterval": 10
}
```

Der Builder ergänzt `refreshInterval`, sobald die Zeile etwas zeigt, das mit der Uhr
läuft — einen Countdown, die Cache-Restzeit, einen Tempo-Wert. Sonst zeichnet Claude
Code die Zeile nur bei Ereignissen neu, und in einer ruhenden Session blieben diese
Werte stehen. Steht `vim_mode` in der Zeile, setzt er außerdem
`hideVimModeIndicator`, damit der Modus nicht doppelt erscheint.

Unter macOS und Linux genügt `node ~/.claude/statusline.js` — der Befehl läuft durch
eine Shell, die die Tilde auflöst. Unter Windows nicht, dort gehört der volle Pfad
hinein.

Der Befehl muss mit `node` beginnen. Kommst du von einem `bash …/statusline.sh`-
Eintrag, ist es leicht, nur den Pfad zu ändern und `bash` stehen zu lassen; dann
läuft weiter das alte Skript und die Leiste bleibt leer. Die `.sh` selbst kann
liegen bleiben — sobald `settings.json` woanders hinzeigt, ruft sie niemand mehr auf.

**4. Gegenprobe.** Die erste Zeile der Datei muss `#!/usr/bin/env node` sein:

```bash
head -1 ~/.claude/statusline.js                                  # macOS, Linux
Get-Content "C:\Users\<du>\.claude\statusline.js" -TotalCount 1  # Windows
```

Ein führendes `{` heißt: es wurde der Config-Tab kopiert statt des Skripts.

Alles Konfigurierbare steht im erzeugten Skript oben im `CFG`-Objekt, bleibt also
von Hand editierbar — und der Tab **Laden** liest es wieder ein.

## Limit-Log

Claude Code gibt `rate_limits` nur an den Statusline-Befehl weiter, und nur solange
eine Session läuft — ist die Zeile gezeichnet, sind die Zahlen weg. Mit **Rate-Limits
mitschreiben** im Installationsblock hängt das Skript bei jedem Aufruf eine JSON-Zeile
an eine Datei an (`~/.claude/usage-log.jsonl`, sofern du nichts anderes einträgst),
die ein Dashboard oder eine spätere Auswertung lesen kann:

```json
{"ts":1786442400000,"five":{"p":1.2,"r":1786460040},"seven":{"p":32.4,"r":1786788000},"model":"Opus 5","ctx":10.4,"repo":{"host":"github.com","owner":"example","name":"statusline"},"v":"2.1.311"}
```

`p` ist `used_percentage`, `r` ist `resets_at` in Epoch-Sekunden; hinter einem
Gateway folgt ein Eintrag `spend`. Aufrufe ohne `rate_limits` schreiben nichts. Ab
5 MB wird die Datei in `.1.jsonl` umbenannt und eine neue begonnen. `~` steht auch
unter Windows für das Home-Verzeichnis, fehlende Ordner werden angelegt.

Erst wird die Zeile ausgegeben, danach die Datei geschrieben, in einem `try`: Eine
volle Platte oder eine gesperrte Datei verzögert oder leert die Statusline nie. In der
Config heißt die Einstellung `usageLog` — `false` oder der Pfad.

## Der Payload

Die Feldnamen folgen dem Schema, das die Claude-Code-Binary in Version 2.1.311
dokumentiert. Optionale Schlüssel sind mit `?` markiert.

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

Es gibt zwei Abo-Buckets, `five_hour` und `seven_day` — ein Fünf-Tage-Limit
existiert nicht — und hinter einem Claude-Gateway `spend_limit`, dessen Fenster
seinem Zeitraum folgt. `resets_at` wird als Epoch-Sekunden, Epoch-Millisekunden oder
ISO-String akzeptiert. `workspace.repo` ist ein Objekt; ein einfacher String, wie ihn
ältere Versionen schickten, wird ebenfalls gelesen.

`prompt_cache` wird nur ausgewertet, wenn `caching_observed` true ist. Ein Anbieter,
der keine Cache-Tokens meldet, sähe sonst dauerhaft kalt aus.

## Abgeleitete Werte

Einige Werte im Katalog stehen nicht im Payload. Vier davon werden aus dem
Wochen-Bucket berechnet: `U` ist `seven_day.used_percentage`, `R` ist `resets_at`,
`f` der verstrichene Anteil des Sieben-Tage-Fensters.

| Segment | Beispiel | Formel |
|---|---|---|
| `weekly_even_burn` | `▼10` | `U − f·100`, dargestellt als `▼` unter und `▲` über der Linie |
| `weekly_pace` | `17%/d` | `(100 − U) / verbleibende Tage` — was ab jetzt pro Tag drin ist |
| `weekly_today_left` | `73%t` | Tagesindex `d = ⌊f·7⌋`, Anteil `s = 100/7`, heute verbraucht `U − d·s`, Ergebnis `(s − heute)/s · 100` |
| `mood` | `😼` | der schlechteste Wert aus Kontext %, 5h % und 7d %, auf eine Emoji-Skala abgebildet |

`weekly_today_left` ist bei 100 gedeckelt, kann aber negativ werden — unter null
heißt, dass der heutige Verbrauch schon den morgigen Anteil angreift.

Der Wert ist außerdem eine **Näherung**. Der Payload enthält keine Historie, die
Rechnung nimmt also an, dass der Verbrauch vor heute der gleichmäßigen Linie folgte.
Wer montags viel und seitdem nichts verbraucht hat, sieht einen zu niedrigen Wert.
`weekly_even_burn` ist exakt und für die Woche insgesamt die verlässlichere Zahl.

Die übrigen kommen aus den anderen Buckets und der Session:

| Segment | Beispiel | Formel |
|---|---|---|
| `limit_5h_burn` | `⇡10` | `U − f·100` für das 5-Stunden-Fenster: Prozentpunkte vor (`⇡`) oder hinter (`⇣`) der Uhr |
| `run_out` | `5h 37m` | je Bucket, sobald zehn Minuten vergangen sind: voll bei `jetzt + (100 − U) · verstrichen / U`; angezeigt, wenn das vor dem Reset liegt, der früheste Bucket gewinnt |
| `cost_rate` | `$4.91/h` | `total_cost_usd` pro Stunde `total_duration_ms`, ab der ersten Minute |
| `cache_timer` | `36m`, `cold` | `expires_at − jetzt`, solange `warm`; gefärbt nach dem verbleibenden Anteil der TTL von 5m oder 1h |
| `spend_usd` | `$19/$50` | `used_usd` und `limit_usd`, gefärbt nach `used_percentage` |

Auch `run_out` kommt ohne Zustand aus: Sein Tempo ist der Durchschnitt seit Beginn
des Fensters, nicht das der letzten Minuten.

## Entwicklung

```bash
npm test        # node --test — 208 Tests
node build.js   # erzeugt index.html neu aus src/
./test.sh pfad/zu/statusline.js   # schickt sample-payload.json durch ein erzeugtes Skript
```

Aufbau der Quellen:

| Datei | Zuständigkeit |
|---|---|
| `src/i18n.js` | sämtliche Oberflächentexte auf Englisch und Deutsch |
| `src/format.js` | Wertformatierer; jeder gibt `null` zurück, was er nicht darstellen kann |
| `src/derive.js` | Verbrauchs- und Reichweitenrechnung, Cache-Restzeit, Ausgaben- und PR-Werte |
| `src/color.js` | feste, Schwellen- und Verlaufsfarben sowie ANSI-Umhüllung |
| `src/catalog.js` | der Segmentkatalog — alle 55 Segmente als Daten, mit Erklärungen |
| `src/presets.js` | Farbpaletten und die Start-Layouts |
| `src/render.js` | Config plus Payload zu Terminalausgabe oder Vorschau-Markup, samt Balken und Füllstand |
| `src/cheatsheet.js` | Callout-Layout und das annotierte SVG |
| `src/runtime.js` | die eigenständige Engine im erzeugten Skript |
| `src/generate.js` | die Exportformate und die Leser, die sie rückgängig machen |
| `src/state.js` | ein Zustandsobjekt, gesichert im `localStorage` |
| `src/ui.js`, `src/ui-export.js` | Katalog, Builder-Zeilen, Vorschau, Export-Panel |
| `build.js` | entfernt Imports und Exports, fügt alles zu `index.html` zusammen |

### Zur doppelten Runtime

`src/runtime.js` wiederholt die Logik von `format.js`, `derive.js`, `color.js` und
`render.js` als String, weil die erzeugte Datei in `~/.claude` liegt und
eigenständig laufen muss. Diese Dopplung wird nicht geglaubt, sondern abgesichert:
`test/generate.test.js` rendert dieselbe Config über beide Wege — einmal per
`renderAnsi`, einmal durch tatsächliches Ausführen des erzeugten Skripts als
Unterprozess — und prüft, dass beide Ausgaben byteidentisch sind, über jedes Segment
des Katalogs. `test/widgets.test.js` tut dasselbe für jede Darstellungsform und
jeden Balkenstil, auch bei vollen, leeren und fehlenden Fenstern. Wer den einen Weg
ohne den anderen ändert, bekommt einen roten Test.

Das erzeugte Skript respektiert `SL_NOW` (Epoch-Millisekunden), damit diese
Vergleiche reproduzierbar sind.

### Oberfläche ohne Browser testen

`test/ui-smoke.test.js` lässt das gebaute Bundle gegen einen kleinen DOM-Ersatz in
`node:vm` laufen. Die Element-IDs stammen aus `index.template.html` statt aus einer
gepflegten Liste — ein Tippfehler in einer der beiden Dateien lässt
`getElementById` `null` liefern und `mount()` scheitern.

Dieser Ersatz prüft Verhalten, nicht Darstellung: Er meldet ein Element bereitwillig
als versteckt, während CSS es weiter anzeigen würde. Layout, Überschneidungen und
Sichtbarkeit brauchen einen echten Browser.

## Danksagung

Die Darstellungsformen, der Tempo-Balken, die Paletten und die Vorlagen greifen Ideen
aus [CCometixLine](https://github.com/Haleclipse/CCometixLine) (MIT) auf, einer in
Rust geschriebenen Statusline für Claude Code.

## Lizenz

MIT
