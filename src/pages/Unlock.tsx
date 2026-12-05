import { UtensilsCrossed } from "lucide-react";
import { useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  getAccessKey,
  getRole,
  homePathForRole,
  unlockWithKey,
} from "@/lib/api";

export function UnlockPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [key, setKey] = useState("");
  const [error, setError] = useState<string | null>(
    (location.state as { error?: string } | null)?.error ?? null,
  );
  const [loading, setLoading] = useState(false);

  if (getAccessKey()) {
    return <Navigate to={homePathForRole(getRole())} replace />;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const role = await unlockWithKey(key);
      navigate(homePathForRole(role), { replace: true });
    } catch {
      setError("Invalid access key");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-background px-6 safe-top safe-bottom">
      <div className="mb-8 flex h-20 w-20 items-center justify-center rounded-[1.25rem] bg-primary text-primary-foreground shadow-lg">
        <UtensilsCrossed className="h-10 w-10" strokeWidth={1.5} />
      </div>
      <h1 className="mb-2 text-center text-3xl font-bold tracking-tight">
        What I Eat
      </h1>
      <p className="mb-10 max-w-xs text-center text-muted-foreground">
        Your private meal journal with photos and notes
      </p>

      <form onSubmit={handleSubmit} className="w-full max-w-sm space-y-4">
        <Input
          type="password"
          placeholder="Access key"
          value={key}
          onChange={(e) => setKey(e.target.value)}
          autoComplete="off"
          className="h-12 rounded-full border-0 bg-card px-5 text-center shadow-sm"
        />
        {error && (
          <p className="text-center text-sm text-destructive">{error}</p>
        )}
        <Button
          type="submit"
          className="h-12 w-full rounded-full text-base font-semibold"
          disabled={loading || !key}
        >
          {loading ? "Checking…" : "Continue"}
        </Button>
      </form>
    </div>
  );
}
