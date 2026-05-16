// generate-thumbnail.mjs
// Generates a 640x400 blog thumbnail for the We the People series
// Run from your constitution-series folder: node generate-thumbnail.mjs

import fs   from 'fs';
import https from 'https';
import http  from 'http';

if (fs.existsSync('.env')) {
  for (const line of fs.readFileSync('.env', 'utf8').split('\n')) {
    const [k, ...v] = line.trim().split('=');
    if (k && !k.startsWith('#')) process.env[k] = v.join('=');
  }
}

const API_KEY = process.env.TOGETHER_API_KEY;
if (!API_KEY) { console.error('ERROR: TOGETHER_API_KEY not set in .env'); process.exit(1); }

const PROMPT = `Professional editorial illustration, blog thumbnail for an educational book series about the United States Constitution. Rich deep navy blue background with gold and cream accents. Centered composition showing the United States Constitution parchment document glowing with warm golden light, an American eagle with wings spread above it, thirteen gold stars arranged in an arc over the eagle, the words We the People visible in elegant script on the parchment, six small leather-bound books arranged in a row below the document each in a different rich color representing six volumes in a series, decorative gold border framing the entire composition, the overall style is authoritative dignified and inspiring, reminiscent of a Smithsonian or National Archives exhibit poster, highly detailed watercolor and ink illustration, suitable as a blog or social media featured image`;

function fetchJson(url, opts, body) {
  return new Promise((resolve, reject) => {
    const p = new URL(url);
    const lib = p.protocol === 'https:' ? https : http;
    const req = lib.request({ hostname: p.hostname, path: p.pathname + p.search, ...opts }, res => {
      let d = '';
      res.on('data', c => d += c);
      res.on('end', () => { try { resolve(JSON.parse(d)); } catch(e) { reject(new Error(d.slice(0,300))); } });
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

async function main() {
  console.log('Generating blog thumbnail (640x400)...');
  const result = await fetchJson(
    'https://api.together.xyz/v1/images/generations',
    { method: 'POST', headers: { 'Authorization': `Bearer ${API_KEY}`, 'Content-Type': 'application/json' } },
    JSON.stringify({
      model: 'black-forest-labs/FLUX.1.1-pro',
      prompt: PROMPT,
      width:  640,
      height: 384,
      steps:  28,
      n: 1,
      response_format: 'url'
    })
  );

  if (!result.data?.[0]?.url) {
    console.error('Failed:', JSON.stringify(result));
    process.exit(1);
  }

  console.log('Downloading thumbnail.png...');
  await downloadFile(result.data[0].url, 'thumbnail.png');
  console.log('✓ Saved thumbnail.png');
}

main().catch(e => { console.error('Error:', e.message); process.exit(1); });
