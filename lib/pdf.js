// Downloads page images and builds one PDF. Used for every manga source.
// pdfkit only reads JPEG and PNG, so other formats (WebP, AVIF, GIF) are converted to JPEG with ffmpeg first.
const axios = require('axios');
const PDFDocument = require('pdfkit');
const { spawn } = require('child_process');
const { loadFfmpeg } = require('./deps');

const DEFAULT_UA = 'WhatsAppMangaBot/1.1';

async function downloadBuffer(url, headers = {}) {
  const res = await axios.get(url, {
    responseType: 'arraybuffer',
    timeout: 30000,
    headers: { 'User-Agent': DEFAULT_UA, ...headers },
  });
  return { buf: Buffer.from(res.data), mime: res.headers['content-type'] || 'image/jpeg' };
}

const isJpegOrPng = (b) =>
  (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) || (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47);

async function toJpeg(buf) {
  const ffmpeg = await loadFfmpeg();
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpeg, ['-v', 'error', '-i', 'pipe:0', '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'mjpeg', '-q:v', '3', 'pipe:1']);
    const out = [];
    let err = '';
    proc.stdout.on('data', (d) => out.push(d));
    proc.stderr.on('data', (d) => (err += d));
    proc.on('error', reject);
    proc.on('close', (code) => (code === 0 && out.length ? resolve(Buffer.concat(out)) : reject(new Error(err.trim().slice(-200) || 'image conversion failed'))));
    proc.stdin.on('error', () => {}); // ffmpeg may close early on bad input; the close handler reports it
    proc.stdin.end(buf);
  });
}

// Downloads the page images (4 at a time, in order) and returns one PDF as a Buffer
async function buildPdf(urls, headers = {}) {
  const doc = new PDFDocument({ autoFirstPage: false });
  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  const done = new Promise((r) => doc.on('end', r));

  for (let i = 0; i < urls.length; i += 4) {
    const batch = await Promise.all(
      urls.slice(i, i + 4).map(async (u) => {
        const { buf } = await downloadBuffer(u, headers);
        return isJpegOrPng(buf) ? buf : toJpeg(buf);
      })
    );
    for (const buf of batch) {
      const img = doc.openImage(buf);
      doc.addPage({ size: [img.width, img.height], margin: 0 });
      doc.image(img, 0, 0, { width: img.width, height: img.height });
    }
  }
  doc.end();
  await done;
  return Buffer.concat(chunks);
}

module.exports = { downloadBuffer, buildPdf };
