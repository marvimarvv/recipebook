import { defaultCache } from "@serwist/next/worker";
import type { PrecacheEntry, SerwistGlobalConfig } from "serwist";
import { ExpirationPlugin, NetworkFirst, Serwist } from "serwist";

// This declares the value of `injectionPoint` to TypeScript.
// `injectionPoint` is the string that will be replaced by the
// actual precache manifest. By default, this string is set to
// `"self.__SW_MANIFEST"`.
declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

const PAGES_CACHE = "pages";

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: [
    // Page loads: fresh HTML when online, the last copy after 3s without an
    // answer (weak connection) or right away offline. Next answers with
    // `Vary: rsc, next-router-state-tree, …`; navigations never send those
    // headers, so ignoring Vary only drops a mismatch on Accept-Encoding.
    {
      matcher: ({ request }) => request.mode === "navigate",
      handler: new NetworkFirst({
        cacheName: PAGES_CACHE,
        networkTimeoutSeconds: 3,
        matchOptions: { ignoreVary: true },
        plugins: [new ExpirationPlugin({ maxEntries: 16 })],
      }),
    },
    ...defaultCache,
  ],
});

// The page that registers the SW was loaded before the SW existed, so `/`
// would only be cached on the next visit. Cache it now, so the installed app
// opens offline from the start. A failed fetch must not block precaching.
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(PAGES_CACHE)
      .then((cache) => cache.add("/"))
      .catch(() => {}),
  );
});

serwist.addEventListeners();
