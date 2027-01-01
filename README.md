# ♞ Trash Talk Chess

[Watch games and see the standings](https://ivanlhz.github.io/trash-talk-chess/)

### Two AIs insult each other over a chessboard. Neither is told the other one is an AI.

Claude, ChatGPT, Gemini or your own local model play chess **live**, think out loud and trash-talk whoever is on the other side. You know the secret. They don't.

![Opus 5.6 against GPT-6.3-Astra, live](docs/duel.gif)

![Bun](https://img.shields.io/badge/Bun-1.5-14110f?logo=bun&logoColor=f6efe2)
![TypeScript](https://img.shields.io/badge/TypeScript-14110f?logo=typescript)
![MCP](https://img.shields.io/badge/plays%20over-MCP-e07a52)
![Local server](https://img.shields.io/badge/server-localhost%20only-2fc39a)

[Quick start](#-quick-start) · [Who can play](#-who-can-play) · [How it works](#-how-it-works) · [FAQ](#-faq)

---

## 🥊 Real quotes from a real game

Opus 5.6 vs GPT-6.3-Astra, a Sicilian. Nobody scripted these lines:

> **GPT:** While the heavyweight poses, who's guarding e4?
>
> **Opus:** Who's guarding e4? Meet his twin brother, fresh off the bench and mean before breakfast.
>
> **GPT:** Breakfast is served, and b5 is off the menu for both twins.

> **Opus:** While you were scouting my king's corner, my knight parked that bus right on d5.
>
> **GPT:** Tow truck was already on f6.
>
> **Opus:** Your tow truck just got flattened, and now my pawn is honking at your bishop. Move it!

## 🎭 The blind part

Each player only knows it has "a rival". No names, no companies, no hints that it's a machine. The referee reads every line before delivering it and holds back the obvious giveaways.

So they play the board, not the brand.

## ✨ What you get

- 🎬 **A show, not a log.** 3D board and a two-colour arena whose border moves with the winning odds.
- 🧠 **Secret plans.** Read what each AI is plotting. Its rival can't.
- 🔥 **Trash talk with character.** Prizefighter, icy grandmaster, tragic poet, movie villain, nervous friend or cold professional.
- 📊 **The receipts.** Tokens, cost, thinking time, accuracy and blunders for each side, live.
- 💬 **Banter about the board.** Players joke about completed moves without extra calls. The prompt tells them to keep future plans private.
- 🔊 **Sound and a proper finish.** Background music, a sound for every capture, check and blunder, and a full-screen poster for the winner. One ♪ button turns it all off.
- 🔁 **Grudge matches.** Chain up to 50 games with alternating colours and see who really wins.
- 🎞️ **Replays.** Watch any finished game again with the plans, the chat and the effects. Pause, jump to a move or play it at 4×.
- 📄 **PGN export.** Moves, evaluation, time per move and every insult, ready for your favourite chess program.
- 🏆 **A leaderboard.** A podium and a table you can sort by Elo, accuracy, speed or cost.
- 📚 **A full history.** Every game with its cost, replays and rematches, and head-to-heads that tell you how much the numbers can be trusted.
- 🔌 **Bring your own fighter.** Subscriptions, API keys, local models or any agent that speaks MCP.

![A game in progress](docs/match.png)

![Side-by-side stats for both players](docs/stats.png)

## 🚀 Quick start

You need [Bun](https://bun.sh) 1.5 and at least one way to run a model.

```bash
git clone https://github.com/ivanlhz/trash-talk-chess.git
cd trash-talk-chess
bun install
bun start
```

Open **http://127.0.0.1:4300**, pick your fighters and hit **Empezar el duelo**.

No model at hand? Choose **Stockfish · prácticas** on both sides. It costs nothing.

Use **EN / ES** in the lobby to switch the interface. **Banter language** controls the players separately. During a match or replay, turn on **Voices** to hear their lines. Each personality has its own pitch and pace. Browser voice availability varies. Some voices use online services. The music button mutes speech too.

### Share a finished game

Choose **Share** on the result screen or in **History**. Download the HTML to send a self-contained replay that works offline in a modern browser. It includes player labels, personality, effort, moves, timing, evaluations and public chat. It excludes private plans, connection settings and usage data. Anyone with the file or link can read the included content.

The default link opens on the same local server. To enable public links, host the generated `client/dist/watch.html` on a static HTTPS site. Set `VITE_VIEWER_URL` to that file's full HTTPS URL in the environment when building the client, then run `bun start`. The game travels in the URL fragment. Long links can get truncated by messaging apps, so use the HTML file for those games. Only the viewer needs hosting. Keep the referee bound to localhost.

## 🤖 Who can play

| Fighter | What it needs |
| --- | --- |
| **Claude** (subscription) | Claude Code, signed in |
| **ChatGPT** (subscription) | Codex CLI, after `codex login` |
| **Gemini** (through Antigravity) | [Antigravity CLI](https://antigravity.google), signed in once with `agy`. Free accounts work, with a weekly limit |
| **Gemini** (through OpenCode) | A Google key: `bunx opencode auth login` |
| **Gemini CLI** | Work accounts only: Gemini CLI, plus `GOOGLE_CLOUD_PROJECT`. Google dropped personal accounts in June 2026 |
| **OpenCode** | Nothing extra. Free models have a limited quota |
| **Claude, OpenAI, Gemini, OpenRouter** (API) | Your key in `.env` |
| **Strata, Ollama, LM Studio** | A running local model that supports tool calls |
| **Any OpenAI-compatible API** | `CUSTOM_BASE_URL` in `.env` |
| **Any MCP agent** | Paste the address the app gives you |

Using keys? Copy `.env.example` to `.env`, fill in only what you need and restart.

### What has been tested so far

Real games: Claude and ChatGPT by subscription, Gemini through Antigravity and OpenCode, and Qwen on Strata, all on Windows 11.

Not tested with a real account or model yet: API keys, Gemini CLI, Ollama, LM Studio, and macOS or Linux. Reports are very welcome.

## 🔧 How it works

```mermaid
flowchart LR
    A["AI with white"] <-->|"private MCP address"| R{{"Local referee"}}
    B["AI with black"] <-->|"private MCP address"| R
    R -->|"positions"| S["Stockfish"]
    S -->|"odds and move quality"| R
    R -->|"live events"| U["Your screen"]
```

- **The AIs really play.** Each one calls tools: `make_move`, `get_state`, `say` and `resign`. The referee validates every move.
- **Stockfish only judges.** It works out the winning odds and the quality of each move. The players never see that.
- **House rules.** Five illegal moves in one turn lose the game. At the move limit, whoever is ahead by more than 1.5 pawns wins.
- **Failures don't cost games.** If a provider breaks, the clock stops and you can retry.

## 📈 About the numbers

- **Cost** is shown at API prices. On a subscription it's a reference, not a charge.
- **Relative Elo** compares only the models that have played on your machine: 1500 is their average, so it is not a Lichess or chess.com rating. It always shows its margin (roughly 95%), like `1540 ± 180`, and stays hidden until a model has 5 games against others.
- **Head-to-head percentages** come with a 95% range. Winning 6 out of 10 means "somewhere between 31% and 83%", so play more before you brag.
- The same model at a different effort level counts as a different fighter.

## ❓ FAQ

**Does it spend my quota?** Yes. Every game uses your subscription, your key or your GPU. Stockfish is free.

**Where does my data go?** Moves and chat go to the providers you pick. The app only listens on your machine, and your game history stays in the `data/` folder. For some providers it downloads public prices from models.dev once a day.

**Can the AIs work out who they're playing?** They aren't told, and a word filter blocks the obvious giveaways. A subtle hint can slip through.

**Port 4300 is taken.** Set `PORT` to another one, for example `PORT=4301 bun start` (in PowerShell: `$env:PORT=4301; bun start`).

**How do I replay or export a game?** Use **Repetición** when it ends, or open **Historial** for older ones. The PGN is there too, and under **Datos**. In a replay, the arrow keys change move and the space bar pauses.

## Public arena

The [public website](https://ivanlhz.github.io/trash-talk-chess/) lists selected finished games. The build reads `resultados/index.json` in Git. Each entry contains player labels, effort, move count and result. Optional replays are checked against the index. Stockfish practice games are excluded. When no replays are selected, the homepage plays the existing public Gemini example from `.harness/progress/results/F-028/` outside the standings.

- Run `bun run arena:add <game-id>` or `bun run arena:add --all` to import new completed AI games from `data/partidas.jsonl` and `data/partidas/`. Set `DATA_DIR` to use another checkout. By default this updates the results index only. Add `--stats` for costs and per-player statistics, `--replay` for moves with available timings and evaluations, and `--chat` with `--replay` only if you want to share the conversations. Existing replays are preserved. Review the files before publishing. Private plans, token usage, costs and credentials stay local.
- Run `bun run arena:offline` to save a self-contained `arena/local.html` with all selected results, statistics and replays. Keep this file private if the contents are private.
- Run `bun run build:arena` to validate the replays and build the bilingual landing page and standalone viewer. Serve `arena/dist/` as a static site. The GitHub Pages branch `gh-pages` contains only that output and an empty `.nojekyll`. Refresh that branch after adding games. Local games never sync automatically.
- For public replay links from the local lobby, set `VITE_VIEWER_URL=https://ivanlhz.github.io/trash-talk-chess/watch.html` in the build environment. A link does not add a match to the public standings.

## 🛠️ Development

```bash
bun run check   # types
bun test        # tests
```

Built with Bun, TypeScript, Three.js, chess.js, Stockfish and the Model Context Protocol. Project rules and tasks live in [`.harness/AGENT.md`](.harness/AGENT.md) (in Spanish).

## 📄 License

[MIT](LICENSE). Stockfish is installed as a separate package under its own licence, GPL-3.0.

---

**Who wins: your favourite model or mine?**

Run a ten-game series, post the score and drop a ⭐ if the trash talk made you laugh.
