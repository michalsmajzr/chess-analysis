# Documentation

## Spuštění aplikace

Projekt má dvě samostatné Compose konfigurace:

| Použití | Složka pro `docker compose up -d` | Co běží v Dockeru |
| --- | --- | --- |
| Server | kořen projektu (`compose.yml`) | sestavená aplikace i Stockfish |
| Lokální vývoj | `docker/local` (`compose.yml`) | pouze Stockfish |

Obě varianty vyžadují spuštěný Docker s Compose a Linux kontejnery na amd64.
Při prvním `up -d` se potřebné image automaticky sestaví. Kontejnery běží
na pozadí a díky `restart: unless-stopped` se obnoví po restartu Dockeru.

### Lokální vývoj

Z kořene projektu spusť:

```powershell
cd docker/local
docker compose up -d
cd ../..
```

Tím se spustí pouze Stockfish, dostupný na `127.0.0.1:5000`, s limitem
2 CPU a 512 MB paměti. Aplikace se v této variantě v Dockeru nespouští.

Pro aplikaci potřebuješ Node.js 24 a npm. Jednorázová příprava v kořeni projektu:

```powershell
npm ci
Copy-Item .env.example .env.local
```

Existující `.env.local` nepřepisuj. Nastav v něm
`STOCKFISH_SMALL_HOST=127.0.0.1` a `STOCKFISH_SMALL_PORT=5000`
(výchozí hodnoty). Potom aplikaci spouštěj ručně z kořene projektu:

```powershell
npm run dev
```

Otevři [http://localhost:3000](http://localhost:3000).
Aplikaci ukončíš pomocí Ctrl+C. Lokální Stockfish zastavíš takto:

```powershell
cd docker/local
docker compose down
cd ../..
```

Logy Stockfishe zobrazíš pomocí `docker compose logs -f` ve složce `docker/local`.
Pokud jsi dříve používal samostatný kontejner `chess-stockfish-small`, nejprve ho
zastav příkazem `docker stop chess-stockfish-small`, aby neužíval stejný port 5000.

### Server

Z kořenové složky projektu stačí:

```powershell
docker compose up -d
```

Compose sestaví produkční aplikaci z hlavního `Dockerfile` a Stockfish
z `docker/Dockerfile` a spustí obě služby. Node.js na hostiteli nepotřebuješ.
Web je dostupný na portu 3000, Stockfish pouze uvnitř Compose sítě na
`stockfish:5000`.

Volitelná konfigurace serveru se načítá ze souboru `.env` v kořeni projektu.
Pokud potřebuješ vlastní port, token nebo OBS, připrav ji před spuštěním:

```powershell
Copy-Item docker/.env.example .env
```

Na Linuxu použij `cp docker/.env.example .env`. Existující `.env` nepřepisuj.
Pokud již máš nastavení v původním `.env`, přenes je do kořenového `.env`;
nový Compose původní soubor automaticky nenačítá.

Logy, stav a zastavení (v kořeni projektu):

```powershell
docker compose logs -f
docker compose ps
docker compose down
```

Po změně zdrojového kódu aktualizuj image pomocí `docker compose up -d --build`.
Po změně `.env` stačí `docker compose up -d`.

`.env.local` slouží aplikaci spouštěné přes npm, `.env` serverovému Compose.
Lokální konfigurace se do Docker image nekopírují. OBS je ve výchozím nastavení
vypnuté. Pro OBS na hostiteli Docker Desktopu použij
`ws://host.docker.internal:4455`, při běhu aplikace přes npm
`ws://127.0.0.1:4455`.

### Broadcast publisher token

Only one browser may publish the main board, small boards and camera events to
`/obs`. Generate a publisher token before enabling broadcasting:

```powershell
npm run publisher-token
```

Store only the printed `BROADCAST_PUBLISHER_TOKEN_HASH` in `.env` or in
the server environment. Keep the displayed token private and enter it in the
application when selecting **Zapnout vysílání**. A second browser using the same
token takes over the publishing role.

### OBS camera switching

OBS settings are environment variables, not application settings.

- **OBS on the same machine:** use `OBS_CAMERA_MODE=local`, enable
  `OBS_WEBSOCKET_ENABLED=true`, and set the WebSocket password, scene and
  optional camera map in `.env` or `.env.local`.
- **OBS on another computer:** use `OBS_CAMERA_MODE=bridge`, set
  `OBS_BRIDGE_ID` and a strong `OBS_BRIDGE_TOKEN` on the server, then run
  `npm run obs-bridge` on the computer with OBS. The bridge stores its local
  configuration in `%APPDATA%\ChessObsBridge\config.json`.

## Project structure

```text
src/
  api/                    # LiveChessCloud: config, loadování dat, hráči
  components/             # všechny React komponenty
    analysis/
    broadcast/

  features/
    analysis/
      tree/               # GameTree, addTreeMove, syncLiveMainLine, CreateGameTree
      workspace/          # AnalysisWorkspace, SyncLiveGame
      pgn/                # import a export PGN
      hooks/              # všechny React hooky analýzy
      types/              # typy stromu a workspace

  websocket/              # EvaluationClient a ObsClient
  stockfish/              # browserový Stockfish
  types/                  # Game, Engine, Obs, WebSocket
  utils/                  # malé sdílené pomocné funkce

server/
  config.ts
  start.ts
  livechess/
  evaluation/
  broadcast/
```

### `src/features/analysis`

`tree` contains chess-tree rules, `workspace` manages open trees and the active
game, `hooks` connects the feature to React, `pgn` handles the PGN format, and
`types` keeps feature-specific types.

#### Tree

- `tree/GameTree.ts` — class representing one chess tree: current position,
  main line, variations and navigation.
- `tree/CreateGameTree.ts` — creates an empty tree, a tree from PGN, or a
  tree from a live game.
- `tree/addTreeMove.ts` — validates and inserts one move into a tree.
- `tree/syncLiveMainLine.ts` — reconciles the official live main line with
  moves received from LiveChessCloud.

#### Workspace

- `workspace/AnalysisWorkspace.ts` — owns open trees, the active tree,
  follow-live state and commands such as navigation or adding a move.
- `workspace/SyncLiveGame.ts` — creates or updates a tree from a single live
  game without depending on React.

#### React hooks

- `hooks/useAnalysisWorkspace.ts` — connects the workspace, live-game sync,
  PGN import and Stockfish state to React.
- `hooks/useLiveRounds.ts` — loads selected rounds, polls them and protects
  against stale requests.
- `hooks/useBoardInteraction.ts` — translates board input and annotations into
  analysis commands and animation state.
- `hooks/useEngineArrows.ts` — converts Stockfish variations into board arrows.
- `hooks/useUpdateObs.ts` — sends board, game count, drag and camera updates
  to OBS.

#### PGN and types

- `pgn/ImportPgn.ts` — imports PGN into a ready `GameTree`.
- `pgn/PgnParser.ts` — parses PGN moves and metadata.
- `pgn/ExportPgn.ts` — exports the selected tree as a downloadable PGN.
- `types/tree.ts` — tree nodes and move-related types.
- `types/workspace.ts` — workspace state, entries and command results.
- `types/render.ts` — data prepared for rendering a move list.

### User interface

- `app/page.tsx` — composes the analysis screen and connects the analysis,
  live rounds and OBS hooks.
- `components/analysis/AnalysisChessBoard.tsx` — interactive primary board.
- `components/analysis/AnalysisSideBar.tsx` — move list, navigation and engine
  variations.
- `components/analysis/RoundSideBar.tsx` — live boards and local-analysis
  selection.
- `components/analysis/TopMenu.tsx` — tournament, PGN and engine controls.
- `components/analysis/SmallChessBoard.tsx` and `EmptyAnalysisBoard.tsx` —
  compact board previews.
- `components/analysis/utils/renderMoveList.ts` — prepares tree data for the
  move-list UI; it contains no chess-tree rules.
- `components/broadcast/` — layouts rendered by individual broadcast routes.
- `components/ChessBoard.tsx`, `ChessClock.tsx`, `EvalBar.tsx` and header
  components — reusable visual building blocks.

### Data and engine

- `api/liveChessCloud.ts` and `api/players.ts` — client access to live-game and
  player data through the local proxy.
- `stockfish/useStockfish.ts` — main board's browser WebAssembly engine.
- `stockfish/useRemoteStockfish.ts` — client for the Stockfish WebSocket used
  by small boards.
- `stockfish/StockfishService.ts`, `getEvalScore.ts`, `useSmoothEval.ts` —
  engine communication and evaluation presentation.
- `websocket/client.ts` and `websocket/obsClient.ts` — browser WebSocket
  connections for evaluation and OBS.
- `bridge/` — Electron application that relays camera changes to remote OBS.

### Server

`server/` is the backend started together with Next.js by `server/start.ts`.
It is not a React feature: it connects the browser application to external
services and exposes the WebSocket endpoints.

- `server/start.ts` — starts Next.js, the HTTP server and the `/eval` and
  `/obs` WebSocket endpoints.
- `server/livechess/LiveChessProxy.ts` — proxies LiveChessCloud data through
  `/api/livechess/...` so browser CORS restrictions do not block requests.
- `server/evaluation/StockfishConnection.ts` — connects to Stockfish running on port 5000.
- `server/evaluation/EvaluationServer.ts` — exposes Stockfish evaluations to small
  boards through `/eval`.
- `server/broadcast/BroadcastServer.ts` — manages `/obs`; one authorized browser
  publishes board data and broadcast pages subscribe to it.
- `server/broadcast/ObsCameraController.ts` — only in local OBS mode, connects to
  the OBS WebSocket and switches the selected camera source.

### Uspořádání serveru

Následující přehled popisuje odpovědnosti jednotlivých serverových modulů.

| Soubor | Odpovědnost |
| --- | --- |
| `server/start.ts` | Spuštění, směrování a ukončení aplikace. |
| `server/config.ts` | Veškeré načítání a kontrola konfigurace. |
| `server/livechess/LiveChessProxy.ts` | HTTP proxy pro živá data. |
| `server/evaluation/EvaluationServer.ts` | WebSocket zprávy `analyze`, `unsubscribe`, `evaluation`. |
| `server/evaluation/EvaluationQueue.ts` | Fronta, cache a sdílení analýzy mezi požadavky. |
| `server/evaluation/StockfishConnection.ts` | TCP spojení, UCI příkazy a parsování výsledků. |
| `server/broadcast/BroadcastServer.ts` | Autorizace, aktuální broadcast stav a odběry. |
| `server/broadcast/PublisherAuth.ts` | Normalizace tokenu a porovnání hashe. |
| `server/broadcast/CameraBridge.ts` | Připojené bridge klienty a předávání příkazu kamery. |
| `server/broadcast/ObsCameraController.ts` | Přímé ovládání lokálního OBS. |

### Shared files

- `types/Game.ts`, `Engine.ts`, `Obs.ts` and `WebSocket.ts` — shared data
  contracts between the application, engine and WebSocket layers.
- `utils/createBoard.ts` — creates and configures cm-chessboard instances.
- `utils/extractLiveSan.ts`, `liveBoardPosition.ts`, `liveClock.ts` and
  `getScore.ts` — conversions for live moves, positions, clocks and results.
- `providers/Provider.tsx` and `theme/theme.ts` — Material UI theme setup.
- `lib/cm-chessboard/` — vendored chessboard library; application logic should
  not be added there.

## Data flow

1. `useLiveRounds` fetches a selected LiveChessCloud round through the local
   proxy and periodically refreshes it.
2. `useAnalysisWorkspace` passes the selected game to `SyncLiveGame` and then
   to `AnalysisWorkspace`.
3. `AnalysisWorkspace` works with `GameTree` and publishes a single
   `AnalysisWorkspaceState` for React.
4. The page renders that state in the board and sidebars. Board input returns
   through workspace commands such as `addMove` or `goBack`.
5. When the position changes, `useAnalysisWorkspace` requests Stockfish
   analysis; `useEngineArrows` renders its variations. `useUpdateObs` sends
   only the broadcast data needed by OBS.
