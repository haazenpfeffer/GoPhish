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
| `options` | most types | Exactly four answers, in order: the first is `a`, then `b`, `c`, `d`. The game shuffles them on screen, so write them in any order. Left out for phish-or-legit. |
| `answer` | yes | `"phishing"` or `"legit"` for phish-or-legit; one letter (`"b"`) for most types; all four letters in the right order for rank-it (`["b", "d", "a", "c"]`). |
| `tells` | phish-or-legit and spot-the-tell | The numbered callouts the reveal draws on the mock-up: `{ "anchor": "replyTo", "text": "Replies go to Gmail…" }`. For a phishing email these are the red flags; for a legit one, the reasons it checks out. |
| `why` | yes | One or two sentences a non-technical person can repeat to a coworker. No jargon without a plain-English gloss. |
| `source` | no | An `https://` address for any statistic in `why`, so it can be checked and updated. `null` if there is none. |
| `reviewed` | generated questions | `false` until a person has checked the question. The game leaves unreviewed questions out unless the lobby says otherwise. Set it to `true` (or delete the field) once checked. |

## No live links, anywhere

Mock-ups imitate real lures, so they show lookalike addresses. Those must never
be live links: not in the game, and not in these files either (someone
ctrl-clicking one in an editor would land on a lookalike site).

- **Write every real-looking address "defanged"**: `hxxps://docusign-esign-portal[.]com/view/8812`,
  with `hxxp` for `http` and `[.]` for each dot. The game turns it back into the
  normal address, as plain text only.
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
| `option:a` … | One of the four options |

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

Only **phish-or-legit** is played so far (build step 2). The game deals the other
types once their screens are built in step 3; until then they wait in the bank.

### phish-or-legit (usually 30 s)

An email; the phones show **Phishing** and **Legit** (plus "Report it anyway").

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
  "tells": [{ "anchor": "replyTo", "text": "Replies go to a Gmail address. A spoofed From with an outside Reply-To is the classic CEO-fraud setup." }],
  "why": "The “can’t talk” line exists to stop you from verifying by phone.",
  "source": null
}
```

### spot-the-tell (usually 30 s)

An email that is phishing; the four options name possible tells and the answer
is the strongest evidence.

```json
{
  "id": "T01",
  "type": "spot-the-tell",
  "difficulty": "medium",
  "category": "email",
  "timerSeconds": 30,
  "content": {
    "email": {
      "fromName": "Payroll",
      "fromAddress": "payroll@paychex-portal.example",
      "subject": "Your W-2 is ready",
      "body": ["Your W-2 for this year is ready. Sign in to download it."],
      "links": [{ "text": "Download W-2", "href": "hxxps://paychex-portal[.]example-login[.]net/w2" }]
    }
  },
  "options": ["The greeting is generic", "The link goes to a different domain than the sender", "It mentions taxes", "It was sent in January"],
  "answer": "b",
  "tells": [{ "anchor": "link:1", "text": "The button goes somewhere other than the company that supposedly sent it." }],
  "why": "Where a link really goes matters more than anything the email says.",
  "source": null
}
```

### header-hunt (usually 45 s)

Raw header lines; the options are four of them, and the answer is the one that proves it.

```json
{
  "id": "H01",
  "type": "header-hunt",
  "difficulty": "hard",
  "category": "headers-urls",
  "timerSeconds": 45,
  "content": {
    "setup": "An email “from your CEO” asks for gift cards.",
    "headers": [
      "From: \"Dana Whitlock\" <dana.whitlock@bluegrassfreight.com>",
      "Reply-To: dana.ceo.office@outlook.example",
      "Authentication-Results: spf=fail smtp.mailfrom=bluegrassfreight.com",
      "Subject: Quick favor"
    ]
  },
  "options": ["The From line", "The Reply-To line", "The spf=fail result", "The Subject line"],
  "answer": "c",
  "tells": [{ "anchor": "header:3", "text": "SPF failed: the server that sent this isn’t allowed to send for that domain." }],
  "why": "A display name can say anything; the authentication results show whether the domain really sent it.",
  "source": null
}
```

### which-url (usually 25 s)

Four addresses, one real. Write the addresses defanged in `options` too.

```json
{
  "id": "U01",
  "type": "which-url",
  "difficulty": "easy",
  "category": "headers-urls",
  "timerSeconds": 25,
  "content": { "setup": "You want to sign in to your company’s Microsoft 365." },
  "options": ["hxxps://login[.]microsoftonline[.]com", "hxxps://login-microsoftonline[.]com", "hxxps://microsoftonline[.]login-secure[.]com", "hxxps://rnicrosoftonline[.]com"],
  "answer": "a",
  "why": "Read the address from the right: the part just before .com is who owns the site.",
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
    "popup": {
      "style": "captcha",
      "title": "Verify you are human",
      "lines": ["Step 1: press Win+R", "Step 2: press Ctrl+V", "Step 3: press Enter"],
      "buttons": ["I’m not a robot"],
      "address": "hxxps://cdn-verify-check[.]com/human"
    }
  },
  "options": ["Follow the steps", "Close the tab and report it; never paste anything into Run", "Try a different browser", "Paste into Notepad first to inspect"],
  "answer": "b",
  "tells": [{ "anchor": "popup", "text": "No real check ever asks you to open Run, Terminal or PowerShell." }],
  "why": "The page already put a command on your clipboard. Pasting it anywhere means handling live malware.",
  "source": null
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
  "options": ["Approve one to make it stop", "Deny all, change your password from a trusted device, report it now", "Ignore it until morning", "Turn your phone off"],
  "answer": "b",
  "why": "Someone already has your password and is hoping you’ll tap Approve to make the noise stop.",
  "source": null
}
```

### rank-it (usually 45 s)

Four items to put in order, most to least secure (or whatever the prompt says).
The answer lists all four letters from first to last. Partial credit: a quarter of
the points for each item in the right place.

```json
{
  "id": "R01",
  "type": "rank-it",
  "difficulty": "easy",
  "category": "mfa",
  "timerSeconds": 45,
  "prompt": "Most to least secure",
  "content": { "question": "Rank these ways to sign in." },
  "options": ["Password only", "Password + text-message code", "Passkey", "Password + authenticator app with number matching"],
  "answer": ["c", "d", "b", "a"],
  "why": "A passkey can’t be phished at all; a text message can be redirected to a criminal’s phone.",
  "source": null
}
```

### multiple-choice (usually 20 s)

A written-out question and four answers.

```json
{
  "id": "M03",
  "type": "multiple-choice",
  "difficulty": "easy",
  "category": "email",
  "timerSeconds": 20,
  "content": { "question": "You think an email is a phish. What’s your first move?" },
  "options": ["Forward it to coworkers as a warning", "Use the Report Phishing button and don’t click anything", "Delete it", "Reply “unsubscribe”"],
  "answer": "b",
  "why": "Reporting lets IT pull it from everyone’s inbox; forwarding spreads it.",
  "source": null
}
```
