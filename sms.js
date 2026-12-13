// Sends SMS through Twilio's REST API (no SDK needed).
// If Twilio settings are missing, runs in "dry run" mode: messages are printed
// to the server console instead of being sent — handy for testing.

const { TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM, TWILIO_MESSAGING_SERVICE_SID } = process.env;

export const DRY_RUN = !(TWILIO_ACCOUNT_SID && TWILIO_AUTH_TOKEN && (TWILIO_FROM || TWILIO_MESSAGING_SERVICE_SID));

export async function sendSms(to, body) {
  if (DRY_RUN) {
    console.log(`\n[DRY RUN] SMS -> ${to}\n${body}\n`);
    return { ok: true, dry: true };
  }
  const params = new URLSearchParams({ To: to, Body: body });
  if (TWILIO_MESSAGING_SERVICE_SID) params.set('MessagingServiceSid', TWILIO_MESSAGING_SERVICE_SID);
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
