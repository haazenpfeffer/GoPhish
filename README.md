# Gone Phishin’

A Jackbox-style cybersecurity awareness party game. The host screen (a laptop
on the projector) shows the lure; up to 24 people answer on their phones. Spot
the phish before it hooks you.

- Live site: <https://gonephishin.netlify.app> (host screen) and
  <https://gonephishin.netlify.app/play> (phones)
- The brief this is built from: [SPEC.md](SPEC.md). How it’s put together and
  the build order: [docs/PLAN.md](docs/PLAN.md). Putting it online:
  [DEPLOY.md](DEPLOY.md).

> **Status: all five build steps done, and the bank has grown to 177
> questions** in ten categories. 37 are the reviewed seed questions; the other
> 140 were generated and are waiting for a person to review them (see
> [Reviewing generated questions](#reviewing-generated-questions)), among them
> 41 new “phishing or legit?” questions on texts, Teams chats, sign-in pages,
> sign-in approvals and app permissions as well as emails. A game can play
> **phishing or legit only**, or
> deal across the eight question types, each with its reveal and callouts,
> with multi-part stories, picture answers and “pick the impostor” questions
> among them, **discussion points** after each answer, a leaderboard after
> each round, the **Final Catch** wager and an **awards ceremony**, all of it
> run from the laptop or from the instructor’s own phone (the **host
> remote**). It has its own sounds (made in the browser, no sound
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

### Kinds of question

Besides the eight types (phish or legit, spot the tell, header hunt, which
URL, pop-up, scenario, rank-it and multiple choice), a question can be:

- **A story** (scenarios only): a situation in two or three parts, played as
  back-to-back questions, each with its own answer and lesson. Part 2 says
  what happened after the right move in part 1 (“Facilities has no visit
  booked. He gets annoyed and heads for the exit.”). A story is dealt whole,
  never split across rounds, and at most one per round.
- **Picture answers** (multiple choice): five small mock-ups to choose from
  (text messages, inbox rows, sign-in pages or Teams chat requests) instead
  of five lines of text. The phones show the short names as buttons.
- **Pick the impostor** (multiple choice or which URL, often with
  pictures): four ordinary things and one fake. These have no dead wrong
  answer, since no wrong pick does more harm than another.
- **Order of operations** (rank-it): put four steps in the right order,
  “First to last”, or four choices “Best to worst”, by changing the prompt.
- **Phishing or legit, on a screen**: not just emails. A text message (with
  its link), a Teams chat, a sign-in page, a sign-in approval or an app's
  permission box to judge, its red flags pointed out on it at the reveal.
- **With an example screen** (multiple choice or rank-it): a question about
  something you'd see on a screen shows it, so nobody has to picture it.
  “The padlock in the address bar means:” comes with a browser window, its
  padlock ringed; others show a Teams chat with its External label, an
  incoming call, a sign-in approval or a permission box. A multiple-choice
  question with one lists its answers beside the timer.

[data/SCHEMA.md](data/SCHEMA.md) shows how to write each one.

### Reviewing generated questions

New questions written in bulk go in `data/questions/generated/`, one file
per category, each marked `"reviewed": false`. **Games leave them out** until
a person has checked them. To review one:

1. Read it as a player would: is the right answer clearly the best, is
   every wrong answer wrong for a reason you could name, is the dead wrong
   one really the harmful choice, and is the lesson true and kind?
2. Fix anything you’d word differently, then change `"reviewed": false` to
   `"reviewed": true` (or delete the line).
3. Run `npm run validate`.

To try the unreviewed ones in a game first (a practice run with colleagues,
say), switch on **Include beta questions** at the top of the game settings.
The switch only appears while some are waiting, and hovering over it shows
how many.

## Running a game

1. Open the site on the computer connected to the projector, in Chrome or Edge.
   Press **F** for fullscreen, and click anywhere once so the browser lets the
   game play sound.
2. People scan the QR code with their phone camera (or open the address shown
   and type the four-letter room code). They pick a name and a fish.
3. Choose the settings on the right: rounds, questions per round, answer time,
   which categories, and Roast mode (the teasing awards at the end). At the
   top left, **All types** or **Phishing or legit only**: a game of nothing
   but “phishing or legit?” questions (emails, texts, chats, sign-in pages),
   the Final Catch included. The line under the settings says how many
   questions the game will have, and if the bank runs short for these
   settings, that beta questions would add more. Next to it, the **company** button sets the questions at your own organization
   (see [Your own company](#your-own-company)), **Discussion points** (on to
   start with) adds a moment to talk after each answer, with the points on
   your [host remote](#the-host-remote), and while there are
   generated questions nobody has reviewed yet, **Include beta questions** adds
   them (they’re left out otherwise). To run
   the game from your own phone instead of the laptop, see
   [The host remote](#the-host-remote).
4. Press **Start the game** (or **Space**). Latecomers can still join (the
   join address and code stay along the bottom of the screen) and **play
   along**: they answer every question and see the answers on their phone,
   but they weren’t there from the beginning, so they have no score, aren’t
   on the leaderboard and don’t wager. They play in full from the next game.
5. Each round opens on its title card. **Space** shows the first question.
   Phones show the answer buttons (Phishing and Legit, five lettered answers,
   or four items to tap in order for rank-it). A tap locks the answer in, and
   while the clock runs and someone is still to answer, **Change answer** on
   the phone lets the player pick again: the last answer counts, scored for
   speed from when it was given, and the big screen’s count doesn’t move.
   **Look closer** on the phone opens the question full-screen, with larger
   text on request, for anyone who can’t read the projector. When time is up
   (or everyone connected has answered, plus two seconds) the reveal shows
   how the room answered, numbered callouts on the question, and the lesson.
   With discussion points on and the host remote connected, the next
   **Space** stops on **Talk it over**: the big screen keeps the answer and
   the lesson up, phones say it’s time to talk, and the two open questions to
   put to the room are on the host remote alone, for you to read out. Talk it
   through, then **Space** for the next question. With no remote connected
   there’s no stop, since nobody would see the points. For a quicker game,
   switch discussion points off at any point (**D**, the speech-bubble button
   at the top right, or the host remote); the game then goes straight from
   the answer to the next question. A story’s parts
   come one after another, labeled “Part 1 of 3” and so on. After each round
   comes the leaderboard; everyone sees their own place on their phone.
6. **The Final Catch** is the last question of the game, always a hard one.
   When the bank has a hard story nobody has played yet, the Final Catch is
   that story’s last part: the earlier parts come first as ordinary
   questions, then the wager, then the ending. Before it appears, everyone wagers up to half their points on their phone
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
     questions this screen hasn’t shown yet where the bank has enough.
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
leaderboard). Phish-or-legit, rank-it and impostor questions have none.

### Keys on the host screen

| Key | Does |
| :--- | :--- |
| Space or Enter | Next: start, show the question, reveal now, next question, next round, next award |
| Esc | Pause the timer (and again to carry on) |
| S | Skip the question: it counts for nobody, and nobody’s streak breaks |
| D | Discussion points on and off (also the speech-bubble button, top right) |
| V | Big view on and off (also the magnifier button, top right): see below |
| F | Fullscreen on and off |
| M | Sound on and off (also the speaker button, top right) |

The keys work after you’ve clicked a button or a setting too: Space still means
Next. Only a button you’ve reached with the Tab key takes Space and Enter for
itself, as usual.

**Big view.** Everyone has the answers on their phone, so the big screen can
give them less room. With big view on, while a question is up the email,
pop-up, story or picture takes most of the screen and is drawn about half as
large again, and the answers become a small list beside the timer. The reveal
looks as usual, so the lesson has room. The computer remembers the choice for
the next game.

### The host remote

Your own phone can run the game, so you can walk the room instead of standing
at the laptop. Click the **phone button** at the top right of the host screen
and scan its QR code with your phone’s camera. Your phone becomes the remote:

- the big **Next** button, which always says what it does (Start the game,
  Show the answer now, Talk it over, Next question, Next round, First award…)
- **Pause**/**Resume**, and **Skip** (tap twice, so a stray tap can’t skip)
- the question and the time left; at the reveal, **the answer** and the
  lesson; then the discussion points, large, to read out (only the remote
  shows them, never the big screen or the players’ phones)
- **Discussion points** on and off, the host screen’s **sound**, and **End
  game** (with a confirmation)
- in the lobby, the players, with a way to remove someone (tap twice); after
  each round, the scores; after the awards, **Play again** and **New game**

The QR code works only while that window is open, and the window closes by
itself as soon as your phone connects, so it’s on the big screen for a few
seconds at most. Even so, scan it before you turn the projector on if you
can, and only you should scan it. One phone at a time is the remote: scanning a fresh
code with another phone moves the remote there, and the first phone is told.
**Disconnect the remote** in the same window (or **Disconnect** on the phone)
signs it out. The remote reconnects by itself if the host screen reloads or
the Wi-Fi drops for a moment. The remote is never a player, and the laptop
keeps working as usual alongside it.

### Your own company

The questions are set at a made-up company, Bluegrass Freight
(bluegrassfreight.com). To set them at yours instead, click the **company**
button at the top of the lobby’s settings (it says Bluegrass Freight), put in
your email domain (the part after the @ in your work address; a pasted web
address is tidied to it) and, if you like, the company’s name as people say
it. The window shows your address and a few of the lookalikes before you use
it. From the next game, every question uses them:

- the company’s **name**, wherever Bluegrass Freight was (“Your Company
  ServiceDesk”, a badge, a caller who names the company)
- your **domain** for the real addresses (you@, helpdesk@, your SharePoint)
- **lookalikes** made from it for the phishing: your name with a word added
  (yourcompany-portal.com), another ending (.co for .com), and your name with
  two letters swapped, with each lesson rewritten to match (“the n and the y
  are swapped”, “It ends in .co, not .com”)
- a weak password made from the name’s first word in the password questions
  (Bluegrass2026! becomes Acme2026! for “Acme Corp”)

Lookalike addresses only ever show as text, never as links, as everywhere in
the game. The setting stays on this computer for the next game; **Back to
Bluegrass Freight** in the same window undoes it (and forgets the logo).
People’s names (Dana Whitlock, Marcus Reed) and other companies in the
questions stay as they are.

**Your logo (optional).** In the same window, **Add a logo** takes a PNG,
JPG or SVG. The big screen then shows it the way a mail client would: as the
sender’s picture on emails from your company’s teams (the ServiceDesk, HR,
Payroll), on chat requests from them, and at the top of your company’s
sign-in page. The phishing that pretends to be your company gets it too
(yourcompany-hr.com, the misspelled domain), because a real logo proves
nothing. People keep their initial, as they would in a mail client.
Some things to know:

- Use a logo you’re allowed to use.
- The picture is shrunk to a small PNG on this computer and kept there only.
  It is never uploaded, and phones don’t get it (their **Look closer** shows
  the sender’s initial instead).
- Anything else in the file (an SVG’s scripts or links, a photo’s location
  data) is left behind: only the pixels are kept.

### Sound

The host screen plays the room’s sounds: players joining, each round and
question, answers coming in, the last five seconds, the reveal (cheerier when
more of the room got it right), the leaderboard tally, the wagers, and a
drumroll before each award. Phones start quiet, so only the big screen is
heard: a player can tap the speaker button at the top of their phone for its
own moments, with a buzz on phones that can (joining, locking in, their
result, their award). The phone remembers that choice. All the sounds are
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
- **The same questions again:** the host computer remembers every question
  it has shown, from game to game. Each new game deals questions it hasn’t
  shown yet, and only once a round has run out of them (for the settings
  chosen) does a question come back: the least-shown first, then the one
  shown longest ago. Questions dealt but never reached (a game ended early)
  don’t count. Clearing the browser’s site data starts the list again.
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

### Supporting the game

Gone Phishin’ is free, with no ads and no sign-up, but hosting it costs
money. A quiet “Support Gone Phishin’ on Ko-fi” link
(<https://ko-fi.com/haazenpfeffer>) sits in the footer of the lobby and the
awards, under the phone’s join form and on a phone’s last screen. Repeat
visitors also get a short reminder that the game is free to play but not
free to host: on a browser’s second visit, then every fifth visit (the 7th,
12th, …). On the host screen it comes up once the awards are done, with a
QR code for someone’s phone, never during a game and never over the join
code; on a phone it’s a small card at the top of the join screen. Visits are
counted in that browser only; nothing is sent anywhere. The address and
wording are in `src/utils/support.ts`.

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
  offline store, discussion points, the host remote’s messages, and who
  gets the company logo). They also fail if a question mentions a padlock,
  an address bar, a label or a button with nothing on screen to look at.
- `npm run build` type-checks, checks the question bank and the awards
  (`npm run validate`), builds the site into `dist/`, and checks that nothing
  from the question bank ended up in the phone page’s files.
- `npm run test:browser` opens a host screen and up to 25 phones in a headless
  browser against the built site (run `npm run build` first, or add
  `-- --dev`): fills the room, turns the 25th away, switches sound off and on,
  sets the questions at a company of its own with a logo (the logo shows
  beside that company's senders on the big screen, never on a phone),
  reloads phones and the host mid-game, checks each device stores only its
  own screen’s files and that a phone opens with no connection, switches
  phishing-or-legit only and the beta questions on and off, shows the Ko-fi reminder to a repeat
  visitor’s phone (once), then plays
  every round and every question type (answers, a reload while locked in,
  pause, skip, Look closer, big view, rank-it with Undo, dead wrong answers, a picture
  question, the padlock's browser window and a phone call with the part they
  mean ringed, a text message to judge with its link pointed out, reveals, leaderboards), a two-part story whose last part is the
  Final Catch, the wagers (won, lost and the 500 minimum), a stop to talk
  it over after every reveal (the points on the remote, never on the big
  screen or a phone; no stop once the remote is gone; D switching them off), the
  whole awards ceremony with each phone’s award, the host’s Ko-fi reminder,
  the host’s list of questions it has shown, Play again (with questions not
  shown yet), and New game. Along the way the host remote pairs by its QR
  code (a spent code is refused, a fresh one moves it to another phone),
  comes back after a host reload, and runs the game: sound, pause, next,
  discussion points, skip, start, end and removing a player. It
  checks no phone ever shows an answer early and nothing runs off the screen.
  Screenshots go in `test-results/browser-check/`.

GitHub runs the same checks on every push to `main` and every pull request
(`.github/workflows/ci.yml`).

After changing the logo (`public/favicon.svg`), `npm run icons` redraws the
app icons from it.

## How it works, briefly

The host screen’s browser is the game server: it holds the scores and the
answer key, and sends each phone only what that phone may see. Phones send
only their join, answers, rankings and wagers; the host remote sends only its
button presses, and gets the answer only once the room can see it too. A small Netlify function is the
“mailbox” phones use to find the host screen; after that they talk directly,
or through Cloudflare’s relay when the network keeps devices apart. Details in
[docs/PLAN.md](docs/PLAN.md) and [DEPLOY.md](DEPLOY.md).

| Folder | What’s in it |
| :--- | :--- |
| `src/components/host/` | The host screen (lobby, round title card, question and reveal, leaderboard, Final Catch wagers, awards) |
| `src/components/play/` | The phone screens (join form, fish picker, answer buttons, Look closer, result, wager, your award) |
| `src/components/remote/` | The host remote (`/remote`), the instructor’s phone |
| `src/components/mockups/` | What a question shows (email, raw headers, pop-up, story card, option tiles, picture answers) and the reveal’s numbered callouts |
| `src/components/ui/` | Shared pieces: buttons, the fish, the logo, the life in the water and screen transitions (`OceanLife.tsx`) |
| `src/state/` | The game rules (`gameReducer.ts`, `rules.ts`), dealing questions (`deck.ts`), every scoring number (`scoring.ts`), each player’s stats (`stats.ts`), who wins which award (`awards.ts`) and saving |
| `src/utils/` | Sounds and buzzes (`sound.ts`), offline support (`offline.ts`), the Ko-fi reminder (`support.ts`), names, saved settings |
| `src/questions/` | The question format, the checker, and the loader |
| `src/net/` | Joining and messaging (shared with the sibling games) |
| `data/questions/` | The questions, one file per category ([how they’re written](data/SCHEMA.md)); `generated/` holds the ones waiting for review |
| `data/` | Also: awards, fish, word list, branding |
| `public/sw.js` | The offline store (the service worker) |
| `netlify/functions/room.mts` | The join mailbox |
| `scripts/` | The phone-page check, the browser check, and the icon drawer |
