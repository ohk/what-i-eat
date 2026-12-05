import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  getKeyFromUrl,
  homePathForRole,
  stripKeyFromUrl,
  unlockWithKey,
} from "@/lib/api";

export function UrlKeyBootstrap({ children }: { children: React.ReactNode }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [ready, setReady] = useState(() => !getKeyFromUrl());

  useEffect(() => {
    const urlKey = getKeyFromUrl();
    if (!urlKey) {
      setReady(true);
      return;
    }

    let cancelled = false;

    unlockWithKey(urlKey)
      .then((role) => {
        if (cancelled) return;
        stripKeyFromUrl();
        if (location.pathname === "/") {
          navigate(homePathForRole(role), { replace: true });
        } else {
          navigate(
            { pathname: location.pathname, search: window.location.search },
            { replace: true },
          );
        }
      })
      .catch(() => {
        if (cancelled) return;
        stripKeyFromUrl();
        navigate("/", {
          replace: true,
          state: { error: "Invalid access key" },
        });
      })
      .finally(() => {
        if (!cancelled) setReady(true);
      });

    return () => {
      cancelled = true;
    };
  }, [location.pathname, location.search, navigate]);

  if (!ready) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-background safe-top safe-bottom">
        <p className="text-sm text-muted-foreground">Unlocking…</p>
      </div>
    );
  }

  return children;
}
