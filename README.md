# Gone Phishin’

A Jackbox-style cybersecurity awareness party game. The host screen (a laptop
on the projector) shows the lure; up to 24 people answer on their phones. Spot
the phish before it hooks you.

- Live site: <https://gonephishin.netlify.app> (host screen) and
  <https://gonephishin.netlify.app/play> (phones)
- The brief this is built from: [SPEC.md](SPEC.md). How it’s put together and
  the build order: [docs/PLAN.md](docs/PLAN.md). Putting it online:
  [DEPLOY.md](DEPLOY.md).

> **Status: build step 3 of 5 (all eight question types).** A game deals
> from all 37 seed questions: phish-or-legit emails, spot-the-tell, raw
> email headers, which-URL-is-real, fake pop-ups, scenarios, rank-it and
> multiple choice, each with its reveal and callouts, and a leaderboard
> after each round. Every pick-one question has five answers, one of them
> **dead wrong** (it costs points). The Final Catch wager and the awards
> arrive in step 4; sounds and polish in step 5.

## Running a session

1. Open the site on the computer connected to the projector, in Chrome or Edge.
   Press **F** for fullscreen.
2. People scan the QR code with their phone camera (or open the address shown
   and type the four-letter room code). They pick a name and a fish.
3. Choose the settings on the right: rounds, questions per round, answer time,
   which categories, and Roast mode (the teasing awards at the end).
4. Press **Start the game** (or **Space**). Latecomers can still join, at 0
   points: the join address and code stay along the bottom of the screen.
5. Each round opens on its title card. **Space** shows the first question.
   Phones show the answer buttons (Phishing and Legit, five lettered answers,
   or four items to tap in order for rank-it); a player’s first tap is final.
   **Look closer** on the phone opens the question full-screen, with larger
   text on request, for anyone who can’t read the projector. When time is up
   (or everyone connected has answered, plus two seconds) the reveal shows
   how the room answered, numbered callouts on the question, and the lesson.
   Talk it through, then **Space** for the next question. After each round
   comes the leaderboard; everyone sees their own place on their phone.

### Scoring

| Answer | Points |
| :--- | :--- |
| Right | 1,000 on easy, 1,500 on medium, 2,000 on hard; up to +500 for speed; +100 for each right answer in a row before it (up to +500) |
| Wrong, or no answer | 0, and the streak ends |
| **Dead wrong** | Half the question’s value lost: −500 easy, −750 medium, −1,000 hard. Scores can go below zero |
| Rank-it, partly right | A quarter of the value for each item in its right place (no speed or streak bonus) |

Every question with five answers has one dead wrong answer: the choice that
would do real damage, like calling the number on a fake virus warning. On
purpose, nothing in the game warns about it or names it: the only sign is the
points a player loses (shown on their phone, and in the round’s total on the
leaderboard). Phish-or-legit and rank-it have none.

| Key | Does |
| :--- | :--- |
| Space or Enter | Next: start, show the question, reveal now, next question, next round |
| Esc | Pause the timer (and again to carry on) |
| S | Skip the question: it counts for nobody, and nobody’s streak breaks |
| F | Fullscreen on and off |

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

## Adding or changing a question

Questions are plain text files: one per category in `data/questions/`
(`email.json`, `bec.json`, …). [data/SCHEMA.md](data/SCHEMA.md) explains
every field, with an example of each question type.

1. Open the category’s file and copy a question that looks like the one you
   want. Give it a new `id`.
2. Change the email (or whatever the question shows), the answer, the tells
   (the numbered callouts) and the one-sentence `why`. A pick-one question
   needs five short, plain options and a `deadWrong` letter: see
   [data/SCHEMA.md](data/SCHEMA.md#five-options-and-the-dead-wrong-one).
3. Write any lookalike address “defanged”: `hxxps://lookalike[.]com/login`
   (the game shows it normally, as text). Only `example.com` addresses can be
   written as they are.
4. Check it:

   ```bash
   npm run validate
   ```

   It names the file, the question and what to fix. The build runs the same
   check, so a broken question never reaches the live site.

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

- `npm test` runs the unit tests (game rules, scoring, dealing, messages, the
  question checker, the email mock-up, names, the join mailbox).
- `npm run build` type-checks, checks the question bank (`npm run validate`),
  builds the site into `dist/`, and checks that nothing from the question bank
  ended up in the phone page’s files.
- `npm run test:browser` opens a host screen and up to 25 phones in a headless
  browser against the built site (run `npm run build` first, or add
  `-- --dev`): fills the room, turns the 25th away, reloads phones and the host
  mid-game, then plays every round and every question type (answers, a
  reload while locked in, pause, skip, Look closer, rank-it with Undo, dead
  wrong answers, reveals, leaderboards). It checks no phone ever shows an
  answer early and nothing runs off the screen. Screenshots go in
  `test-results/browser-check/`.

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
| `src/components/host/` | The host screen (lobby, round title card, question and reveal, leaderboard) |
| `src/components/play/` | The phone screens (join form, fish picker, answer buttons, Look closer, result) |
| `src/components/mockups/` | What a question shows (email, raw headers, pop-up, story card, option tiles) and the reveal’s numbered callouts |
| `src/state/` | The game rules (`gameReducer.ts`, `rules.ts`), dealing questions (`deck.ts`), every scoring number (`scoring.ts`) and saving |
| `src/questions/` | The question format, the checker, and the loader |
| `src/net/` | Joining and messaging (shared with the sibling games) |
| `data/questions/` | The questions, one file per category ([how they’re written](data/SCHEMA.md)) |
| `data/` | Also: fish, word list, branding |
| `netlify/functions/room.mts` | The join mailbox |
| `scripts/` | The phone-page check and the browser check |
