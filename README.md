# Lexos Bot

A small WhatsApp helper for one business number. It does two things:

- When you turn **away mode** on, or the current time is **outside business hours**, people who message you in a **private chat** get one friendly note that you are not online and will reply later.
- When someone uses **@all** (or mentions the whole group) the bot sends **your phone** a short summary: which group, who sent it, and the message text.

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
  store/ownerStatus.store.ts   data/owner-status.json
  store/replyCooldown.store.ts remembers who already got an away reply
  whatsapp/connection.ts       QR code, login, reconnect
  whatsapp/inbound.ts          chooses away-reply vs @all alert
  whatsapp/autoReply.ts        sends the away message
  whatsapp/mentionNotify.ts    sends the summary to OWNER_PHONE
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
| Owner did not get the summary | `src/whatsapp/mentionNotify.ts` |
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

- `OWNER_PHONE` is the WhatsApp number that receives @all summaries. Include the country code.
- `API_KEY` protects the dashboard buttons and `/api`.
- `TIMEZONE`, `BUSINESS_DAYS`, `BUSINESS_OPEN`, and `BUSINESS_CLOSE` decide when you are treated as offline. Closing time is not included. If close is earlier than open (for example `18:00` to `02:00`), the window crosses midnight.
- `AWAY_MESSAGE` is the private-chat reply.
- `COOLDOWN_MINUTES` stops the bot from answering the same person again until that many minutes pass.

Open `http://localhost:3000`, enter the API key, and scan the QR code from **WhatsApp → Linked devices → Link a device**. The same code is printed in the terminal. The session is stored in `auth/`. If WhatsApp logs the bot out, delete `auth/` and scan again.

Away mode is saved in `data/owner-status.json`. You can also set it without the page:

```powershell
curl.exe -X POST http://localhost:3000/api/away -H "content-type: application/json" -H "x-api-key: change-me" -d "{\"away\":true}"
```

`GET /health` only checks that the process is up. `GET /api/status` needs the API key.

Production-style start, after `npm run build`:

```powershell
npm start
```

Keep this process running on a machine you control. The `auth/` folder is a full login for the linked WhatsApp account. Do not commit `.env` or `auth/`, and do not expose port 3000 on the public internet unless you put your own access control in front of it.

## Behavior worth knowing

- Automatic replies go to **private chats only**. Group messages do not get the away text.
- The account is unavailable when away mode is on **or** the clock is outside business hours.
- The linked device does not force your WhatsApp presence to "online".
- An @all is either the words `@all` / `@everyone`, or a mention of every other member of the group.
- The summary is the message itself, with mention tokens removed and long text shortened. It does not call an AI model.
- Messages the bot itself sends are ignored, and messages older than two minutes are ignored so a reconnect does not answer a backlog.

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
Meetings are stored in `DATA_DIR/meetings.json`. The bot must be running
and connected to post reminders. After a restart it resumes pending reminders
for meetings that have not started. These are local alarms and do not
create Google Calendar events. Group posts do not individually tag members.
