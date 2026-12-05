# Dietitian visits and the inbox

## Visits

An in-person visit: weigh-in, optional InBody scan, the dietitian's notes and
next steps. Dietitian or owner can write.

- `GET /api/visits?from=YYYY-MM-DD&to=YYYY-MM-DD` → `{ "visits": [...] }`, newest first.
- `POST /api/visits`:

```json
{ "visited_at": "2026-12-11T14:00:00+03:00", "weight_kg": 82.4,
  "inbody_result_id": "uuid-or-null", "notes": "Good week, energy up",
  "next_steps": "30 g protein at breakfast; 3 strength sessions" }
```

  `visited_at` defaults to now; at least one other field is required. The
  weigh-in is stored as that day's `weight_kg` health metric (source
  `visit`), so it appears in the week review and trends without a second
  entry. To attach a scan, create it first (`POST /api/inbody`, which the
  dietitian key may now call too) and pass its id.
- `PATCH /api/visits/:id` (same fields), `DELETE /api/visits/:id` (removes
  the weigh-in, keeps the scan).

Each visit comes back with `inbody` (weight, muscle, fat %) when a scan is
attached.

## Inbox: what the other side wrote

`GET /api/inbox?since=ISO&unread=1` — for the caller's role, everything the
other role wrote (default: last 30 days), newest first:

```json
{ "role": "owner", "last_read_at": "…", "unread": 2,
  "items": [{ "type": "comment", "id": "…", "at": "…", "by": "dietitian",
              "title": "Dietitian commented on Dinner (2026-12-03)",
              "body": "Nice portion of chickpeas!", "meal_id": "…",
              "week_start": null, "url": "/review?tab=diary&meal=…",
              "unread": true }] }
```

`type` is `comment`, `weekly_note`, `reflection`, `nutrition_correction`,
`goal_change` or `visit`. `url` is a path in the web app.

`POST /api/inbox/read { "at"?: ISO }` marks everything up to `at` (default
now) read for your role.

Agents: check `GET /api/inbox?unread=1` in the daily routine and relay new
dietitian messages to the owner, then mark them read. The web app also sends
push notifications for these to devices that turned on notifications.
