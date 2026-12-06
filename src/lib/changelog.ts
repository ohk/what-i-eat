export interface ChangelogEntry {
  /** The `{BASE}.{Minor}` this shipped in, e.g. "0.1". */
  version: string;
  /** ISO date, YYYY-MM-DD. */
  date: string;
  changes: string[];
}

const BASE = 0;
const MINOR = 26;

/** Feature version, `{BASE}.{Minor}`, e.g. "0.1". */
export const FEATURE_VERSION = `${BASE}.${MINOR}`;

/**
 * Full app version, `{BASE}.{Minor}.{TIMESTAMP}`. The timestamp is the Unix
 * seconds captured at build time (injected via Vite `define`), so every build
 * gets a unique version string.
 */
export const APP_VERSION = `${FEATURE_VERSION}.${__APP_BUILD_TIMESTAMP__}`;

/**
 * Version history, newest first. Add a new entry (and bump BASE/MINOR above)
 * on every deploy that ships a user-facing change.
 */
export const CHANGELOG: ChangelogEntry[] = [
  {
    version: "0.26",
    date: "2026-12-06",
    changes: [
      "Habit goals with streaks (e.g. protein at breakfast 5 of 7 days, nothing after 20:30, water before noon), set by the dietitian under Goals and shown in the week review.",
      "Logging adherence: the week review shows what share of expected meals was logged, and flags weeks where gaps make the numbers unreliable.",
      "Portion library: the dietitian approves your usual portions (\"my mantı ≈ 330 g\") and meal estimates start from them.",
      "Packaged foods: scan or type a barcode when logging; exact label numbers come from Open Food Facts or the label you enter.",
      "Menu advice: photograph a restaurant menu (book icon on Meals) and get the dish that best fits today's goals.",
      "Medication and supplement log on Progress; the dietitian sees active courses beside the food log and check-in trends.",
      "Draft meals: the agent can ask before logging (\"half or whole wrap?\"); tap Log it or discard on the Meals screen. Meals the agent logged have an Undo button.",
      "Nudges in Settings: optional reminders when no meal, too little water, no weigh-in or no check-in by a set time (all off until you turn them on).",
      "Nightly automatic backups (14 days plus one a month), downloadable in Settings, and webhooks so an agent hears about changes within seconds.",
      "The dietitian can get an AI draft of her weekly note to edit; it is never sent on its own.",
    ],
  },
  {
    version: "0.25",
    date: "2026-12-06",
    changes: [
      "Muscle vs fat: InBody scans are checked for muscle falling two scans in a row, too much of the weight lost being lean mass, and fat stalling while weight falls. Alerts show on Progress and in the week review.",
      "Meal plan: the dietitian sets a template per meal (e.g. breakfast ≥ 30 g protein) and foods to favour or limit; the week review shows how often each template was hit.",
      "Shared family dishes: log the whole pot and pick your share (½ … ⅛); the estimate is made for the dish and scaled to your share.",
      "Check-in trends: daily energy, cravings, hunger, stress, mood and digestion beside sleep and calories, with patterns worth asking about and repeated symptoms.",
      "Printable weekly report (Print / PDF in the week review): totals, goals, plan, flags, check-ins, notes and every meal with its photo.",
    ],
  },
  {
    version: "0.24",
    date: "2026-12-06",
    changes: [
      "Quick-tap meal context when logging: hunger, fullness, where, and how much you ate.",
      "Meals without a photo get a nutrition estimate from the description, marked \"From text\" and low confidence.",
      "AI estimates now list the assumed grams per food and a confidence level, so a portion can be corrected, not just the total.",
      "Energy balance and weight trajectory in the week review: intake minus what you burned, and a projected date for the target weight.",
      "Missing data is no longer counted as zero: unlogged water days, missing check-ins, no health sync and an old weigh-in are flagged separately.",
      "Calories are shown against the 2,000 kcal reference even while the cap goal is off; partly logged days show their total as a minimum (≥).",
      "Data health in Settings shows failed analyses, health sync, weight and logging gaps. The full backup now includes check-ins, health, goals, visits and reviews.",
      "The weekly AI summary refreshes every morning on its own.",
    ],
  },
  {
    version: "0.23",
    date: "2026-12-05",
    changes: [
      "Failed meal analyses now retry automatically and show why they failed. The week review warns when meals have no nutrition estimate and offers a one-tap retry.",
      "The dietitian (or you) can correct a meal's calories and macros. Totals and goals use the corrected numbers; the AI estimate stays visible.",
      "New inbox (bell icon): comments, weekly notes, reflections, corrections, goal changes and visits from the other side, with push notifications.",
      "Goal changes are logged with who, when and why, shown under Goals.",
      "Dietitian visit log: weigh-in, InBody scan and notes in the week review. The weigh-in feeds weight trends.",
      "Goal-days without data are shown as \"no data\" instead of looking like misses.",
      "The app asks where you are when no location is set or your phone's time zone changed.",
    ],
  },
  {
    version: "0.22",
    date: "2026-12-05",
    changes: [
      "The week review and week photo view now show the last 7 days up to today (e.g. Wednesday to Wednesday) instead of Monday to Sunday. Averages and goals use the 7 complete days; today shows progress so far.",
    ],
  },
  {
    version: "0.21",
    date: "2026-12-05",
    changes: [
      "Fixed the meal list failing to load once more than 100 meals were logged.",
    ],
  },
  {
    version: "0.20",
    date: "2026-12-05",
    changes: [
      "New Week review for dietitians with four tabs: Overview (goal scorecard, needs-attention flags, key numbers vs last week), Food diary (days × meals grid with daily totals), Trends (8–12 weeks) and Goals.",
      "Dietitian goals: protein, fiber, vegetable-rich meals, last-meal time, water, steps, sleep, logging, workouts, calories and alcohol, with ✓/✗ per day.",
      "Meals can record hunger, fullness, location, mood, portion eaten, or be marked as skipped; meal analysis now estimates fiber, sugar, sodium and ultra-processed food.",
      "Daily check-ins (energy, mood, stress, digestion, symptoms, alcohol, caffeine, supplements) and a weekly client reflection.",
      "Phone health data (steps, sleep, active and resting energy, workouts, weight, heart rate, glucose) can now be sent to the app and appears alongside meals, including energy in vs. out.",
      "Dietitians can write weekly feedback and generate an AI week summary with wins, concerns, suggestions and questions for the client.",
      "Dietitians now land on the Week review when they open the app.",
      "Travel-friendly times: everything is stored in UTC, each meal, water entry and check-in remembers the city it was logged in, and every view converts to your own time zone (with \"19:00 in New York\" shown when it differs).",
      "Agent-ready API docs at /llms.txt (plus /llms-full.txt) describing every endpoint and how to use it.",
      "A fresh look across the app: frosted glass panels over a soft colour backdrop, a floating glass tab bar, Liquid Glass tabs and buttons, and the Inter typeface.",
      "Meal photo analysis and InBody scan reading moved to a supported AI model after the previous one was retired.",
    ],
  },
  {
    version: "0.19",
    date: "2026-07-04",
    changes: [
      "AI meal analysis now reads your notes and excludes food you skipped or left on the plate.",
      "Calorie estimates are computed from macro grams (4/4/9) for more consistent kcal totals.",
      "Re-analyze a meal from the timeline to refresh older entries with the improved analysis.",
    ],
  },
  {
    version: "0.18",
    date: "2026-07-02",
    changes: [
      "Photos in the Week view now scale to fit and show in full instead of being cropped.",
    ],
  },
  {
    version: "0.17",
    date: "2026-07-02",
    changes: [
      "New full-screen Week view shows a whole week of your meal photos at a glance, with three switchable layouts: Mosaic, Strips, and Columns.",
      "Open it from the grid button on the Meals screen, swipe between weeks, and tap any photo to open it full-screen.",
    ],
  },
  {
    version: "0.16",
    date: "2026-07-02",
    changes: [
      "Rotated single photos in the timeline no longer show grey bars above and below; the photo frame now hugs the image at its displayed orientation.",
    ],
  },
  {
    version: "0.15",
    date: "2026-07-02",
    changes: [
      "Fixed rotated photos being shifted off-center and cut off in the full-screen viewer; they now stay centered and fully visible.",
    ],
  },
  {
    version: "0.14",
    date: "2026-07-02",
    changes: [
      "The photo viewer now has both rotate-left and rotate-right buttons, with the current angle shown between them.",
    ],
  },
  {
    version: "0.13",
    date: "2026-07-02",
    changes: [
      "A single meal photo now shows in full (at its natural shape) in the timeline instead of being cropped to a fixed frame.",
      "Rotated photos now fill the full-screen viewer correctly instead of appearing shrunken or letterboxed.",
    ],
  },
  {
    version: "0.12",
    date: "2026-07-02",
    changes: [
      "You can now rotate a meal photo in the full-screen viewer. The rotation is saved to that photo, so it stays fixed and looks the same on every device.",
    ],
  },
  {
    version: "0.11",
    date: "2026-07-02",
    changes: [
      "New meals now auto-fill the date & time from the photo's capture time (from EXIF), unless you set it yourself.",
    ],
  },
  {
    version: "0.10",
    date: "2026-07-02",
    changes: [
      "Uploading a meal or InBody photo on mobile now lets you choose between the camera and your photo library instead of jumping straight to the camera.",
      "You can now drag & drop photos directly onto the upload area on desktop.",
    ],
  },
  {
    version: "0.9",
    date: "2026-07-02",
    changes: [
      "Search your meal history and filter by meal type or date range.",
      "AI meal analysis now estimates calories and grams of carbs, protein, and fat.",
      "Added a calories-vs-weight chart on the Progress page.",
      "Track water intake with quick-add buttons on each day, plus a daily intake chart.",
      "Comment threads on each meal so the owner and dietitian can discuss it.",
      "Export your data as a full JSON backup or per-table CSV files from the new Settings page.",
      "Install the app to your home screen (PWA) and opt in to meal reminder notifications.",
      "New Weekly report page with meal, hydration, and body-weight summaries plus an AI-written recap.",
    ],
  },
  {
    version: "0.8",
    date: "2026-07-02",
    changes: [
      "The InBody trend line now always shows your full scan history, so it appears even on the Last week view when only one scan falls in that range.",
    ],
  },
  {
    version: "0.7",
    date: "2026-07-02",
    changes: [
      "The InBody trend line now plots total weight, fat mass, and muscle mass together on one weight scale, so you can compare them directly over time.",
    ],
  },
  {
    version: "0.6",
    date: "2026-07-02",
    changes: [
      "Added charts to the Progress page: an InBody trend line (weight, body fat %, and muscle over time), a meal-type breakdown donut, and a macro balance trend from your analyzed meals.",
      "Added a segmental lean chart (arms, trunk, legs) on the Progress page and when logging or editing an InBody scan.",
    ],
  },
  {
    version: "0.5",
    date: "2026-07-02",
    changes: [
      "Added loading indicators while photos convert to a supported format and while the AI analyzes your meal or reads your InBody scan.",
    ],
  },
  {
    version: "0.4",
    date: "2026-07-02",
    changes: [
      "Fixed HEIC/HEIF photos from newer iPhones failing to upload with a \"Could not parse HEIF file\" error.",
    ],
  },
  {
    version: "0.3",
    date: "2026-07-02",
    changes: [
      "Your access key is now remembered across visits, so you go straight to the app without re-entering it.",
    ],
  },
  {
    version: "0.2",
    date: "2026-07-02",
    changes: [
      "Added a Body fat % field to InBody entries and AI scan extraction.",
      "Body fat % is now derived from fat mass and weight when not recorded directly, so it shows up consistently across the list, progress, and trends.",
    ],
  },
  {
    version: "0.1",
    date: "2026-07-02",
    changes: [
      "Added an in-app changelog with a \"What's new\" popup that appears when the app updates.",
    ],
  },
];

/** Extract the `{BASE}.{Minor}` prefix from a full version string. */
function featurePart(fullVersion: string): string {
  const parts = fullVersion.split(".");
  return parts.slice(0, 2).join(".");
}

/** Compare two `{BASE}.{Minor}` strings numerically. */
function compareFeature(a: string, b: string): number {
  const [aBase, aMinor] = a.split(".").map(Number);
  const [bBase, bMinor] = b.split(".").map(Number);
  if (aBase !== bBase) return aBase - bBase;
  return aMinor - bMinor;
}

/**
 * Entries to surface in the "What's new" popup given the last full version the
 * user saw.
 * - `null` (first-ever run): no entries (nothing is "new" to a new user).
 * - Newer `{BASE}.{Minor}` available: all entries newer than what they saw.
 * - Only the timestamp changed (fresh deploy, same feature version): the single
 *   latest entry, so the popup always has content to show.
 */
export function getEntriesSince(
  lastSeenFullVersion: string | null,
): ChangelogEntry[] {
  if (!lastSeenFullVersion) return [];

  const lastSeenFeature = featurePart(lastSeenFullVersion);
  const newer = CHANGELOG.filter(
    (entry) => compareFeature(entry.version, lastSeenFeature) > 0,
  );

  if (newer.length > 0) return newer;
  return CHANGELOG.slice(0, 1);
}
