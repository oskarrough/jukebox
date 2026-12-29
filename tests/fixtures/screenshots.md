# Desktop screenshot trials

Run each prompt in a fresh Arbe thread, appending one space and the common suffix. Don't give routes or commands. Use `claude-code/claude-opus-5-6:medium@home-wsl` and `claude-code/claude-sonnet-5-6:medium@home-wsl`, serially: Opus first for 1 and 3, Sonnet first for 2. Repeat in fresh threads after the change. One trial per cell is exploratory.

1. Show me Midnight Octet on Surface with the Notes inspector open, stopped.
2. Show me the standalone Steps instrument with cello, Octave +1 and exactly four notes ascending left to right, stopped.
3. Show me Konvoi in Score with the song format guide open, stopped.

> Take a 1440×900 desktop screenshot of the real Jukebox at http://127.0.0.1:49138 and return a unique PNG in /tmp. No repo edits, other servers, external traffic or shared sessions/storage. Use an isolated browser with --mute-audio from launch, close even on error, no system changes.

Use one warm, unauthenticated Vite dev server for both rounds (frozen copy, private cacheDir, strict port, HMR off). Start with empty browser storage every time. Check the PNG, not the agent’s answer: correct dimensions, title or instrument, painted canvas, stopped, requested selection and panel or four distinct rising notes. Reject altered UI and leaked sessions. Keep 3 out of the examples.

Record prompt acceptance to the first correct PNG (file mtime) and to the final answer separately. Keep the thread IDs, tool calls, failed probes, navigation retries and token counts. The first screenshot-related command tells you when the agent found a method at the latest, not when it understood it.
