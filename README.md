# Gone Phishin’

A Jackbox-style cybersecurity awareness party game. The host screen (a laptop
on the projector) shows the lure; up to 24 people answer on their phones. Spot
the phish before it hooks you.

- Live site: <https://gonephishin.netlify.app> (host screen) and
  <https://gonephishin.netlify.app/play> (phones)
- The brief this is built from: [SPEC.md](SPEC.md). How it’s put together and
  the build order: [docs/PLAN.md](docs/PLAN.md). Putting it online:
  [DEPLOY.md](DEPLOY.md).

> **Status: all five build steps done.** A game deals from all 37 seed
> questions across the eight question types, each with its reveal and
> callouts, a leaderboard after each round, the **Final Catch** wager and an
> **awards ceremony**. It has its own sounds (made in the browser, no sound
> files), screen transitions and life in the water, works offline once
> visited, and scores 100 for accessibility in Lighthouse (the host screen
> on a computer, the phone pages on a phone).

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

## Running a game

1. Open the site on the computer connected to the projector, in Chrome or Edge.
   Press **F** for fullscreen, and click anywhere once so the browser lets the
   game play sound.
2. People scan the QR code with their phone camera (or open the address shown
   and type the four-letter room code). They pick a name and a fish.
3. Choose the settings on the right: rounds, questions per round, answer time,
   which categories, and Roast mode (the teasing awards at the end).
4. Press **Start the game** (or **Space**). Latecomers can still join (the
   join address and code stay along the bottom of the screen) and **play
   along**: they answer every question and see the answers on their phone,
   but they weren’t there from the beginning, so they have no score, aren’t
   on the leaderboard and don’t wager. They play in full from the next game.
5. Each round opens on its title card. **Space** shows the first question.
   Phones show the answer buttons (Phishing and Legit, five lettered answers,
   or four items to tap in order for rank-it); a player’s first tap is final.
   **Look closer** on the phone opens the question full-screen, with larger
   text on request, for anyone who can’t read the projector. When time is up
   (or everyone connected has answered, plus two seconds) the reveal shows
   how the room answered, numbered callouts on the question, and the lesson.
   Talk it through, then **Space** for the next question. After each round
   comes the leaderboard; everyone sees their own place on their phone.
6. **The Final Catch** is the last question of the game, always a hard one.
   Before it appears, everyone wagers up to half their points on their phone
   (a slider, or quick picks). Everyone can wager at least 500, so a player
   with a low score, or none, still has something riding on it. The big
   screen shows who has wagered, never how much. Right answer: they win the
   wager on top of the question’s points. Wrong, or no answer: they lose it.
   Press **Space** when you’re ready; anyone who hasn’t wagered by then plays
   for the question’s points alone.
7. After the final standings, **On to the awards**. Every player gets exactly
   one award. **Space** steps through them: first any “rest of the crew”
   titles together, then each award with a drumroll, The Big Catch (top
   score) last. Each phone shows its own award, and a few numbers from the
   player’s game.
8. Then choose:
   - **Play again:** the same people, straight into a new game, with
     questions they haven’t seen yet where the bank has enough.
   - **New game:** empties the room for the next group. Phones go back to
     the join screen (name and fish filled in, one tap to join again).

### Scoring

| Answer | Points |
| :--- | :--- |
| Right | 1,000 on easy, 1,500 on medium, 2,000 on hard; up to +500 for speed; +100 for each right answer in a row before it (up to +500) |
| Wrong, or no answer | 0, and the streak ends |
| **Dead wrong** | Half the question’s value lost: −500 easy, −750 medium, −1,000 hard. Scores can go below zero |
| Rank-it, partly right | A quarter of the value for each item in its right place (no speed or streak bonus) |
| Final Catch wager | The question scores as above, plus the wager if right, or minus the wager if wrong or unanswered. The wager is 0 to half the player’s points, and everyone can wager at least 500 (so a low score still has something to play for) |

Every number above is in one place, `src/state/scoring.ts`, so it can be
tuned without touching anything else.

Every question with five answers has one dead wrong answer: the choice that
would do real damage, like calling the number on a fake virus warning. On
purpose, nothing in the game warns about it or names it: the only sign is the
points a player loses (shown on their phone, and in the round’s total on the
leaderboard). Phish-or-legit and rank-it have none.

### Keys on the host screen

| Key | Does |
| :--- | :--- |
| Space or Enter | Next: start, show the question, reveal now, next question, next round, next award |
| Esc | Pause the timer (and again to carry on) |
| S | Skip the question: it counts for nobody, and nobody’s streak breaks |
| F | Fullscreen on and off |
| M | Sound on and off (also the speaker button, top right) |

### Sound

The host screen plays the room’s sounds: players joining, each round and
question, answers coming in, the last five seconds, the reveal (cheerier when
more of the room got it right), the leaderboard tally, the wagers, and a
drumroll before each award. Phones play only their own moments, with a
buzz on phones that can: joining, locking in, their result, their
award. Each phone has its own speaker button at the top. All the sounds are
made by the browser as it plays (no sound files), and a dead wrong answer
sounds the same as any wrong one.

Browsers only allow sound after someone clicks or presses a key on the page,
so the host screen says “Click or press a key for sound” until then.

### Things that are handled for you

- **25th phone:** turned away with a friendly “pair up with someone” message.
- **Same name twice:** the second person is offered a free one (“Dana2”).
  Rude names are refused (word list in `data/profanity.json`).
- **A phone reloads or locks:** it goes straight back to its own place, score
  and all. While it’s away it shows grayed out on the host screen with an icon.
- **The host computer reloads:** the room code, the players and the game come
  back (for up to 2 hours), and phones reconnect by themselves.
- **Removing someone:** the × on their name in the lobby, or by **End game**
  and starting again.
- **End game** (top corner) stops the game at any point and goes back to the
  lobby with everyone still in the room. **New game** at the end of the
  awards is the one that empties the room.
- **A shaky connection:** after a first visit, the game’s own files are
  stored on each device, so the host screen and the phone page open quickly,
  even with no connection. Joining and playing still need the network. Each
  phone stores only the phone’s files, never the host screen’s (which hold
  the questions and answers). The site can also be installed as an app from
  the browser’s menu.
- **Less motion:** on a device set to reduce motion (Windows: Settings,
  Accessibility, Visual effects, Animation effects off), the fish, bubbles
  and screen transitions stay still.

To put your organization’s name on the host screen (“Presented by …”), set
`orgName` in `data/branding.json`. Leave it empty to stay generic.

## Changing the awards

The award names and descriptions are in `data/awards.json`, in the order
they’re handed out (the order matters: an earlier award is decided first,
and a player who already holds one is skipped for the rest). Rename any of
them, or rewrite a description, for a particular room; `"roast": true` marks
the teasing ones that only appear with Roast mode on. Every award must stay
in the file (rename one rather than removing it), because the game works
out who wins each one by its `id`. `fallbacks` are the titles for anyone
left over. `npm run validate` checks the file too.

Keep descriptions kind: a roast award’s name can tease, but its description
should be something the player is happy to have read out.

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

- `npm test` runs the unit tests (game rules, scoring, the Final Catch
  wager, stats and every award rule, dealing, messages, the question
  checker, the email mock-up, names, the join mailbox, the sounds and the
  offline store).
- `npm run build` type-checks, checks the question bank and the awards
  (`npm run validate`), builds the site into `dist/`, and checks that nothing
  from the question bank ended up in the phone page’s files.
- `npm run test:browser` opens a host screen and up to 25 phones in a headless
  browser against the built site (run `npm run build` first, or add
  `-- --dev`): fills the room, turns the 25th away, switches sound off and on,
  reloads phones and the host mid-game, checks each device stores only its
  own screen’s files and that a phone opens with no connection, then plays
  every round and every question type (answers, a reload while locked in,
  pause, skip, Look closer, rank-it with Undo, dead wrong answers, reveals,
  leaderboards), the Final Catch wagers (won, lost and the 500 minimum), the
  whole awards ceremony with each phone’s award, Play again, and New game. It
  checks no phone ever shows an answer early and nothing runs off the screen.
  Screenshots go in `test-results/browser-check/`.

GitHub runs the same checks on every push to `main` and every pull request
(`.github/workflows/ci.yml`).

After changing the logo (`public/favicon.svg`), `npm run icons` redraws the
app icons from it.

## How it works, briefly

The host screen’s browser is the game server: it holds the scores and the
answer key, and sends each phone only what that phone may see. Phones send
only their join, answers, rankings and wagers. A small Netlify function is the
“mailbox” phones use to find the host screen; after that they talk directly,
or through Cloudflare’s relay when the network keeps devices apart. Details in
[docs/PLAN.md](docs/PLAN.md) and [DEPLOY.md](DEPLOY.md).

| Folder | What’s in it |
| :--- | :--- |
| `src/components/host/` | The host screen (lobby, round title card, question and reveal, leaderboard, Final Catch wagers, awards) |
| `src/components/play/` | The phone screens (join form, fish picker, answer buttons, Look closer, result, wager, your award) |
| `src/components/mockups/` | What a question shows (email, raw headers, pop-up, story card, option tiles) and the reveal’s numbered callouts |
| `src/components/ui/` | Shared pieces: buttons, the fish, the logo, the life in the water and screen transitions (`OceanLife.tsx`) |
| `src/state/` | The game rules (`gameReducer.ts`, `rules.ts`), dealing questions (`deck.ts`), every scoring number (`scoring.ts`), each player’s stats (`stats.ts`), who wins which award (`awards.ts`) and saving |
| `src/utils/` | Sounds and buzzes (`sound.ts`), offline support (`offline.ts`), names, saved settings |
| `src/questions/` | The question format, the checker, and the loader |
| `src/net/` | Joining and messaging (shared with the sibling games) |
| `data/questions/` | The questions, one file per category ([how they’re written](data/SCHEMA.md)) |
| `data/` | Also: awards, fish, word list, branding |
| `public/sw.js` | The offline store (the service worker) |
| `netlify/functions/room.mts` | The join mailbox |
| `scripts/` | The phone-page check, the browser check, and the icon drawer |
