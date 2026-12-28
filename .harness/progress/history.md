# Progress · History

> Append-only log of decisions. One entry per finished unit of work, newest at the bottom.
> The next session rebuilds its context from this file and `features.json`: write for a cold reader.

Entry format:

```
## YYYY-MM-DD · F-XXX · <one-line title>
**Decision:** what was chosen, in one sentence.
**Why:** the constraint or trade-off that forced it.
**Evidence:** test output, screenshot path, PR or commit.
**Next:** the smallest next step.
```

---

## 2026-12-28 · F-000 · Harness montado y diseño acordado
**Decision:** un servidor árbitro da a cada LLM una entrada MCP propia y le avisa por una sesión persistente cuando le toca.
**Why:** arrancar un CLI por jugada tardaba entre 2 y 11 segundos y mataba el directo. Con turno, tablero y jugadas legales en el aviso basta una llamada por jugada.
**Evidence:** pruebas reales de hoy con `claude` (stream-json), `codex app-server` y `opencode acp`. Gemini CLI devolvió `ProjectIdRequiredError`.
**Next:** F-001.

## 2026-12-28 · F-013 · Alcance recortado por el usuario
**Decision:** fuera vídeo, grabación, repetición, audio y voces. F-013 rechazada; F-002, F-011 y F-012 reducidas.
**Why:** se había interpretado «viral» como herramientas de vídeo. El usuario quiere un ajedrez con diseño atractivo donde ver a dos agentes jugar y picarse.
**Evidence:** mensaje del usuario del 2026-12-28.
**Next:** terminar F-001.

## 2026-12-28 · F-001 · Bun en lugar de npm, y trabajo en paralelo
**Decision:** el proyecto usa Bun 1.5 para instalar, ejecutar y probar. Se permiten hasta tres tareas en curso si no comparten archivos.
**Why:** lo pidió el usuario. En esta máquina las pruebas del motor bajaron de 867 a 483 ms.
**Evidence:** misma suite con Node y con Bun el 2026-12-28.
**Next:** tablero (F-010) y pantalla (F-011) en agentes aparte; conexiones reales en la sesión principal.

## 2026-12-28 · F-003 · Jugadores anónimos y respuestas MCP troceadas
**Decision:** cada LLM solo sabe que tiene un rival. El árbitro retiene las frases que mencionan IA, modelos o empresas. Las respuestas MCP se envían siempre troceadas.
**Why:** lo pidió el usuario tras ver a Claude nombrar a OpenAI. Lo segundo: un programa del equipo (probablemente un antivirus) reescribe las respuestas MCP locales con `content-length` y las corrompe; se reprodujo con un servidor mínimo en Python.
**Evidence:** `test/match.test.ts`, `test/mcp.test.ts`; partida real Sonnet 5.6 contra GPT-6 Luna, 6 jugadas a unos 2 s cada una.
**Next:** OpenCode y Gemini en partida real.

## 2026-12-28 · F-004 a F-008 · Conexiones reales comprobadas
**Decision:** Codex conserva `code_mode_host`; se apagan terminal, subagentes, skills y MCP personales. OpenCode arranca de uno en uno y sus errores de cuota se leen de su registro.
**Why:** sin `code_mode_host` Codex no puede llamar a herramientas MCP. OpenCode se colgaba al arrancar varios a la vez y reintentaba en silencio con la cuota agotada.
**Evidence:** partidas reales de 4 a 8 jugadas: Sonnet 5.6-GPT-6 Luna, Opus 5.6-GPT-6.3 Astra, Gemini 3 Flash-Haiku 5.5, GPT-6 Sol-Sonnet 5.6. 15 pruebas en verde.
**Next:** integrar tablero (F-010) y pantalla (F-011).

## 2026-12-28 · F-006, F-010 · Qwen local con Strata y tablero 3D
**Decision:** Strata es una conexión propia (puerto 8080, `STRATA_URL`) con el adaptador compatible con OpenAI.
**Why:** es el modelo local del usuario. Necesita quedar abierto: `strata serve --profile launch-ud-iq4_xs-32k`.
**Evidence:** Qwen4 35B contra Haiku 5.5, 8 jugadas, 6-10 s por jugada de Qwen. Capturas del tablero en `progress/results/F-010-1/`.
**Next:** recibir la pantalla (F-011) e integrar.

## 2026-12-28 · F-014 · Partida completa y primera revisión (REJECT)
**Decision:** corregidos los 4 fallos graves, 3 medios y 6 leves de `progress/reviews/F-014-1.md`.
**Why:** se podía pasar turno con `--`, reintentar podía costar la partida por tiempo, `GET /%` cerraba el servidor y el filtro de anonimato dejaba pasar nombres de modelos. Además quedaban partidas huérfanas y carpetas temporales.
**Evidence:** GPT-6 Luna 0-1 Haiku 5.5, mate en 12 jugadas y 77 s sin intervención (`results/F-014/final.png`). 25 pruebas en verde, con regresión de cada fallo grave en `test/match.test.ts` y `test/server.test.ts`.
**Next:** segunda revisión.

## 2026-12-28 · F-014 · PASS del revisor independiente
**Decision:** cerradas todas las tareas activas.
**Why:** tercera revisión en PASS; después solo se aisló la carpeta temporal de `test/server.test.ts` y se dejaron de retener dos frases normales.
**Evidence:** `progress/reviews/F-014-1.md` a `F-014-3.md`, puerta abierta.
**Next:** sin probar: APIs con clave real, Gemini CLI, Ollama, LM Studio y la cuota gratuita de OpenCode.

## 2026-12-28 · F-015 a F-017 · Consumo, series e historial
**Decision:** cada adaptador informa de su consumo; el árbitro espera hasta 8 s tras el final para contar la última respuesta. OpenCode se lee de su API local con contraseña aleatoria. Series con colores alternos e historial en JSONL. Sin clasificación ni Elo: victorias por pareja con intervalo de Wilson.
**Why:** el usuario quiere analizar los modelos y ver cuántas veces gana cada uno, y descartó un ranking. Por ACP OpenCode solo cuenta el último paso de cada turno (salida 0). Al medirlo se vio que Gemini puede seguir llamando a herramientas en bucle después de mover: a la tercera llamada se corta con `session/cancel`.
**Evidence:** `test/stats.test.ts`, `test/server.test.ts`, `test/match.test.ts`; series reales Haiku 5.5-GPT-6 Luna y Gemini 3 Flash-Haiku 5.5; capturas en `results/F-017/`. Sin revisión independiente.
**Next:** sin comprobar el consumo con claves de API reales, Gemini CLI ni Strata (solo el formato, con un servidor simulado).

## 2026-12-28 · F-018, F-019 · Repetición, PGN y nombre nuevo
**Decision:** cada partida guarda su registro completo y se repite por la misma pantalla que el directo. El PGN se genera en el navegador, con evaluación, tiempo y chat. El proyecto pasa a llamarse Trash Talk Chess; el servidor MCP que ven los jugadores se llama `chess_table` para no influir en su carácter.
**Why:** lo pidió el usuario. Decenas de proyectos usan `llm-chess-arena`; el juego a ciegas no aparecía en los README de los más parecidos.
**Evidence:** `test/replay.test.ts`, `test/server.test.ts`; partida real Haiku 5.5-GPT-6 Luna repetida en el navegador con pausa, saltos, teclado, velocidad y móvil, y con otra partida en marcha.
**Next:** las partidas anteriores a este cambio solo tienen PGN con jugadas. Interfaz en inglés pendiente de decidir.

## 2026-12-28 · F-020 · ELO relativo con margen
**Decision:** Bradley-Terry sobre todas las partidas, centrado en 1500 por grupo de modelos conectados y con un reparto previo de 400 puntos para que un 6-0 no dé infinito. Se redondea a decenas y se oculta con menos de 5 partidas contra otros. La tabla sigue ordenada por partidas jugadas.
**Why:** lo pidió el usuario; antes había descartado un ranking. El primer cálculo del margen (curvatura en un punto) solo acertaba el 90 % con diferencias grandes; promediando sobre la incertidumbre acierta entre el 93 y el 97 % en simulaciones de 3000 torneos por caso.
**Evidence:** `test/elo.test.ts`; visto en el navegador a 1280 y 390 px con partidas reales e inventadas. Sin revisión independiente.
**Next:** no tiene en cuenta la ventaja de las blancas; las series alternan colores.
