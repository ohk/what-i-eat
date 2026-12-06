import { format, isToday, parseISO, setHours, setMinutes, setSeconds } from "date-fns";
import { Camera, Loader2, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { AppShell, InsetSection } from "@/components/AppShell";
import { AuthPhoto } from "@/components/AuthPhoto";
import { MealContextChips } from "@/components/MealContextChips";
import { PackagedFoods, type PackagedItem } from "@/components/PackagedFoods";
import { MealTypePicker } from "@/components/MealTypePicker";
import { PhotoViewer, type PhotoViewerItem } from "@/components/PhotoViewer";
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
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  addPhotos,
  analyzeMeal,
  browserTimeZone,
  createMeal,
  setMealLabels,
  deleteMeal,
  deletePhoto,
  getMeal,
  getRole,
  updateMeal,
  type MealContextInput,
  updatePhoto,
} from "@/lib/api";
import { readPhotoExifTakenAt } from "@/lib/exif";
import { prepareImageForUpload } from "@/lib/image-upload";

interface PendingPhoto {
  file: File;
  takenAt: string;
  preview: string;
}

export function MealFormPage() {
  const { id } = useParams();
  const isEdit = Boolean(id);
  const navigate = useNavigate();
  const role = getRole();

  const [loading, setLoading] = useState(isEdit);
  const [saving, setSaving] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [date, setDate] = useState(() => new Date());
  const [time, setTime] = useState(() => format(new Date(), "HH:mm"));
  const [adjustDateTime, setAdjustDateTime] = useState(false);
  const [dateTimeTouched, setDateTimeTouched] = useState(false);
  const [dateFromPhoto, setDateFromPhoto] = useState(false);
  const [mealType, setMealType] = useState("Breakfast");
  const [userNotes, setUserNotes] = useState("");
  const [context, setContext] = useState<MealContextInput>({});
  const [packaged, setPackaged] = useState<PackagedItem[]>([]);
  const [packagedLoaded, setPackagedLoaded] = useState<string>("[]");
  const [existingPhotos, setExistingPhotos] = useState<
    { id: string; takenAt: string; rotation: number }[]
  >([]);
  const [pendingPhotos, setPendingPhotos] = useState<PendingPhoto[]>([]);
  const [dragging, setDragging] = useState(false);
  const [viewer, setViewer] = useState<{
    photos: PhotoViewerItem[];
    index: number;
    canRotate: boolean;
  } | null>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (role !== "owner") {
      navigate("/meals");
      return;
    }
    if (!isEdit || !id) return;

    getMeal(id)
      .then((meal) => {
        const eaten = parseISO(meal.eaten_at);
        setDate(eaten);
        setTime(format(eaten, "HH:mm"));
        setMealType(meal.meal_type);
        setUserNotes(meal.user_notes ?? "");
        setContext({
          hunger_before: meal.hunger_before ?? null,
          fullness_after: meal.fullness_after ?? null,
          location: meal.location ?? null,
          portion_pct: meal.portion_pct ?? null,
          share_pct: meal.share_pct ?? null,
          servings_total: meal.servings_total ?? null,
        });
        try {
          const labels = (meal.label_items ? JSON.parse(meal.label_items) : []) as { barcode: string; name: string; grams: number; kcal: number }[];
          const items = labels.map((l) => ({ barcode: l.barcode, name: l.name, grams: l.grams, kcal_100g: l.grams ? (l.kcal * 100) / l.grams : null }));
          setPackaged(items);
          setPackagedLoaded(JSON.stringify(items.map((i) => [i.barcode, i.grams])));
        } catch {
          setPackaged([]);
        }
        setExistingPhotos(
          meal.photos.map((p) => ({
            id: p.id,
            takenAt: p.photo_taken_at,
            rotation: p.rotation,
          })),
        );
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [id, isEdit, role, navigate]);

  function buildEatenAt(): string {
    const [h, m] = time.split(":").map(Number);
    return setSeconds(setMinutes(setHours(date, h), m), 0).toISOString();
  }

  function buildEatenAtDate(): Date {
    const [h, m] = time.split(":").map(Number);
    return setSeconds(setMinutes(setHours(date, h), m), 0);
  }

  function resetToNow() {
    const now = new Date();
    setDate(now);
    setTime(format(now, "HH:mm"));
    setDateTimeTouched(true);
    setDateFromPhoto(false);
  }

  function eatenAtLabel(): string {
    const eatenAt = buildEatenAtDate();
    const dayLabel = isToday(eatenAt) ? "Today" : format(eatenAt, "EEE, MMM d");
    return `${dayLabel} at ${format(eatenAt, "h:mm a")}`;
  }

  async function handleFiles(files: FileList | null) {
    if (!files) return;
    setPreparing(true);
    setError(null);
    const next: PendingPhoto[] = [];
    let earliestExif: string | null = null;
    try {
      for (const file of Array.from(files)) {
        // Read EXIF from the original before conversion strips metadata.
        const exif = await readPhotoExifTakenAt(file);
        if (exif && (!earliestExif || exif < earliestExif)) {
          earliestExif = exif;
        }
        const takenAt = exif ?? new Date().toISOString();
        let prepared: File;
        try {
          prepared = await prepareImageForUpload(file);
        } catch (err) {
          setError(
            err instanceof Error
              ? err.message
              : "Could not prepare photo for upload.",
          );
          continue;
        }
        next.push({
          file: prepared,
          takenAt,
          preview: URL.createObjectURL(prepared),
        });
      }
      setPendingPhotos((prev) => [...prev, ...next]);
      // For a new meal, default the date & time to when the photo was taken,
      // unless the user has already picked a date/time themselves.
      if (!isEdit && !dateTimeTouched && earliestExif) {
        const taken = parseISO(earliestExif);
        setDate(taken);
        setTime(format(taken, "HH:mm"));
        setDateFromPhoto(true);
      }
    } finally {
      setPreparing(false);
    }
  }

  function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragging(false);
    if (preparing) return;
    const files = e.dataTransfer.files;
    if (files && files.length) handleFiles(files);
  }

  function openExistingViewer(index: number) {
    setViewer({
      photos: existingPhotos.map((p) => ({ id: p.id, rotation: p.rotation })),
      index,
      canRotate: true,
    });
  }

  function handleExistingPhotoRotate(photoId: string, rotation: number) {
    setExistingPhotos((prev) =>
      prev.map((p) => (p.id === photoId ? { ...p, rotation } : p)),
    );
  }

  function openPendingViewer(index: number) {
    setViewer({
      photos: pendingPhotos.map((p, i) => ({
        id: `pending-${i}`,
        src: p.preview,
      })),
      index,
      canRotate: false,
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!mealType.trim()) {
      setError("Please choose a meal type");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      let mealId: string;
      let hasPhotosToAnalyze: boolean;
      if (isEdit && id) {
        await updateMeal(id, {
          eaten_at: buildEatenAt(),
          meal_type: mealType.trim(),
          user_notes: userNotes || null,
          ...context,
        });
        if (pendingPhotos.length) {
          const form = new FormData();
          for (const p of pendingPhotos) {
            form.append("photos", p.file);
            form.append("photo_taken_at", p.takenAt);
          }
          await addPhotos(id, form);
        }
        if (JSON.stringify(packaged.map((i) => [i.barcode, i.grams])) !== packagedLoaded) {
          await setMealLabels(id, packaged.map((i) => ({ barcode: i.barcode, grams: i.grams })));
        }
        mealId = id;
        hasPhotosToAnalyze =
          pendingPhotos.length > 0 || existingPhotos.length > 0;
      } else {
        const form = new FormData();
        form.append("eaten_at", buildEatenAt());
        // Where it was logged; the server derives the city from the zone.
        const tz = browserTimeZone();
        if (tz) form.append("tz", tz);
        form.append("meal_type", mealType.trim());
        form.append("user_notes", userNotes);
        for (const [k, v] of Object.entries(context)) {
          if (v != null) form.append(k, String(v));
        }
        for (const p of pendingPhotos) {
          form.append("photos", p.file);
          form.append("photo_taken_at", p.takenAt);
        }
        if (packaged.length) {
          form.append("label_items", JSON.stringify(packaged.map((i) => ({ barcode: i.barcode, grams: i.grams }))));
        }
        const created = await createMeal(form);
        mealId = created.id;
        hasPhotosToAnalyze = created.photos.length > 0;
      }

      // No photo but a description: the server estimates from the text (low confidence).
      // Packaged-only meals already have exact label numbers from the server.
      if (hasPhotosToAnalyze || (!isEdit && !packaged.length && userNotes.trim().length >= 3)) {
        setAnalyzing(true);
        try {
          await analyzeMeal(mealId);
        } catch {
          // Analysis is best-effort: the meal is saved regardless, and it
          // can be re-analyzed later from the timeline.
        } finally {
          setAnalyzing(false);
        }
      }

      navigate("/meals");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteMeal() {
    if (!id) return;
    await deleteMeal(id);
    navigate("/meals");
  }

  async function handleDeleteExistingPhoto(photoId: string) {
    await deletePhoto(photoId);
    setExistingPhotos((prev) => prev.filter((p) => p.id !== photoId));
  }

  async function handleUpdatePhotoTime(photoId: string, value: string) {
    const iso = new Date(value).toISOString();
    await updatePhoto(photoId, { photo_taken_at: iso });
    setExistingPhotos((prev) =>
      prev.map((p) => (p.id === photoId ? { ...p, takenAt: iso } : p)),
    );
  }

  if (loading) {
    return (
      <AppShell title={isEdit ? "Edit meal" : "Log meal"}>
        <Skeleton className="h-64 w-full rounded-xl" />
      </AppShell>
    );
  }

  return (
    <>
      <AppShell
        title={isEdit ? "Edit meal" : "Log meal"}
        action={
          <Button variant="ghost" size="sm" onClick={() => navigate("/meals")}>
            Cancel
          </Button>
        }
      >
        <form onSubmit={handleSubmit} className="space-y-5">
          <InsetSection label="Date & time">
            <div className="p-4">
              {!adjustDateTime ? (
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-base font-medium">{eatenAtLabel()}</p>
                    {dateFromPhoto && (
                      <p className="text-xs text-muted-foreground">
                        Set from photo
                      </p>
                    )}
                  </div>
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
                      {eatenAtLabel()}
                    </p>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="shrink-0"
                      onClick={() => setAdjustDateTime(false)}
                    >
                      Done
                    </Button>
                  </div>
                  <Calendar
                    mode="single"
                    selected={date}
                    onSelect={(d) => {
                      if (!d) return;
                      setDate(d);
                      setDateTimeTouched(true);
                      setDateFromPhoto(false);
                    }}
                    className="mx-auto w-full"
                  />
                  <div className="border-t border-border/60 pt-4">
                    <Label
                      htmlFor="time"
                      className="text-xs uppercase tracking-wide text-muted-foreground"
                    >
                      Time
                    </Label>
                    <Input
                      id="time"
                      type="time"
                      value={time}
                      onChange={(e) => {
                        setTime(e.target.value);
                        setDateTimeTouched(true);
                        setDateFromPhoto(false);
                      }}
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

          <InsetSection label="Meal type">
            <div className="p-4">
              <MealTypePicker value={mealType} onChange={setMealType} />
            </div>
          </InsetSection>

          <InsetSection label="Notes">
            <div className="p-4">
              <Textarea
                id="notes"
                value={userNotes}
                onChange={(e) => setUserNotes(e.target.value)}
                placeholder="What did you eat? Note anything you skipped or left on the plate."
                className="min-h-[100px] resize-none rounded-xl border-0 bg-muted"
              />
            </div>
          </InsetSection>

          <InsetSection label="Packaged food (optional)">
            <div className="p-4">
              <PackagedFoods items={packaged} onChange={setPackaged} />
            </div>
          </InsetSection>

          <InsetSection label="How it went (optional)">
            <div className="p-4">
              <MealContextChips value={context} onChange={setContext} />
            </div>
          </InsetSection>

          <InsetSection label="Photos">
            <div className="space-y-4 p-4">
              <input
                ref={photoInputRef}
                id="photos"
                type="file"
                accept="image/*,.heic,.heif"
                multiple
                className="sr-only"
                onChange={(e) => {
                  handleFiles(e.target.files);
                  e.target.value = "";
                }}
              />
              <Button
                type="button"
                variant="outline"
                className={`h-auto w-full flex-col gap-2 rounded-xl border-dashed py-6 transition-colors ${
                  dragging ? "border-primary bg-primary/5" : ""
                }`}
                disabled={preparing}
                onClick={() => photoInputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (!preparing) setDragging(true);
                }}
                onDragLeave={(e) => {
                  e.preventDefault();
                  setDragging(false);
                }}
                onDrop={handleDrop}
              >
                {preparing ? (
                  <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
                ) : (
                  <Camera className="h-6 w-6 text-muted-foreground" />
                )}
                <span className="text-sm font-medium">
                  {preparing
                    ? "Preparing photos…"
                    : dragging
                      ? "Drop photos to add"
                      : "Add photos"}
                </span>
                <span className="text-xs text-muted-foreground">
                  {preparing
                    ? "Converting your photos to a supported format"
                    : "Tap to take a photo, choose from library, or drag & drop"}
                </span>
              </Button>

              {existingPhotos.length > 0 && (
                <div className="grid grid-cols-3 gap-2">
                  {existingPhotos.map((photo, index) => (
                    <div key={photo.id} className="space-y-2">
                      <button
                        type="button"
                        className="block w-full overflow-hidden rounded-xl"
                        onClick={() => openExistingViewer(index)}
                      >
                        <AuthPhoto
                          id={photo.id}
                          rotation={photo.rotation}
                          className="aspect-square w-full object-cover"
                        />
                      </button>
                      <Input
                        type="datetime-local"
                        value={format(
                          parseISO(photo.takenAt),
                          "yyyy-MM-dd'T'HH:mm",
                        )}
                        onChange={(e) =>
                          handleUpdatePhotoTime(photo.id, e.target.value)
                        }
                        className="h-8 rounded-lg border-0 bg-muted text-xs"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-8 w-full text-destructive"
                        onClick={() => handleDeleteExistingPhoto(photo.id)}
                      >
                        <Trash2 className="mr-1 h-3 w-3" />
                        Remove
                      </Button>
                    </div>
                  ))}
                </div>
              )}

              {pendingPhotos.length > 0 && (
                <div className="grid grid-cols-3 gap-2">
                  {pendingPhotos.map((photo, i) => (
                    <div key={photo.preview} className="space-y-2">
                      <button
                        type="button"
                        className="block w-full overflow-hidden rounded-xl"
                        onClick={() => openPendingViewer(i)}
                      >
                        <img
                          src={photo.preview}
                          alt=""
                          className="aspect-square w-full object-cover"
                        />
                      </button>
                      <Input
                        type="datetime-local"
                        value={format(
                          parseISO(photo.takenAt),
                          "yyyy-MM-dd'T'HH:mm",
                        )}
                        onChange={(e) => {
                          const iso = new Date(e.target.value).toISOString();
                          setPendingPhotos((prev) =>
                            prev.map((p, idx) =>
                              idx === i ? { ...p, takenAt: iso } : p,
                            ),
                          );
                        }}
                        className="h-8 rounded-lg border-0 bg-muted text-xs"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-8 w-full text-destructive"
                        onClick={() =>
                          setPendingPhotos((prev) =>
                            prev.filter((_, idx) => idx !== i),
                          )
                        }
                      >
                        <Trash2 className="mr-1 h-3 w-3" />
                        Remove
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </InsetSection>

          {error && <p className="text-sm text-destructive">{error}</p>}

          <Button
            type="submit"
            className="h-12 w-full rounded-xl text-base font-semibold"
            disabled={saving || preparing}
          >
            {(analyzing || saving) && (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            )}
            {analyzing
              ? "Analyzing photos with AI…"
              : saving
                ? "Saving…"
                : "Save meal"}
          </Button>
        </form>

        {isEdit && (
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button
                variant="ghost"
                className="mt-4 w-full text-destructive hover:text-destructive"
              >
                Delete meal
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete this meal?</AlertDialogTitle>
                <AlertDialogDescription>
                  This removes the entry and all photos permanently.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={handleDeleteMeal}>
                  Delete
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        )}
      </AppShell>

      {viewer && (
        <PhotoViewer
          photos={viewer.photos}
          initialIndex={viewer.index}
          onClose={() => setViewer(null)}
          canRotate={viewer.canRotate}
          onRotate={handleExistingPhotoRotate}
        />
      )}
    </>
  );
}
