import { format, isToday, parseISO, setHours, setMinutes, setSeconds } from "date-fns";
import { Camera, Loader2, Sparkles } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { AuthInBodyScan } from "@/components/AuthInBodyScan";
import { AppShell, InsetSection } from "@/components/AppShell";
import { SegmentalLeanChart } from "@/components/charts/SegmentalLeanChart";
import { useUnitSystem } from "@/components/UnitToggle";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  createInBodyResult,
  deleteInBodyResult,
  extractInBodyScan,
  getInBodyResult,
  getRole,
  updateInBodyResult,
  type InBodyExtractionResult,
} from "@/lib/api";
import { prepareImageForUpload } from "@/lib/image-upload";
import {
  displayMassToKg,
  formatMassAlternate,
  kgToDisplayMass,
  massUnitLabel,
} from "@/lib/units";
import { cn } from "@/lib/utils";

type MassKey =
  | "weight"
  | "skeletalMuscle"
  | "bodyFatMass"
  | "intracellularWater"
  | "extracellularWater"
  | "dryLeanMass"
  | "segmentalRightArm"
  | "segmentalLeftArm"
  | "segmentalTrunk"
  | "segmentalRightLeg"
  | "segmentalLeftLeg";

type FieldKey =
  | MassKey
  | "bodyFatPercent"
  | "visceralFat"
  | "inbodyScore"
  | "bmi"
  | "ecwTbw";

const EMPTY_MASS: Record<MassKey, number | null> = {
  weight: null,
  skeletalMuscle: null,
  bodyFatMass: null,
  intracellularWater: null,
  extracellularWater: null,
  dryLeanMass: null,
  segmentalRightArm: null,
  segmentalLeftArm: null,
  segmentalTrunk: null,
  segmentalRightLeg: null,
  segmentalLeftLeg: null,
};

function parseNumber(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
}

function MetricInput({
  id,
  label,
  value,
  onChange,
  unit,
  alternateKg,
  aiMatched,
  required,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  unit?: string;
  alternateKg?: number | null;
  aiMatched?: boolean;
  required?: boolean;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <Label htmlFor={id}>
          {label}
          {unit ? ` (${unit})` : ""}
        </Label>
        {aiMatched && (
          <Badge variant="outline" className="gap-1 rounded-full px-2 py-0 text-[10px]">
            <Sparkles className="h-3 w-3" />
            AI
          </Badge>
        )}
      </div>
      <Input
        id={id}
        inputMode="decimal"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn(
          "rounded-xl border-0 bg-muted",
          aiMatched && "ring-2 ring-primary/30",
        )}
        required={required}
      />
      {alternateKg != null && unit && unit !== "%" && (
        <p className="text-xs text-muted-foreground">
          {formatMassAlternate(alternateKg, unit === "lb" ? "us" : "metric")}
        </p>
      )}
    </div>
  );
}

export function InBodyFormPage() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const role = getRole();
  const unitSystem = useUnitSystem();
  const massUnit = massUnitLabel(unitSystem);
  const scanInputRef = useRef<HTMLInputElement>(null);

  const [loading, setLoading] = useState(isEdit);
  const [saving, setSaving] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [date, setDate] = useState(() => new Date());
  const [time, setTime] = useState(() => format(new Date(), "HH:mm"));
  const [adjustDateTime, setAdjustDateTime] = useState(false);
  const [weight, setWeight] = useState("");
  const [skeletalMuscle, setSkeletalMuscle] = useState("");
  const [bodyFatMass, setBodyFatMass] = useState("");
  const [bodyFatPercent, setBodyFatPercent] = useState("");
  const [intracellularWater, setIntracellularWater] = useState("");
  const [extracellularWater, setExtracellularWater] = useState("");
  const [dryLeanMass, setDryLeanMass] = useState("");
  const [segmentalRightArm, setSegmentalRightArm] = useState("");
  const [segmentalLeftArm, setSegmentalLeftArm] = useState("");
  const [segmentalTrunk, setSegmentalTrunk] = useState("");
  const [segmentalRightLeg, setSegmentalRightLeg] = useState("");
  const [segmentalLeftLeg, setSegmentalLeftLeg] = useState("");
  const [visceralFat, setVisceralFat] = useState("");
  const [inbodyScore, setInbodyScore] = useState("");
  const [bmi, setBmi] = useState("");
  const [ecwTbw, setEcwTbw] = useState("");
  const [notes, setNotes] = useState("");
  const [scanFile, setScanFile] = useState<File | null>(null);
  const [scanPreview, setScanPreview] = useState<string | null>(null);
  const [hasStoredScan, setHasStoredScan] = useState(false);
  const [aiFields, setAiFields] = useState<Set<FieldKey>>(new Set());
  const [extraction, setExtraction] = useState<InBodyExtractionResult | null>(
    null,
  );
  const [canonicalKg, setCanonicalKg] = useState(EMPTY_MASS);

  const massSetters: Record<MassKey, (value: string) => void> = {
    weight: setWeight,
    skeletalMuscle: setSkeletalMuscle,
    bodyFatMass: setBodyFatMass,
    intracellularWater: setIntracellularWater,
    extracellularWater: setExtracellularWater,
    dryLeanMass: setDryLeanMass,
    segmentalRightArm: setSegmentalRightArm,
    segmentalLeftArm: setSegmentalLeftArm,
    segmentalTrunk: setSegmentalTrunk,
    segmentalRightLeg: setSegmentalRightLeg,
    segmentalLeftLeg: setSegmentalLeftLeg,
  };

  useEffect(() => {
    // Owner, or the dietitian entering a scan at a visit.
    if (!role) {
      navigate("/inbody");
      return;
    }
    if (!isEdit || !id) return;

    getInBodyResult(id)
      .then((row) => {
        const measured = parseISO(row.measured_at);
        setDate(measured);
        setTime(format(measured, "HH:mm"));
        setCanonicalKg({
          weight: row.weight_kg,
          skeletalMuscle: row.skeletal_muscle_mass_kg,
          bodyFatMass: row.body_fat_mass_kg,
          intracellularWater: row.intracellular_water_kg,
          extracellularWater: row.extracellular_water_kg,
          dryLeanMass: row.dry_lean_mass_kg,
          segmentalRightArm: row.segmental_lean_right_arm_kg,
          segmentalLeftArm: row.segmental_lean_left_arm_kg,
          segmentalTrunk: row.segmental_lean_trunk_kg,
          segmentalRightLeg: row.segmental_lean_right_leg_kg,
          segmentalLeftLeg: row.segmental_lean_left_leg_kg,
        });
        setBodyFatPercent(
          row.body_fat_percent != null ? String(row.body_fat_percent) : "",
        );
        setVisceralFat(
          row.visceral_fat_level != null ? String(row.visceral_fat_level) : "",
        );
        setInbodyScore(row.inbody_score != null ? String(row.inbody_score) : "");
        setBmi(row.bmi != null ? String(row.bmi) : "");
        setEcwTbw(row.ecw_tbw != null ? String(row.ecw_tbw) : "");
        setNotes(row.notes ?? "");
        setHasStoredScan(Boolean(row.scan_r2_key));
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [id, isEdit, role, navigate]);

  useEffect(() => {
    for (const key of Object.keys(EMPTY_MASS) as MassKey[]) {
      massSetters[key](kgToDisplayMass(canonicalKg[key], unitSystem));
    }
  }, [unitSystem, canonicalKg]);

  function buildMeasuredAt(): string {
    const [h, m] = time.split(":").map(Number);
    return setSeconds(setMinutes(setHours(date, h), m), 0).toISOString();
  }

  function measuredAtLabel(): string {
    const [h, m] = time.split(":").map(Number);
    const dt = setSeconds(setMinutes(setHours(date, h), m), 0);
    const dayLabel = isToday(dt) ? "Today" : format(dt, "EEE, MMM d");
    return `${dayLabel} at ${format(dt, "h:mm a")}`;
  }

  function resetToNow() {
    const now = new Date();
    setDate(now);
    setTime(format(now, "HH:mm"));
  }

  function updateMass(key: MassKey, displayValue: string) {
    massSetters[key](displayValue);
    const kg = displayMassToKg(displayValue, unitSystem);
    setCanonicalKg((prev) => ({ ...prev, [key]: kg }));
    setAiFields((prev) => {
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
  }

  function applyKgField(
    matched: Set<FieldKey>,
    key: MassKey,
    kgValue: number | null | undefined,
  ) {
    if (kgValue == null) return;
    setCanonicalKg((prev) => ({ ...prev, [key]: kgValue }));
    matched.add(key);
  }

  function applyExtraction(result: InBodyExtractionResult) {
    setExtraction(result);
    const matched = new Set<FieldKey>();
    const us = result.us;
    const kg = result.kg;

    if (us.measured_at) {
      const measured = parseISO(us.measured_at);
      if (!Number.isNaN(measured.getTime())) {
        setDate(measured);
        setTime(format(measured, "HH:mm"));
      }
    }

    if (kg.weight_kg != null) applyKgField(matched, "weight", kg.weight_kg);
    applyKgField(matched, "skeletalMuscle", kg.skeletal_muscle_mass_kg);
    applyKgField(matched, "bodyFatMass", kg.body_fat_mass_kg);
    applyKgField(matched, "intracellularWater", kg.intracellular_water_kg);
    applyKgField(matched, "extracellularWater", kg.extracellular_water_kg);
    applyKgField(matched, "dryLeanMass", kg.dry_lean_mass_kg);
    applyKgField(matched, "segmentalRightArm", kg.segmental_lean_right_arm_kg);
    applyKgField(matched, "segmentalLeftArm", kg.segmental_lean_left_arm_kg);
    applyKgField(matched, "segmentalTrunk", kg.segmental_lean_trunk_kg);
    applyKgField(matched, "segmentalRightLeg", kg.segmental_lean_right_leg_kg);
    applyKgField(matched, "segmentalLeftLeg", kg.segmental_lean_left_leg_kg);
    if (us.body_fat_percent != null) {
      setBodyFatPercent(String(us.body_fat_percent));
      matched.add("bodyFatPercent");
    }
    if (us.visceral_fat_level != null) {
      setVisceralFat(String(us.visceral_fat_level));
      matched.add("visceralFat");
    }
    if (us.inbody_score != null) {
      setInbodyScore(String(us.inbody_score));
      matched.add("inbodyScore");
    }
    if (us.bmi != null) {
      setBmi(String(us.bmi));
      matched.add("bmi");
    }
    if (us.ecw_tbw != null) {
      setEcwTbw(String(us.ecw_tbw));
      matched.add("ecwTbw");
    }

    setAiFields(matched);
  }

  async function handleScanSelected(file: File) {
    setExtracting(true);
    setError(null);

    let converted: File;
    try {
      converted = await prepareImageForUpload(file);
    } catch (err) {
      setExtracting(false);
      setError(
        err instanceof Error
          ? err.message
          : "Could not prepare image for upload.",
      );
      return;
    }

    if (scanPreview) URL.revokeObjectURL(scanPreview);
    setScanFile(converted);
    setScanPreview(URL.createObjectURL(converted));

    try {
      const result = await extractInBodyScan(converted);
      applyExtraction(result);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not read scan. Enter values manually.",
      );
    } finally {
      setExtracting(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const weightKg = displayMassToKg(weight, unitSystem);
    if (!weightKg || weightKg <= 0) {
      setError("Weight is required");
      return;
    }

    setSaving(true);
    setError(null);
    const payload = {
      measured_at: buildMeasuredAt(),
      weight_kg: weightKg,
      skeletal_muscle_mass_kg: canonicalKg.skeletalMuscle,
      body_fat_mass_kg: canonicalKg.bodyFatMass,
      body_fat_percent: parseNumber(bodyFatPercent),
      visceral_fat_level: parseNumber(visceralFat),
      inbody_score: parseNumber(inbodyScore),
      bmi: parseNumber(bmi),
      intracellular_water_kg: canonicalKg.intracellularWater,
      extracellular_water_kg: canonicalKg.extracellularWater,
      dry_lean_mass_kg: canonicalKg.dryLeanMass,
      ecw_tbw: parseNumber(ecwTbw),
      segmental_lean_right_arm_kg: canonicalKg.segmentalRightArm,
      segmental_lean_left_arm_kg: canonicalKg.segmentalLeftArm,
      segmental_lean_trunk_kg: canonicalKg.segmentalTrunk,
      segmental_lean_right_leg_kg: canonicalKg.segmentalRightLeg,
      segmental_lean_left_leg_kg: canonicalKg.segmentalLeftLeg,
      notes: notes.trim() || null,
    };

    try {
      if (isEdit && id) {
        await updateInBodyResult(id, payload, scanFile);
      } else {
        await createInBodyResult(payload, scanFile);
      }
      navigate("/inbody");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!id) return;
    await deleteInBodyResult(id);
    navigate("/inbody");
  }

  if (loading) {
    return (
      <AppShell title={isEdit ? "Edit scan" : "Log InBody"} showUnits>
        <Skeleton className="h-64 w-full rounded-xl" />
      </AppShell>
    );
  }

  return (
    <AppShell
      title={isEdit ? "Edit scan" : "Log InBody"}
      showUnits
      action={
        <Button variant="ghost" size="sm" onClick={() => navigate("/inbody")}>
          Cancel
        </Button>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        <InsetSection label="Scan photo">
          <div className="space-y-4 p-4">
            <input
              ref={scanInputRef}
              type="file"
              accept="image/*,.heic,.heif"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleScanSelected(file);
                e.target.value = "";
              }}
            />
            <Button
              type="button"
              variant="outline"
              className={`h-auto w-full flex-col gap-2 rounded-xl border-dashed py-6 transition-colors ${
                dragging ? "border-primary bg-primary/5" : ""
              }`}
              disabled={extracting}
              onClick={() => scanInputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                if (!extracting) setDragging(true);
              }}
              onDragLeave={(e) => {
                e.preventDefault();
                setDragging(false);
              }}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                if (extracting) return;
                const file = e.dataTransfer.files?.[0];
                if (file) void handleScanSelected(file);
              }}
            >
              {extracting ? (
                <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
              ) : (
                <Camera className="h-6 w-6 text-muted-foreground" />
              )}
              <span className="text-sm font-medium">
                {extracting
                  ? "Reading scan with AI…"
                  : dragging
                    ? "Drop scan to upload"
                    : "Upload InBody printout"}
              </span>
              <span className="text-xs text-muted-foreground">
                {extracting
                  ? "Converting your photo and extracting values"
                  : "AI fills US units from your sheet — drag & drop or click to choose"}
              </span>
            </Button>

            {(scanPreview || (isEdit && id && hasStoredScan)) && (
              <div className="grid gap-4 lg:grid-cols-2">
                {scanPreview ? (
                  <img
                    src={scanPreview}
                    alt="InBody scan preview"
                    className="max-h-80 w-full rounded-xl object-contain bg-muted"
                  />
                ) : (
                  id && (
                    <AuthInBodyScan
                      id={id}
                      className="max-h-80 w-full rounded-xl object-contain bg-muted"
                    />
                  )
                )}
                {extraction && (
                  <div className="rounded-xl bg-muted/60 p-4 text-sm">
                    <p className="mb-2 font-medium">AI detected (US sheet)</p>
                    <ul className="space-y-1 text-muted-foreground">
                      {extraction.us.weight_lb != null && (
                        <li>Weight: {extraction.us.weight_lb} lb</li>
                      )}
                      {extraction.us.skeletal_muscle_mass_lb != null && (
                        <li>Muscle: {extraction.us.skeletal_muscle_mass_lb} lb</li>
                      )}
                      {extraction.us.body_fat_mass_lb != null && (
                        <li>Fat mass: {extraction.us.body_fat_mass_lb} lb</li>
                      )}
                      {extraction.us.body_fat_percent != null && (
                        <li>Body fat: {extraction.us.body_fat_percent}%</li>
                      )}
                      {extraction.us.intracellular_water_lb != null && (
                        <li>ICW: {extraction.us.intracellular_water_lb} lb</li>
                      )}
                      {extraction.us.extracellular_water_lb != null && (
                        <li>ECW: {extraction.us.extracellular_water_lb} lb</li>
                      )}
                    </ul>
                    <p className="mt-3 text-xs">
                      Fields with an AI badge were pre-filled. Edit anything
                      before saving.
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        </InsetSection>

        <InsetSection label="When">
          <div className="p-4">
            {!adjustDateTime ? (
              <div className="flex items-center justify-between gap-3">
                <p className="text-base font-medium">{measuredAtLabel()}</p>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="shrink-0 text-primary"
                  onClick={() => setAdjustDateTime(true)}
                >
                  Change
                </Button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-sm text-muted-foreground">
                    {measuredAtLabel()}
                  </p>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setAdjustDateTime(false)}
                  >
                    Done
                  </Button>
                </div>
                <Calendar
                  mode="single"
                  selected={date}
                  onSelect={(d) => d && setDate(d)}
                  className="mx-auto w-full"
                />
                <div className="border-t border-border/60 pt-4">
                  <Label
                    htmlFor="inbody-time"
                    className="text-xs uppercase tracking-wide text-muted-foreground"
                  >
                    Time
                  </Label>
                  <Input
                    id="inbody-time"
                    type="time"
                    value={time}
                    onChange={(e) => setTime(e.target.value)}
                    className="mt-2 rounded-xl border-0 bg-muted"
                  />
                </div>
                {!isEdit && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="w-full"
                    onClick={resetToNow}
                  >
                    Use current time
                  </Button>
                )}
              </div>
            )}
          </div>
        </InsetSection>

        <InsetSection label="Core metrics">
          <div className="space-y-4 p-4">
            <MetricInput
              id="weight"
              label="Weight"
              unit={massUnit}
              value={weight}
              onChange={(v) => updateMass("weight", v)}
              alternateKg={canonicalKg.weight}
              aiMatched={aiFields.has("weight")}
              required
            />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <MetricInput
                id="smm"
                label="Muscle (SMM)"
                unit={massUnit}
                value={skeletalMuscle}
                onChange={(v) => updateMass("skeletalMuscle", v)}
                alternateKg={canonicalKg.skeletalMuscle}
                aiMatched={aiFields.has("skeletalMuscle")}
              />
              <MetricInput
                id="bfm"
                label="Fat mass"
                unit={massUnit}
                value={bodyFatMass}
                onChange={(v) => updateMass("bodyFatMass", v)}
                alternateKg={canonicalKg.bodyFatMass}
                aiMatched={aiFields.has("bodyFatMass")}
              />
              <MetricInput
                id="bfp"
                label="Body fat"
                unit="%"
                value={bodyFatPercent}
                onChange={(v) => {
                  setBodyFatPercent(v);
                  setAiFields((prev) => {
                    const next = new Set(prev);
                    next.delete("bodyFatPercent");
                    return next;
                  });
                }}
                aiMatched={aiFields.has("bodyFatPercent")}
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <MetricInput
                id="visceral"
                label="Visceral fat"
                value={visceralFat}
                onChange={setVisceralFat}
                aiMatched={aiFields.has("visceralFat")}
              />
              <MetricInput
                id="bmi"
                label="BMI"
                value={bmi}
                onChange={setBmi}
                aiMatched={aiFields.has("bmi")}
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <MetricInput
                id="score"
                label="InBody score"
                value={inbodyScore}
                onChange={setInbodyScore}
                aiMatched={aiFields.has("inbodyScore")}
              />
            </div>
          </div>
        </InsetSection>

        <InsetSection label="Water & lean">
          <div className="space-y-4 p-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <MetricInput
                id="icw"
                label="Intracellular water"
                unit={massUnit}
                value={intracellularWater}
                onChange={(v) => updateMass("intracellularWater", v)}
                alternateKg={canonicalKg.intracellularWater}
                aiMatched={aiFields.has("intracellularWater")}
              />
              <MetricInput
                id="ecw"
                label="Extracellular water"
                unit={massUnit}
                value={extracellularWater}
                onChange={(v) => updateMass("extracellularWater", v)}
                alternateKg={canonicalKg.extracellularWater}
                aiMatched={aiFields.has("extracellularWater")}
              />
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <MetricInput
                id="dry-lean"
                label="Dry lean mass"
                unit={massUnit}
                value={dryLeanMass}
                onChange={(v) => updateMass("dryLeanMass", v)}
                alternateKg={canonicalKg.dryLeanMass}
                aiMatched={aiFields.has("dryLeanMass")}
              />
              <MetricInput
                id="ecw-tbw"
                label="ECW/TBW"
                value={ecwTbw}
                onChange={setEcwTbw}
                aiMatched={aiFields.has("ecwTbw")}
              />
            </div>
          </div>
        </InsetSection>

        <InsetSection label="Segmental lean">
          <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2">
            <MetricInput
              id="seg-ra"
              label="Right arm"
              unit={massUnit}
              value={segmentalRightArm}
              onChange={(v) => updateMass("segmentalRightArm", v)}
              alternateKg={canonicalKg.segmentalRightArm}
              aiMatched={aiFields.has("segmentalRightArm")}
            />
            <MetricInput
              id="seg-la"
              label="Left arm"
              unit={massUnit}
              value={segmentalLeftArm}
              onChange={(v) => updateMass("segmentalLeftArm", v)}
              alternateKg={canonicalKg.segmentalLeftArm}
              aiMatched={aiFields.has("segmentalLeftArm")}
            />
            <MetricInput
              id="seg-trunk"
              label="Trunk"
              unit={massUnit}
              value={segmentalTrunk}
              onChange={(v) => updateMass("segmentalTrunk", v)}
              alternateKg={canonicalKg.segmentalTrunk}
              aiMatched={aiFields.has("segmentalTrunk")}
            />
            <MetricInput
              id="seg-rl"
              label="Right leg"
              unit={massUnit}
              value={segmentalRightLeg}
              onChange={(v) => updateMass("segmentalRightLeg", v)}
              alternateKg={canonicalKg.segmentalRightLeg}
              aiMatched={aiFields.has("segmentalRightLeg")}
            />
            <MetricInput
              id="seg-ll"
              label="Left leg"
              unit={massUnit}
              value={segmentalLeftLeg}
              onChange={(v) => updateMass("segmentalLeftLeg", v)}
              alternateKg={canonicalKg.segmentalLeftLeg}
              aiMatched={aiFields.has("segmentalLeftLeg")}
            />
          </div>
          <div className="border-t border-border/60 px-2 pb-2">
            <SegmentalLeanChart
              values={{
                rightArm: canonicalKg.segmentalRightArm,
                leftArm: canonicalKg.segmentalLeftArm,
                trunk: canonicalKg.segmentalTrunk,
                rightLeg: canonicalKg.segmentalRightLeg,
                leftLeg: canonicalKg.segmentalLeftLeg,
              }}
              unitSystem={unitSystem}
            />
          </div>
        </InsetSection>

        <InsetSection label="Notes">
          <div className="p-4">
            <Textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Scan conditions, how you felt…"
              className="min-h-[80px] resize-none rounded-xl border-0 bg-muted"
            />
          </div>
        </InsetSection>

        {error && <p className="text-sm text-destructive">{error}</p>}

        <Button
          type="submit"
          className="h-12 w-full rounded-xl text-base font-semibold"
          disabled={saving || extracting}
        >
          {saving ? "Saving…" : "Save scan"}
        </Button>
      </form>

      {isEdit && role === "owner" && (
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button
              variant="ghost"
              className="mt-4 w-full text-destructive hover:text-destructive"
            >
              Delete scan
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete this scan?</AlertDialogTitle>
              <AlertDialogDescription>
                This removes the InBody entry and scan photo permanently.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction onClick={handleDelete}>Delete</AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </AppShell>
  );
}
