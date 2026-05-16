// pre-generate.mjs
// We the People: A Constitution Series
//
// COMMANDS:
//   node pre-generate.mjs                      → generate missing images for all books, build all HTML
//   node pre-generate.mjs book1                → generate missing images for book1, rebuild book1.html + index.html
//   node pre-generate.mjs book1 ch07           → regenerate book1 ch07 image only, rebuild book1.html
//   node pre-generate.mjs --build-only         → rebuild all HTML, skip image generation
//   node pre-generate.mjs book1 --build-only   → rebuild book1.html only, skip image generation
//
// ADD A CHAPTER:
//   1. Add a chapter object to data/book1.json (see existing chapters for format)
//   2. Run: node pre-generate.mjs book1
//   3. Deploy: netlify deploy --prod --dir .

import fs   from 'fs';
import path from 'path';
import https from 'https';
import http  from 'http';

// ── Load .env ──────────────────────────────────────────────────────────────
if (fs.existsSync('.env')) {
  for (const line of fs.readFileSync('.env', 'utf8').split('\n')) {
    const [k, ...v] = line.trim().split('=');
    if (k && !k.startsWith('#')) process.env[k] = v.join('=');
  }
}

// ── Config ─────────────────────────────────────────────────────────────────
const API_KEY   = process.env.TOGETHER_API_KEY;
const MODEL     = 'black-forest-labs/FLUX.1.1-pro';
const STYLE_PRE = 'Editorial illustration, American history educational book, detailed watercolor and ink artwork, rich and historically dramatic. ';
const STYLE_SUF = '. Rich navy blue, cream, and gold color palette, historically accurate colonial American setting, engaging and informative illustration for middle school students, National Geographic educational quality, expressive faces and detailed period clothing and architecture.';
const WIDTH     = 1024;
const HEIGHT    = 768;
const STEPS     = 28;
const IMG_DIR   = 'images';
const DATA_DIR  = 'data';
const TS        = Date.now();

// ── Parse args ─────────────────────────────────────────────────────────────
const args       = process.argv.slice(2);
const BUILD_ONLY = args.includes('--build-only');
const posArgs    = args.filter(a => !a.startsWith('--'));
const targetBook = posArgs[0] || null;   // e.g. 'book1'
const targetCh   = posArgs[1] || null;   // e.g. 'ch07'

// ── Ensure images dir ──────────────────────────────────────────────────────
if (!fs.existsSync(IMG_DIR)) fs.mkdirSync(IMG_DIR);

// ── Network helpers ────────────────────────────────────────────────────────
function fetchJson(url, opts, body) {
  return new Promise((resolve, reject) => {
    const p = new URL(url);
    const lib = p.protocol === 'https:' ? https : http;
    const req = lib.request({ hostname: p.hostname, path: p.pathname + p.search, ...opts }, res => {
      let d = '';
      res.on('data', c => d += c);
      res.on('end', () => { try { resolve(JSON.parse(d)); } catch(e) { reject(new Error('JSON parse: ' + d.slice(0,200))); } });
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

function downloadFile(url, dest) {
  return new Promise((resolve, reject) => {
    const p = new URL(url);
    const lib = p.protocol === 'https:' ? https : http;
    const file = fs.createWriteStream(dest);
    lib.get(url, res => {
      if (res.statusCode === 301 || res.statusCode === 302) {
        file.close();
        return downloadFile(res.headers.location, dest).then(resolve).catch(reject);
      }
      res.pipe(file);
      file.on('finish', () => { file.close(); resolve(); });
    }).on('error', err => { fs.unlink(dest, () => {}); reject(err); });
  });
}

// ── Helpers ─────────────────────────────────────────────────────────────────
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ── Image generation ────────────────────────────────────────────────────────
async function generateImage(bookId, chId, prompt, attempt = 1) {
  const dest     = `${IMG_DIR}/${bookId}-${chId}.png`;
  const maxRetry = 4;
  console.log(`  → Generating ${bookId}-${chId}${attempt > 1 ? ` (attempt ${attempt})` : ''}...`);
  const result = await fetchJson(
    'https://api.together.xyz/v1/images/generations',
    { method: 'POST', headers: { 'Authorization': `Bearer ${API_KEY}`, 'Content-Type': 'application/json' } },
    JSON.stringify({ model: MODEL, prompt: STYLE_PRE + prompt + STYLE_SUF, width: WIDTH, height: HEIGHT, steps: STEPS, n: 1, response_format: 'url' })
  );
  if (!result.data?.[0]?.url) {
    const msg  = result.error?.message || JSON.stringify(result);
    const type = result.error?.type    || '';
    if (msg.toLowerCase().includes('nsfw') || msg.toLowerCase().includes('content')) {
      console.warn(`  ⚠ Skipped ${chId} — content filter. Retry: node pre-generate.mjs ${bookId} ${chId}`);
      return false;
    }
    if (type === 'rate_limit' || msg.toLowerCase().includes('rate limit')) {
      if (attempt >= maxRetry) {
        console.warn(`  ⚠ Skipped ${chId} — rate limit, max retries reached. Retry later: node pre-generate.mjs ${bookId} ${chId}`);
        return false;
      }
      const wait = attempt * 15;
      console.warn(`  ⏳ Rate limited — waiting ${wait}s before retry...`);
      await sleep(wait * 1000);
      return generateImage(bookId, chId, prompt, attempt + 1);
    }
    throw new Error(`No URL for ${bookId}-${chId}: ${JSON.stringify(result)}`);
  }
  console.log(`  ↓ Downloading ${dest}...`);
  await downloadFile(result.data[0].url, dest);
  console.log(`  ✓ Saved ${dest}`);
  return true;
}

// ── HTML rendering ──────────────────────────────────────────────────────────
function imgTag(bookId, chId, alt) {
  const f = `${IMG_DIR}/${bookId}-${chId}.png`;
  if (!fs.existsSync(f)) return '';
  return `<img src="${f}?v=${TS}" alt="${(alt||'').replace(/"/g,'&quot;')}" class="page-illo" loading="lazy">`;
}

function renderBlock(b) {
  switch (b.type) {
    case 'text':
      return `<p class="body-text">${b.value}</p>`;

    case 'pull-quote':
      return `<div class="pull-quote"><p>${b.quote}</p>${b.cite ? `<cite>— ${b.cite}</cite>` : ''}</div>`;

    case 'key-box':
      return `<div class="key-box">
  <p class="key-label">${b.label || 'Key Term'}</p>
  <strong>${b.term}</strong>
  <p>${b.definition}</p>
</div>`;

    case 'dyk':
      return `<div class="dyk">
  <p class="dyk-label">${b.label || 'Did You Know?'}</p>
  <p>${b.text}</p>
</div>`;

    case 'numbered-list':
      return `<ul class="numbered-list">
  ${b.items.map(item => `<li><span class="n">${item.marker}</span><span>${item.text}</span></li>`).join('\n  ')}
</ul>`;

    case 'articles-mini':
      return `<div class="articles-mini">
  ${b.items.map(a => `<div class="art-mini">
    <p class="art-n">${a.num}</p>
    <p class="art-name">${a.name}</p>
    <p class="art-desc">${a.desc}</p>
  </div>`).join('\n  ')}
</div>`;

    case 'persons':
      return b.items.map(p => `<div class="person-row">
  <div class="person-avatar">${p.avatar}</div>
  <div class="person-text">
    <p class="person-role">${p.role}</p>
    <p class="person-name">${p.name}</p>
    <p class="person-desc">${p.desc}</p>
  </div>
</div>`).join('\n');

    case 'columns':
      return `<div class="two-col">
  <div class="col">${(b.left  || []).map(renderBlock).join('\n')}</div>
  <div class="col">${(b.right || []).map(renderBlock).join('\n')}</div>
</div>`;

    case 'the-end':
      return `<div class="the-end-block">
  <p class="te-label">End of Book ${b.bookNum || 1}</p>
  <p class="te-series">${b.series}</p>
  <a href="${b.hubUrl || 'index.html'}" class="te-next-btn">Back to Series Hub <svg width="13" height="13" viewBox="0 0 13 13" fill="none"><path d="M2 6.5h9M7.5 2.5l4 4-4 4" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></a>
</div>`;

    default: return `<!-- unknown block type: ${b.type} -->`;
  }
}

function renderPage(ch, bookId, pageIdx) {
  const illo    = imgTag(bookId, ch.id, ch.imageAlt);
  const content = (ch.content || []).map(renderBlock).join('\n');
  const active  = pageIdx === 0 ? ' active' : '';

  // ── COVER ──
  if (ch.type === 'cover') {
    const coverIllo = illo ? illo.replace('class="page-illo"', 'class="page-illo cover-illo"') : '';
    return `<div class="page cover-page${active}" data-pg="${pageIdx}">
  ${coverIllo}
  <div class="cover-overlay">
    <p class="cover-series-label">★ ${ch.seriesLabel || 'We the People: A Constitution Series'} ★</p>
    <p class="cover-book-num">${ch.bookNum || 'Book One'}</p>
    <h1 class="cover-title">${ch.title}</h1>
    <p class="cover-subtitle">${ch.subtitle || ''}</p>
    <p class="cover-desc">${ch.description || ''}</p>
    <button class="cover-start-btn" onclick="goTo(1)">Start Reading <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M2 7h10M8 3l4 4-4 4" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
  </div>
</div>`;
  }

  // ── DRAMA ──
  if (ch.type === 'drama') {
    return `<div class="page drama-page" data-pg="${pageIdx}">
  <div class="illo-full" style="background:${ch.illoColor || 'linear-gradient(145deg,#1a2030,#2a3850)'}">
    ${illo}
  </div>
  <div class="drama-text">
    <p class="eyebrow">${ch.eyebrow || ''}</p>
    <h2 class="chapter-title">${ch.title}</h2>
    <div class="rule"></div>
    ${content}
  </div>
</div>`;
  }

  // ── ENDING ──
  if (ch.type === 'ending') {
    return `<div class="page ending-page" data-pg="${pageIdx}">
  <div class="illo-panel" style="background:${ch.illoColor || 'linear-gradient(145deg,#1a2030,#1b2a4a)'}">
    ${illo}
  </div>
  <div class="text-panel">
    <p class="eyebrow">${ch.eyebrow || ''}</p>
    <h2 class="chapter-title">${ch.title}</h2>
    <div class="rule"></div>
    ${content}
  </div>
</div>`;
  }

  // ── STORY / STORY-FLIP ──
  const flip = ch.type === 'story-flip' ? ' flip' : '';
  return `<div class="page story-page${flip}" data-pg="${pageIdx}">
  <div class="illo-panel" style="background:${ch.illoColor || 'linear-gradient(145deg,#1a2030,#2a3850)'}">
    ${illo}
  </div>
  <div class="text-panel">
    <p class="eyebrow">${ch.eyebrow || ''}</p>
    <h2 class="chapter-title">${ch.title}</h2>
    <div class="rule"></div>
    ${content}
  </div>
</div>`;
}

// ── Build book HTML ─────────────────────────────────────────────────────────
function buildBookHtml(bookMeta, bookData) {
  const chapters  = bookData.chapters;
  const BOOK_CSS  = fs.readFileSync('assets/book.css', 'utf8');
  const BOOK_JS   = fs.readFileSync('assets/book.js',  'utf8');

  const dots = chapters.map((ch, i) =>
    `<div class="dot${i===0?' active':''}" data-page="${i}" title="${(ch.eyebrow||ch.title).replace(/"/g,'&quot;')}"></div>`
  ).join('\n  ');

  const pages = chapters.map((ch, i) => renderPage(ch, bookMeta.id, i)).join('\n\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${bookMeta.title} — We the People</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Cinzel:wght@700;900&family=Lora:ital,wght@0,400;0,600;1,400;1,600&family=Nunito:wght@400;600;700;800&display=swap" rel="stylesheet">
<meta property="og:title" content="${bookMeta.title} — We the People">
<meta property="og:description" content="${bookMeta.desc}">
<meta property="og:image" content="${bookMeta.ogBase || ''}/images/${bookMeta.id}-cover.png">
<meta property="og:image:width" content="1024">
<meta property="og:image:height" content="768">
<meta property="og:type" content="website">
<meta name="twitter:card" content="summary_large_image">
<style>${BOOK_CSS}</style>
</head>
<body>
<img src="images/${bookMeta.id}-cover.png?v=${TS}" alt="${bookMeta.title} — We the People" style="position:absolute;width:1px;height:1px;opacity:0;pointer-events:none;z-index:-1;">

<nav id="top-nav">
  <a href="index.html" class="nav-back">
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M9 2L4 7l5 5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
    Series Hub
  </a>
  <div class="nav-sep"></div>
  <span class="nav-series">We the People</span>
  <div class="nav-sep"></div>
  <span class="nav-title">${bookMeta.title}</span>
  <div class="nav-right">
    <span class="nav-counter" id="nav-counter">1 / ${chapters.length}</span>
    <button class="share-btn" id="share-btn">
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none"><path d="M8 1H11V4M11 1L5 7M5 2H1V11H10V7" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
      Share
    </button>
  </div>
</nav>

<div id="dot-nav">
  ${dots}
</div>

<button id="prev-btn" class="hidden" aria-label="Previous page">
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M10 3L5 8l5 5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>
</button>
<button id="next-btn" aria-label="Next page">
  <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M6 3l5 5-5 5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>
</button>

<div id="book-container">
${pages}
</div>

<script>${BOOK_JS}</script>
</body>
</html>`;
}

// ── Build hub HTML ──────────────────────────────────────────────────────────
function buildHubHtml(books) {
  const HUB_CSS = fs.readFileSync('assets/hub.css', 'utf8');

  const ICONS = [
    // Book 1 — document/quill
    `<svg class="cover-icon" viewBox="0 0 72 72" fill="none"><rect x="12" y="10" width="48" height="52" rx="3" fill="rgba(255,255,255,.12)" stroke="rgba(255,255,255,.5)" stroke-width="1.5"/><line x1="22" y1="24" x2="50" y2="24" stroke="rgba(255,255,255,.6)" stroke-width="2"/><line x1="22" y1="33" x2="50" y2="33" stroke="rgba(255,255,255,.5)" stroke-width="1.5"/><line x1="22" y1="41" x2="42" y2="41" stroke="rgba(255,255,255,.5)" stroke-width="1.5"/><line x1="22" y1="49" x2="46" y2="49" stroke="rgba(255,255,255,.4)" stroke-width="1.5"/></svg>`,
    // Book 2 — shield/rights
    `<svg class="cover-icon" viewBox="0 0 72 72" fill="none"><path d="M36 12l20 8v16c0 10-9 18-20 22-11-4-20-12-20-22V20z" fill="rgba(255,255,255,.12)" stroke="rgba(255,255,255,.5)" stroke-width="1.5"/><path d="M28 36l5 5 11-11" stroke="rgba(255,255,255,.8)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>`,
    // Book 3 — three pillars
    `<svg class="cover-icon" viewBox="0 0 72 72" fill="none"><rect x="14" y="24" width="12" height="32" rx="2" fill="rgba(255,255,255,.2)" stroke="rgba(255,255,255,.5)" stroke-width="1.5"/><rect x="30" y="18" width="12" height="38" rx="2" fill="rgba(255,255,255,.15)" stroke="rgba(255,255,255,.5)" stroke-width="1.5"/><rect x="46" y="24" width="12" height="32" rx="2" fill="rgba(255,255,255,.12)" stroke="rgba(255,255,255,.5)" stroke-width="1.5"/><line x1="10" y1="58" x2="62" y2="58" stroke="rgba(255,255,255,.6)" stroke-width="2"/></svg>`,
    // Book 4 — amendment scroll
    `<svg class="cover-icon" viewBox="0 0 72 72" fill="none"><rect x="18" y="14" width="36" height="44" rx="3" fill="rgba(255,255,255,.12)" stroke="rgba(255,255,255,.5)" stroke-width="1.5"/><line x1="26" y1="26" x2="46" y2="26" stroke="rgba(255,255,255,.6)" stroke-width="2"/><line x1="26" y1="34" x2="46" y2="34" stroke="rgba(255,255,255,.5)" stroke-width="1.5"/><line x1="26" y1="42" x2="40" y2="42" stroke="rgba(255,255,255,.4)" stroke-width="1.5"/><circle cx="46" cy="50" r="7" fill="rgba(200,151,58,.6)"/><line x1="43" y1="50" x2="49" y2="50" stroke="white" stroke-width="1.5"/><line x1="46" y1="47" x2="46" y2="53" stroke="white" stroke-width="1.5"/></svg>`,
    // Book 5 — warning/crisis
    `<svg class="cover-icon" viewBox="0 0 72 72" fill="none"><path d="M36 14L62 58H10Z" fill="rgba(255,255,255,.12)" stroke="rgba(255,255,255,.5)" stroke-width="1.5"/><line x1="36" y1="28" x2="36" y2="46" stroke="rgba(255,255,255,.8)" stroke-width="2.5" stroke-linecap="round"/><circle cx="36" cy="52" r="3" fill="rgba(255,255,255,.8)"/></svg>`,
    // Book 6 — star/present
    `<svg class="cover-icon" viewBox="0 0 72 72" fill="none"><polygon points="36,12 42,28 60,28 46,38 52,56 36,46 20,56 26,38 12,28 30,28" fill="rgba(255,255,255,.2)" stroke="rgba(255,255,255,.6)" stroke-width="1.5"/></svg>`
  ];

  const cards = books.map((book, i) => {
    const available = book.status === 'available';
    const icon = ICONS[i] || ICONS[0];
    if (available) {
      return `<a href="${book.file}" class="book-card available">
  <div class="book-cover" style="background:${book.coverColor}">
    <span class="cover-num">${book.num}</span>
    ${icon}
    <span class="badge new">Start Here</span>
  </div>
  <div class="book-body">
    <p class="book-num-label">Book ${book.num}</p>
    <h3 class="book-title">${book.title}</h3>
    <p class="book-subtitle">${book.subtitle}</p>
    <p class="book-desc">${book.desc}</p>
    <span class="book-cta">Read Now <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M2 7h10M8 3l4 4-4 4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></span>
  </div>
</a>`;
    }
    return `<div class="book-card locked">
  <div class="book-cover" style="background:${book.coverColor}">
    <span class="cover-num">${book.num}</span>
    ${icon}
    <span class="badge locked">Coming Soon</span>
  </div>
  <div class="book-body">
    <p class="book-num-label">Book ${book.num}</p>
    <h3 class="book-title">${book.title}</h3>
    <p class="book-subtitle">${book.subtitle}</p>
    <p class="book-desc">${book.desc}</p>
    <span class="book-cta" style="opacity:.4">Coming Soon</span>
  </div>
</div>`;
  }).join('\n\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>We the People — A Constitution Series</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Cinzel:wght@700;900&family=Nunito:wght@400;600;700;800&display=swap" rel="stylesheet">
<meta property="og:title" content="We the People — A Constitution Series">
<meta property="og:description" content="Six books that bring the U.S. Constitution to life for middle school students.">
<meta property="og:type" content="website">
<meta name="twitter:card" content="summary_large_image">
<style>${HUB_CSS}</style>
</head>
<body>
<img src="thumbnail.png" alt="We the People — A Constitution Series" style="position:absolute;width:1px;height:1px;opacity:0;pointer-events:none;z-index:-1;">

<section class="hero">
  <svg class="hero-seal" viewBox="0 0 130 130" xmlns="http://www.w3.org/2000/svg">
    <circle cx="65" cy="65" r="62" fill="none" stroke="#c8973a" stroke-width="1.5" stroke-dasharray="4 3"/>
    <circle cx="65" cy="65" r="54" fill="none" stroke="#c8973a" stroke-width=".6" opacity=".5"/>
    <g fill="#c8973a">
      <polygon points="65,8 66.4,12.3 71,12.3 67.3,14.8 68.7,19.1 65,16.6 61.3,19.1 62.7,14.8 59,12.3 63.6,12.3"/>
      <polygon points="65,8 66.4,12.3 71,12.3 67.3,14.8 68.7,19.1 65,16.6 61.3,19.1 62.7,14.8 59,12.3 63.6,12.3" transform="rotate(30 65 65)"/>
      <polygon points="65,8 66.4,12.3 71,12.3 67.3,14.8 68.7,19.1 65,16.6 61.3,19.1 62.7,14.8 59,12.3 63.6,12.3" transform="rotate(60 65 65)"/>
      <polygon points="65,8 66.4,12.3 71,12.3 67.3,14.8 68.7,19.1 65,16.6 61.3,19.1 62.7,14.8 59,12.3 63.6,12.3" transform="rotate(90 65 65)"/>
      <polygon points="65,8 66.4,12.3 71,12.3 67.3,14.8 68.7,19.1 65,16.6 61.3,19.1 62.7,14.8 59,12.3 63.6,12.3" transform="rotate(120 65 65)"/>
      <polygon points="65,8 66.4,12.3 71,12.3 67.3,14.8 68.7,19.1 65,16.6 61.3,19.1 62.7,14.8 59,12.3 63.6,12.3" transform="rotate(150 65 65)"/>
      <polygon points="65,8 66.4,12.3 71,12.3 67.3,14.8 68.7,19.1 65,16.6 61.3,19.1 62.7,14.8 59,12.3 63.6,12.3" transform="rotate(180 65 65)"/>
      <polygon points="65,8 66.4,12.3 71,12.3 67.3,14.8 68.7,19.1 65,16.6 61.3,19.1 62.7,14.8 59,12.3 63.6,12.3" transform="rotate(210 65 65)"/>
      <polygon points="65,8 66.4,12.3 71,12.3 67.3,14.8 68.7,19.1 65,16.6 61.3,19.1 62.7,14.8 59,12.3 63.6,12.3" transform="rotate(240 65 65)"/>
      <polygon points="65,8 66.4,12.3 71,12.3 67.3,14.8 68.7,19.1 65,16.6 61.3,19.1 62.7,14.8 59,12.3 63.6,12.3" transform="rotate(270 65 65)"/>
      <polygon points="65,8 66.4,12.3 71,12.3 67.3,14.8 68.7,19.1 65,16.6 61.3,19.1 62.7,14.8 59,12.3 63.6,12.3" transform="rotate(300 65 65)"/>
      <polygon points="65,8 66.4,12.3 71,12.3 67.3,14.8 68.7,19.1 65,16.6 61.3,19.1 62.7,14.8 59,12.3 63.6,12.3" transform="rotate(330 65 65)"/>
    </g>
    <text x="65" y="72" font-size="30" text-anchor="middle" fill="#c8973a" font-family="serif">🦅</text>
    <text x="65" y="93" font-size="7" text-anchor="middle" fill="#c8973a" letter-spacing="2" font-family="sans-serif">E PLURIBUS UNUM</text>
  </svg>
  <p class="series-label">A Middle School Series</p>
  <h1><em>We the People</em><br>A Constitution Series</h1>
  <p class="hero-sub">Six books that bring the United States Constitution to life — the people who wrote it, the ideas behind it, and why it still matters today.</p>
  <div class="hero-rule">
    <span></span>
    <svg width="20" height="20" viewBox="0 0 20 20" fill="none"><polygon points="10,1 12.4,7.2 19,7.2 13.8,11.2 15.7,17.4 10,13.4 4.3,17.4 6.2,11.2 1,7.2 7.6,7.2" fill="#c8973a"/></svg>
    <span></span>
  </div>
</section>

<div class="ribbon">★ &nbsp; Read free &nbsp; &bull; &nbsp; No account required &nbsp; &bull; &nbsp; Perfect for grades 6&ndash;8 &nbsp; ★</div>

<section class="books-section">
  <p class="section-label">The Series</p>
  <h2 class="section-title">Choose Your Book</h2>
  <div class="books-grid">
    ${cards}
  </div>
</section>

<section class="about-strip">
  <div class="about-inner">
    <h2>About This Series</h2>
    <p><em>We the People</em> was created to make the U.S. Constitution engaging and accessible for middle school students (grades 6–8). Each book covers a different dimension of the document — its origins, its rights, its structure, its evolution, its challenges, and its enduring importance.</p>
  </div>
</section>

<footer>
  <p>We the People: A Constitution Series &nbsp;&bull;&nbsp; Educational Content &nbsp;&bull;&nbsp; Grades 6&ndash;8</p>
</footer>

</body>
</html>`;
}

// ── Main ───────────────────────────────────────────────────────────────────
async function main() {
  const books = JSON.parse(fs.readFileSync(`${DATA_DIR}/books.json`, 'utf8'));

  // Auth check (skip if build-only)
  if (!BUILD_ONLY) {
    if (!API_KEY) {
      console.error('ERROR: TOGETHER_API_KEY not set. Add to .env or use --build-only to skip image generation.');
      process.exit(1);
    }
    console.log('Verifying Together AI credentials...');
    try {
      await fetchJson('https://api.together.xyz/v1/models', {
        method: 'GET', headers: { 'Authorization': `Bearer ${API_KEY}` }
      });
      console.log('✓ Auth OK\n');
    } catch(e) {
      console.error('Auth failed:', e.message); process.exit(1);
    }
  }

  // Determine which books to process
  const booksToProcess = targetBook
    ? books.filter(b => b.id === targetBook)
    : books.filter(b => b.status === 'available');

  if (booksToProcess.length === 0) {
    console.error(`Book "${targetBook}" not found or not available in books.json`);
    process.exit(1);
  }

  for (const bookMeta of booksToProcess) {
    const dataFile = `${DATA_DIR}/${bookMeta.id}.json`;
    if (!fs.existsSync(dataFile)) {
      console.warn(`⚠ No data file found for ${bookMeta.id} — skipping`);
      continue;
    }
    const bookData = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
    console.log(`\nProcessing ${bookMeta.id}: ${bookMeta.title}`);

    if (!BUILD_ONLY) {
      for (const ch of bookData.chapters) {
        // Single-chapter mode: only process targetCh
        if (targetCh && ch.id !== targetCh) continue;
        const imgPath = `${IMG_DIR}/${bookMeta.id}-${ch.id}.png`;
        // Skip if exists and not specifically targeted
        if (fs.existsSync(imgPath) && !targetCh) {
          console.log(`  ✓ ${bookMeta.id}-${ch.id} already exists`);
          continue;
        }
        if (!ch.imagePrompt) continue;
        await generateImage(bookMeta.id, ch.id, ch.imagePrompt);
        await sleep(2000); // respect 50 RPM rate limit
      }
    }

    console.log(`  Building ${bookMeta.file}...`);
    const html = buildBookHtml(bookMeta, bookData);
    fs.writeFileSync(bookMeta.file, html);
    console.log(`  ✓ ${bookMeta.file} written (${bookData.chapters.length} pages)`);
  }

  // Always rebuild hub
  console.log('\nBuilding index.html (hub)...');
  fs.writeFileSync('index.html', buildHubHtml(books));
  console.log('✓ index.html written\n');
  console.log('Done! Deploy with:');
  console.log('  netlify deploy --prod --dir .');
}

main().catch(e => { console.error('\nFatal error:', e.message); process.exit(1); });
