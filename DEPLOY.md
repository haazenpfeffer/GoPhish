# Deploying Gone Phishin’

This is the whole setup, start to finish, written for someone who knows their
way around Windows admin but hasn’t used Netlify or Cloudflare before. Budget
about 20 minutes the first time.

## What runs where

Gone Phishin’ copies the hosting layout of GuessHue, Non-Standard Units and
Short Term Melody exactly. There is **no server of our own** and **no
Cloudflare Worker or database**:

| Piece | Where it runs | What it does |
| :--- | :--- | :--- |
| The website (host screen at `/`, phones at `/play`) | Netlify, as static files | Everything you see. The host screen’s browser *is* the game server: it holds the scores and the answer key. |
| The join “mailbox” (`netlify/functions/room.mts`) | Netlify Functions + Netlify Blobs | When a phone joins, it leaves a note here for the host screen and picks up the reply. After that, phones talk to the host screen directly. Also the last-resort relay. |
| The offline store (`public/sw.js`) | Each device’s browser | After one visit, keeps a copy of the game’s own files on that device (phones keep only the phone’s), so pages open fast and without a connection. Joining and playing always use the network. |
| The fast relay (TURN) | Cloudflare Realtime | For networks that block device-to-device traffic (most corporate and school Wi-Fi, and phones on mobile data), phones and the host screen both connect out to Cloudflare, which passes the traffic along. |

Netlify Functions and Blobs come with every Netlify site: there is nothing to
create for them. The only thing to set up on Cloudflare is one TURN key.

> **Why the TURN key matters here.** At home, phones and the TV share one Wi-Fi
> and connect straight to each other. In a training room the network usually
> keeps devices apart (“client isolation”), and half the room may be on mobile
> data. Without the TURN key the game still works, through the slower site
> relay, but answers take a second or two longer to land. With 24 players, set
> it up.

## 1. Put the site on Netlify

1. Sign in at [app.netlify.com](https://app.netlify.com) with your GitHub account.
2. **Add new site → Import an existing project → GitHub**, and pick the
   `GoPhish` repository. (If it isn’t listed, use the link Netlify shows to let
   it see that repository.)
3. Netlify reads `netlify.toml` from the repository, so leave the build settings
   as they are: build command `npm run build`, publish directory `dist`,
   functions directory `netlify/functions`. Click **Deploy**.
4. When the first deploy finishes, go to **Site configuration → Site details →
   Change site name** and set it to `gonephishin`, so the address is
   `https://gonephishin.netlify.app`.

From now on Netlify rebuilds and publishes the site every time `main` changes on
GitHub. A build that fails its checks (type check, or the check that the phone
page holds no answers) is not published: the previous version stays live.

## 2. Create the Cloudflare TURN key

1. Create a free account at [dash.cloudflare.com](https://dash.cloudflare.com)
   (or sign in). You don’t need to add a domain or change any DNS: TURN works
   without one.
2. In the left-hand menu, open **Realtime**, then **TURN Server**. (Cloudflare
   moves its menus around now and then. If you can’t find it, search the
   dashboard for “TURN”. It has also been listed under the name **Calls**.)
3. Click **Create** (sometimes labelled **Create TURN key** or **Create TURN
   App**), give it a name such as `gone-phishin`, and confirm.
4. Cloudflare now shows two values. Copy both somewhere safe for the next step:
   - **Turn Token ID**: a long string of letters and numbers.
   - **API Token**: another long string. **Cloudflare shows it only once.** If
     you lose it, delete the key and create a new one.

Treat the API Token like a password: never paste it into the code, a chat, an
email or a ticket. It goes only into Netlify, in the next step.

## 3. Give the key to Netlify

In Netlify: **Site configuration → Environment variables → Add a variable →
Add a single variable**. Add these (scope: all; same value for every deploy
context is fine):

| Key | Value | Required? |
| :--- | :--- | :--- |
| `CLOUDFLARE_TURN_KEY_ID` | the **Turn Token ID** | Yes, for the fast relay |
| `CLOUDFLARE_TURN_API_TOKEN` | the **API Token** (tick “Contains secret values”) | Yes, for the fast relay |
| `CLOUDFLARE_TURN_DAILY_PASSES` | a whole number, e.g. `300` | Optional (default 150) |

Then **Deploys → Trigger deploy → Deploy site**, so the function picks up the
new values.

These values stay on Netlify’s side: the join function uses them to ask
Cloudflare for a short-lived pass (2 hours) each time a device needs one, and
hands out only that pass. The key itself never reaches a browser.

## 4. Check it works

1. Open `https://gonephishin.netlify.app` on the presenter’s computer.
2. Look at the strip along the bottom of the screen. If it says **“Fast relay
   not set up”**, Netlify hasn’t got the two values (check the spelling of the
   keys, then redeploy). **“Fast relay keys refused”** means the values are
   there but Cloudflare rejected them: copy them again, or create a new key.
   No warning at all means the fast relay is ready.
3. Join from a phone on **mobile data** (Wi-Fi off), by scanning the QR code.
   It should say “You’re in” within a few seconds.

## Costs and limits

- **Netlify:** the free plan covers this comfortably. Each phone checks the
  mailbox every second or so only while it is joining; after that it talks to
  the host screen directly (or through Cloudflare).
- **Cloudflare TURN:** Cloudflare gives a large free monthly allowance of
  relayed data (1,000 GB when this was written: check Cloudflare’s Realtime
  pricing page for today’s figure) and charges per GB beyond it. A
  session of 24 phones relays a few megabytes in total, because the game sends
  small text messages, not video. Cloudflare has no spending cap of its own, so
  the game limits itself: each pass lasts 2 hours, a room gets at most 48
  passes (two per phone), and the whole site hands out at most
  `CLOUDFLARE_TURN_DAILY_PASSES` per day (default 150: about six full rooms). When the day’s passes run
  out, phones fall back to the slower site relay until midnight UTC.
- To switch the fast relay off, delete the two variables in Netlify and
  redeploy, or delete the key in Cloudflare.

## Running it on your own computer

See the README’s “Run it locally” section. Locally, the join mailbox runs inside
the development server and keeps everything in memory, so no Netlify or
Cloudflare account is needed. (The fast relay isn’t available locally; phones
on the same Wi-Fi as your computer connect directly.)

## Troubleshooting

| What you see | What to do |
| :--- | :--- |
| Phones are stuck on “Joining room…” | Make sure the phone opened the same address as the host screen (`gonephishin.netlify.app/play`, not a preview link). Check the bottom strip of the host screen for a fast relay warning. |
| “This room is full” on a phone | 24 phones are already in. Pair the newcomer up with someone. |
| The host screen says another tab has the room | The game was opened in a second tab or window. Close the other one, or click “Bring the game back here”. |
| Host computer restarted mid-game | Open the site again in the same browser: the game and room code come back (within 2 hours), and phones reconnect by themselves. |
| No sound from the host screen | Click anywhere on the page or press a key once (browsers start sound only after that), and check the speaker button at the top right (or press M). Then check the computer’s own volume and which speakers it is using. |
| A device still shows the old version after a deploy | It updates by itself on its next visit (or within a minute, if nobody has touched it yet). To update it now, reload the page. |
