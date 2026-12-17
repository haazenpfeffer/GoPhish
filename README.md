# Gone Phishin’

A Jackbox-style cybersecurity awareness party game. The host screen (a laptop
on the projector) shows the lure; up to 24 people answer on their phones. Spot
the phish before it hooks you.

- Live site: <https://gonephishin.netlify.app> (host screen) and
  <https://gonephishin.netlify.app/play> (phones)
- The brief this is built from: [SPEC.md](SPEC.md). How it’s put together and
  the build order: [docs/PLAN.md](docs/PLAN.md). Putting it online:
  [DEPLOY.md](DEPLOY.md).

> **Status: build step 1 of 5 (lobby, join, reconnect, settings).** A game
> starts and shows Round 1’s title card; the questions arrive in step 2.

## Running a session

1. Open the site on the computer connected to the projector, in Chrome or Edge.
   Press **F** for fullscreen.
2. People scan the QR code with their phone camera (or open the address shown
   and type the four-letter room code). They pick a name and a fish.
3. Choose the settings on the right: rounds, questions per round, answer time,
   which categories, and Roast mode (the teasing awards at the end).
4. Press **Start the game** (or **Space**). Latecomers can still join, at 0
   points: the join address and code stay along the bottom of the screen.

| Key | Does |
| :--- | :--- |
| Space or Enter | Next (in the lobby: start) |
| F | Fullscreen on and off |
| Esc | Pause the timer *(from build step 2)* |
| S | Skip the question *(from build step 2)* |

Things that are handled for you:

- **25th phone:** turned away with a friendly “pair up with someone” message.
- **Same name twice:** the second person is offered a free one (“Dana2”).
  Rude names are refused (word list in `data/profanity.json`).
- **A phone reloads or locks:** it goes straight back to its own place, score
  and all. While it’s away it shows grayed out on the host screen with an icon.
- **The host computer reloads:** the room code, the players and the game come
  back (for up to 2 hours), and phones reconnect by themselves.
- **Removing someone:** the × on their name in the lobby, or by **End game**
  and starting again.

To put your organization’s name on the host screen (“Presented by …”), set
`orgName` in `data/branding.json`. Leave it empty to stay generic.

## Run it locally

You need [Node.js](https://nodejs.org) 22 (the LTS installer for Windows is
fine). Then, in a terminal in this folder:

```bash
npm install
```

```bash
npm run dev
```

Open the address it prints. To join from a phone on the same Wi-Fi, open the
host screen at the **Network** address `npm run dev` prints (not `localhost`,
which a phone can’t reach); the QR code then points to the right place.

The join mailbox runs inside the dev server, in memory, so nothing else is
needed locally.

## Checks

```bash
npm test
```

```bash
npm run build
```

```bash
npm run test:browser
```

- `npm test` runs the unit tests (game rules, messages, names, the join mailbox).
- `npm run build` type-checks, builds the site into `dist/`, and checks that
  nothing from the question bank ended up in the phone page’s files.
- `npm run test:browser` opens a host screen and up to 25 phones in a headless
  browser against the built site (run `npm run build` first, or add
  `-- --dev`): fills the room, turns the 25th away, reloads phones and the host
  mid-game, and saves screenshots in `test-results/browser-check/`.

GitHub runs the same checks on every push to `main` and every pull request
(`.github/workflows/ci.yml`).

## How it works, briefly

The host screen’s browser is the game server: it holds the scores and the
answer key, and sends each phone only what that phone may see. Phones send
only their join, answers, rankings and wagers. A small Netlify function is the
“mailbox” phones use to find the host screen; after that they talk directly,
or through Cloudflare’s relay when the network keeps devices apart. Details in
[docs/PLAN.md](docs/PLAN.md) and [DEPLOY.md](DEPLOY.md).

| Folder | What’s in it |
| :--- | :--- |
| `src/components/host/` | The host screen (lobby, round title card, …) |
| `src/components/play/` | The phone screens (join form, fish picker, …) |
| `src/state/` | The game rules (`gameReducer.ts`, `rules.ts`) and saving |
| `src/net/` | Joining and messaging (shared with the sibling games) |
| `data/` | Fish, word list, branding; the questions arrive in step 2 |
| `netlify/functions/room.mts` | The join mailbox |
| `scripts/` | The phone-page check and the browser check |
