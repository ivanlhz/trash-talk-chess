# Dirección visual común (F-009 a F-012)

Lee antes `.harness/AGENT.md`. Alcance del usuario: ver en directo a dos IA jugar, qué piensan y cómo se pican entre ellas. Nada de audio, voces, grabación, repeticiones ni entradas para que personas escriban en el chat.

**Idea:** un duelo. La pantalla es territorio en disputa: el lado izquierdo está inundado del color de las blancas y el derecho del color de las negras. La frontera entre ambos, diagonal y viva, se desplaza con la probabilidad de victoria (`eval.win`). Es la firma visual y sustituye a la típica barra de ventaja. Debe impactar en un vistazo.

- Colores: los `accent` de los rivales, a plena saturación y en superficies grandes. Tinta `#14110f`, hueso `#f6efe2`. El texto va en tinta o hueso según contraste (mínimo 4.5:1).
- Si los dos rivales comparten color, el de las negras se sustituye por uno claramente distinto. Lo resuelve la pantalla antes de llamar al tablero.
- Prohibido: neón morado sobre negro, cristal esmerilado, degradados de adorno, tarjetas redondeadas repetidas, rejillas cyberpunk, emojis.
- Tipografía: solo Archivo variable (`@fontsource-variable/archivo/wdth.css`, ejes wdth 62-125 y wght 100-900). Nombres enormes, condensados y muy negros, como un cartel de velada de boxeo; etiquetas anchas y pequeñas.
- El tablero es el protagonista, en el centro, con fondo transparente para que se vea el territorio detrás.
- Los efectos son contundentes y breves (menos de 1,2 s) y nunca tapan la jugada. Con `prefers-reduced-motion` se sustituyen por cambios estáticos.
- Textos en español de España. Todo texto de un LLM se pinta con `textContent`.

**Reparto:** `client/src/board/` es del encargo del tablero. `client/index.html`, `client/src/main.ts`, `client/src/ui/` y los estilos son del encargo de la pantalla. `server/` y `shared/` son del orquestador: si algo no encaja, dilo en el resultado, no lo cambies. No añadas dependencias, no hagas commits y no edites `.harness/features.json` ni `history.md`.

**Comprobar:** `bun run check`. Para capturas, usa Playwright con el Chrome instalado (`channel: 'chrome'`) desde una carpeta temporal fuera del proyecto. Mira las capturas y corrige: tienen que quedar realmente bien. Para una partida sin gastar tokens usa el proveedor `sparring` (modelos `facil`, `medio`, `dificil`). No lances partidas con LLM reales. Cierra los procesos que abras, solo los tuyos.
