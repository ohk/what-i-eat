# Agent tools: events, webhooks, audit, data health, energy balance

Endpoints that exist because an AI agent is a first-class user. All need a
key (owner, dietitian or agent) unless noted.

## Event feed: `GET /api/events?since=<cursor>&types=&limit=100`

An append-only feed, so the agent reacts in minutes instead of re-reading
everything on a schedule.

```json
{ "events": [
    { "seq": 41, "type": "comment.added", "at": "2026-12-06T11:02:13.000Z",
      "actor": "dietitian", "meal_id": "uuid", "ref_id": "comment uuid",
      "data": { "author_role": "dietitian", "body": "Great protein here!", "meal_type": "Lunch" } }
  ],
  "cursor": 41, "has_more": false }
```

- First call: omit `since` to get the latest events and a `cursor`. Store the
  cursor; next time send `since=<cursor>` to get only newer events (oldest
  first). When `has_more` is true, call again right away.
- `types=comment.added,goal.changed` filters. `limit` ≤ 500.
- Each event carries the ids to fetch the rest (`GET /api/meals/:id`, …).
- Events are kept 180 days.

| type | when | `data` |
| --- | --- | --- |
| `meal.created` / `meal.updated` / `meal.deleted` | a meal was logged, edited, removed | `meal_type`, `eaten_at`, … |
| `meal.analyzed` | an estimate was stored | `kcal`, `protein_g`, `source`, `confidence` |
| `meal.analysis_failed` | an analysis attempt failed | `code`, `error`, `retryable`, `attempts` |
| `meal.nutrition_corrected` | dietitian/owner corrected the numbers | the correction |
| `comment.added` | a meal comment | `author_role`, `body` |
| `water.logged` | water entry | `amount_ml`, `logged_at` |
| `checkin.saved` | daily check-in written | `date`, `fields` |
| `checkin.missing` | 21:00 owner-local and no check-in today | `date` |
| `goal.changed` | a goal target or on/off changed | `reason`, `keys` |
| `weight_target.changed` | target weight set or cleared | `target_weight_kg`, `reason` |
| `inbody.added` | an InBody scan | weight, muscle, fat % |
| `visit.added` | the dietitian logged a visit | `date`, `weight_kg`, `next_steps` |
| `week.note` / `week.reflection` | dietitian's weekly note / owner's reflection | the text |
| `week.summary_ready` | AI week summary generated (05:00 daily or on demand) | `week_start`, `headline` |
| `attention.raised` | 05:00 daily: each high/medium week-review flag | `severity`, `category`, `title`, `detail`, `dates`, `meal_ids` |
| `week.note_draft_ready` | an AI draft of the dietitian's note was made | `week_start` |
| `habits.changed` | habit goals changed | `enabled` (labels with targets), `reason` |
| `nudge.fired` | a [nudge rule](/llms/goals-checkins.md#nudge-rules-get-apinudges-put-apinudges) fired (owner got a push) | `kind`, `title`, `message`, `date` |
| `medication.changed` | a medication or supplement was added, edited, removed | `action`, `name`, `started_on`, `ended_on` |
| `food_portion.changed` | a portion-library entry was suggested, approved, edited, removed | `action`, `name`, `grams`, `status` |
| `backup.created` | the nightly (or manual) backup was stored | `name`, `date`, `bytes`, `url` |
| `webhook.test` | only sent by `POST /api/webhooks/:id/test` | `hello` |

`actor` is `owner`, `dietitian`, `agent` or `system` (cron, analysis).

## Webhooks: events pushed to your URL

Instead of polling, register an HTTPS endpoint and every event is POSTed to
it within seconds of the write that caused it (and by the hourly job for
cron events such as `nudge.fired`, `checkin.missing`, `attention.raised`).
Set up by the **owner or dietitian** (Settings → Webhooks, or the API with
their key); the agent key can't manage webhooks.

- `POST /api/webhooks` `{ "url": "https://agent.example/hooks/wie", "events": ["comment.added", "nudge.fired"], "description": "my agent" }`
  → `201` with the webhook and its `secret` (`whsec_…`), **shown once**.
  `events` omitted or `null` = all types. At most 5 webhooks. `http://` is
  only allowed for `localhost` / `127.0.0.1`. Delivery starts with events
  after creation.
- `GET /api/webhooks` → `{ webhooks: [{ id, url, events, description, active, last_seq, failures, last_status, last_error, last_attempt_at, last_success_at, created_at }] }` (no secrets).
- `PATCH /api/webhooks/:id` `{ url?, events?, description?, active? }`.
  Re-activating resets the failure count. `DELETE /api/webhooks/:id`.
- `POST /api/webhooks/:id/test` → sends a `webhook.test` now:
  `{ ok, status, error }`.

Each delivery is one event:

```http
POST /hooks/wie
Content-Type: application/json
X-WIE-Event: comment.added
X-WIE-Delivery: 41                      (the event seq)
X-WIE-Timestamp: 1796561407             (Unix seconds)
X-WIE-Signature: sha256=<hex HMAC-SHA256(secret, "<timestamp>.<raw body>")>

{ "webhook_id": "…", "seq": 41, "type": "comment.added", "at": "…",
  "actor": "dietitian", "meal_id": "…", "ref_id": "…", "data": { … } }
```

Verify before acting: recompute the HMAC over `timestamp + "." + raw body`
with the secret, compare in constant time, and reject timestamps more than
5 minutes old. Answer any `2xx` within 8 s; do the work afterwards.

Delivery is **in order and at least once**: each webhook has its own cursor
(`last_seq`), so a failed event is retried before newer ones (backoff 1, 2,
4 … 60 min). Deduplicate on `seq`. After 30 failures in a row the webhook
is switched off (`active: false`); re-enable it with `PATCH`. If you also
poll `/api/events`, treat the webhook as the fast path and the feed as the
catch-up.

## Audit log: `GET /api/audit?actor=agent&limit=100` (owner, dietitian)

Every write request (POST/PUT/PATCH/DELETE), newest first:
`{ at, actor, method, path, status, run_id, ref_id }`. `run_id` is the
`X-Agent-Run` header. The agent key can't read it. To undo an agent's meal,
the owner taps "Undo agent log" in the meal detail (meals carry
`created_by: "agent"`).

## Data health: `GET /api/status`

```json
{ "ok": false,
  "problems": [
    "HEALTH_INGEST_KEY is not set: phone automations can't send health data",
    "No weigh-in for 11 days",
    "No water logged on 5 of the last 7 days"
  ],
  "analysis": { "unanalyzed": 0, "failing": 0, … },
  "health": { "ingest_key_configured": false, "last_ingest_at": null, "metrics": […], "weight": {…} },
  "location": { "current": {…}, "home_tz": "America/Los_Angeles", "meals_without_tz": 0 },
  "logging_last_7_days": { "no_meals": [], "no_water": [...], "no_checkin": [...] },
  "push_subscriptions": { "owner": 1 },
  "agent_key_configured": true }
```

Read it once a day and tell the owner about each problem in plain words.
The same list is in the web app under Settings → Data health.
`GET /api/status/health` (= `GET /api/health/status`) is the health part only.

## Energy balance and trajectory: `GET /api/energy?days=28`

One server-computed number so the owner, dietitian and agent don't each do
their own maths.

- `days[]` (oldest first, ending yesterday): `intake_kcal` (analyzed or
  corrected meals), `intake_complete`, `expenditure_kcal` (resting + active
  energy from the phone), `balance_kcal` (intake − expenditure; negative =
  deficit), `weight_kg`.
- `avg_7d`, `avg_28d`: `avg_balance_kcal`, `avg_intake_kcal`,
  `avg_expenditure_kcal` over `days_used` — only days with **complete**
  logging and phone energy data. `logged_only_days` counts partly logged
  days left out (their intake is a floor, so they'd fake a deficit).
- `weight`: `current_kg`, `current_date`, `target_kg`, `to_go_kg`,
  `trend_kg_per_week` (least-squares over weigh-ins in the last 56 days, all
  sources), `weigh_ins_used`.
- `projection`: `by_weight_trend` (date at the measured trend — the one to
  trust), `by_energy_balance` (date at the 28-day balance, 7,700 kcal/kg),
  `kg_per_week_from_balance`. `null` when not moving toward the target or
  further than 3 years out.

`PUT /api/energy/target { "target_weight_kg": 95, "reason": "…" }` (owner or
dietitian; `null` clears). The agent key can't set it.

Quote the numbers as estimates: intake comes from photo/text estimates.
When `days_used` is small, say so instead of projecting.
