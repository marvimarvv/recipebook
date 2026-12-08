"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Download, Share, Smartphone, SquarePlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";

// Non-standard but widely supported install-prompt event; not part of the
// DOM lib types.
interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{
    outcome: "accepted" | "dismissed";
    platform: string;
  }>;
}

const INSTALLED_KEY = "recipebook-pwa-installed";
// One "don't show again" flag per platform, as before.
const IOS_DISMISSED_KEY = "recipebook-ios-prompt-shown";
const DISMISSED_KEY = "recipebook-pwa-prompt-shown";

// Avoids a client-only effect purely to flip a "mounted" flag: the snapshot
// differs between server (false) and client (true), so React re-renders once
// after hydration, same timing as the previous effect-based approach.
function subscribeNever() {
  return () => {};
}
function getMountedSnapshot() {
  return true;
}
function getMountedServerSnapshot() {
  return false;
}

// Computed once via a lazy useState initializer instead of an effect, since
// these are one-time feature checks (not a live subscription). Guarded for
// SSR where `window` doesn't exist.
function computeIsIOS(): boolean {
  if (typeof window === "undefined") return false;
  const userAgent = window.navigator.userAgent.toLowerCase();
  return (
    /iphone|ipad|ipod/.test(userAgent) ||
    (window.navigator.platform === "MacIntel" &&
      window.navigator.maxTouchPoints > 1)
  );
}

// Stays in JS: an installed iOS web app matches `display-mode: fullscreen`,
// not `standalone` (WebKit bug 264218), so CSS alone can't tell. Only
// `navigator.standalone` recognizes it there.
function computeIsStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    !!(window.navigator as Navigator & { standalone?: boolean }).standalone
  );
}

// Home Screen apps on iOS get their own storage, so a setup made in Safari
// doesn't carry over to the installed app. `duringSetup` shows the iOS hint
// over the wizard, before the user has put anything in. Android's installed
// app shares Chrome's storage, so its card keeps waiting until after setup.
export default function PWAInstallPrompt({
  duringSetup = false,
}: {
  duringSetup?: boolean;
}) {
  const [showPrompt, setShowPrompt] = useState(false);
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isIOS] = useState(computeIsIOS);
  const [isStandalone] = useState(computeIsStandalone);
  const mounted = useSyncExternalStore(
    subscribeNever,
    getMountedSnapshot,
    getMountedServerSnapshot,
  );

  useEffect(() => {
    if (isStandalone || localStorage.getItem(INSTALLED_KEY) === "true") return;
    if (duringSetup && !isIOS) return;
    const dismissed =
      localStorage.getItem(isIOS ? IOS_DISMISSED_KEY : DISMISSED_KEY) ===
      "true";

    const handleBeforeInstallPrompt = (e: Event) => {
      // Prevent the mini-infobar from appearing on desktop
      e.preventDefault();
      // Stash the event so it can be triggered later
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      if (!dismissed) setShowPrompt(true);
    };

    const handleAppInstalled = () => {
      localStorage.setItem(INSTALLED_KEY, "true");
      setDeferredPrompt(null);
      setShowPrompt(false);
    };

    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    // iOS doesn't fire beforeinstallprompt, so we show our own prompt
    let iosTimer: ReturnType<typeof setTimeout> | undefined;
    if (isIOS && !dismissed) {
      iosTimer = setTimeout(() => setShowPrompt(true), 3000);
    }

    return () => {
      window.removeEventListener(
        "beforeinstallprompt",
        handleBeforeInstallPrompt,
      );
      window.removeEventListener("appinstalled", handleAppInstalled);
      clearTimeout(iosTimer);
    };
  }, [duringSetup, isIOS, isStandalone]);

  const handleInstall = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === "accepted") {
      localStorage.setItem(INSTALLED_KEY, "true");
    }
    setDeferredPrompt(null);
    setShowPrompt(false);
  };

  const handleClose = () => {
    setShowPrompt(false);
    // iOS shows the prompt on its own, so closing it there means "not again".
    if (isIOS) localStorage.setItem(IOS_DISMISSED_KEY, "true");
  };

  const handleDontShowAgain = () => {
    localStorage.setItem(isIOS ? IOS_DISMISSED_KEY : DISMISSED_KEY, "true");
    setShowPrompt(false);
  };

  if (!mounted || isStandalone || !showPrompt) {
    return null;
  }

  return (
    // Slides in on insertion via @starting-style; under reduced motion it
    // only fades in.
    <div className="fixed right-4 bottom-4 left-4 z-50 transition-[opacity,translate] duration-300 ease-out md:right-4 md:left-auto md:max-w-md starting:opacity-0 motion-safe:starting:translate-y-5">
      <div className="rounded-lg border border-border bg-background p-4 shadow-lg">
        <div className="mb-3 flex items-start justify-between">
          <div className="flex items-center gap-3">
            {isIOS ? (
              <Smartphone className="h-6 w-6 shrink-0 text-primary" />
            ) : (
              <Download className="h-6 w-6 shrink-0 text-primary" />
            )}
            <div>
              <h3 className="font-semibold">Install RecipeBook</h3>
              <p className="text-sm text-muted-foreground">
                {!isIOS
                  ? "Opens like an app and shows your saved week offline."
                  : duringSetup
                    ? "Install it first: a setup made in Safari doesn't carry over to the app."
                    : "Opens like an app from your home screen. You'll set it up again there."}
              </p>
            </div>
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0"
            onClick={handleClose}
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        {isIOS && (
          <ol className="mb-3 list-inside list-decimal space-y-1 text-sm">
            <li>
              Tap{" "}
              <Share className="inline h-4 w-4 align-text-bottom" aria-hidden />{" "}
              Share in Safari (on iOS 26, it&apos;s under •••)
            </li>
            <li>
              Choose{" "}
              <SquarePlus
                className="inline h-4 w-4 align-text-bottom"
                aria-hidden
              />{" "}
              Add to Home Screen (under More if it isn&apos;t listed)
            </li>
            <li>Tap Add</li>
          </ol>
        )}

        <div className="space-y-2">
          {!isIOS && deferredPrompt && (
            <Button className="w-full" onClick={handleInstall}>
              Install App
            </Button>
          )}

          <Button
            variant="ghost"
            size="sm"
            className="w-full text-xs"
            onClick={handleDontShowAgain}
          >
            Don&apos;t show again
          </Button>
        </div>
      </div>
    </div>
  );
}
