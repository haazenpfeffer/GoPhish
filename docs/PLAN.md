# Gone Phishin' — architecture plan and build order

This is the plan the spec (`SPEC.md`) asks for before code. It was written after reading GuessHue, Non-Standard Units and Short-Term Melody end to end.

## The big finding: GuessHue does not run a Cloudflare Worker

The spec says realtime sync "runs on Cloudflare, exactly the way GuessHue does it", and asks for the Worker, Durable Object and KV setup to be documented. GuessHue (and its two siblings) don't use any of those. Their actual pattern is:

| Piece | What it is | Where it lives |
| --- | --- | --- |
| **The TV (host) browser is the server** | Holds the one true game state, runs the rules, keeps the answer key, decides what each phone may see | `src/state/`, `src/components/host/` |
| **Direct phone ↔ TV links** | WebRTC data channels: browser to browser, no server in the middle | `src/net/peer.ts` |
| **The join "mailbox"** | One on-demand Netlify Function backed by Netlify Blobs. Phones drop a connection offer; the TV picks it up and leaves an answer. Used for a few seconds per join, not for game traffic | `netlify/functions/room.mts`, `src/net/roomApi.ts` |
| **Cloudflare** | Only Cloudflare's **TURN relay service** (Realtime TURN): when a phone can't reach the TV directly (guest Wi-Fi with client isolation, phones on 5G), the link bounces through Cloudflare instead. Two Netlify environment variables hold the key | `src/net/turn.ts` |
| **Site relay (last resort)** | If neither direct nor TURN works, messages go through the mailbox. Slow and it costs Netlify function calls | `src/net/relay.ts` |

**Decision:** copy that real pattern (the spec's higher-priority rule is "do not introduce a second backend, a different framework, or a different hosting layout"). Building a Worker + Durable Object would be exactly that second backend. `DEPLOY.md` documents the Cloudflare piece that actually exists (a TURN key) plus the Netlify settings.

### Can the pattern handle what this game needs?

| Requirement | Supported? | How |
| --- | --- | --- |
| 24 concurrent players | Yes | GuessHue's shotgun mode already runs 24 phones; the relay and pass limits are sized for 24 |
| Per-player private state (answers hidden from other phones) | Yes | The TV builds a separate snapshot for each phone (`buildPhoneState`). The answer key never leaves the TV until the reveal |
| Reconnect to slot | Yes | Each phone keeps a private token in `localStorage`; the TV recognizes it and hands back the same seat and the current snapshot |
| Host reload restores the room | Yes, from the TV's own browser storage | The TV saves the game after every change (versioned save). Reloading the host page reopens the same room code and phones reconnect by themselves |
| Shared timer | Yes | The TV owns the deadline. Phones receive "milliseconds left" and count down locally, so a phone with a wrong clock still agrees with the projector |
| Classroom networks | **Needs one change** | See below |

**The one change:** the siblings default to "same Wi-Fi only" and treat far-away phones as experimental. A business classroom is the worst case for direct links: guest Wi-Fi often blocks device-to-device traffic, and plenty of people will be on cellular. So Gone Phishin' **defaults to `far`** (try direct, fall back to Cloudflare TURN, then the site relay), and `DEPLOY.md` treats the Cloudflare TURN key as a required setup step, not optional.

## How the spec's technical requirements map onto that pattern

| Spec says | Built as |
| --- | --- |
| Two static front ends, `/host` and `/play` | One Vite app with two separately-downloaded screens. `/` and `/host` open the host; `/play` and `/play/ABCD` open the phone. The phone's download never includes the host's code or the question bank |
| Full question bank "in the Worker or a host-only fetch, never in the `/play` bundle" | The bank is imported only by host code (its own download). After every build, `scripts/check-phone-bundle.ts` scans every file the phone loads and fails the build if any `why`, tell, answer text or source URL turns up (copied from Non-Standard Units) |
| Room is the single source of truth | The TV's reducer (`src/state/gameReducer.ts`) |
| Phones send only `join`, `answer`, `wager`, `rankOrder` | Exactly those, plus `bye` (tapping Leave). Every message carries `v: 1` and is schema-checked on the TV (`parseGuestMessage`); malformed ones are dropped and logged |
| Host sends `start`, `next`, `skip`, `pause`, `settings` | Those are the TV's own keyboard and buttons, dispatched straight into its reducer |
| Timer end is a server timestamp | The TV's timestamp; phones get time-left, as above |
| Rooms expire 2 h after last activity | A saved game older than 2 h is discarded when the host page opens; the mailbox forgets a room 2 min after its TV stops checking in |
| Worker enforces 24-cap and duplicate names | The TV enforces both when a phone says hello: the 25th phone gets "This room is full: 24 players is the most a game can take. Pair up…"; a duplicate name gets "Someone in this room already has that name" with a one-tap "Use “Dana2”" |
| `npm run validate`, fail the build | Runs as part of `npm run build`, so Netlify refuses to deploy a broken bank |

## Interpretations of things the spec leaves open

These are my calls; each is easy to change.

1. **Answer timer setting.** Each question type has its own timer (25–45 s), and the host setting is "answer timer, default 30 s". I treat the setting as a scale: at 30 s every question uses its own timer; at 45 s every timer is 1.5× longer, and so on. Choices: 20, 30, 45, 60.
2. **Number of rounds.** 3 rounds = Shallow Water, Open Ocean, Deep Sea. 2 rounds = Shallow Water, Deep Sea. 1 round = Open Ocean. The Final Catch is always a hard-tier question, whatever the last round's tier.
3. **Late arrivals.** Someone who joins after Start is let in (up to 24), rather than being turned away: classrooms have latecomers. At the owner's request (step 5) they **play along**: they answer every question and see right or wrong and the lesson on their phone, but because they weren't there from the beginning they have no score on screen, aren't on the round leaderboards or the final standings (the big screen names them under it, "Playing along"), don't wager on the Final Catch, and win no named award (they get a crew title, after everyone else). From the next game (Play again) they play in full. A phone that was in the lobby but not connected at Start counts as a late arrival too.
4. **Fish avatars** are drawn as SVG from `data/avatars.json` (body shape, tail, pattern, colors, name). Each fish has a name and a distinct shape, so no two players are told apart by color alone. If a chosen fish is taken, the TV gives the player the first free one.
5. **`[ORG NAME]`** was not filled in, so the host screen is generic. `data/branding.json` has an empty `orgName`; put a name there and the host screen shows "Presented by …".
6. **Profanity filter**: `data/profanity.json` has two lists: whole words (so "Cass" and "Scunthorpe" are fine) and a short list of strings blocked anywhere. Checked on the phone (instant feedback) and again on the TV (the one that counts).
7. **No live links (step 2).** Mock-ups never render an `<a>` or an `href`: buttons and links are drawn as text with the destination written under them (and in a tooltip). The data files store every real-looking address *defanged* (`hxxps://lookalike[.]com`), so nobody can click one in an editor either; `npm run validate` enforces it and only the reserved `example.com` family may be written live.
8. **Legit emails get callouts too (step 2).** For a phishing email the reveal's numbered callouts are the red flags; for a legit one they are the reasons it checks out, labelled "Why it checks out" with a shield icon (never color alone).
9. **Skip (step 2).** S skips the question on screen straight to the next one: nobody scores and nobody's streak changes (a skip is the instructor's call, so it shouldn't break anyone's run). Space during a question reveals it at once.
10. **Options are shuffled when dealt (from step 3).** Each question's options get a new order each game and are lettered by position (A–E, or A–D for rank-it), so a phone's "b" never hints at how the question was written.
11. **"Look closer" on the phone (step 3, at the owner's request).** The spec says phones show only the answer controls and a one-line restatement. A **Look closer** button now opens the question itself full-screen on the phone (the email, headers, pop-up or story), with larger and smaller text, for anyone who can't read the projector. The phone gets the question's content for this, but never the answer, the tells or the why before the reveal; the browser check and a unit test hold that line.
12. **The dead wrong choice (step 3, at the owner's request).** Every pick-one question (all types but phish-or-legit and rank-it) has five options instead of the spec's four: one best answer, one *dead wrong* answer that would do real damage, and three in between. The best answer scores as usual; the in-between answers score nothing and end the streak; the dead wrong one loses half the question's value (−500 / −750 / −1,000 by difficulty), and scores can go below zero. At the owner's request nothing in the game warns about it or names it: the only sign is the points lost (the phone shows "Not this time" with, say, −750 in red; the leaderboard shows the round's loss). The browser check fails if any screen mentions it. The tuning number is `deadWrongShare` in `src/state/scoring.ts`. All 27 pick-one seed questions were rewritten to match: options kept short, plain and about the same length (the right answer is the longest in only 6 of 27), no joke options, and the detail that used to make right answers long moved into the `why`.
13. **Rank-it partial credit (step 3).** A fully right order scores like any right answer. Otherwise each item in its right place earns a quarter of the question's value, with no speed or streak bonus, and the streak ends (the phone says "Partly right, 2 of 4 in the right place").
14. **Seed questions (step 3).** The spec says 36 seeds, but its list has 37; all 37 are in. N03's wording became "your manager asks for your password so she can keep an eye on your inbox while you're out" (the spec's version read as a policy question). R01's why says NIST has *restricted* SMS codes since 2017 (the spec said "deprecated", which overstates NIST's wording). H03 now asks "What do these headers prove?" so its right answer ("That it was sent from his account") isn't a giveaway.
15. **The browser check plays a fixed deal (step 3).** Instead of a random deal it plays a set list covering all eight types, with fixed shuffles, so a failure can be repeated exactly.
16. **Where the Final Catch comes from (step 4).** It is dealt first, from the hard questions that aren't rank-it (the spec's wager rules are right-or-wrong, and rank-it has partial credit), and takes the last slot of the last round; that round deals one fewer of its own questions. A one-round game (Open Ocean) still ends on a hard question. If the chosen categories have no hard question at all, the game simply has no Final Catch.
17. **The wager (step 4).** 0 to 50% of the player's points, rounded down, in ten even steps on the phone. At the owner's request (step 5) everyone can wager at least a **consolation amount** (500, `wagerConsolation` in `scoring.ts`), so a player with a low score, nothing, or less than nothing still has something riding on the last question; it's a minimum for everyone rather than only for zero, so a player with 200 points isn't worse off than one with none. A lost consolation wager can take a score below zero, like any lost wager. The first wager the host receives counts. Right answer: the question's own points plus the wager. Wrong **or no answer**: the question's own result (0, or the dead wrong loss) minus the wager. Skipping the Final Catch cancels every wager. The host screen shows who has wagered but never how much, so nobody adjusts to the leader. Anyone who hasn't wagered when the instructor moves on wagers nothing.
18. **"No negative scores" (step 4).** The spec allows negatives only from the wager; the owner's dead wrong choice (interpretation 12) superseded that, so scores can go below zero from either.
19. **`scoring.js` (step 4).** The spec's one scoring config is `src/state/scoring.ts` (TypeScript, like the rest of the project); every number, including the wager limit and step, lives there.
20. **Stats are worked out, not stored (step 4).** Every per-player number the spec lists (`src/state/stats.ts`) is computed from the game's history when it's needed, so a reloaded host can never disagree with itself. Accuracy is right answers out of questions answered; skipped questions don't count; a latecomer is only counted on questions they were there for.
21. **Award rules the spec leaves open (step 4).** All in `src/state/awards.ts`, each with a test:
    - *Human Firewall*: answered at least 80% of the questions asked, and got at least one right.
    - *Header Hunter*, *Deep Sea Diver*, *Hot Streak*, *Comeback Kid*: need something to show (a right answer in those types, hard points above 0, a streak of 2 or more, a real climb in a game of 2+ rounds, from the player's place at the end of round 1).
    - *Quick Draw* and *Slow and Steady*: 70%+ accuracy, and answered at least 2 questions and at least half of those asked (so one lucky answer can't win).
    - *Most Paranoid*: false alarms, then Report it anyway taps; at least one of either.
    - *Coin Flip*: closest to 50%, within 25 points of it, with the same "answered enough" rule. *Hook, Line & Sinker* and *Gone Fishin'* need at least one miss or timeout.
    - *Trust Issues*: answered at least 2 phish-or-legit questions, called every one phishing, and at least one was legit (otherwise it's just a good run).
    - *High Roller*: a wager above 0. *Fashionably Late*: the last to join the lobby before the start (anyone later is playing along), in a room of 2 or more.
    - Ties: higher total score, then whoever joined first. Fallback titles go to whoever is left, highest score first, and start again from the top if there are more than six.
22. **The ceremony's order (step 4).** The spec says one at a time, top score last. The fallback titles come first, together on one "For the rest of the crew" screen (one at a time would be slow with 24 players), then the named awards in reverse of the order they were decided, so The Big Catch (decided first) is shown last. Each award has a short drumroll (about two seconds); each phone reveals its own award at the same moment as the big screen.
23. **Play again and New game (step 4).** Play again keeps every player whose phone is connected, resets the scores and deals a new game that avoids the questions just played (it repeats only when the bank runs short). New game empties the room: every phone is told the room was cleared and goes back to the join screen with its name and fish filled in. End game (top corner, any time) still goes back to the lobby with the players kept. A phone that joins during the awards isn't added to that game (it would change who wins what): it waits in the room and is in the next game when the instructor presses Play again.
24. **Who hears what (step 5).** The host screen plays the room's sounds; a phone plays only its own moments (joining, locking in, its own result, its own award), so 24 phones never make a wall of noise. The sounds are synthesized in the browser with the siblings' engine (`src/utils/sound.ts`), so there are no sound files to license. A dead wrong answer sounds exactly like any wrong one (no hint, as in interpretation 12). The reveal's sound follows how the room did (none, some, most or all right). The last five seconds tick. Each device has its own on/off switch, remembered on that device (M on the host screen); phone buzzes follow it too.
25. **Offline (step 5).** "Offline-first for assets" is the siblings' service worker (`public/sw.js`): after one visit, a device opens the game from its own copy, and only joining and playing need the network. One change from the siblings: each device stores only the screen it uses, so a phone never stores the host screen's files, which hold the question bank. The browser check confirms both, and that a phone opens the join page with the network off.
26. **Motion (step 5).** Each new screen surfaces into view with a band of light; on the host, a question and its reveal count as one screen so the reveal never flashes. Faint fish swim across behind every screen, with a few bubbles and beams of light from the surface. The beams hold still on purpose: large moving see-through shapes are costly on a classroom PC with no graphics card (over Remote Desktop, say). With "reduce motion" set on the device, the fish, bubbles and transitions stay away.
27. **"Lighthouse accessibility 90+ on both front ends" (step 5).** Measured on the built site: the host screen 100 on a computer (its intended screen) and 95 if opened in a phone-sized window (the slide-sized settings squeeze together there); the phone pages 100. Lighthouse can only see each screen's first page, so the same checker (axe) was also run on every screen of a whole game, host and phone: no problems left.

## What is reused from the siblings, and what is left out

**Copied and adapted:** the whole `src/net/` layer and its tests, the Netlify Function, the local mailbox stand-in for `npm run dev`, the phone bundle check, saved-game versioning, the slide-style host layout (the page scales like a 16:9 slide, so 1080p and 4K projectors look the same), name cleaning (no invisible characters, emoji never split), screen-reader announcements, wake lock, the theme tokens approach, and (in m5) the synthesized sound engine and service worker.

**Left out on purpose:** TV-remote / game-controller navigation and the old-smart-TV stylesheet (the host is a desktop browser on a projector; keyboard shortcuts per the spec instead), the "first phone is the host" role (the instructor drives from the laptop), the setup wizard, and the Ko-fi reminder.

## Build order (each milestone tagged and shown before the next)

1. **`m1-lobby`** — project scaffold, network layer, lobby (QR, room code, join URL, live roster x/24, settings panel), phone join (code, name, fish), 25th-player refusal, duplicate names, reconnect by token, host reload, Start → round intro, persistent footer, `DEPLOY.md` so it can be tried on real phones.
2. **`m2-phish-or-legit`** — question bank loader + schema ([data/SCHEMA.md](../data/SCHEMA.md)), `npm run validate` (built early so bad data can never ship), the 8 `phish-or-legit` seed questions, email renderer, question → reveal (bars, numbered callouts, why) → leaderboard, keyboard shortcuts, scoring constants in `src/state/scoring.ts` (pulled forward from step 4, since the reveal and leaderboard need points).
3. **`m3-all-types`** — the other seven renderers and phone controls; all 37 seed questions (the spec's list has 37); plus, at the owner's request, Look closer on the phone and the dead wrong choice.
4. **`m4-scoring-awards`** — scoring constants (`src/state/scoring.ts`), full stats, Final Catch wager, awards ceremony (`data/awards.json`), play again / new game.
5. **`m5-polish`** — sounds, transitions, fish-themed polish, offline support, Lighthouse pass, README in the spec's order (run locally, add a question, run a game). The spec's step 5 also lists the validation script and `DEPLOY.md`; both were pulled forward (steps 1 and 2). Also, at the owner's request: latecomers play along without a score, and everyone can wager at least 500.

After that: grow the bank to 120 in `data/questions/generated/` with `"reviewed": false`.
