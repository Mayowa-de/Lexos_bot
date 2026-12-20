# Lexos Bot

A small WhatsApp helper for one business number. It does two things:

- When you turn **away mode** on, or the current time is **outside business hours**, people who message you in a **private chat** get one friendly note that you are not online and will reply later.
- When someone uses **@all** (or mentions the whole group) the bot sends **your phone** a short summary: which group, who sent it, and the message text. It goes to ntfy, Telegram and/or WhatsApp, whichever you set up (see "@all alerts" below).

The bot stays linked through WhatsApp Web (Baileys). It is not the official Meta Cloud API.

## Layout

```text
src/
  index.ts                     starts the dashboard and WhatsApp
  app.ts                       Express routes
  config/env.ts                reads .env and rejects bad values
  domain/availability.ts       away mode + business hours
  domain/mentions.ts           decides what counts as @all, and builds the summary
  domain/messageText.ts        pulls text and mentions out of a WhatsApp message
  services/availability.service.ts
  db/mongo.ts                  shared MongoDB connection (only when MONGODB_URI is set)
  store/docStore.ts            saves small JSON documents in MongoDB or DATA_DIR
  store/ownerStatus.store.ts   away mode
  store/replyCooldown.store.ts remembers who already got an away reply
  whatsapp/connection.ts       QR code, login, reconnect
  whatsapp/authState.ts        WhatsApp login stored in MongoDB or auth/
  services/pushAlert.service.ts  ntfy and Telegram alerts
  services/keepAlive.service.ts  keeps a free Render service awake
  whatsapp/inbound.ts          chooses away-reply vs @all alert
  whatsapp/autoReply.ts        sends the away message
  whatsapp/mentionNotify.ts    sends the summary to every alert channel
  whatsapp/groups.ts           group name and member list
  http/                        dashboard, health, and /api
public/dashboard.html          away toggle and QR code
```

If a behavior looks wrong, start in the file that owns that rule:

| What went wrong | Look here |
| --- | --- |
| Replied while you were open, or stayed silent while closed | `src/domain/availability.ts` |
| Away toggle did not stick | `src/store/ownerStatus.store.ts` and `src/http/routes/status.route.ts` |
| Missed an @all, or alerted on a normal mention | `src/domain/mentions.ts` |
| Summary text looks wrong | `src/domain/mentions.ts` |
| Private chat never got a reply | `src/whatsapp/inbound.ts` then `src/whatsapp/autoReply.ts` |
| Owner did not get the summary | the "@all alerts" section below, then `src/whatsapp/mentionNotify.ts` |
| Had to scan the QR code again after a restart | `MONGODB_URI`, then `src/whatsapp/authState.ts` |
| QR code or disconnects | `src/whatsapp/connection.ts` |
| The app will not boot | `src/config/env.ts` |

`npm test` checks the hour rules, @all detection, and message reading without logging into WhatsApp.

## Run

Use Node.js 20 or newer.

```powershell
cd $HOME\Lexos_bot
copy .env.example .env
npm install
npm run dev
```

Edit `.env` before you rely on it:

- `OWNER_PHONE` is your WhatsApp number, with the country code. It is used for the login pairing code and, unless `ALERT_PHONE` is set, for WhatsApp copies of @all summaries.
- `API_KEY` protects the dashboard buttons and `/api`.
- `TIMEZONE`, `BUSINESS_DAYS`, `BUSINESS_OPEN`, and `BUSINESS_CLOSE` decide when you are treated as offline. Closing time is not included. If close is earlier than open (for example `18:00` to `02:00`), the window crosses midnight.
- `AWAY_MESSAGE` is the private-chat reply.
- `COOLDOWN_MINUTES` stops the bot from answering the same person again until that many minutes pass.

Open `http://localhost:3000`, enter the API key, and scan the QR code from **WhatsApp → Linked devices → Link a device**. The same code is printed in the terminal. The session is stored in `auth/`, or in MongoDB when `MONGODB_URI` is set.

Away mode is saved in `data/owner-status.json` (or MongoDB). You can also set it without the page:

```powershell
curl.exe -X POST http://localhost:3000/api/away -H "content-type: application/json" -H "x-api-key: change-me" -d "{\"away\":true}"
```

`GET /health` only checks that the process is up. `GET /api/status` needs the API key.

Production-style start, after `npm run build`:

```powershell
npm start
```

Keep this process running on a machine you control. The `auth/` folder is a full login for the linked WhatsApp account. Do not commit `.env` or `auth/`, and do not expose port 3000 on the public internet unless you put your own access control in front of it.

## MongoDB storage (needed on Render)

Render's free web services have no persistent disk: every restart, sleep or
redeploy starts from a clean copy of your repository, so the `auth/` folder
(the WhatsApp login) and `data/` (away mode, meetings) are lost and you have to
scan the QR code again. Set `MONGODB_URI` and the bot keeps all of that in
MongoDB instead:

- `whatsapp_auth` collection: the WhatsApp login (creds and signal keys).
- `app_state` collection: `owner-status` (away mode) and `meetings`.

A free MongoDB Atlas M0 cluster is enough. In Atlas, create a database user and
allow network access from `0.0.0.0/0` (Render's free plan has no fixed outbound
IP), then copy the `mongodb+srv://...` connection string into `MONGODB_URI`.

Moving an existing login: if MongoDB has no login yet and the `auth/` folder
has one, the bot copies the folder into MongoDB on start. So you can run the bot
once on your computer with `MONGODB_URI` set, stop it, and deploy; Render then
uses the same login without a new QR code. Existing `data/*.json` files are read
the same way until the first change is saved to MongoDB.

If WhatsApp logs the bot out, the saved login is deleted automatically and the
dashboard shows a new QR code.

## @all alerts

WhatsApp does **not** notify you about messages sent from your own account,
even into your own "Message yourself" chat. If the bot is linked to the same
number as `OWNER_PHONE`, a WhatsApp summary would arrive silently. Set up at
least one of these:

- **ntfy (free, no account):** install the ntfy app, subscribe to a long,
  hard-to-guess topic name, and set `NTFY_TOPIC` to that name. Anyone who knows
  the topic can read it, so treat it like a password. For a self-hosted or
  protected server also set `NTFY_URL` and `NTFY_TOKEN`.
- **Telegram:** create a bot with @BotFather, send it any message, read your chat
  id from `https://api.telegram.org/bot<token>/getUpdates`, then set
  `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID`.
- **Another WhatsApp number:** set `ALERT_PHONE` to a number other than the one
  the bot is linked to.

When the WhatsApp target is the bot's own number and a push channel is set, the
silent WhatsApp copy is skipped. If nothing else is set, the bot still writes to
your own chat and logs a warning. @all messages that arrived while the bot was
offline are still alerted, marked "delivered late", up to
`MENTION_MAX_AGE_MINUTES` (default 360).

## Deploying on Render (free plan)

- Build command: `npm ci && npm run build`. Start command: `npm start`.
- Environment: everything from `.env.example`, including `MONGODB_URI` and an
  alert channel. Do not commit `.env` or `auth/`.
- A free service spins down after 15 minutes without incoming HTTP requests;
  the WhatsApp connection is outgoing and does not count. While asleep the bot
  receives nothing. The bot pings its own `RENDER_EXTERNAL_URL/health` every
  `KEEP_ALIVE_MINUTES` (default 10) to stay awake. An outside monitor (for
  example UptimeRobot hitting `/health` every 5–10 minutes) is a good backup.
  Running all month uses about 744 of the 750 free instance hours, so this
  works only for one always-on free service per workspace.
- During a deploy Render briefly runs the old and new instance together. If
  WhatsApp reports the session was opened elsewhere, the bot waits 60 seconds
  before trying again instead of fighting the other copy, and it closes the
  socket cleanly on shutdown.

## Behavior worth knowing

- Automatic replies go to **private chats only**. Group messages do not get the away text.
- The account is unavailable when away mode is on **or** the clock is outside business hours.
- The linked device does not force your WhatsApp presence to "online".
- An @all is either the words `@all` / `@everyone`, or a mention of every other member of the group.
- The summary is the message itself, with mention tokens removed and long text shortened. It does not call an AI model.
- Messages the bot itself sends are ignored, and messages older than two minutes get no replies so a reconnect does not answer a backlog. Only the @all alert still runs for those.

## KJV Bible verses

The bot uses [Bible-API.com](https://bible-api.com/) without an API key.
Set these values in `.env` and restart the bot.

```env
BIBLE_API_URL=https://bible-api.com/
BIBLE_TRANSLATION=kjv
```

In a private chat or group, send `!bible John 3:16` or
`@bible John 3:16`. Use `!bible` for help. Full English book names and
three-character book IDs are supported. Same-chapter ranges such as `!bible John 3:16-19` are supported, up to 20 verses per request.
Normal away replies and group mention alerts continue to work for other messages.
Successful lookups are cached for one hour. Network access is required for new lookups.
The public API has rate limits and does not guarantee uptime.

## Help and group meetings

Send `!help` in a private chat or group for the bot guide.

In the group where you want the announcement, send
`!meet 2027-01-15 14:30 Weekly planning`. The bot announces the meeting
and posts a reminder in that group 30 minutes before it starts. If you
schedule it less than 30 minutes ahead, the reminder is posted on the next
timer check. Use `!meet list` to see upcoming meetings in the group.

Times use the `TIMEZONE` setting in `.env` and 24-hour clock format.
Meetings are stored in `DATA_DIR/meetings.json`, or MongoDB when `MONGODB_URI` is set. The bot must be running
and connected to post reminders. After a restart it resumes pending reminders
for meetings that have not started. These are local alarms and do not
create Google Calendar events. Group posts do not individually tag members.
