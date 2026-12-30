# Thermal Vario Lab

Local-only, browser-based thermal explorer and variometer-audio exporter for IGC tracklogs. No backend, no API keys: parsing, analysis, audio synthesis and WAV/MP3 encoding all run in your browser.

- **Inputs:** `.igc` files or `.zip` archives (non-IGC files and `__MACOSX` entries ignored). "Load sample flights" generates two synthetic pilots.
- **Analysis:** uniform-grid resampling, GPS-spike rejection, baro/GNSS altitude selection, thermal state machine, avg / peak / sliding-window climb.
- **Views:** Thermals list, Leaflet map (OSM tiles with automatic offline grid fallback), Vario Settings.
- **Audio:** Web Audio vario synth, manufacturer-inspired presets (approximations), custom presets in `localStorage` with JSON import/export, `OfflineAudioContext` export to WAV (16/24-bit) or MP3 (lamejs in a Web Worker, WAV fallback on failure).
- **Storage:** tracklogs in IndexedDB, settings/presets in `localStorage`; "Clear local data" wipes both.

## Develop

```
npm install
npm run dev      # dev server
npm test         # parser / detector / synth unit tests
npm run build    # type-check + production build into dist/
```

Source layout: `src/igc/` (parsing, resampling, thermals), `src/audio/` (synth, presets, renderer, encoders), `src/ui/` (views). `public/lame.min.js` and `public/mp3-worker.js` are the isolated MP3 encoder (LGPL lamejs).
