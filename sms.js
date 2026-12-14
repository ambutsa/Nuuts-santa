// Sends SMS through Twilio's REST API (no SDK needed).
// If Twilio settings are missing, runs in "dry run" mode: messages are printed
// to the server console instead of being sent — handy for testing.

// TWILIO_SENDER_ID (optional): a name like "NuutsSanta", used as the sender for
// Mongolian (+976) numbers only. Mobicom and G-Mobile don't accept texts from
// foreign phone numbers. Every other country gets TWILIO_FROM (your number).
const { TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM, TWILIO_MESSAGING_SERVICE_SID, TWILIO_SENDER_ID } = process.env;

export const DRY_RUN = !(TWILIO_ACCOUNT_SID && TWILIO_AUTH_TOKEN && (TWILIO_FROM || TWILIO_MESSAGING_SERVICE_SID || TWILIO_SENDER_ID));

// ---------- South Korea (+82) ----------
// Korean networks only show EUC-KR characters (it has Russian Cyrillic but not
// Mongolian ө/ү), and they don't join long texts back together. So for Korea we
// swap the letters it can't show and send the text as a few short, cleanly split
// texts, with the link on its own so it never gets cut in half.
function koreaSafe(text) {
  return text
    .replace(/ө/g, 'о').replace(/Ө/g, 'О').replace(/ү/g, 'у').replace(/Ү/g, 'У')
    .replace(/₮/g, ' төг').replace(/төг/g, 'тог')
    .replace(/[^\p{L}\p{N}\p{P}\s+=$<>^`|~]/gu, '') // drop emoji and symbols
    .replace(/[ \t]+\n/g, '\n').replace(/ {2,}/g, ' ').trim();
}

// Each Korean text holds 70 non-Latin characters or 140 Latin ones.
// Leave room for the "[국제발신]" label the network adds.
function koreaChunks(text) {
  const limitFor = s => (/^[\x20-\x7E]*$/.test(s) ? 130 : 64);
  const pieces = [];
  for (const line of text.split('\n').filter(Boolean)) {
    // Put a link on its own line so it's never split.
    const parts = line.split(/(https?:\/\/\S+)/).map(s => s.trim()).filter(Boolean);
    for (const p of parts) {
      if (p.length <= limitFor(p)) { pieces.push(p); continue; }
      let cur = '';
      for (const w of p.split(' ')) {
        if ((cur + ' ' + w).trim().length > limitFor(cur + w)) { if (cur) pieces.push(cur); cur = w; }
        else cur = (cur + ' ' + w).trim();
      }
      if (cur) pieces.push(cur);
    }
  }
  // Join neighbouring pieces back together while they still fit in one text.
  // Move the link to the very end, so the short lines around it can share a text.
  const links = pieces.filter(p => /^https?:\/\//.test(p));
  const ordered = [...pieces.filter(p => !/^https?:\/\//.test(p)), ...links];
  const out = [];
  for (const p of ordered) {
    const last = out[out.length - 1];
    if (last !== undefined && !/https?:\/\//.test(last + p) && (last + '\n' + p).length <= limitFor(last + p)) out[out.length - 1] = last + '\n' + p;
    else out.push(p);
  }
  return out;
}

async function sendOne(to, body) {
  if (DRY_RUN) {
    console.log(`\n[DRY RUN] SMS -> ${to}\n${body}\n`);
    return { ok: true, dry: true };
  }
  const params = new URLSearchParams({ To: to, Body: body });
  if (TWILIO_SENDER_ID && to.startsWith('+976')) params.set('From', TWILIO_SENDER_ID);
  else if (TWILIO_MESSAGING_SERVICE_SID) params.set('MessagingServiceSid', TWILIO_MESSAGING_SERVICE_SID);
  else params.set('From', TWILIO_FROM);
  try {
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${TWILIO_ACCOUNT_SID}/Messages.json`, {
      method: 'POST',
      headers: {
        Authorization: 'Basic ' + Buffer.from(`${TWILIO_ACCOUNT_SID}:${TWILIO_AUTH_TOKEN}`).toString('base64'),
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: data.message || res.statusText };
    return { ok: true, id: data.sid };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

// G-Mobile (Mongolia) rejects long multi-part texts, so it gets short single
// texts too. Its letters are fine, so only emoji are removed.
const GMOBILE = ['+97698', '+97693', '+97697', '+97683'];
const isGmobile = to => GMOBILE.some(p => to.startsWith(p));
const noEmoji = t => t.replace(/[^\p{L}\p{N}\p{P}\p{Sc}\s+=$<>^`|~]/gu, '').replace(/[ \t]+\n/g, '\n').trim();

export async function sendSms(to, body) {
  const korea = to.startsWith('+82');
  if (!korea && !isGmobile(to)) return sendOne(to, body);
  let last = { ok: true };
  for (const part of koreaChunks(korea ? koreaSafe(body) : noEmoji(body))) {
    last = await sendOne(to, part);
    if (!last.ok) return last;
    await new Promise(r => setTimeout(r, 1500)); // keep the pieces in order
  }
  return last;
}
