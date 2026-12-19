# How a question is written

Every question lives in one file per category in `data/questions/`:

| File | Category |
| --- | --- |
| `email.json` | Email phishing |
| `headers-urls.json` | Headers & URLs |
| `clickfix.json` | ClickFix & pop-ups |
| `bec.json` | Business email compromise |
| `vishing.json` | Teams, voice & vishing |
| `mfa.json` | MFA & passwords |
| `physical.json` | Physical & workplace |
| `ai.json` | AI-era scams |
| `smishing.json` | Texts & smishing |
| `ransomware.json` | Ransomware & malware |

Each file is a list: `[ {question}, {question}, … ]`. An empty file is just `[]`.
Questions written by a script (or an AI) go in `data/questions/generated/`, in a file
with the same name, and start with `"reviewed": false` (see below).

After any change, run:

```bash
npm run validate
```

It checks every question and names the file, the question and what to fix. The
build runs it too, so a broken question can never reach the live site.

## The fields

| Field | Needed? | What it is |
| --- | --- | --- |
| `id` | yes | A short, unique name: letters, digits and dashes, like `P09` or `C04`. Never reuse one. |
| `type` | yes | One of the eight types below. |
| `difficulty` | yes | `easy`, `medium` or `hard`. Difficulty is about the **tell**, not the topic: easy has two or more obvious tells, medium has one subtle tell, hard has no visible tell at all (only a good habit saves you). |
| `category` | yes | The category, the same as the file's name (`email`, `bec` …). |
| `timerSeconds` | yes | The answer time, 10 to 120. Each type has a usual time (below). The lobby's timer setting scales it: 30 s in the lobby uses this number as it is. |
| `prompt` | no | The one line the phones show. Leave it out to use the type's usual line. 90 characters at most. |
| `content` | yes | What the host screen shows. Which parts depend on the type (below). |
| `options` | most types | Exactly five answers, in order: the first is `a`, then `b`, `c`, `d`, `e` (rank-it has four items, `a` to `d`). The game shuffles them on screen, so write them in any order. Left out for phish-or-legit. |
| `answer` | yes | `"phishing"` or `"legit"` for phish-or-legit; one letter (`"b"`) for the five-option types; all four letters in the right order for rank-it (`["b", "d", "a", "c"]`). |
| `deadWrong` | five-option types | The letter of the **dead wrong** option: the choice that would do real damage. Picking it costs points (below). Never the same as `answer`. Left out for phish-or-legit and rank-it. |
| `tells` | phish-or-legit and spot-the-tell (any type may have them) | The numbered callouts the reveal draws on the mock-up: `{ "anchor": "replyTo", "text": "Replies go to Gmail…" }`. For a phishing email these are the red flags; for a legit one, the reasons it checks out; for which-url, one per address. |
| `why` | yes | One or two sentences a non-technical person can repeat to a coworker. No jargon without a plain-English gloss. |
| `source` | no | An `https://` address for any statistic in `why`, so it can be checked and updated. `null` if there is none. |
| `discuss` | yes, in practice | One to three **discussion points**, shown on the host remote after the reveal when the lobby's Discussion points switch is on (never on the big screen or the phones): short, open questions for the instructor to put to the room. See [Discussion points](#discussion-points). |
| `reviewed` | generated questions | `false` until a person has checked the question. The game leaves unreviewed questions out unless the lobby says otherwise. Set it to `true` (or delete the field) once checked. |
| `stages` | no (scenarios only) | Makes the scenario a **story**: one or two more parts after it. See [Stories](#stories-scenarios-in-parts). |
| `impostor` | no (which-url and multiple-choice) | `true` for a “which one is the fake?” question. It has no `deadWrong`. See [Pick the impostor](#pick-the-impostor). |

## Five options, and the dead wrong one

Every type where the players pick one answer (spot-the-tell, header-hunt,
which-url, pop-up, scenario and multiple-choice) has **five options**:

- **one best answer**: the one a security-minded coworker would pick;
- **one dead wrong answer** (`deadWrong`): the choice that would do real
  damage, like calling the number on a fake virus warning, reading out a
  Quick Assist code, or concluding "it passed every check, so it's safe";
- **three in between**: partly right or partly wrong. They're plausible, but
  not the best move.

Scoring: the best answer earns the usual points. The in-between answers earn
nothing and end the player's streak. The dead wrong answer **costs half the
question's value**: −500 on an easy question, −750 on a medium one, −1,000 on a
hard one, and a score can go below zero. On purpose, nothing in the game
warns about it or names it: the only sign is the points a player loses.

Writing the options:

- **Keep them short and plain**: a few words each, about the same length. The
  right answer must not stand out by being the longest or the most detailed.
  Put the detail (the exact keys to press, the steps after) in `why`.
- **No jokes and no giveaways.** "Restart and hope" or "Run it: it's just
  Chrome" tell the player it's wrong. Every option should sound like
  something a real person might do.
- Vary the dead wrong one's wording, so players can't learn a pattern (not
  always "Nothing: …").

Phish-or-legit (a yes-or-no call), rank-it (an order, not a pick) and impostor
questions (no fake is worse to pick than another) have no dead wrong answer.

## No live links, anywhere

Mock-ups imitate real lures, so they show lookalike addresses. Those must never
be live links: not in the game, and not in these files either (someone
ctrl-clicking one in an editor would land on a lookalike site).

- **Write every real-looking web address "defanged"**: `hxxps://docusign-esign-portal[.]com/view/8812`,
  with `hxxp` for `http` and `[.]` for each dot. That means link `href`s, a
  pop-up's `address`, a picture's `address` or `link`, and every which-url option (`login[.]microsoftonline[.]com`).
  The game turns it back into the normal address, as plain text only.
- **Email addresses are written as they are** (`fromAddress`, `replyTo`, header
  lines): an editor doesn't turn them into links you could open by accident.
- **The `example.com` family is the exception**: `https://example.com/...`,
  `example.net`, `example.org` and anything ending in `.example` are reserved for
  examples and can be written normally.
- The game never draws a link. Buttons and links in an email are drawn as text,
  with where they really go written underneath.
- No HTML, no `<a href>`, no scripts in any text. Everything is shown as plain text.

`npm run validate` refuses a live address and prints the defanged form to paste in.

## Anchors: where a callout points

| Anchor | Points at |
| --- | --- |
| `from` | The sender's name and address |
| `replyTo` | The Reply-To line (only drawn when it differs from From) |
| `subject` | The subject line |
| `sent` | When it arrived |
| `banner` | The yellow "outside your organization" banner (needs `"external": true`) |
| `body:1`, `body:2` … | A paragraph of the body, counted from 1 |
| `link:1` … | A button or link, counted from 1 |
| `attachment:1` … | An attachment chip |
| `qr` | The QR code |
| `quote` | The quoted earlier message |
| `setup` | The line of context above the mock-up |
| `header:1` … | A raw header line (header-hunt) |
| `popup` | The pop-up (pop-up questions) |
| `scenario` | The story card (scenario questions) |
| `question` | The written-out question (multiple-choice) |
| `screen` | The question's screen, all of it (needs `content.screen`) |
| `screen:link`, `screen:from` … | One part of the screen: see [Phish-or-legit on a screen](#phish-or-legit-on-a-screen) for the parts of each look |
| `option:a` … `option:e` | One of the options (which-url gives each address a callout) |
| `line:1` … | A line of a pop-up, counted from 1 |
| `address` | A pop-up's address bar (needs `address` in the pop-up) |

## The email

Used by phish-or-legit and spot-the-tell, and optionally by any other type.

| Field | Needed? | What it is |
| --- | --- | --- |
| `fromName` | yes | The display name, "Microsoft 365 Team" |
| `fromAddress` | yes | The real address, drawn lighter beside the name |
| `replyTo` | no | Drawn only when it differs from `fromAddress` |
| `to` | no | Usually `you@<company>.com` |
| `sent` | no | As a mail client shows it: "Friday 4:52 PM" |
| `subject` | yes | |
| `external` | no | `true` draws the "This message came from outside your organization" banner |
| `body` | yes | A list of paragraphs. A line break inside a paragraph is written `\n` |
| `links` | no | Buttons and links: `{ "text": "Review document", "href": "hxxps://lookalike[.]com/x", "style": "button" }` (`"style": "link"` draws underlined text) |
| `attachments` | no | `{ "name": "ACH_Change_Form.pdf", "size": "212 KB" }` |
| `qr` | no | `{}` or `{ "caption": "Scan to re-register" }`. Drawn as a picture that can't be scanned |
| `quote` | no | An earlier message under a reply: `{ "from": "You", "sent": "Tuesday 10:05 AM", "text": "…" }` |

No real logos, ever: the mock-up is a plain, generic mail client.

## The eight types, with an example of each

All eight are played. Each example below is a real question from the bank.

### phish-or-legit (usually 30 s)

An email (or a text, a chat, a sign-in page…: see [Phish-or-legit on a screen](#phish-or-legit-on-a-screen)); the phones show **Phishing** and **Legit** (plus "Report it anyway"). No options, no dead wrong answer.

```json
{
  "id": "P05",
  "type": "phish-or-legit",
  "difficulty": "medium",
  "category": "bec",
  "timerSeconds": 30,
  "content": {
    "email": {
      "fromName": "Dana Whitlock",
      "fromAddress": "dana.whitlock@bluegrassfreight.com",
      "replyTo": "dana.whitlock.ceo@gmail.com",
      "to": "you@bluegrassfreight.com",
      "sent": "Friday 4:52 PM",
      "subject": "Quick favor",
      "body": ["Are you at your desk? I’m in a meeting and can’t talk. Need you to handle something discreetly.", "Dana"]
    }
  },
  "answer": "phishing",
  "tells": [
    { "anchor": "replyTo", "text": "Replies go to a Gmail address. A spoofed From with an outside Reply-To is the classic CEO-fraud setup." }
  ],
  "why": "The “can’t talk” line exists to stop you from verifying by phone.",
  "source": null
}
```

### spot-the-tell (usually 30 s)

An email that is phishing; the five options name possible red flags, and the answer is the strongest one. Players see “What’s the biggest red flag?”.

```json
{
  "id": "S01",
  "type": "spot-the-tell",
  "difficulty": "easy",
  "category": "email",
  "timerSeconds": 30,
  "content": {
    "setup": "You haven’t ordered a laptop.",
    "email": {
      "fromName": "Amazon.com",
      "fromAddress": "orders@amazon-orders-center.com",
      "to": "you@bluegrassfreight.com",
      "sent": "Today 2:47 AM",
      "subject": "Your order #112-4471902: 15-inch laptop, $1,249.00",
      "body": [
        "Dear Customer,",
        "Thank you for your order. Your 15-inch laptop ($1,249.00) will ship today to the address on file.",
        "If you did not place this order, cancel it within 24 hours to avoid being charged."
      ],
      "links": [{ "text": "Cancel order", "href": "hxxp://amzn-cancel[.]ru/c/7781", "style": "button" }]
    }
  },
  "options": [
    "The greeting is generic",
    "The sender’s domain isn’t amazon.com",
    "The price is high",
    "It arrived in the middle of the night",
    "Nothing: the order details look real"
  ],
  "answer": "b",
  "deadWrong": "e",
  "tells": [
    { "anchor": "from", "text": "amazon-orders-center.com isn’t amazon.com. Anyone can register a name like that." },
    { "anchor": "body:1", "text": "“Dear Customer” is a tell too, just a weaker one." },
    { "anchor": "link:1", "text": "The cancel button goes to a .ru address, over plain http." }
  ],
  "why": "The generic greeting is a tell too, but the domain is proof.",
  "source": null
}
```

### header-hunt (usually 45 s)

Raw header lines; the options are mostly header lines, and the answer is the one that shows it’s fake. Players see “Which header line is the red flag?”.

```json
{
  "id": "H01",
  "type": "header-hunt",
  "difficulty": "easy",
  "category": "headers-urls",
  "timerSeconds": 45,
  "content": {
    "setup": "An email from “Microsoft Security” lands in your inbox. These are its headers:",
    "headers": [
      "From: \"Microsoft Security\" <security@bluegrassfreight.com>",
      "Return-Path: <bounce@mailer.notify-center.ru>",
      "Received: from 203.0.113.44",
      "Authentication-Results: spf=fail smtp.mailfrom=bluegrassfreight.com; dkim=none; dmarc=fail action=none header.from=bluegrassfreight.com"
    ]
  },
  "options": ["The From line", "The Return-Path line", "The Received line", "The Authentication-Results line", "None: it’s from our own domain"],
  "answer": "d",
  "deadWrong": "e",
  "tells": [
    { "anchor": "header:1", "text": "It claims to come from our own domain. Anyone can type that." },
    { "anchor": "header:2", "text": "Bounces go to a .ru address: odd, but not proof on its own." },
    { "anchor": "header:4", "text": "SPF and DMARC both fail for our own domain: our mail servers didn’t send this." }
  ],
  "why": "SPF fail plus DMARC fail for our own domain means our mail servers did not send it.",
  "source": null
}
```

### which-url (usually 25 s)

Five addresses, one real. Write the addresses defanged in `options` too, and give each one a callout (`option:a` …) saying who really owns it.

```json
{
  "id": "U01",
  "type": "which-url",
  "difficulty": "easy",
  "category": "headers-urls",
  "timerSeconds": 25,
  "prompt": "Which is the real Microsoft sign-in?",
  "content": { "setup": "You want to sign in to your work Microsoft 365 account. Which address is real?" },
  "options": [
    "login-microsoftonline[.]com",
    "login[.]microsoftonline[.]com",
    "login[.]microsoftonline[.]co",
    "login[.]microsoft0nline[.]com",
    "login[.]microsoftonline[.]com[.]verify-account[.]info"
  ],
  "answer": "b",
  "deadWrong": "e",
  "tells": [
    { "anchor": "option:a", "text": "The hyphen makes this a different site: login-microsoftonline.com." },
    { "anchor": "option:b", "text": "The real one: microsoftonline.com, with “login” in front." },
    { "anchor": "option:c", "text": "It ends in .co, not .com: a different site." },
    { "anchor": "option:d", "text": "A zero where the O should be." },
    { "anchor": "option:e", "text": "The real address, then more: verify-account.info owns this one." }
  ],
  "why": "Read the address from the right: the name just before the .com is who owns the site. Starting with the real address proves nothing.",
  "source": null
}
```

### pop-up (usually 30 s)

A pop-up, fake CAPTCHA, browser locker or update banner; the options are what to do next.
`style` is `locker`, `captcha`, `update` or `dialog`; `address` is the browser's address bar (defanged).

```json
{
  "id": "C02",
  "type": "pop-up",
  "difficulty": "medium",
  "category": "clickfix",
  "timerSeconds": 30,
  "content": {
    "setup": "A site you open for a shipping quote shows a security check before it lets you in:",
    "popup": {
      "style": "captcha",
      "title": "Verify you are human",
      "lines": ["Step 1: press Win+R", "Step 2: press Ctrl+V", "Step 3: press Enter"],
      "buttons": ["I’m not a robot"],
      "address": "hxxps://cdn-verify-check[.]com/human"
    }
  },
  "options": [
    "Follow the three steps",
    "Close the tab and report it",
    "Try a different browser",
    "Paste it into Notepad to read it",
    "Refresh the page and try again"
  ],
  "answer": "b",
  "deadWrong": "a",
  "tells": [
    { "anchor": "line:1", "text": "Win+R opens the Run box. No real check ever needs it." },
    { "anchor": "line:2", "text": "Ctrl+V pastes a command the page already put on your clipboard." }
  ],
  "why": "No real verification asks you to open Run, Terminal or PowerShell. The page already put a command on your clipboard, so pasting it into Notepad still means handling live malware. ClickFix was the second most common attack in ESET’s H1 2026 data.",
  "source": "https://cybelangel.com/fr/blog/how-clickfix-uses-fake-captchas-to-compromise-users/"
}
```

### scenario (usually 40 s)

A short story card (two to four sentences); the options are possible next steps.

```json
{
  "id": "N05",
  "type": "scenario",
  "difficulty": "medium",
  "category": "mfa",
  "timerSeconds": 40,
  "content": { "scenario": "At 11:40 PM your phone gets five Authenticator approval prompts in a row. You are not signing in." },
  "options": [
    "Approve one to make it stop",
    "Deny them and report it now",
    "Ignore them until morning",
    "Turn your phone off",
    "Deny them and go back to sleep"
  ],
  "answer": "b",
  "deadWrong": "a",
  "why": "Someone already has your password and is hoping you’ll tap Approve to make the noise stop. Deny, report it now and change your password from a trusted device, so IT can lock them out tonight.",
  "source": null
}
```

### rank-it (usually 45 s)

Four items to put in order, most to least secure (or whatever the prompt says).
The answer lists all four letters from first to last. Change the `prompt` for
other orders, and write it as an instruction: `"Put the steps in order"` turns
it into an **order of operations** question (the four steps after you spot a
fake invoice), `"Rank from best to worst"` ranks four responses. Partial credit: a quarter of
the points for each item in the right place. No dead wrong answer.

```json
{
  "id": "R01",
  "type": "rank-it",
  "difficulty": "medium",
  "category": "mfa",
  "timerSeconds": 45,
  "content": { "question": "Rank these sign-in checks from most to least secure." },
  "options": [
    "SMS text code",
    "Authenticator push with number matching",
    "FIDO2 security key or device-bound passkey",
    "Authenticator 6-digit code (TOTP)"
  ],
  "answer": ["c", "b", "d", "a"],
  "why": "Only the key or passkey is phishing-resistant: a proxy phishing site relays codes and push approvals in real time. SMS can also be stolen by SIM swapping, and NIST has restricted it since 2017.",
  "source": "https://www.dashlane.com/blog/mfa-methods-compared"
}
```

### multiple-choice (usually 20 s)

A written-out question and five answers. When `prompt` is left out, the question itself is the line on the phones.

```json
{
  "id": "M03",
  "type": "multiple-choice",
  "difficulty": "easy",
  "category": "email",
  "timerSeconds": 20,
  "content": { "question": "You think an email is a phish. What’s your first move?" },
  "options": [
    "Forward it to coworkers as a warning",
    "Use the Report Phishing button",
    "Delete it and move on",
    "Reply and ask if it’s real",
    "Click the link to see where it goes"
  ],
  "answer": "b",
  "deadWrong": "e",
  "why": "Reporting lets IT pull it from everyone’s inbox. Forwarding spreads it, replying tells the sender your address works, and clicking is what they want.",
  "source": null
}
```

## Your own company

Questions are set at a made-up company, **Bluegrass Freight**
(`bluegrassfreight.com`), and a host can set them at their own company in the
lobby. The game then rewrites every question as it's dealt, so Bluegrass
Freight may only appear in these forms (each one has a counterpart for any
company):

| Write | At the host’s company (say yourcompany.com, “Your Company”) |
| --- | --- |
| `Bluegrass Freight` (or `Bluegrass Freight Co.`) | the company’s name |
| `bluegrassfreight.com`, also defanged `bluegrassfreight[.]com` | its domain |
| `bluegrassfreight.co` / `bluegrassfreight.net` (a lookalike ending) | another ending: `.co` for a `.com` company (otherwise `.com`), and `.net` (`.org` for a `.net` company) |
| anything else around the name: `bluegrassfreight-portal.com`, `mfa-setup-bluegrassfreight.com`, `bluegrassfreight.sharepoint.com` | the same around the company’s name |
| `bluegrassfreigth` (the h and t swapped), and `“freigth”` on its own | the company’s name with its last two different letters swapped; write “the h and the t are swapped” to name them |
| `Bluegrass2026` (a password made from the name) | the name’s first word, then the digits |
| “ends in .co, not .com”, in a question with a `.co` lookalike | its two endings |

Anything else (`BluegrassFreight`, `Bluegrass` on its own, “the t and the h”)
is refused by `npm run validate`, which tries every question at two test
companies and checks nothing still says Bluegrass and every callout still
points at its text. People’s names and other companies are left alone.

## Discussion points

`discuss` holds one to three short questions (160 characters at most each)
for the instructor to put to the room after the reveal. Only the host remote
shows them, so the instructor reads them out; the big screen and the phones
just say it's time to talk. Every question in the
bank has two; a question without any just goes straight on. They're open
questions, not quiz questions: nobody scores, and there's no right answer.

- Ask about the room's own experience ("Has a message like this reached
  you?"), the organization's own process ("Where would you find the real
  number?", "Who would you tell?") or the pressure the lure uses ("What would
  make you hurry here?").
- Keep them kind. Never ask who fell for it; ask what would make it easier to
  say so.
- No links or addresses, live or defanged, and no new facts: the lesson is in
  `why`.

```json
"discuss": [
  "Where is “the number on file” kept here, and who keeps it up to date?",
  "A callback can feel rude to a vendor. How could we make it feel normal?"
]
```

For a story, put `discuss` on the question itself (not in a stage), about the
whole story: it's shown after the last part.

## Stories, pictures and impostors

### Stories (scenarios in parts)

A scenario can carry `stages`: one or two more parts (so a story has two or
three parts in all). They're played back to back, each as its own question
with its own five options, answer, dead wrong option and `why`. Each part's
`scenario` picks up as if the player made the right move in the part before.
A stage may have its own `prompt`; leave it out for the usual one.

A story is dealt whole, inside one round, and a round holds one story at
most. The **Final Catch** prefers a hard story nobody has played yet: its
earlier parts come first, then the wagers, then its last part. Keep the
story's `id` to 21 characters at most (the later parts are given the id plus
`-p2`, `-p3`); don't end any other id with `-p` and a number.

```json
{
  "id": "PH-ST1",
  "type": "scenario",
  "difficulty": "hard",
  "category": "physical",
  "timerSeconds": 40,
  "content": { "scenario": "Someone with a real-looking Bluegrass Freight badge and a laptop bag asks you to badge them into the server room. Theirs “isn’t set up for that door yet,” they say, and they name your IT manager." },
  "options": ["Badge them in; they named your manager", "Ask to see their badge up close", "Call your IT manager to check", "Let them in and stay with them", "Ask which team they’re on"],
  "answer": "c",
  "deadWrong": "a",
  "why": "A badge can be faked and a manager’s name is easy to learn. A quick call to the person they named settles it, and a real coworker won’t mind waiting.",
  "source": null,
  "stages": [
    {
      "scenario": "Your IT manager has never heard of them. When you hang up, the visitor is already walking off toward the stairs.",
      "options": ["Tell security where they went", "Follow them and ask them to stop", "Let it go, since they’re leaving", "Post a warning in the team chat", "Email facilities about it later"],
      "answer": "a",
      "deadWrong": "c",
      "why": "Someone who tried for the server room may try another door on the way out. Security can find them; following them yourself isn’t safe or needed."
    }
  ]
}
```

### Picture answers

A multiple-choice question can show five small pictures instead of five lines
of text: `content.pictures`, one per option and in the same order. The
`options` become the pictures' short names (the phones' buttons and the
reveal's list), so keep them to a few words, like `"Dana: at your desk?"`. A
picture has a `look` and that look's fields:

| `look` | Fields | Drawn as |
| --- | --- | --- |
| `text` | `from` (a name, or a made-up number ending 555-0100 to 555-0199), `text`, `link` (optional, defanged; with or without `hxxps://` in front) | A text message on a phone; `link` is drawn underlined under the message, as text only |
| `inbox` | `from`, `subject`, `preview` (optional), `time` (optional) | One row of an inbox |
| `signin` | `address` (defanged, like `hxxps://login[.]microsoftonline[.]com/`), `title`, `note` (optional) | A sign-in page in a browser window |
| `chat` | `name`, `org` (optional), `external` (optional, `true` or `false`), `text`, `link` (optional, defanged) | A Teams chat request; `external: true` adds the External label |
| `call` | `name`, `number` (made up: it must end 555-0100 to 555-0199), `label` (optional, “Incoming call” if left out) | An incoming call on a phone, with Decline and Accept |
| `approval` | `title`, `account`, `note` (optional) | A sign-in approval on a phone, with Deny and Approve |
| `prompt` | `address` (optional, defanged), `title`, `note` (optional), `lines` (one to four), `buttons` (optional) | A box in a browser asking for something: a permission, an add-on, an app's access. `lines` are what it asks for, as a list |

A callout points at a picture with `option:` and its letter (`"option:c"`).
Picture questions usually get 30 seconds rather than 20, for the reading.
A phone number written anywhere in a picture must be a made-up one (ending
555-0100 to 555-0199): `npm run validate` refuses any other.

### Example screens: show what the question is about

A question that talks about something on a screen (“the padlock in the
address bar”, “the External label”, “a call from our office number”) has to
show it: players in a test group couldn't answer the padlock question with
nothing to look at. `content.screen` is one picture, any look from the table
above, drawn big under the question. `point` rings the part the question
means, with a gentle pulse, while the question is up:

| `look` | `point` | Rings |
| --- | --- | --- |
| `signin` | `"padlock"` | The padlock in the address bar (only drawn for an https address) |
| `chat` | `"external"` | The External label (needs `"external": true`) |
| `call` | `"caller"` | The name and number caller ID shows |
| `prompt` | `"lines"` | The list of what it asks for |

A screen goes on multiple-choice and rank-it questions (not with `pictures`),
and on phish-or-legit in place of the email (below).
A multiple-choice question with a screen lists its five options beside the
timer, like a pop-up question; a rank-it keeps its four items under it. The
company in a screen is rewritten for your own company like everywhere else.
The checks (`npm test`) fail if a multiple-choice or rank-it question
mentions a padlock, an address bar, a label, a banner, a button or “this
page” with nothing on screen to look at.

```json
"content": {
  "question": "The padlock in the address bar means:",
  "screen": {
    "look": "signin",
    "address": "https://account.example.com/sign-in",
    "title": "Sign in",
    "note": "Use your email and password",
    "point": "padlock"
  }
}
```

### Phish-or-legit on a screen

Phishing doesn't only come by email. A phish-or-legit question can show a
screen in place of the email: a text message, a Teams chat, a sign-in page,
a sign-in approval, an inbox row or a permissions prompt (any look but `call`:
caller ID alone can't show whether a call is phishing). It has `content.screen`
and no `content.email`, and its screen rings nothing (no `point`: that would
point at the answer before anyone gives it). A `setup` line above it often
does the work: “You aren’t signing in to anything.”

Its tells point at the parts of the screen, `screen:` and the part's name:

| `look` | Parts a tell can point at |
| --- | --- |
| `text` | `screen:from`, `screen:text`, `screen:link` |
| `chat` | `screen:name`, `screen:org`, `screen:external`, `screen:text`, `screen:link` |
| `signin` | `screen:address`, `screen:title`, `screen:note` |
| `approval` | `screen:title`, `screen:account`, `screen:note` |
| `inbox` | `screen:from`, `screen:subject`, `screen:preview` |
| `prompt` | `screen:address`, `screen:title`, `screen:note`, `screen:lines`, `screen:buttons` |

A part the screen leaves out (a text with no `link`, a chat that isn't
External) can't be pointed at. (`screen:caller` and `screen:label` exist for a
call on a multiple-choice question.)

```json
{
  "id": "SM-P12",
  "type": "phish-or-legit",
  "difficulty": "medium",
  "category": "smishing",
  "timerSeconds": 30,
  "content": {
    "screen": {
      "look": "text",
      "from": "Bluegrass Freight HR",
      "text": "Open enrollment closes TONIGHT. Pick your 2027 benefits now or you’ll be left with no coverage:",
      "link": "hxxps://bluegrassfreight[.]co/benefits"
    }
  },
  "answer": "phishing",
  "tells": [
    { "anchor": "screen:link", "text": "It ends in .co, not .com." },
    { "anchor": "screen:text", "text": "A deadline and a scary result, to hurry you." }
  ],
  "why": "One missing letter is easy to miss on a phone, where links are small. Go to benefits the way you always do, not through a text."
}
```

### Pick the impostor

`"impostor": true` on a which-url or multiple-choice question makes it “which
one is fake?”: four ordinary things and one impostor. It has **no**
`deadWrong` (every wrong pick is the same mistake: trusting the fake). Its
usual phone line is “Which one is fake?”. It pairs well with pictures:

```json
{
  "id": "BEC-I01",
  "type": "multiple-choice",
  "difficulty": "easy",
  "category": "bec",
  "timerSeconds": 30,
  "content": {
    "question": "Your inbox this morning. Which email is fake?",
    "pictures": [
      { "look": "inbox", "from": "ServiceDesk", "subject": "Ticket #51022 closed: printer fixed", "time": "8:02 AM" },
      { "look": "inbox", "from": "Priya Natarajan", "subject": "Benefits fair is Thursday", "time": "8:15 AM" },
      { "look": "inbox", "from": "Dana Whitlock", "subject": "Are you at your desk?", "preview": "Need a quick favor. I’m in meetings all day, so email only…", "time": "8:21 AM" },
      { "look": "inbox", "from": "Tom Garza", "subject": "Invoice #2317 attached", "time": "8:40 AM" },
      { "look": "inbox", "from": "Teams", "subject": "You were mentioned in Dock Schedule", "time": "9:03 AM" }
    ]
  },
  "options": ["ServiceDesk: ticket closed", "Priya: benefits fair", "Dana: at your desk?", "Tom: invoice attached", "Teams: you were mentioned"],
  "answer": "c",
  "impostor": true,
  "tells": [{ "anchor": "option:c", "text": "“Email only,” a rush, and gift cards: the CEO-fraud script." }],
  "why": "The gift-card ask and the “email only” line give it away: both keep you from checking. The others are routine and ask for nothing risky.",
  "source": null
}
```

## The awards file (`data/awards.json`)

Not a question file, but it lives here too. It has two lists:

```json
{
  "awards": [
    {
      "id": "big-catch",
      "name": "The Big Catch",
      "description": "The top score in the room. The phishers will need better bait.",
      "roast": false
    }
  ],
  "fallbacks": [
    { "id": "solid-citizen", "name": "Solid Citizen", "description": "Steady and sensible. Every team needs one." }
  ]
}
```

| Field | What it is |
| :--- | :--- |
| `id` | Which rule picks the winner (`big-catch`, `human-firewall`, … `fashionably-late`). Don’t change it, and don’t remove an award: rename it instead |
| `name` | The title shown on the big screen and the winner’s phone. Change freely |
| `description` | One kind sentence under the name, read out at the ceremony |
| `roast` | `true` for the teasing awards, which only appear when Roast mode is on |
| `fallbacks` | Titles for anyone left without an award, given out in this order (any number of them, at least one). Someone who joined partway through can get one too, so don’t say “all game” |

The order of `awards` is the order they’re decided in: an earlier award goes
first, and someone who already has one is skipped for the rest.
`npm run validate` checks this file along with the questions.
