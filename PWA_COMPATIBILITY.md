# PWA setup

How RecipeBook installs and works offline, and what to know about iOS. Checked on 2026-12-08 in desktop Chrome and in the iOS 26 simulator.

## What's configured

- **Manifest**: `src/app/manifest.ts`, served at `/manifest.webmanifest`; Next adds the link tag. It is typed (`MetadataRoute.Manifest`), so an invalid value or a duplicate key fails `tsc`. Only list what the app does: every URL in it must resolve.
- **Icons**: `public/icons/icon-*.png` as `any`, and 192 and 512 again as `maskable` (the art is full-bleed, with the glyph inside the safe zone). iOS uses `apple-touch-icon*.png` from the metadata in `src/app/layout.tsx`.
- **Head** (`src/app/layout.tsx`): `appleWebApp` with status bar style `black-translucent`, so the mesh runs under the status bar in the installed iOS app. Pages and overlays add `env(safe-area-inset-top)` to their top padding. The viewport allows zoom (WCAG 1.4.4); text inputs are 16 px on mobile, so iOS doesn't zoom on focus.
- **Service worker**: Serwist. `src/app/sw.ts` is built into `public/sw.js` (generated, gitignored).
  - The precache holds `/_next/static` and `public/`. Don't set `additionalPrecacheEntries` in `next.config.js`: it replaces the `public/` list.
  - Page loads: NetworkFirst in the `pages` cache, falling back to the cache after 3 s. `/` is cached when the SW installs, so the app opens offline from the first visit.
  - Everything else: Serwist's `defaultCache`.
  - Off in dev (`disable`), because dev chunk URLs have no content hash. `reloadOnOnline` is off, so a returning connection doesn't abort a generation.
- **Install prompt**: `src/components/PWAInstallPrompt.tsx`.
  - Chrome/Edge: the native `beforeinstallprompt`, offered after setup.
  - iOS: a card with the Add to Home Screen steps. It appears already during setup (`duringSetup`), see below.

## Offline

The installed app opens offline and shows the wizard, the settings and the last generated week (all in localStorage). Generating a week needs a connection (`/api/generate`).

## iOS

- **Separate storage**: the installed app doesn't see Safari's localStorage. A setup made in Safari doesn't carry over, so the iOS card appears on the wizard and says so.
- **Adding it**: on iOS 26, it's ••• → Share → More → Add to Home Screen. "Open as Web App" is on by default. On older iOS, Share is in Safari's toolbar.
- **Status bar style is read when the app is added.** After changing it, remove the app and add it again to see the change.
- **Detecting the installed app**: `display-mode: standalone` is false in an installed iOS app (`fullscreen` matches instead, WebKit bug 264218). `navigator.standalone` is the reliable check.
- No `apple-touch-startup-image`, so the app starts on a brief white screen.

## Testing

- The SW only runs in a production build: `pnpm build && pnpm start -p 3001`. `localhost` counts as secure; a phone opening the dev server via a LAN IP over http gets no SW.
- Chrome DevTools → Application: Manifest (no errors), Service workers, and Network → Offline to reload without a connection.
- iOS simulator: `xcrun simctl boot <device>`, then `xcrun simctl openurl booted http://localhost:3001`, and `xcrun simctl io booted screenshot <file>`. In Xcode 27, DeviceHub shows the device for tapping (there is no Simulator.app).
- A SW registered by an older dev build stays on `localhost:3000` until you unregister it in DevTools → Application → Service workers.
