# Floating Lyrics

A lightweight, dark-first Windows desktop lyrics companion featuring a frameless always-on-top lyrics overlay, real-time Windows media detection (GSMTC), deep UI customization, LRC timestamped lyrics editing, global shortcuts, and system tray integration.

## Technology Stack

- **Desktop Runtime:** Electron (`electron`) with transparent always-on-top overlay window and Windows tray integration
- **Windows Media Bridge:** Native C# WinRT sidecar (`native/gsmtc-bridge/GsmtcBridge.cs` → `dist-native/gsmtc-bridge.exe`) built with Windows `.NET Framework 4.8` (`csc.exe`) and Windows WinRT `Windows.Media.Control` metadata (`GlobalSystemMediaTransportControlsSessionManager`)
- **Frontend:** React 19, TypeScript, Vite
- **Styling:** Custom CSS token architecture (deep charcoal/graphite/obsidian surfaces, translucent glassmorphism, restrained typography)
- **Icons:** `lucide-react`

> **Note on Tauri 2:** Tauri 2 requires the Rust toolchain (`rustc`, `cargo`) and Visual Studio C++ Build Tools (`cl.exe`), which were not installed in the local environment. Electron paired with a native event-driven C# WinRT GSMTC bridge provides reliable Windows media detection with zero extra SDK installs.

## Implemented Features

- **Automatic Windows Media Detection (GSMTC):**
  - Event-driven WinRT subscriptions (`SessionsChanged`, `CurrentSessionChanged`, `MediaPropertiesChanged`, `PlaybackInfoChanged`, `TimelinePropertiesChanged`) — zero polling loops.
  - Retrieves track title, artist, album, playback status, position, duration, and friendly source app name (Spotify, Chrome/YouTube Music/Spotify Web, Edge, Media Player, VLC, Apple Music, etc.).
  - Intelligent multi-session selection with anti-flap stickiness (prefers active playback, stays sticky on pause, switches cleanly when another player starts).
- **Automatic Lyrics Retrieval (LRCLIB):**
  - Modular `ILyricsProvider` architecture powered by the official LRCLIB API (`/api/get` and `/api/search`) with a polite `User-Agent`, request timeouts, cancellation (`AbortController`), rapid-skip debouncing, and request deduplication.
  - Version-aware smart matching preserves remix, live, acoustic, and featured-artist metadata while preferring exact studio and duration-matched synced lyrics.
  - Supports both synchronized LRC (`[offset:]`, `[m:ss.xx]`, `[mm:ss.xxx]`) and plain unsynchronized lyrics (manual scrolling with a subtle `Unsynced` indicator), plus instrumental/not-found/error states and manual search overrides.
  - Lightweight local JSON cache (`userData/lyrics-cache.json`) with 30-day positive TTL, 15-minute negative TTL, and persistent manual version overrides.
- **Separate Overlay & Control Experiences:** Frameless transparent always-on-top overlay (`?view=overlay`) synced over context-isolated IPC with the settings window (`?view=main`).
- **Live Overlay Preview & Customization:** Font family/size/weight/alignment, 4 layout modes (`Standard`, `Compact`, `Focused`, `Karaoke`), surface opacity, inactive dimming, corner radius, blur, glow, and curated highlight colors.
- **Lyrics Library & LRC Editor:** Built-in sample tracks, `[mm:ss.xx]` timestamp editing, click-to-seek lines, and adding new songs.
- **Desktop Behavior & Shortcuts:** Always-on-top, click-through lock mode, auto-hide header, tray integration, themes, and interactive shortcut rebinding.

## Installation & Running Locally

### Prerequisites
- Windows 10 / 11 with `.NET Framework 4.8` (`C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe` and `C:\Windows\System32\WinMetadata\Windows.Media.winmd`, included by default on Windows)
- Node.js 20+

```bash
# Install dependencies
npm install

# Run the full Windows desktop application (builds native GSMTC bridge + Electron + Vite)
npm run electron:dev
```

### Other Commands

```bash
# Build native bridge, frontend, and Electron main/preload scripts
npm run build

# Build only the native C# WinRT GSMTC bridge
npm run build:native

# Run all automated media detection & lyrics engine tests
npm test

# Run only lyrics engine tests
npm run test:lyrics

# Run only media detection tests
npm run test:media

# Launch compiled production build in Electron
npm run electron:start

# Run frontend preview in browser (note: Windows GSMTC requires Electron)
npm run dev
```

## Project Structure

```text
├── native/gsmtc-bridge/
│   └── GsmtcBridge.cs          # Event-driven C# WinRT GSMTC NDJSON bridge
├── scripts/
│   └── build-native.cjs        # Compiles GsmtcBridge.cs using Windows csc.exe
├── electron/
│   ├── media/
│   │   ├── mediaService.ts     # Orchestrator, interpolation tick & deduped state
│   │   ├── metadataNormalizer.ts # AUMID mapping & metadata cleanup
│   │   ├── nativeBridge.ts     # Child process lifecycle & crash backoff
│   │   ├── playbackMonitor.ts  # Timeline interpolation
│   │   ├── sessionSelector.ts  # Multi-session selection & anti-flap logic
│   │   ├── trackChangeDetector.ts # Stable track transition tracking
│   │   └── types.ts
│   ├── launch.cjs              # Clears ELECTRON_RUN_AS_NODE before spawning Electron
│   ├── main.ts                 # Main process, windows, tray, shortcuts, media IPC
│   └── preload.ts              # Context-isolated IPC bridge
├── src/
│   ├── components/             # AppearancePanel, BehaviorPanel, MediaStatusBar, PreviewStage, etc.
│   ├── types/                  # Lyrics, MediaDetectionState, ElectronAPI typings
│   └── App.tsx
└── tests/
    └── media-detection.test.ts # Automated media detection test suite
```
