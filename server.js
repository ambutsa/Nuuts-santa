import express from 'express';
import crypto from 'node:crypto';
import { sendSms, DRY_RUN } from './sms.js';
import { groups, save, findByAdmin, findMember } from './store.js';

const app = express();
app.use(express.urlencoded({ extended: true, limit: '50kb' }));
const PORT = process.env.PORT || 3000;
const BASE_URL = (process.env.BASE_URL || `http://localhost:${PORT}`).replace(/\/$/, '');

// ---------- helpers ----------
const token = () => crypto.randomBytes(18).toString('base64url');
const id = () => crypto.randomBytes(6).toString('hex');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const arr = v => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
const clip = (s, n) => String(s ?? '').trim().slice(0, n);

// Mongolian numbers: 8 digits -> +976XXXXXXXX. Anything else must already be international.
function normPhone(p) {
  let d = String(p || '').replace(/[^\d+]/g, '');
  if (/^\d{8}$/.test(d)) d = '+976' + d;
  else if (/^976\d{8}$/.test(d)) d = '+' + d;
  else if (/^00\d+$/.test(d)) d = '+' + d.slice(2);
  return /^\+\d{8,15}$/.test(d) ? d : null;
}

// Every person gives to the next one in a shuffled circle: nobody gets themselves.
function derange(ids) {
  const a = [...ids];
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  const map = {};
  a.forEach((x, i) => (map[x] = a[(i + 1) % a.length]));
  return map;
}

const memberLink = m => `${BASE_URL}/m/${m.token}`;
const byId = (g, mid) => g.members.find(m => m.id === mid);
const giverOf = (g, mid) => g.members.find(m => g.pairs?.[m.id] === mid);

// ---------- SMS texts (Mongolian) ----------
function inviteText(g, m) {
  return `Сайн байна уу, ${m.name}! 🎄\n"${g.name}" нууц Санта бүлэгт нэмэгдлээ.\nХүслийн жагсаалтаа энд бичээрэй:\n${memberLink(m)}`;
}
function drawText(g, m) {
  const r = byId(g, g.pairs[m.id]);
  const lines = [
    `Сайн байна уу, ${m.name}! 🎄`,
    `"${g.name}" бүлгийн сугалаа гарлаа.`,
    `Таны бэлэг өгөх хүн: ${r.name}`,
  ];
  if (g.budget) lines.push(`Төсөв: ${g.budget}`);
  if (g.date) lines.push(`Бэлэг солилцох өдөр: ${g.date}`);
  lines.push(r.wish ? `${r.name}-ийн хүслийн жагсаалт: ${r.wish}` : `${r.name} хүслийн жагсаалтаа оруулбал танд мессежээр ирнэ.`);
  lines.push(`Өөрийн хүслийн жагсаалт: ${memberLink(m)}`);
  lines.push('Хэнд ч битгий хэлээрэй! 🤫');
  return lines.join('\n');
}
function wishText(g, giver, r) {
  return `Сайн байна уу, ${giver.name}! 🎁\nТаны бэлэг өгөх хүн ${r.name} хүслийн жагсаалтаа шинэчиллээ:\n${r.wish || '(хоосон)'}\n\n"${g.name}"`;
}

// ---------- page layout ----------
const CSS = `
:root{color-scheme:light dark;--bg:light-dark(#fff,#140607);--ink:light-dark(#1b0b0c,#fbeeee);--red:#c8102e;--red2:light-dark(#a00d25,#ef4f68);--green:#0b6b3a;--gold:#f4c430;--line:light-dark(#ead3d5,#3a1d20);--card:light-dark(#fff7f7,#200b0d);--mut:light-dark(#6d5557,#c7a9ac)}
*{box-sizing:border-box;min-width:0}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 Rubik,system-ui,sans-serif}
h1,h2{font-family:Unbounded,Rubik,sans-serif;line-height:1.1;margin:0}
h2{font-size:clamp(20px,4vw,26px);margin-bottom:10px}
header{background:var(--red);color:#fff}
header .w{padding-block:26px}
header h1{font-size:clamp(28px,6vw,44px)}
header p{margin:8px 0 0;opacity:.95}
header a{color:#fff}
.w{max-width:860px;margin:0 auto;padding:0 18px}
section{padding-block:24px;border-bottom:1px solid var(--line)}
label{display:block;font-weight:500;font-size:14px;margin-bottom:4px}
input,textarea{width:100%;min-height:44px;padding:10px 12px;border:2px solid var(--line);border-radius:10px;background:var(--bg);color:var(--ink);font:inherit;font-size:16px}
textarea{min-height:130px}
button{min-height:44px;border:0;border-radius:10px;padding:0 18px;font:inherit;font-weight:700;cursor:pointer;background:var(--red);color:#fff}
button.alt{background:transparent;color:var(--ink);border:2px solid var(--line)}
button.green{background:var(--green)}
button.small{min-height:36px;padding:0 12px;font-size:14px}
:focus-visible{outline:3px solid var(--gold);outline-offset:2px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px}
.row{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-top:14px}
.mrow{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr) auto;gap:10px;align-items:end;margin-top:10px}
.list{display:grid;gap:8px}
.item{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:10px;align-items:center;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:10px 14px}
.item b{display:block}
.mut{color:var(--mut);font-size:14px}
.ok{color:var(--green);font-weight:700}
.bad{color:var(--red2);font-weight:700}
.flash{background:light-dark(#e6f4ec,#0d2a1b);border-left:5px solid var(--green);padding:12px 14px;border-radius:8px;margin-top:18px}
.flash.err{background:light-dark(#fdecee,#2d0e12);border-color:var(--red)}
.note{background:light-dark(#fff4d1,#2b2208);border-radius:10px;padding:12px 14px;font-size:15px}
.big{font-family:Unbounded,Rubik,sans-serif;font-size:clamp(26px,6vw,40px);color:var(--red2);margin:6px 0}
.wish{white-space:pre-wrap;background:var(--card);border:1px solid var(--line);border-radius:10px;padding:12px 14px}
@media(max-width:560px){.mrow{grid-template-columns:1fr}.item{grid-template-columns:1fr}}
@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}
`;

function page(title, body, { sub = '', flash = '', err = '' } = {}) {
  return `<!DOCTYPE html><html lang="mn"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>${esc(title)} · Нууц Санта</title>
<link href="https://fonts.googleapis.com/css2?family=Unbounded:wght@700;800&family=Rubik:wght@400;500;700&display=swap" rel="stylesheet">
<style>${CSS}</style></head><body>
<header><div class="w"><h1>${esc(title)}</h1>${sub ? `<p>${sub}</p>` : ''}</div></header>
<main class="w">
${flash ? `<div class="flash" role="status">${esc(flash)}</div>` : ''}
${err ? `<div class="flash err" role="alert">${esc(err)}</div>` : ''}
${body}
</main>
${DRY_RUN ? `<p class="w mut" style="padding-block:20px">Туршилтын горим: SMS жинхэнээр илгээгдэхгүй, серверийн консол дээр харагдана.</p>` : ''}
</body></html>`;
}

const FLASH = {
  created: 'Бүлэг үүслээ! Энэ хуудасны холбоосыг хадгалаарай. Зөвхөн та л үүнийг удирдана.',
  invited: 'Урилгын мессежүүд илгээгдлээ.',
  drawn: 'Сугалаа гарч, хүн бүрт мессеж илгээгдлээ!',
  resent: 'Мессеж дахин илгээгдлээ.',
  added: 'Оролцогч нэмэгдлээ.',
  removed: 'Оролцогч хасагдлаа.',
  saved: 'Хүслийн жагсаалт хадгалагдлаа.',
  savedSent: 'Хадгалагдлаа! Таны нууц Сантад мессежээр илгээгдлээ.',
  savedWait: 'Хадгалагдлаа. Саяхан илгээсэн тул 1 минутын дараа дахин хадгалж Сантадаа илгээнэ үү.',
};

// ---------- validation ----------
function checkMembers(list) {
  if (list.length < 3) return 'Дор хаяж 3 оролцогч хэрэгтэй.';
  for (const m of list) {
    if (!m.name) return 'Нэр хоосон байна.';
    if (!m.phone) return `${m.name}-ийн утасны дугаар буруу байна. 8 оронтой дугаар эсвэл +-ээр эхэлсэн олон улсын дугаар оруулна уу.`;
  }
  const names = list.map(m => m.name.toLowerCase());
  if (new Set(names).size !== names.length) return 'Ижил нэртэй хүмүүс байна. Овгийн эхний үсгийг нэмж ялгана уу.';
  const phones = list.map(m => m.phone);
  if (new Set(phones).size !== phones.length) return 'Нэг утасны дугаар хоёр удаа орсон байна.';
  return null;
}

// ---------- routes: create ----------
function createForm(v = {}, err = '') {
  const rows = v.rows?.length ? v.rows : [{}, {}, {}];
  const row = (r = {}) => `<div class="mrow">
<div><label>Нэр</label><input name="mname[]" value="${esc(r.name)}" placeholder="Нэр" maxlength="40"></div>
<div><label>Утасны дугаар</label><input name="mphone[]" value="${esc(r.phone)}" type="tel" inputmode="tel" placeholder="9911 2233" maxlength="20"></div>
<button type="button" class="alt small" onclick="this.parentElement.remove()">Хасах</button></div>`;
  return page('Нууц Санта', `
<section><form method="post" action="/groups">
<h2>Бүлэг үүсгэх</h2>
<div class="grid">
<div><label for="g">Бүлгийн нэр</label><input id="g" name="name" required maxlength="60" value="${esc(v.name)}" placeholder="Жишээ: Ажлын баг 2026"></div>
<div><label for="b">Бэлгийн төсөв</label><input id="b" name="budget" maxlength="40" value="${esc(v.budget)}" placeholder="Жишээ: 50,000₮"></div>
<div><label for="d">Бэлэг солилцох өдөр</label><input id="d" name="date" maxlength="40" value="${esc(v.date)}" placeholder="Жишээ: 12-р сарын 25"></div>
</div>
<h2 style="margin-top:24px">Оролцогчид</h2>
<p class="mut">Хүн бүрийн нэр, утасны дугаарыг оруулна (өөрийгөө оролцох бол өөрийгөө ч нэм). 8 оронтой дугаарт +976 автоматаар нэмэгдэнэ.</p>
<div id="rows">${rows.map(row).join('')}</div>
<template id="tpl">${row()}</template>
<div class="row">
<button type="button" class="alt" onclick="document.getElementById('rows').append(document.getElementById('tpl').content.cloneNode(true))">+ Оролцогч нэмэх</button>
<button type="submit">Бүлэг үүсгэх</button>
</div>
</form></section>`, { sub: 'Сугалаагаа татаад хүн бүрийн утас руу автоматаар мессеж илгээнэ. Хэн хэнд бэлэг өгөхийг хэн ч, зохион байгуулагч ч мэдэхгүй.', err });
}

app.get('/', (req, res) => res.send(createForm()));

app.post('/groups', (req, res) => {
  const names = arr(req.body.mname), phones = arr(req.body.mphone);
  const raw = names.map((n, i) => ({ name: clip(n, 40), phone: clip(phones[i], 20) })).filter(r => r.name || r.phone);
  const v = { name: clip(req.body.name, 60), budget: clip(req.body.budget, 40), date: clip(req.body.date, 40), rows: raw };
  if (!v.name) return res.status(400).send(createForm(v, 'Бүлгийн нэрээ оруулна уу.'));
  const members = raw.map(r => ({ name: r.name, phone: normPhone(r.phone) }));
  const err = checkMembers(members);
  if (err) return res.status(400).send(createForm(v, err));
  const g = {
    id: id(), adminToken: token(), name: v.name, budget: v.budget, date: v.date, createdAt: Date.now(),
    members: members.map(m => ({ id: id(), token: token(), name: m.name, phone: m.phone, wish: '', status: {} })),
    pairs: null,
  };
  groups()[g.id] = g;
  save();
  res.redirect(`/admin/${g.adminToken}?f=created`);
});

// ---------- routes: organizer ----------
function adminGroup(req, res) {
  const g = findByAdmin(req.params.t);
  if (!g) { res.status(404).send(page('Олдсонгүй', '<section><p>Энэ холбоос буруу байна.</p></section>')); return null; }
  return g;
}

const statusLine = s => !s ? '<span class="mut">Илгээгээгүй</span>'
  : s.ok ? `<span class="ok">✓ Илгээсэн</span>` : `<span class="bad">✗ Алдаа: ${esc(s.error)}</span>`;

app.get('/admin/:t', (req, res) => {
  const g = adminGroup(req, res); if (!g) return;
  const base = `/admin/${esc(g.adminToken)}`;
  const info = [g.budget && `Төсөв: ${esc(g.budget)}`, g.date && `Өдөр: ${esc(g.date)}`].filter(Boolean).join(' · ');
  let body;
  if (!g.pairs) {
    body = `
<section><h2>Оролцогчид (${g.members.length})</h2>
<div class="list">${g.members.map(m => `<div class="item"><div><b>${esc(m.name)}</b>
<span class="mut">${esc(m.phone)} · ${m.wish ? 'Хүслийн жагсаалт бичсэн' : 'Хүслийн жагсаалт хоосон'} · Урилга: ${statusLine(m.status.invite)}</span></div>
<form method="post" action="${base}/remove/${esc(m.id)}"><button class="alt small" ${g.members.length <= 3 ? 'disabled title="Дор хаяж 3 хүн"' : ''}>Хасах</button></form></div>`).join('')}</div>
<form method="post" action="${base}/add" class="mrow">
<div><label for="an">Нэр</label><input id="an" name="name" required maxlength="40"></div>
<div><label for="ap">Утасны дугаар</label><input id="ap" name="phone" required type="tel" inputmode="tel" maxlength="20"></div>
<button class="alt">+ Нэмэх</button></form>
</section>
<section><h2>Алхам 1 (заавал биш): Урилга илгээх</h2>
<p>Хүн бүрт өөрийн хувийн холбоос бүхий мессеж очно. Тэд сугалаа гарахаас өмнө хүслийн жагсаалтаа бичвэл сугалааны мессежтэй хамт Сантад нь очно.</p>
<form method="post" action="${base}/invite"><button class="alt">Урилга илгээх</button></form>
</section>
<section><h2>Алхам 2: Сугалаа татах</h2>
<p>Систем хэн хэнд бэлэг өгөхийг санамсаргүй сонгоод хүн бүрийн утас руу мессеж илгээнэ. Хэн ч өөртөө таарахгүй. Таны дэлгэц дээр хослолууд харагдахгүй.</p>
<form method="post" action="${base}/draw" onsubmit="return this.dataset.ok==='1'||(this.dataset.ok='1',this.querySelector('button').textContent='Итгэлтэй байна уу? Дахин дарна уу',false)">
<button>Сугалаа татаж мессеж илгээх</button></form>
</section>`;
  } else {
    const done = g.members.filter(m => m.status.draw?.ok).length;
    body = `
<section><h2>Сугалаа гарсан 🎁</h2>
<p>${done} / ${g.members.length} хүнд мессеж амжилттай очсон. Хэн хэнд бэлэг өгөх нь нууц.</p>
<div class="list">${g.members.map(m => `<div class="item"><div><b>${esc(m.name)}</b>
<span class="mut">${esc(m.phone)} · ${statusLine(m.status.draw)} · ${m.wish ? 'Хүслийн жагсаалттай' : 'Хүслийн жагсаалтгүй'}</span></div>
<form method="post" action="${base}/resend/${esc(m.id)}"><button class="alt small">Дахин илгээх</button></form></div>`).join('')}</div>
<p class="mut" style="margin-top:14px">Хэрэв хэн нэгэн мессеж аваагүй бол дугаарыг шалгаад «Дахин илгээх» дарна уу. Хүн бүр мессеж дэх холбоосоор орж хүслийн жагсаалтаа шинэчлэх боломжтой. Шинэчилсэн жагсаалт нь Сантад нь автоматаар илгээгдэнэ.</p>
</section>`;
  }
  res.send(page(g.name, body + `<section><div class="note">Энэ хуудасны холбоосыг хадгалж аваарай. Энэ бол зохион байгуулагчийн нууц холбоос. Бусдад бүү өг.</div></section>`,
    { sub: info, flash: FLASH[req.query.f] || '', err: req.query.e ? clip(req.query.e, 200) : '' }));
});

app.post('/admin/:t/add', (req, res) => {
  const g = adminGroup(req, res); if (!g) return;
  const base = `/admin/${g.adminToken}`;
  if (g.pairs) return res.redirect(base);
  const m = { name: clip(req.body.name, 40), phone: normPhone(req.body.phone) };
  const err = checkMembers([...g.members, m]);
  if (err) return res.redirect(`${base}?e=${encodeURIComponent(err)}`);
  g.members.push({ id: id(), token: token(), name: m.name, phone: m.phone, wish: '', status: {} });
  save();
  res.redirect(`${base}?f=added`);
});

app.post('/admin/:t/remove/:mid', (req, res) => {
  const g = adminGroup(req, res); if (!g) return;
  const base = `/admin/${g.adminToken}`;
  if (!g.pairs && g.members.length > 3) { g.members = g.members.filter(m => m.id !== req.params.mid); save(); }
  res.redirect(`${base}?f=removed`);
});

app.post('/admin/:t/invite', async (req, res) => {
  const g = adminGroup(req, res); if (!g) return;
  for (const m of g.members) m.status.invite = await sendSms(m.phone, inviteText(g, m));
  save();
  res.redirect(`/admin/${g.adminToken}?f=invited`);
});

app.post('/admin/:t/draw', async (req, res) => {
  const g = adminGroup(req, res); if (!g) return;
  if (!g.pairs) {
    g.pairs = derange(g.members.map(m => m.id));
    g.drawnAt = Date.now();
    save();
    for (const m of g.members) m.status.draw = await sendSms(m.phone, drawText(g, m));
    for (const m of g.members) m.wishSent = m.wish; // already included in the draw texts
    save();
  }
  res.redirect(`/admin/${g.adminToken}?f=drawn`);
});

app.post('/admin/:t/resend/:mid', async (req, res) => {
  const g = adminGroup(req, res); if (!g) return;
  const m = byId(g, req.params.mid);
  if (g.pairs && m) { m.status.draw = await sendSms(m.phone, drawText(g, m)); save(); }
  res.redirect(`/admin/${g.adminToken}?f=resent`);
});

// ---------- routes: participant ----------
app.get('/m/:t', (req, res) => {
  const found = findMember(req.params.t);
  if (!found) return res.status(404).send(page('Олдсонгүй', '<section><p>Энэ холбоос буруу байна.</p></section>'));
  const { group: g, member: m } = found;
  const r = g.pairs ? byId(g, g.pairs[m.id]) : null;
  const info = [g.budget && `Төсөв: ${esc(g.budget)}`, g.date && `Өдөр: ${esc(g.date)}`].filter(Boolean).join(' · ');
  const body = `
${r ? `<section><h2>Таны бэлэг өгөх хүн</h2><p class="big">${esc(r.name)}</p>
<p class="mut">${esc(r.name)}-ийн хүслийн жагсаалт:</p>
<div class="wish">${r.wish ? esc(r.wish) : 'Одоогоор хоосон. Бичвэл танд мессежээр ирнэ.'}</div></section>`
  : `<section><p class="note">Сугалаа хараахан гараагүй байна. Гармагц таны утас руу мессеж очно.</p></section>`}
<section><form method="post" action="/m/${esc(m.token)}">
<h2>Миний хүслийн жагсаалт</h2>
<p class="mut">Юу авмаар байгаагаа бичээрэй. ${g.pairs ? 'Хадгалахад таны нууц Сантад мессежээр очно.' : 'Сугалаа гарахад таны нууц Сантад мессежээр очно.'}</p>
<label for="w">Хүслийн жагсаалт</label>
<textarea id="w" name="wish" maxlength="600" placeholder="Жишээ: ном, дулаан бээлий, кофены аяга">${esc(m.wish)}</textarea>
<div class="row"><button class="green">${g.pairs ? 'Хадгалаад Сантадаа илгээх' : 'Хадгалах'}</button></div>
</form></section>`;
  res.send(page(`Сайн уу, ${m.name}!`, body, { sub: `${esc(g.name)}${info ? ' · ' + info : ''}`, flash: FLASH[req.query.f] || '' }));
});

app.post('/m/:t', async (req, res) => {
  const found = findMember(req.params.t);
  if (!found) return res.status(404).send(page('Олдсонгүй', '<section><p>Энэ холбоос буруу байна.</p></section>'));
  const { group: g, member: m } = found;
  const wish = clip(req.body.wish, 600);
  m.wish = wish;
  let f = 'saved';
  // Send if the Santa hasn't yet received this exact version of the list.
  if (g.pairs && wish !== (m.wishSent ?? null)) {
    const now = Date.now();
    if (m.lastWishSms && now - m.lastWishSms < 60_000) f = 'savedWait';
    else {
      const giver = giverOf(g, m.id);
      m.status.wish = await sendSms(giver.phone, wishText(g, giver, m));
      m.lastWishSms = now;
      if (m.status.wish.ok) { m.wishSent = wish; f = 'savedSent'; }
    }
  }
  save();
  res.redirect(`/m/${m.token}?f=${f}`);
});

app.listen(PORT, () => {
  console.log(`Нууц Санта running on ${BASE_URL}${DRY_RUN ? '  (DRY RUN: SMS printed to console)' : ''}`);
});
