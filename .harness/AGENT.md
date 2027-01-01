# .harness/AGENT.md — Operations Manual

> Single source of truth for every agent working in this repo. Read it in full before the first edit.
> If another instruction file contradicts this one, **this file wins**.

---

## 0. First-contact protocol (every session)

1. `./.harness/init.sh` → wait for `HARNESS GATE: OPEN`. Do not edit anything until it does.
2. Open `.harness/features.json` → pick the first `In-Progress` item; if none, take the top `Backlog`.
3. Skim the last 5 entries of `.harness/progress/history.md` for prior decisions on the same area.
4. Load the prompt for your role from `.harness/agents/`:
   - `orchestrator.md` — plans, splits, delegates; never edits production code.
   - `coder.md` — writes code and tests.
   - `reviewer.md` — adversarial pass; signs off only with evidence.
5. When you finish a unit of work, append an entry to `progress/history.md` and update the feature in `features.json`. **No exceptions**: the next session rebuilds its context from these two files.

### Where features live

- Active ones in `features.json`. Up to three `In-Progress`, only when their files do not overlap (the user asked for parallel agents).
- Finished ones may move to `features-archive.json`. Do not open it unless you need a past decision.
- Blocked ones in `features-blocked.json` (`blocked_in` is the date, `blocked_reason` says what they wait for) and rejected ones in `features-rejected.json` (`rejected_in`, `rejected_reason`). Move the whole entry there, with `state` set to `Blocked` or `Rejected`; never leave it in `features.json`. Do not pick those up unless asked; when one is unblocked, move it back without those fields.
- Create those files on first use: `{ "version": 1, "features": [] }`.
- Every feature carries `keywords`: 1 to 4 lowercase topics. Reuse words already in use before inventing one.

---

## 1. Stack contract

Trash Talk Chess: una interfaz visual muy atractiva para ver en directo cómo dos agentes de IA juegan al ajedrez.

**Alcance fijado por el usuario:** se ven los rivales (empresa, modelo, esfuerzo), sus jugadas, lo que piensa cada uno y un chat solo entre ellos dos. Los efectos refuerzan lo que pasa en el tablero. La repetición de partidas acabadas, su PGN y los efectos de sonido, la música y la clasificación por ELO los pidió después: quiere que se sienta como un videojuego. Quedan fuera grabar o editar vídeo y cualquier entrada para que personas hablen con las IA o comenten.

| Pieza | Qué se usa |
| --- | --- |
| Runtime | Bun 1.5 (elegido por el usuario; ejecuta `.ts` sin compilar el servidor) |
| Paquetes | Bun (`bun.lock`); no usar npm ni pnpm |
| Reglas de ajedrez | `chess.js`; nunca se validan jugadas a mano |
| Análisis | `stockfish` 19 WASM, solo para la pantalla: jamás se envía a los jugadores |
| Protocolo de juego | MCP con `@modelcontextprotocol/sdk` 1.x sobre HTTP |
| Cliente | Vite + TypeScript + `three`, fuente `@fontsource-variable/archivo` |
| Pruebas | `bun test`, tipos con `tsc --noEmit` |

Conexiones comprobadas en esta máquina el 2026-12-28:

- Claude: `claude -p` con entrada y salida `stream-json`. Funciona con la suscripción.
- ChatGPT: `codex app-server` (JSON-RPC por stdio). Funciona con la suscripción.
- OpenCode: la instalación global no tiene ejecutable. Se usa `node_modules/opencode-ai` y su modo `acp`.
- Antigravity (`agy acp`, 2026-12-30): funciona con cuenta personal. Lee archivos y busca en internet sin preguntar, y `deny` no frena la búsqueda: cada jugador arranca con `--gemini-dir` propio y un hook que deniega toda herramienta que no sea del tablero. La sesión la guarda el sistema, no esa carpeta.
- Gemini CLI: Google ya no admite cuentas personales (junio de 2026); con las de empresa pide `GOOGLE_CLOUD_PROJECT`. OpenCode tiene guardada una clave de Google.
- Ollama: instalado, sin modelos. LM Studio: falta la aplicación.

## 2. Architecture

- `server/` arbitra: es dueño del tablero, los relojes y el registro de eventos. No importa nada de `client/`.
- Cada jugador recibe una URL MCP con un token propio ligado a su color. Solo puede mover sus piezas.
- Ningún jugador puede saber que su rival es una IA, ni su modelo o empresa. Nada de lo que recibe (textos, herramientas, estado, chat) lo revela; lo vigila `revealsIdentity`.
- Los adaptadores de `server/agents/` solo traducen «te toca» al protocolo de cada proveedor. No conocen las reglas.
- El chat puede bromear sobre jugadas ya hechas, sin adelantar planes. el árbitro da en cada turno una consigna (`chatCue`: preguntar, responder o reaccionar) y la frase viaja en `make_move`, sin llamadas extra.
- `client/src/ui/sound.ts` sintetiza los efectos con Web Audio y `music.ts` compone la música compás a compás; no hay archivos de audio. Las voces opcionales de `voice.ts` usan la síntesis del navegador. Todo pasa por `audio.ts`, que tiene el botón único para apagarlo.
- `client/src/ui/` lleva la pantalla y la cola de sucesos; `client/src/board/` la escena 3D, detrás del contrato `board/types.ts`.
- `client/` solo pinta los eventos del árbitro; al reconectar recibe el registro completo.
- Los cambios de pantalla pasan por `transition.ts` (View Transitions). El cambio se aplica un fotograma después, así que `main.ts` guarda en `inbox` lo que mande el árbitro mientras tanto.
- `ranking.ts` (ELO) y `history.ts` (partidas) son pantallas hermanas sobre `hall.ts`; `effort.ts` pinta el icono de esfuerzo en todas.
- `shared/stats.ts` saca las estadísticas del registro de sucesos, igual en pantalla que en el historial. `shared/history.ts` las resume por rival y por pareja, y `shared/elo.ts` calcula el ELO relativo (siempre con su margen; ordena la clasificación, que avisa de los puestos provisionales); `data/partidas.jsonl` guarda una línea por partida acabada y `data/partidas/<id>.json` su registro completo.
- `shared/replay.ts` prepara ese registro y `client/src/ui/replay.ts` lo pasa por la misma pantalla que el directo. `shared/pgn.ts` lo exporta.
- El consumo lo da cada adaptador con `onUsage`, siempre como incremento. Un coste sin tarifa es `null`, nunca 0.
- El texto de los LLM es contenido no fiable: se pinta con `textContent`, nunca como HTML.
- El servidor lanza procesos, así que escucha solo en `127.0.0.1`. Las claves van en `.env`, nunca al cliente ni al registro.

## 3. Repo map (read this instead of a recursive `ls`)

- `server/` — servidor, árbitro, MCP y adaptadores.
- `client/` — interfaz y escena 3D. `client/dist/` es generado.
- `.harness/` — este manual, las tareas y el historial.

## 4. Commands

- `bun install`, `bun run check` y `bun test` — comprobados.
- `bun start` — compila el cliente y abre http://127.0.0.1:4300.

---

## 5. Token discipline

- Reference paths and line ranges instead of pasting large files.
- Do not re-read a file you just edited.
- Write findings to `progress/history.md`, then summarise.
- Delegate broad searches and ask for a short summary back.

## 6. Definition of Done

A feature reaches `Done` only when all of these hold:

1. Every acceptance criterion in `features.json` is met, line by line.
2. `./.harness/init.sh` exits 0.
3. Tests cover the new behaviour, or the history entry says why they cannot.
4. A user-visible change was seen working, with evidence referenced in `progress/`.
5. `history.md` explains **why**, not just what.
