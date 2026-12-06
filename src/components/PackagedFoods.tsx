import { Barcode, Camera, Plus, Search, X } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { lookupBarcode, saveBarcodeProduct, type FoodProduct } from "@/lib/api";

export interface PackagedItem {
  barcode: string;
  name: string;
  grams: number;
  kcal_100g: number | null;
}

declare global {
  interface Window {
    BarcodeDetector?: new (opts?: { formats?: string[] }) => { detect: (src: ImageBitmapSource) => Promise<{ rawValue: string }[]> };
  }
}

const productName = (p: FoodProduct) => (p.name ? (p.brand && !p.name.toLowerCase().includes(p.brand.split(/[\s,]+/)[0].toLowerCase()) ? `${p.brand} ${p.name}` : p.name) : p.brand ?? p.barcode);

/**
 * Packaged foods by barcode: exact label numbers instead of a photo guess.
 * Scans from a photo where the browser has BarcodeDetector; otherwise type the digits.
 */
export function PackagedFoods({ items, onChange }: { items: PackagedItem[]; onChange: (items: PackagedItem[]) => void }) {
  const [code, setCode] = useState("");
  const [product, setProduct] = useState<FoodProduct | null>(null);
  const [grams, setGrams] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [manual, setManual] = useState<{ name: string; kcal: string; protein_g: string; carb_g: string; fat_g: string; serving_g: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const canScan = typeof window !== "undefined" && !!window.BarcodeDetector;

  async function lookup(c = code) {
    const digits = c.replace(/\D/g, "");
    if (digits.length < 6) return setError("A barcode has 6-14 digits");
    setBusy(true);
    setError(null);
    setManual(null);
    try {
      const p = await lookupBarcode(digits);
      setProduct(p);
      setGrams(String(p.serving_g ?? 100));
    } catch (e) {
      setProduct(null);
      if (e instanceof Error && /not found/i.test(e.message)) {
        setManual({ name: "", kcal: "", protein_g: "", carb_g: "", fat_g: "", serving_g: "" });
        setError("Not in Open Food Facts. Type the label (per 100 g):");
      } else setError(e instanceof Error ? e.message : "Lookup failed");
    } finally {
      setBusy(false);
    }
  }

  async function scan(file: File) {
    setError(null);
    try {
      const detector = new window.BarcodeDetector!({ formats: ["ean_13", "ean_8", "upc_a", "upc_e"] });
      const found = await detector.detect(await createImageBitmap(file));
      if (!found.length) return setError("No barcode found in the photo. Try closer, or type the digits.");
      setCode(found[0].rawValue);
      await lookup(found[0].rawValue);
    } catch {
      setError("Couldn't read the barcode. Type the digits instead.");
    }
  }

  async function saveManual() {
    if (!manual) return;
    const digits = code.replace(/\D/g, "");
    setBusy(true);
    try {
      const n = (v: string) => (v.trim() === "" ? null : Number(v));
      const p = await saveBarcodeProduct(digits, {
        name: manual.name,
        serving_g: n(manual.serving_g),
        per_100g: { kcal: n(manual.kcal), protein_g: n(manual.protein_g), carb_g: n(manual.carb_g), fat_g: n(manual.fat_g) },
      });
      setManual(null);
      setError(null);
      setProduct(p);
      setGrams(String(p.serving_g ?? 100));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save");
    } finally {
      setBusy(false);
    }
  }

  function add() {
    if (!product || !Number(grams)) return;
    onChange([...items, { barcode: product.barcode, name: productName(product), grams: Math.round(Number(grams)), kcal_100g: product.per_100g.kcal }]);
    setProduct(null);
    setCode("");
    setGrams("");
  }

  return (
    <div className="space-y-3">
      {items.map((it, i) => (
        <div key={`${it.barcode}-${i}`} className="flex items-center gap-2 rounded-xl bg-muted px-3 py-2 text-sm">
          <Barcode className="h-4 w-4 text-muted-foreground" />
          <span className="flex-1">
            {it.name} · {it.grams} g{it.kcal_100g != null ? ` · ${Math.round((it.kcal_100g * it.grams) / 100)} kcal` : ""}
          </span>
          <Button type="button" size="icon" variant="ghost" className="h-7 w-7" aria-label={`Remove ${it.name}`} onClick={() => onChange(items.filter((_, j) => j !== i))}>
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        <Input
          inputMode="numeric"
          placeholder="Barcode digits"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              lookup();
            }
          }}
          className="h-9 w-44"
        />
        <Button type="button" size="sm" variant="secondary" className="h-9 gap-1 rounded-full" disabled={busy || !code.trim()} onClick={() => lookup()}>
          <Search className="h-3.5 w-3.5" /> Look up
        </Button>
        {canScan && (
          <>
            <input ref={fileRef} type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => e.target.files?.[0] && scan(e.target.files[0])} />
            <Button type="button" size="sm" variant="secondary" className="h-9 gap-1 rounded-full" onClick={() => fileRef.current?.click()}>
              <Camera className="h-3.5 w-3.5" /> Scan
            </Button>
          </>
        )}
      </div>
      {error && <p className="text-xs text-muted-foreground">{error}</p>}
      {manual && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Input placeholder="Product name" value={manual.name} onChange={(e) => setManual({ ...manual, name: e.target.value })} className="h-8 w-40" />
          {(["kcal", "protein_g", "carb_g", "fat_g"] as const).map((k) => (
            <label key={k} className="flex items-center gap-1">
              {k === "kcal" ? "kcal" : k[0].toUpperCase()}
              <Input type="number" inputMode="decimal" value={manual[k]} onChange={(e) => setManual({ ...manual, [k]: e.target.value })} className="h-8 w-16" />
            </label>
          ))}
          <label className="flex items-center gap-1">
            serving <Input type="number" value={manual.serving_g} onChange={(e) => setManual({ ...manual, serving_g: e.target.value })} className="h-8 w-16" /> g
          </label>
          <Button type="button" size="sm" className="h-8 rounded-full" disabled={busy || !manual.name.trim() || !manual.kcal} onClick={saveManual}>
            Save label
          </Button>
        </div>
      )}
      {product && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border p-3 text-sm">
          {product.image_url && <img src={product.image_url} alt="" className="h-12 w-12 rounded object-contain" />}
          <div className="min-w-[160px] flex-1">
            <p className="font-medium">{productName(product)}</p>
            <p className="text-xs text-muted-foreground">
              per 100 g: {product.per_100g.kcal ?? "?"} kcal · P {product.per_100g.protein_g ?? "?"} · C {product.per_100g.carb_g ?? "?"} · F {product.per_100g.fat_g ?? "?"}
              {product.serving_g ? ` · serving ${product.serving_g} g` : ""}
            </p>
          </div>
          <label className="flex items-center gap-1">
            <Input type="number" inputMode="numeric" value={grams} onChange={(e) => setGrams(e.target.value)} className="h-8 w-20" /> g eaten
          </label>
          <Button type="button" size="sm" className="h-8 gap-1 rounded-full" disabled={!Number(grams)} onClick={add}>
            <Plus className="h-3.5 w-3.5" /> Add
          </Button>
        </div>
      )}
    </div>
  );
}
