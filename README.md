# Нууц Санта: Secret Santa with automatic SMS (Mongolian)

The organizer creates a group with everyone's name and phone number and presses one button. The app draws names and texts each person who they're buying for. Nobody sees the matches, not even the organizer. Each text includes a private link where that person can write their wishlist. When they save it, the app texts the list to their Secret Santa automatically.

## How it works

1. **Organizer** opens the site and fills in the group name, budget, date, and each person's name and phone number. An 8-digit number gets +976 added automatically.
2. They're taken to a **private organizer page**. Bookmark it, because that link is the only way back in.
3. *(Optional)* **Send invites** (Урилга илгээх): everyone gets a text with their personal link, so they can write wishlists before the draw.
4. **Draw** (Сугалаа татах): everyone gets a text with who they're buying for, the budget, the date, that person's wishlist, and their own link.
5. Anyone can open their link later to update their wishlist. Their Santa gets a text with the new list.

The organizer page shows whether each text was delivered and has a "Resend" button. It never shows who got whom.

## 1. Try it on your computer (no texts sent)

You need [Node.js](https://nodejs.org) version 18 or newer.

```bash
npm install
npm start
```

Open http://localhost:3000. With no Twilio settings, the app runs in **test mode**: texts are printed in the terminal instead of being sent.

## 2. Set up Twilio (real texts)

1. Create an account at https://www.twilio.com.
2. In the Twilio console, copy your **Account SID** and **Auth Token**.
3. Get a sender: buy a Twilio phone number, or set up a Messaging Service / alphanumeric sender ID.
4. Check Twilio's **SMS guidelines for Mongolia** (search "Twilio Mongolia SMS guidelines"). They list which sender types are allowed and whether you need to register one. Enable Mongolia under *Messaging → Settings → Geo permissions*.
5. Send a test from the Twilio console to your own Mongolian number before using the app.

Texts cost money per message. Mongolian (Cyrillic) text uses more SMS segments than English, so one draw text usually counts as 3–4 segments. Check Twilio's pricing page for Mongolia.

## 3. Put it online

Any Node.js host works, for example [Render](https://render.com) or [Railway](https://railway.app).

1. Upload this folder to a GitHub repository, or use the host's upload option.
2. Create a new **Web Service**. Start command: `npm start`.
3. Add these **environment variables**:

| Variable | Value |
|---|---|
| `BASE_URL` | Your site's public address, e.g. `https://nuuts-santa.onrender.com`. Used in the links inside the texts. |
| `TWILIO_ACCOUNT_SID` | From the Twilio console |
| `TWILIO_AUTH_TOKEN` | From the Twilio console |
| `TWILIO_FROM` | Your Twilio number in +format, **or** leave empty and set the next one |
| `TWILIO_MESSAGING_SERVICE_SID` | Optional: use a Messaging Service instead of `TWILIO_FROM` |
| `DATA_FILE` | Optional: where to save groups, e.g. `/data/santa.json` |

4. **Keep the data:** groups are saved in a file. On Render, add a **Disk** mounted at `/data` and set `DATA_FILE=/data/santa.json`. Without a persistent disk, groups are lost every time the site restarts.

## Files

- `server.js`: the pages (all in Mongolian), drawing, and routes
- `sms.js`: sends texts through Twilio, or prints them in test mode
- `store.js`: saves groups to a JSON file

## Notes

- Nobody is ever matched with themselves.
- Once names are drawn, the group is locked so the draw can't be redone by accident. Make a new group to start over.
- To stop spam, a wishlist text to the same Santa is sent at most once a minute. Saving again after a minute sends the latest version.
- Links are long random codes. Anyone who has someone's personal link can see who that person is buying for, so tell people not to share their link.
