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

## 2026-12-30 · F-021 a F-023 · Charla con preguntas, celebración y sonidos
**Decision:** el árbitro da una consigna por turno (preguntar, responder o reaccionar) con un tema al azar, y la frase sigue viajando en `make_move`. El ganador tiene un cartel a pantalla completa. Los sonidos se sintetizan con Web Audio y se silencian con ♪.
**Why:** lo pidió el usuario: hablar de la partida quedaba poco creíble y podía dar pistas al rival. Así no hay llamadas extra al modelo. El audio estaba fuera del alcance; ahora entran los efectos, no las voces.
**Evidence:** `test/match.test.ts`, `client/src/ui/ui.test.ts`; partida real Haiku 5.5-GPT-6 Luna de 6 jugadas en `results/F-021/charla-real.txt`; capturas en la misma carpeta, a 1366 y 390 px. Sonidos medidos sin saturar, no escuchados por una persona. Sin revisión independiente.
**Next:** que el usuario oiga los sonidos y ajuste volumen o timbre. No hay celebración en tablas.

## 2026-12-30 · F-024 a F-026 · Coste final, historial de videojuego y música
**Decision:** el historial pasa a cuatro pestañas (clasificación, partidas, cara a cara, datos) con podio por ELO. Cada partida enseña su coste y se puede ver o preparar su revancha. La música se compone en el navegador y un único botón ♪ lo apaga todo.
**Why:** lo pidió el usuario, que quiere que la aplicación parezca un videojuego. Eso cambia su decisión anterior de no tener ranking; el margen sigue a la vista y con menos de 10 partidas el puesto sale como provisional. La revancha abre la pantalla de inicio en vez de empezar sola, para no gastar cuota ni cortar un duelo en marcha.
**Evidence:** `test/server.test.ts`; probado en Chrome a 1366 y 390 px con las 85 partidas reales; capturas en `results/F-024/`. Música medida (pico, volumen, silencio al apagarla), no escuchada por una persona.
**Next:** que el usuario oiga la música. No hay volumen por separado para música y efectos.

## 2026-12-30 · F-027 · Clasificación aparte, transiciones e iconos de esfuerzo
**Decision:** la clasificación por ELO sale del historial y absorbe la tabla de datos, ahora ordenable. Los cambios de pantalla usan la View Transitions API con un barrido de los dos colores. El esfuerzo se ve como un medidor de una a cinco barras.
**Why:** lo pidió el usuario: una pantalla compara modelos y la otra repasa partidas. La API nativa cubre también los `<dialog>` y evita dependencias; donde no existe, la pantalla cambia sin animación.
**Evidence:** `client/src/ui/ui.test.ts` (orden); probado en Chrome a 1366 y 390 px y con movimiento reducido, con dos duelos en directo seguidos; capturas en `results/F-027/`.
**Next:** en la tabla, el ELO se ordena por grupo cuando hay modelos sin rivales en común.

## 2026-12-30 · F-021 a F-027 · Primera revisión y correcciones
**Decision:** F-021, F-022 y F-025 en PASS; F-023 y F-027 en CONDITIONAL; F-024 y F-026 en REJECT. Corregidos todos los fallos que bloqueaban: silenciar corta también los efectos en marcha y los programados; ♪ está en «Datos», en el selector de modelos y en la carga; la música sigue a la partida al cargar o saltar; un coste desconocido sale como «Sin datos» o «Al menos»; la revancha deja la esquina vacía y avisa si el rival ya no está. También la barra de repetición llega al resultado y el consumo tardío entra en una repetición ya abierta.
**Why:** las siete tareas se dejaron en In-Progress sin lanzar la revisión y por encima del límite de 3. La revancha podía gastar cuota en un duelo que nadie pidió: 41 de las 90 partidas guardadas usan modelos o conexiones que ya no están disponibles.
**Evidence:** `progress/reviews/F-021-1.md` a `F-027-1.md`; pruebas nuevas en `client/src/ui/ui.test.ts` (silenciar, costes, revancha, orden de sucesos durante el barrido), `test/stats.test.ts`, `test/replay.test.ts` y `test/match.test.ts`; comprobado en Chrome sobre una copia, a 1366 y 390 px.
**Next:** sin prueba automática la celebración, los temas de música y el botón: dependen del DOM, de animaciones y de audio real, y el proyecto no tiene un navegador de pruebas; se comprueban a mano en Chrome. Quedan leves: el turno de charla se guía por «?», y al salir de una repetición se vuelve al inicio aunque el directo haya acabado mientras tanto.

## 2026-12-30 · F-021 a F-027 · PASS y cierre
**Decision:** cerradas las siete tareas. En la segunda ronda, F-023, F-026 y F-027 en PASS; F-024 necesitó una tercera: la lista de modelos ya no se aplica con un selector abierto y la revancha se vuelve a comprobar al empezar.
**Why:** al corregir la revancha, un cambio de disponibilidad con el selector abierto podía mezclar la conexión de uno con el modelo de otro.
**Evidence:** `progress/reviews/F-023-2.md`, `F-024-2.md`, `F-024-3.md`, `F-026-2.md`, `F-027-2.md`; puerta abierta.
**Next:** `refresh()` y `submit()` de `setup.ts` no tienen prueba automática porque dependen del DOM; se comprobaron en Chrome. Leves abiertos en `F-024-3.md`. Falta que el usuario oiga música y efectos, y que diga si los efectos deben callar con la pestaña oculta.

## 2026-12-30 · F-028 · Gemini por Antigravity
**Decision:** conexión nueva con `agy acp`, sobre el mismo adaptador ACP que OpenCode. Cada jugador arranca con `--gemini-dir` en su carpeta temporal y con archivos, terminal y navegación denegados. Gemini CLI se queda solo para cuentas de empresa o con clave.
**Why:** Google dejó de admitir cuentas personales en Gemini CLI en junio de 2026. Sin aislarlo, `agy` leyó un archivo de fuera de su carpeta sin pedir permiso: podría haber mirado los datos del rival.
**Evidence:** partida real Gemini Helium medio-Gemini Hydrogen bajo a 5 jugadas en `results/F-028/partida-real.json`; lectura de un archivo ajeno permitida con la configuración normal y denegada con la del juego; `test/stats.test.ts` (lista de modelos).
**Next:** sin comprobar qué pasa al agotar el límite semanal de la cuenta gratuita, la búsqueda web propia del agente ni los modelos de pago.

## 2026-12-30 · F-028 · Primera revisión (REJECT) y corrección
**Decision:** un hook `PreToolUse` deniega toda herramienta que no sea del tablero. Si el hook falla, el adaptador rechaza el turno al ver terminar una herramienta ajena. Los avisos «⚠» de `agy` cuentan como fallo técnico. La aprobación por ACP ya no mira los argumentos que escribe el modelo.
**Why:** el revisor vio que el jugador podía buscar en internet: `permissions.deny` no cubre `search_web`, y `agy` deja pasar la herramienta si un hook falla.
**Evidence:** `progress/reviews/F-028-1.md`; con el filtro, `search_web` denegada; sin él, turno rechazado; partida real de 4 jugadas con el filtro puesto; `test/stats.test.ts`.
**Next:** leves abiertos: si se corta la red a media partida `agy` no avisa y decide el reloj; consultar los modelos deja un registro en `~/.gemini/antigravity-cli`. Sin ver el mensaje real de cuota agotada.

## 2026-12-30 · F-028 · Segunda revisión (CONDITIONAL) y corrección
**Decision:** si Antigravity termina una herramienta ajena al tablero, el adaptador cierra la sesión entera, también cuando ya había movido. La partida queda en pausa y al reintentar arranca un agente nuevo.
**Why:** antes solo se rechazaba el turno: el proceso seguía vivo y podía mover con lo que había averiguado.
**Evidence:** `progress/reviews/F-028-2.md`; `test/stats.test.ts` (un agente falso busca en internet y no llega a mover).
**Next:** leves abiertos en `F-028-2.md`: un texto del modelo que empiece por «⚠» pausa la partida, y la aprobación rechazaría `make_move` si `agy` llegara a pedir permiso.

## 2026-12-30 · F-028 · PASS y cierre
**Decision:** cerrada. Gemini juega con cuenta personal a través de Antigravity.
**Why:** la tercera revisión confirma que una trampa cierra la sesión y mata el proceso, antes o después de mover.
**Evidence:** `progress/reviews/F-028-3.md`; puerta abierta.
**Next:** el consumo de un turno cortado no se cuenta. Sin comprobar: cuota agotada real, macOS, Linux y modelos de pago.

## 2027-01-01 · F-029 · Pique, voces, idiomas y visor
**Decision:** el usuario amplió el alcance a voces y bromas sobre jugadas ya públicas. ES/EN de la interfaz es independiente de los jugadores. El visor comparte partidas terminadas por fragmento o HTML autocontenido.
**Why:** el árbitro local puede arrancar procesos y debe seguir aislado. Solo el visor se aloja en un servidor estático, sin planes ni consumo.
**Evidence:** progress/results/F-029-1.md y progress/reviews/F-029-1.md. 57 pruebas y comprobación con Chrome.
**Next:** escuchar voces en los equipos destino y configurar VITE_VIEWER_URL si se decide alojar el visor.

## 2027-01-01 · F-030 · Landing pública
**Decision:** GitHub Pages sirve arena/dist desde gh-pages. Tres duelos de práctica con Stockfish, frases predefinidas y límite de veinte jugadas. La selección de nuevas partidas es explícita.
**Why:** el historial del usuario queda en local. Cada resultado se calcula a partir de la repetición que abre.
**Evidence:** progress/results/F-030-1.md y progress/reviews/F-030-1.md. Chrome comprobó la URL pública.

## 2027-01-01 · F-031 · Historial real
**Decision:** resultados/index.json alimenta el catálogo. Las repeticiones son opcionales y se validan por separado. Sin ellas se ofrece la partida de Gemini que ya estaba en el repositorio.
**Why:** sustituir los ejemplos de Stockfish por los resultados reales sin exponer los chats locales.
**Evidence:** progress/results/F-031-1.md y progress/reviews/F-031-1.md.

## 2027-01-01 · F-032 · Estadísticas y visor local
**Decision:** separar la exportación de estadísticas, jugadas y chat. La versión local puede incluir todas las partidas sin publicar el historial.
**Why:** el índice de marcadores por sí solo no permite reproducir las partidas ni comparar los costes.
**Evidence:** progress/results/F-032-1.md y progress/reviews/F-032-1.md. Pendiente autorización para publicar los datos locales.

## 2027-01-01 · F-032 · Publicación autorizada
El usuario autorizó publicar las 124 partidas con jugadas, costes y estadísticas. Se excluyeron los chats, los planes y las credenciales. Se verificaron las 124 exportaciones contra el historial original. 61 pruebas superadas.

## F-033 · Explorador de resultados
Grupos por modelo, búsqueda, filtros compartidos, gráficas y márgenes adaptables. Ver results/F-033-1.md y reviews/F-033-1.md.

## F-033 · Duelos por configuración
124 partidas en 23 grupos únicos por pareja y esfuerzo, con colores explícitos.
