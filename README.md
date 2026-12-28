# famdash

A family dashboard for any screen: the week's calendar, dinners from the meal planner,
the local forecast and everyone's chores. It runs as one Cloudflare Worker and deploys
automatically from `main` with Workers Builds.

## What's on it
- **Calendars:** Google calendars read through each one's private iCal address (set in **Settings**).
  Tap an event to see its details. The dashboard opens on the shared Family calendar; tap an avatar for one person, or Everyone for all calendars.
- **Dinners:** read from the meal planner's Apps Script backend (read-only).
- **Weather:** National Weather Service forecast for the LAT/LON in `wrangler.jsonc`.
- **Chores:** weekly, every-other-week or monthly, edited at **/chores**, checked off with a tap.

## Screens
| Screen | Address |
| --- | --- |
| Phone, tablet, computer | `/` (add it to the home screen) |
| TV (rotates through each person) | `/?tv=1` |
| Plain black and white look | `/?eink=1` |
| E-ink frame (reTerminal E1004, 1600×1200) | `/frame.png` (Family calendar), `/frame.png?p=PERSON_ID`, `/frame.png?p=everyone`, `/frame.png?orient=portrait` |
| Same, as a web page | `/frame` |
| Samsung Frame TV Art Mode (3840×2160 JPEG) | `/tv.jpg`, `/tv.jpg?p=PERSON_ID`, `/tv.jpg?photos=1`; sent to the TV by [tools/frame-sender](tools/frame-sender/README.md) |

Every address needs the family key once per device: open `/?key=FAMILY_KEY` and the device remembers it.
The frame sends it on each request: `/frame.png?key=FAMILY_KEY`.

## Setup
- KV namespace `FAMDASH` holds settings, chores, check-offs and short caches.
- Secrets: `ACCESS_KEY` (family key) and `MEAL_API_URL` (meal planner `/exec` address),
  set with `npx wrangler secret put NAME`.
- `/frame.png` uses Cloudflare Browser Rendering (`BROWSER` binding) and caches each picture for 10 minutes.

## Develop
```
npm install
npm test
echo "ACCESS_KEY=dev" > .dev.vars
npx wrangler dev
```
