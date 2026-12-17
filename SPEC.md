# Gone Phishin — Claude Code build prompt

Dec 17, 2026 · @Kyle

## How to use this prompt

Everything from **Project overview** down is the prompt. Save it as `SPEC.md` in the root of the GoPhish repo, then open Claude Code in that folder and type: `Read SPEC.md, then inspect this repo and the prior game repos it names. Enter plan mode and propose an architecture and build order before writing code.`

Before you paste it, check two things:

1. The GuessHue repo path or URL in the **Project overview** is right, and Claude Code can read it (clone it next to GoPhish if it’s not already local).
2. `[ORG NAME]` is filled in, or deleted to keep the host screen generic.

Work in stages. Let Claude Code finish the lobby and one question type end-to-end on a phone before asking for the rest. Ask it to commit after each stage so you can roll back. The seed question bank in this prompt is deliberately small and hand-checked; the last section tells Claude Code how to grow it to a full set without inventing bad security advice.

## Project overview

Build **Gone Phishin’**, a Jackbox-style cybersecurity awareness party game. One computer runs the host screen (projector or TV in a classroom); up to 24 players join from their phones by entering a 4-letter room code and answer prompts on their own screens. The audience is working adults in a business classroom. The tone is fun and a little irreverent, but every question must teach a defensible, current security lesson. Nobody should leave the room having learned something wrong.

**Repo:** https://github.com/haazenpfeffer/GoPhish · **Deploy target:** Netlify at https://gonephishin.netlify.app

**Prior game to reuse code from:** GuessHue, at https://github.com/haazenpfeffer/GuessHue (or its local clone next to this repo). Before writing anything, read GuessHue and this repo end to end. Reuse its lobby, room-code join, player registry, host/phone sync, timer, and results-screen code wherever it fits, and keep its file layout and naming conventions so the two projects feel like siblings. **Realtime sync runs on Cloudflare**, exactly the way GuessHue does it. Inspect how GuessHue structures its Worker, room state, and client connections, and copy that pattern; do not introduce a second backend, a different framework, or a different hosting layout. If GuessHue’s pattern can’t support 24 concurrent players, per-player private state (answers hidden from other phones), or reconnect-to-slot, say so in your plan and propose the smallest change that fixes it. Document every Cloudflare resource the game needs (Worker, Durable Object, KV, bindings, env vars, `wrangler.toml`) in `DEPLOY.md` with the exact dashboard or `wrangler` steps, written for someone who is comfortable in Windows admin but new to Cloudflare.

**Hard constraints**

- Maximum 24 players per room. Reject the 25th join with a friendly message.
- Host screen is a desktop browser; player screen is a phone browser (portrait, thumb-reachable buttons, no hover-only interactions). Both are static sites deployable to Netlify.
- No accounts, no login. A player is a display name plus a session token stored in `localStorage` so a phone that reloads rejoins the same slot.
- The host screen never shows the correct answer until the reveal phase. Phones never receive the correct answer before the reveal (do not ship the answer key in the question payload sent to players).
- All question content lives in plain JSON data files, separate from game logic, so a non-programmer can add or edit questions without touching code.
- Works offline-first for assets; only the realtime sync needs the network.
- Accessible: 4.5:1 contrast minimum, large tap targets (48px+), no information conveyed by color alone (phishing vs. legit uses icons and labels, not just red/green).
- Branding on the host screen: `[ORG NAME]`. Keep it tasteful; this is for a professional room.

## Game flow

The game is instructor-paced. The host screen never auto-advances past a reveal; the instructor presses Space or clicks Next so they can talk about the answer. Timers only run during the answer phase.

1. **Lobby.** Host screen shows the join URL, a 4-letter room code, and a QR code for the join URL. Phones enter a display name (max 16 chars, profanity-filtered with a small wordlist) and pick a fish avatar from a set of 24 original emoji-style icons. Host sees names appear live with a player count out of 24. Host-side settings panel: number of rounds (default 3), questions per round (default 6), answer timer (default 30s), category toggles, and a **Roast mode** toggle (default on) that enables the teasing awards.
2. **Round intro.** Each round has a name and an escalating difficulty: Round 1 *Shallow Water* (easy), Round 2 *Open Ocean* (medium), Round 3 *Deep Sea* (hard). Questions are drawn from the JSON bank filtered by round difficulty and enabled categories, shuffled, no repeats within a game.
3. **Question phase.** Host screen renders the content large (an email mockup, a fake pop-up, a scenario card, a list to rank). Phones show only the answer controls plus a one-line restatement of the question. Timer counts down on both. A player’s answer locks on first tap; show a “Locked in” state. Host screen shows how many of N have answered.
4. **Reveal phase.** Host screen shows the answer distribution as a horizontal bar per option, highlights the correct answer, then overlays the *tells*: for email and pop-up questions, draw numbered callouts on the mockup pointing at each red flag; for scenarios, show the one-sentence *why*. Phones show whether they were right, points earned, and the same one-sentence why. Instructor advances manually.
5. **Leaderboard.** After each round: top 8 on the host screen with animated rank changes; every phone shows its own rank and the gap to the player above.
6. **Final Catch.** The last question of the last round is a wager question: before seeing it, each player wagers 0–50% of their points on a slider. Hard-tier question only.
7. **Awards ceremony.** Host screen reveals awards one at a time with a drumroll, Top Score last. Phones show the award(s) each player won. Then a *Play again* button that keeps the same players in the room and reshuffles questions, and a *New game* that clears the room.

**Host keyboard:** Space/Enter = next, Esc = pause timer, F = fullscreen, S = skip question (counts as unanswered for everyone, no points). **Reconnect:** a phone that reloads mid-question rejoins the same slot via its stored token and gets the current question if the timer is still running. A host that reloads restores room state from the backend.

**Empty-room and edge cases:** if zero players have joined, Start is disabled. If a player disconnects, keep their score and show them grayed out. If every connected player has answered, end the timer early after a 2-second grace.

## Question types and difficulty tiers

Eight question types, all defined by a shared JSON schema (`id`, `type`, `difficulty`, `category`, `timerSeconds`, `content`, `options`, `answer`, `tells`, `why`, `source`). Build one renderer per type for the host screen and one answer control per type for the phone. Email and pop-up content is rendered from JSON fields as HTML/CSS mockups, never from screenshots, so questions stay editable and no real brand logos or assets are used; brand names may appear as plain text in sender names and subjects because impersonation of real brands is the point of the lesson.

| Type | What the host shows | What the phone shows | Timer |
| --- | --- | --- | --- |
| `phish-or-legit` | An email mockup: display name, address, reply-to, subject, body, link text with the real href shown on a hover-style tooltip, attachment chips, optional External banner | Two big buttons: *Phishing* / *Legit*, plus a third smaller *Report it anyway* toggle that doesn’t affect correctness but feeds the Paranoid stat | 30s |
| `spot-the-tell` | The same email mockup | Four candidate red flags; pick the one that is the strongest evidence (single answer) | 30s |
| `header-hunt` | A raw header excerpt (6–10 lines: From, Reply-To, Return-Path, Received, Authentication-Results) | Four header lines as options; pick the line that proves it | 45s |
| `which-url` | Four URLs rendered large in monospace | Four URL buttons; pick the only legitimate one | 25s |
| `pop-up` | A full-screen HTML mockup of a fake CAPTCHA, browser locker, tech-support alert, or fake update dialog | Four actions: what do you do next? | 30s |
| `scenario` | A written scenario card, 2–4 sentences, with a character and a workplace setting | Four actions: pick the best next step | 40s |
| `rank-it` | Four items (e.g. MFA methods) in random order | Tap items in order from most to least secure; partial credit per correct position | 45s |
| `multiple-choice` | A knowledge question | Four options | 20s |

**Difficulty is about the tell, not the topic.**

- **Easy:** two or more obvious tells (misspelled domain, generic greeting, wrong brand colors described in the body, urgent threat, an attachment nobody asked for). Legit items at this tier look ordinary.
- **Medium:** exactly one tell, and it is subtle: a lookalike domain (`rnicrosoft.com`, `bluegrassfreight-hr.com`), link text that doesn’t match the href, a Reply-To that differs from From, a real brand name used in a plausible context, a QR code where a link would be normal.
- **Hard:** the visible email has *no* tell and the lesson is process. Examples: headers all pass because the sender’s real account is compromised, so the only defense is verifying the request out-of-band; device-code phishing where the login page is the real one; a legitimate email that looks alarming (a real password-reset you did request, a real external customer with an External banner). Hard-tier legit items exist specifically so that *Phishing on everything* loses points.

**Categories** (toggleable in host settings): Email phishing, Headers & URLs, ClickFix & pop-ups, Business email compromise, Teams/voice/vishing, MFA & passwords, Physical & workplace, AI-era scams. Every question has exactly one category.

## Scoring, stats, and awards

**Points.** Correct answer = 1,000 base × difficulty multiplier (easy 1.0, medium 1.5, hard 2.0) + speed bonus of up to 500, linear in the fraction of timer remaining. Streak bonus: +100 per consecutive correct answer, capped at +500, reset on a miss. Wrong or unanswered = 0; no negative scores except the Final Catch wager, where a wrong answer loses the wagered amount. `rank-it` gives partial credit: 25% of the question’s value per item in the correct position. All constants live in one `scoring.js` config so they can be tuned without touching logic.

**Per-player stats to track** (these drive the awards, so track them from question one): answered, correct, accuracy, average response time on correct answers, longest streak, rank after each round, points from hard questions, per-category accuracy, timeouts, false alarms (legit marked phishing), misses (phishing marked legit), *Report it anyway* taps, wager size and outcome.

**Awards.** Assign at game end. Every player gets exactly one award if the room has 24 or fewer players, which it always does. Resolve in this order so the serious ones go to the right people, and a player already holding an award is skipped for later ones. Ties go to the higher total score. If the pool runs out, hand out the fallback titles.

| Award | Who gets it | Roast mode only |
| --- | --- | --- |
| The Big Catch | Highest total score (revealed last) | No |
| Human Firewall | Highest accuracy, minimum 80% of questions answered | No |
| Deep Sea Diver | Most points earned on hard-tier questions | No |
| Header Hunter | Highest accuracy in `header-hunt` + `which-url` | No |
| Hot Streak | Longest correct streak | No |
| Comeback Kid | Biggest rank climb from end of Round 1 to final | No |
| Quick Draw | Fastest average response time among players with 70%+ accuracy | No |
| Slow and Steady | Slowest average response time among players with 70%+ accuracy | No |
| Most Paranoid | Most false alarms (legit marked phishing), or most *Report it anyway* taps as a tiebreak | No |
| Hook, Line & Sinker | Most phishing items marked legit | Yes |
| Coin Flip | Accuracy closest to 50% | Yes |
| High Roller | Largest Final Catch wager, win or lose | Yes |
| Gone Fishin’ | Most timeouts (unanswered questions) | Yes |
| Trust Issues | Marked every single item phishing | Yes |
| Fashionably Late | Last player to join the lobby | Yes |

**Fallback titles** for anyone left without an award, in order: Solid Citizen, Reads the Fine Print, Asks IT First, Chum Bucket Survivor, Net Positive, Keeps It Reel. Award names, descriptions, and the roast-mode flag all live in `awards.json` so they can be renamed for a specific room.

## Seed question bank

Ship these 36 questions in `data/questions/*.json` exactly as specified, then expand per the last section. All people and companies are fictional. The player works at **Bluegrass Freight Co.** (`bluegrassfreight.com`). Cast: Dana Whitlock (CEO), Marcus Reed (CFO), Priya Natarajan (HR Director), Tom Garza at vendor Summit Pallet (`summitpallet.com`), Elena Ortiz at customer Harborline Foods (`harborlinefoods.com`), and the internal help desk (`helpdesk@bluegrassfreight.com`, ticket system *ServiceDesk*). Use `555-01xx` phone numbers and `203.0.113.x` IPs. Every `href` in a mockup is display text only; never render a live link to a lookalike domain.

### phish-or-legit

- **P01 · easy · Email phishing.** From *Microsoft 365 Team* `<no-reply@micros0ft-security.com>`. Subject: *Your mailbox is 98% full — act within 24 hours.* Body: “Dear User, your account will be suspended. Click below to increase your quota.” Button *Increase quota* → `http://mailbox-upgrade.xyz/login`. **Phishing.** Tells: zero in the domain, generic greeting, 24-hour threat, http link to an unrelated domain. Why: real quota warnings come from your own admin, not a countdown.
- **P02 · easy · Email phishing.** From *ServiceDesk* `<helpdesk@bluegrassfreight.com>`. Subject: *Ticket #48213 updated: monitor replacement scheduled Tuesday.* Body references the ticket you opened yesterday; says reply to add comments; no links or attachments. **Legit.** Why: it matches something you did, comes from the internal system, and asks for nothing.
- **P03 · medium · Email phishing.** From *DocuSign via Priya Natarajan* `<noreply@docusign-esign-portal.com>`. Subject: *Action required: acknowledge Updated Employee Handbook 2026.* Button *Review Document* → `https://docusign-esign-portal.com/view/8812`. **Phishing.** Tell: DocuSign mail comes from `docusign.net` or `docusign.com`; this is a lookalike. Why: HR-themed lures were in 46% of the most-clicked simulated phishes in late 2025; when in doubt, open DocuSign directly and look for the envelope there.
- **P04 · medium · MFA & passwords.** Thirty seconds after you clicked *Forgot password*, you receive: From *Microsoft account team* `<account-security-noreply@accountprotection.microsoft.com>`, Subject: *Your single-use code*, body is a 6-digit code, “If you didn’t request this, you can ignore this email.” No links. **Legit.** Why: you initiated it, the domain is Microsoft’s, and nothing is asked of you. Context is evidence.
- **P05 · medium · Business email compromise.** From *Dana Whitlock* `<dana.whitlock@bluegrassfreight.com>`, Reply-To `<dana.whitlock.ceo@gmail.com>`. Subject: *Quick favor.* Body: “Are you at your desk? I’m in a meeting and can’t talk. Need you to handle something discreetly.” Sent Friday 4:52 PM. **Phishing.** Tell: Reply-To goes to a Gmail address; a spoofed From with an external Reply-To is the classic CEO-fraud setup. Why: the “can’t talk” line exists to stop you from verifying by phone.
- **P06 · medium · Email phishing.** From *HR Benefits* `<benefits@bluegrassfreight.com>`. Subject: *Open enrollment closes Friday — confirm your 2027 elections.* Body contains only a QR code and “Scan with your phone to confirm.” **Phishing.** Tell: a QR code where a link to the benefits portal would be normal; QR codes move you to your phone, off the corporate filters. Why: QR phishing peaked at 18.7 million attacks in March 2026 alone. Go to the benefits portal the way you normally do.
- **P07 · hard · Business email compromise.** A reply inside a real, months-long thread. From *Tom Garza* `<tom.garza@summitpallet.com>` (his real address; headers pass). “We’ve switched banks. Please update the remit-to for invoice #2291 to the attached ACH form before Friday’s run.” Attachment `ACH_Change_Form.pdf`. **Phishing.** Tell: none visible; Tom’s mailbox is compromised. Why: any change to payment details gets a phone call to the number you already have on file, never a reply, and a second approver. Clean headers prove the mailbox sent it, not that Tom did.
- **P08 · hard · Email phishing.** External banner. From *Elena Ortiz* `<elena.ortiz@harborlinefoods.com>`. Subject: *Q3 rate sheet typo.* “Can you resend the Q3 rate sheet? The one from October has a typo on lane 4.” No links, no attachments. **Legit.** Why: the External banner is information, not a verdict. A reasonable ask with no credentials, payment, urgency, or link is just email. Marking everything phishing has a cost too.

### spot-the-tell

- **S01 · easy.** “Amazon” order confirmation for a $1,249 laptop you didn’t buy, from `orders@amazon-orders-center.com`, button *Cancel order* → `http://amzn-cancel.ru/c/7781`, greeting “Dear Customer.” Options: (a) generic greeting, (b) **sender domain isn’t amazon.com**, (c) the price is high, (d) it arrived at night. Why: (a) is a tell too, but the domain is proof.
- **S02 · medium.** From `helpdesk@bluegrassfreight.com`, Subject: *Mandatory MFA re-registration by end of day.* Link text reads `https://aka.ms/mfasetup`; the href is `https://mfa-setup-bluegrassfreight.com/`. Options: (a) internal sender, (b) **link text doesn’t match the destination**, (c) it mentions MFA, (d) same-day deadline. Why: hover or long-press before you tap; the text is a costume, the href is the address.
- **S03 · hard.** From a real coworker’s address, headers pass, Subject: *Q4 bonus structure (confidential)*, attachment `Q4_Bonus_Structure.pdf.html`. Options: (a) the sender, (b) **an .html attachment pretending to be a PDF**, (c) the subject, (d) sent at 7:05 AM. Why: an HTML attachment opens a login page on your own machine where no filter sees it; the coworker’s account is compromised.

### header-hunt

- **H01 · easy.** Show: `From: "Microsoft Security" <security@bluegrassfreight.com>` / `Return-Path: <bounce@mailer.notify-center.ru>` / `Received: from 203.0.113.44` / `Authentication-Results: spf=fail smtp.mailfrom=bluegrassfreight.com; dkim=none; dmarc=fail action=none header.from=bluegrassfreight.com`. Answer: **the Authentication-Results line.** Why: SPF fail plus DMARC fail for our own domain means our mail servers did not send it.
- **H02 · medium.** Show: `From: "Bluegrass Freight IT" <it@bluegrassfreight-portal.com>` / `Return-Path: <it@bluegrassfreight-portal.com>` / `Authentication-Results: spf=pass; dkim=pass header.d=bluegrassfreight-portal.com; dmarc=pass` / `Message-ID: <a81f@bluegrassfreight-portal.com>`. Answer: **the From line.** Why: every check passed, for the wrong domain. SPF, DKIM, and DMARC prove mail came from the domain it claims; they can’t tell you that domain is yours.
- **H03 · hard.** Show clean headers for `marcus.reed@bluegrassfreight.com`: spf=pass, dkim=pass, dmarc=pass, Return-Path matches, Received from Microsoft’s own servers. The body asks to move a vendor payment to a new account today. Options: (a) Return-Path, (b) Authentication-Results, (c) Received, (d) **none of these — the headers are clean, so verify the request by phone.** Why: headers can’t catch a compromised or coerced sender. Process catches it.

### which-url

- **U01 · easy.** Pick the real Microsoft sign-in: `login-microsoftonline.com` / **`login.microsoftonline.com`** / `microsoftonline.login-secure.net` / `login.microsoft0nline.com`.
- **U02 · medium.** Pick the real HR site: `bluegrassfreight-sharepoint.com/sites/HR` / `sharepoint.com.bluegrassfreight-docs.net/sites/HR` / **`bluegrassfreight.sharepoint.com/sites/HR`** / `bluegrassfreight.sharepoint.com.hr-docs.io/sites/HR`. Why: read right to left from the first single slash; the owner is the last two labels before it. Everything to the left can say anything.
- **U03 · hard.** `www.paypa1.com/signin` / `www.paypal.com.secure-login.net/signin` / `paypal.com-login.co/signin` / **`www.paypal.com/signin`**. Why: a digit 1 for a letter l, a trusted domain used as a subdomain, and a hyphen that makes `com-login.co` the real owner.

### pop-up

- **C01 · easy · ClickFix & pop-ups.** Full-screen browser locker with alarm audio: “WINDOWS DEFENDER SECURITY WARNING. Trojan:Win32/Spyware detected. Call Microsoft Support 1-800-555-0142. Do not shut down your computer.” Options: (a) call the number, (b) **press Esc or F11, end the browser in Task Manager, don’t restore tabs, report to IT**, (c) click *Scan now*, (d) restart and hope. Why: Microsoft error messages never contain a phone number.
- **C02 · medium · ClickFix & pop-ups.** Cloudflare-styled “Verify you are human” page: “Step 1: press Win+R. Step 2: press Ctrl+V. Step 3: press Enter.” Options: (a) follow the steps, (b) **close the tab and report it; never paste anything into Run**, (c) try a different browser, (d) paste into Notepad first to inspect. Why: no real verification asks you to open Run, Terminal, or PowerShell. The page already loaded a command into your clipboard; (d) still means you’re handling live malware. ClickFix was the second most common attack vector in ESET’s H1 2026 data.
- **C03 · medium · ClickFix & pop-ups.** Banner over a news site: “Your Chrome is out of date. Update required to continue. \[Update Chrome\]” which downloads `ChromeSetup.exe`. Options: (a) click Update, (b) **close it; browsers update from their own Settings menu, and IT manages updates on work devices**, (c) run it, it’s just Chrome, (d) ask the person next to you.
- **C04 · hard ·ClickFix & pop-ups.** A Teams meeting invite says: “To join, go to microsoft.com/devicelogin and enter code DHX7-K2PQ.” The page is the real Microsoft sign-in. Options: (a) enter the code, the page is real, (b) **join from the Teams app directly, never enter a code you didn’t generate, report the invite**, (c) enter the code but decline the MFA prompt, (d) enter it on your phone instead. Why: device-code phishing uses Microsoft’s real page; the code ties the attacker’s session to your account after you pass MFA yourself. Attempts rose 15x in the first half of 2026.

### scenario

- **N01 · easy · Physical & workplace.** A USB drive labeled *Payroll 2026* is in the parking lot. Options: plug it in to find the owner / **hand it to IT without plugging it in** / check it on your personal laptop / throw it away.
- **N02 · easy · Physical & workplace.** Someone in a delivery uniform, arms full of boxes, asks you to hold the badge door. Options: hold the door / **send them to reception and let the door close** / ask their name then let them in / let them in and watch where they go.
- **N03 · easy · MFA & passwords.** Your manager is going on PTO and asks for your password so she can watch your inbox. Options: give it to her / **ask IT to set up delegate access** / write it on a sticky note for her / give it and change it when she’s back.
- **N04 · medium · Teams/voice/vishing.** Your inbox floods with 300 newsletter sign-ups. Ten minutes later a Teams chat from an external account named *IT Protection Department* offers to fix it and calls you, asking you to open Quick Assist and read them the code. Options: accept, they’re clearly IT / **hang up, call the help desk at the number you already know, report it** / give the code but refuse admin rights / ask them to email you instead. Why: this is the exact playbook of the 2026 *Spring Ring* campaign that hit 150+ employees at 10+ companies.
- **N05 · medium · MFA & passwords.** At 11:40 PM your phone gets five Authenticator approval prompts in a row. You are not signing in. Options: approve one to make it stop / **deny all, change your password from a trusted device, report it now** / ignore it until morning / turn your phone off.
- **N06 · hard · AI-era scams.** A call from Marcus Reed, the CFO. It is his voice, he knows the deal name, he’s boarding a plane and needs a $48,000 wire pushed to a new account before the 3 PM cutoff. Options: do it, it’s him / **hang up and call him back on the number in the directory; follow the payment-change procedure regardless** / email him to confirm / send half now. Why: voice cloning needs seconds of audio. Verification only counts on a channel you started.
- **N07 · hard · Email phishing.** Twenty minutes ago you typed your password into a page that then showed an error. Options: change your password and say nothing / **report to IT immediately and change your password from a trusted device; IT will revoke active sessions** / wait and see / only act if you get an alert. Why: the attacker may already have a session token that outlives your password change. Minutes matter and nobody gets in trouble for reporting.
- **N08 · medium · AI-era scams.** A LinkedIn recruiter sends a short-notice “skills assessment”: clone a repo and run the setup script on your work laptop before the interview tomorrow. Options: run it, it’s a normal interview step / **don’t run unknown code on a work device; ask IT, or decline** / run it in a browser-based sandbox / run it on your personal laptop instead.

### rank-it

- **R01 · medium · MFA & passwords.** Most to least secure: **1 FIDO2 security key or device-bound passkey, 2 Authenticator push with number matching, 3 Authenticator 6-digit code (TOTP), 4 SMS text code.** Why: only the first is phishing-resistant; a proxy phishing site relays codes and push approvals in real time; SMS is also exposed to SIM swapping and was deprecated by NIST in 2017.
- **R02 · easy · MFA & passwords.** Best to worst: **1 a unique 20+ character passphrase stored in a password manager, 2 a unique 14-character password you memorized, 3 one strong password reused with a different number per site, 4 `Bluegrass2026!`.** Why: reuse is what credential-stuffing attacks depend on; a predictable suffix is not uniqueness.

### multiple-choice

- **M01 · easy · Headers & URLs.** The padlock in the address bar means: (a) the site is legitimate, (b) **the connection is encrypted and nothing more**, (c) Microsoft verified it, (d) no malware. Why: phishing sites get free certificates too.
- **M02 · medium · MFA & passwords.** Which is phishing-resistant? (a) SMS code, (b) push with number matching, (c) authenticator code, (d) **passkey / FIDO2 key**. Why: number matching stops accidental approvals but a real-time proxy still captures the session.
- **M03 · easy · Email phishing.** You think an email is a phish. First move: (a) forward it to coworkers as a warning, (b) **use the Report Phishing button and don’t click anything**, (c) delete it, (d) reply *unsubscribe*. Why: reporting lets IT pull it from everyone’s inbox; forwarding spreads it.
- **M04 · hard · Business email compromise.** A vendor’s real address, headers passing, says their bank changed. What actually protects the company? (a) DMARC, (b) MFA, (c) **a callback to the number already on file plus two-person approval for payment changes**, (d) antivirus. Why: BEC was 51% of phish types in KnowBe4’s late-2026 data and needs no malware at all.
- **M05 · easy · ClickFix & pop-ups.** Microsoft calls you, unprompted, about a virus on your PC. (a) they do this when Defender detects something, (b) **Microsoft never initiates unsolicited support calls**, (c) only for enterprise customers, (d) only if you opted in.
- **M06 · medium · AI-era scams.** Which is no longer a reliable phishing tell on its own? (a) a lookalike domain, (b) **bad grammar and spelling**, (c) a mismatched link, (d) a request for gift cards. Why: generative AI writes clean English; judge the ask and the address, not the prose.

## Technical requirements

**Architecture.** Two static front ends (`/host` and `/play`) deployed to Netlify from this repo, plus the Cloudflare sync layer copied from GuessHue. The host creates a room; the room is the single source of truth for game phase, current question, timer end time, player list, and scores. Phones only ever send `join`, `answer`, `wager`, and `rankOrder`; they never compute score. The host sends `start`, `next`, `skip`, `pause`, and `settings`. Everything else is derived server-side and broadcast. Timer end is a server timestamp so every screen agrees; clients render the countdown from it.

**Answer privacy.** The question payload broadcast to phones carries options but not `answer`, `tells`, or `why`. Those are sent only in the reveal payload. Keep the full bank in the Worker or in a host-only fetch, never in the `/play` bundle.

**Data files.** `data/questions/<category>.json` (one file per category), `data/awards.json`, `data/avatars.json`, `data/profanity.json`. Write `data/SCHEMA.md` documenting every field with an example of each question type. Add a `npm run validate` script that checks every question for: required fields, exactly one correct answer (or a full order for `rank-it`), four options where required, a non-empty `why`, a difficulty tier, a known category, and no live `http(s)://` links to non-`example` domains in any href field. Fail the build if validation fails.

**Mockup renderers.** Email, header, URL, and pop-up mockups are HTML/CSS components driven by JSON. The email component must show: avatar initial, display name, address in a lighter color, Reply-To only when it differs from From, subject, External banner when flagged, body with paragraphs, buttons/links that show their href on hover (host) and in a small caption (always, since there’s no hover on a projector), and attachment chips with filename and size. Reveal mode draws numbered callout badges at the positions listed in `tells[].anchor` (a selector into the mockup: `from`, `replyTo`, `subject`, `body:2`, `link:1`, `attachment:1`, `banner`).

**Host screen.** 1920×1080 target, readable from the back of a classroom: minimum 28px body text on question content, 48px+ on answer options. QR code generated client-side. A persistent footer with the room code and join URL during every phase.

**Player screen.** Mobile-first, works on iOS Safari and Android Chrome. Fixed bottom answer area, no scrolling needed to answer. Lock answers on first tap and show a confirmation. Vibrate briefly on reveal if the API exists. Rank-it uses tap-to-order (tap items in sequence, with an undo), not drag-and-drop, because drag is unreliable on phones.

**Resilience.** Worker enforces the 24-player cap and rejects duplicate display names with a numeric suffix suggestion. Rooms expire 2 hours after last activity. Reconnect by token restores the phone’s slot and current phase. Host reload restores the room from server state. All sync messages are versioned (`v: 1`) and validated on the Worker with a small schema check; malformed messages are dropped and logged.

**Quality bar.** No framework beyond what GuessHue already uses. No build step that Netlify can’t run. Lighthouse accessibility score 90+ on both front ends. A `README.md` that explains how to run locally, how to add a question, and how to run a game, in that order. Commit after each of these milestones and tag them: `m1-lobby`, `m2-phish-or-legit`, `m3-all-types`, `m4-scoring-awards`, `m5-polish`.

**Build order.** (1) Lobby, join, reconnect, host settings. (2) `phish-or-legit` end to end with the email renderer, reveal callouts, and the leaderboard. (3) The other seven types. (4) Scoring constants, stats tracking, Final Catch wager, awards ceremony. (5) Sound effects (original, royalty-free or synthesized with the Web Audio API), transitions, fish-themed visual polish, validation script, `DEPLOY.md`. Stop and show me the result at the end of each step before starting the next.

## Rules for generating more questions

After the 36 seed questions work end to end, grow the bank to **120 questions**: 15 per category, split roughly 40% easy, 35% medium, 25% hard, with at least 30% of `phish-or-legit` items being **legit** so the Paranoid strategy doesn’t win. Put the new questions in a separate `data/questions/generated/` folder, flagged `"reviewed": false`, so I can read them before they go live; the game only loads `reviewed: true` items unless the host enables *Include unreviewed* in settings.

When writing new questions, follow these rules without exception:

1. **One lesson per question.** The `why` is one or two sentences a non-technical adult can repeat to a coworker. No jargon without a plain-English gloss.
2. **The correct answer must match current, mainstream guidance** from Microsoft, CISA, NIST, or the FBI’s IC3. If two experts could reasonably disagree, the question is out. Never teach that any single header check, banner, padlock, or MFA method is a guarantee.
3. **Every distractor is wrong for a reason the reveal can name.** No joke options that nobody would pick; a professional audience notices padding.
4. **Keep the fictional universe.** Bluegrass Freight, its cast, its vendors. Real brands appear only as the thing being impersonated (Microsoft, DocuSign, Amazon, PayPal, LinkedIn, Zoom, Teams), and only by name in text. No real logos, no real people, no real phone numbers, no real malicious domains; invent lookalikes.
5. **Lean on what actually gets clicked.** Internal-sounding topics (HR, IT, payroll, benefits, policy acknowledgements, shared documents) dominate real click rates, so most email questions should sound internal, not like a Nigerian prince. Vary the hook: urgency, authority, curiosity, helpfulness, fear, reward.
6. **Hard means process, not trivia.** Hard questions should be ones where the email, page, or caller is flawless and the only defense is a habit: verify out-of-band, never enter a code you didn’t generate, never paste into Run, report fast, follow the payment-change procedure.
7. **Fun is in the writing, not in the lesson.** Characters can be dry, the CEO can be perpetually “boarding a plane,” the help desk can be weary. The security advice is always played straight.
8. **No shaming language anywhere** in prompts, reveals, or awards. Roast-mode award names are teasing, their descriptions are kind, and nothing ever implies a player would be fired.
9. **Date-stamp claims.** If a `why` cites a statistic, put the year in it and add the URL to the question’s `source` field so I can replace it when it goes stale.
10. Run `npm run validate` after generating; fix every failure before reporting back.

## Sources used for the seed bank

- [Splunk: Unveiling fake CAPTCHA / ClickFix campaigns](https://splunk.com/en_us/blog/security/unveiling-fake-captcha-clickfix-attacks.html)
- [CybelAngel: How ClickFix uses fake CAPTCHAs](https://cybelangel.com/fr/blog/how-clickfix-uses-fake-captchas-to-compromise-users/) — ESET H1 2026 ClickFix figures
- [CrowdStrike: How ClickFix attacks work](https://www.crowdstrike.com/en-us/blog/how-clickfix-attacks-work-and-how-to-stop-them/)
- [Malwarebytes: Fake Google and Cloudflare verification pages](https://www.malwarebytes.com/?p=431960)
- [Microsoft Learn: Tech support scams](https://learn.microsoft.com/defender-endpoint/malware/support-scams) and [Microsoft: Avoid tech support scams](https://support.microsoft.com/en-US/security/avoid-tech-support-scams)
- [Unit 42: Spring Ring Teams vishing campaigns](https://unit42.paloaltonetworks.com/spring-ring-voice-phishing-campaigns/) and [Microsoft: Help on the line](https://microsoft.com/en-us/security/blog/2026/03/16/help-on-the-line-how-a-microsoft-teams-support-call-led-to-compromise)
- [Barracuda: Device-code phishing uses a real login page](https://blog.barracuda.com/2026/11/02/device-code-phishing-real-login-page) and [PhishingBox: device code phishing rose 15x in 2026](https://www.phishingbox.com/news/post/device-code-phishing-oauth-authorization-mfa-bypass)
- [Microsoft: Email threat landscape Q1 2026](https://microsoft.com/en-us/security/blog/2026/04/30/email-threat-landscape-q1-2026-trends-and-insights), [Q2 2026](https://microsoft.com/en-us/security/blog/2026/07/23/email-threat-landscape-q2-2026-trends-and-insights), [Q3 2026](https://microsoft.com/en-us/security/blog/2026/11/05/email-threat-landscape-q3-2026-trends-and-insights) — QR code and CAPTCHA-gated phishing volumes
- [KnowBe4 Q4 2025 phishing simulation roundup](https://www.knowbe4.com/press/knowbe4-releases-q4-2025-phishing-trends-report-highlighting-the-power-of-personalized-attacks) — HR/internal lures, domain spoofing in \~90% of top-clicked tests
- [KnowBe4 Phishing Threat Trends Vol. 8](https://www.knowbe4.com/press/knowbe4-report-reveals-cybercriminals-abandoning-spray-and-pray-scams-as-spear-phishing-rises-41) — BEC share of phish types
- [Dashlane: MFA methods compared](https://www.dashlane.com/blog/mfa-methods-compared) and [The Register: passkeys and phishing-resistant MFA](https://www.theregister.com/2025/12/06/multifactor_authentication_passkeys/)
- [Sendmarc: How to read email headers](https://sendmarc.com/dmarc/how-to-read-email-headers/) and [Adaptive Security: phishing email headers](https://www.adaptivesecurity.com/blog/phishing-email-headers)
- [Mimecast: BEC examples](https://www.mimecast.com/en/content/business-email-compromise/) and [IC3: BEC and payroll diversion](https://www.ic3.gov/PSA/2019/PSA190910)
