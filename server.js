const express = require('express');
const fs = require('fs');
const path = require('path');
const https = require('https');

const app = express();
const PORT = process.env.PORT || 8080;
const PASSWORD = process.env.PASSWORD || 'datahub2026';
const API_KEY = process.env.API_KEY || 'changeme';
const BASE_URL = process.env.BASE_URL || 'https://data-hub.zeabur.app';
const BITLY_TOKEN = process.env.BITLY_TOKEN || '';
const DATA_DIR = '/data';
const URL_MAP_FILE = path.join(DATA_DIR, '.urlmap.json');

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

// 短網址對照表
function loadUrlMap() {
  try {
    return JSON.parse(fs.readFileSync(URL_MAP_FILE, 'utf-8'));
  } catch { return {}; }
}

function saveUrlMap(map) {
  fs.writeFileSync(URL_MAP_FILE, JSON.stringify(map, null, 2), 'utf-8');
}

// 呼叫 Bitly API
function createShortUrl(longUrl) {
  return new Promise((resolve, reject) => {
    const postData = JSON.stringify({ long_url: longUrl });
    const req = https.request({
      hostname: 'api-ssl.bitly.com',
      path: '/v4/shorten',
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${BITLY_TOKEN}`,
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(postData)
      }
    }, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          resolve(json.link || null);
        } catch { resolve(null); }
      });
    });
    req.on('error', reject);
    req.write(postData);
    req.end();
  });
}

// 上傳時自動產生短網址
async function ensureShortUrl(filename) {
  const map = loadUrlMap();
  if (map[filename]) return map[filename];

  const longUrl = `${BASE_URL}/files/${encodeURIComponent(filename)}`;
  try {
    const shortUrl = await createShortUrl(longUrl);
    if (shortUrl && shortUrl.startsWith('http')) {
      map[filename] = shortUrl;
      saveUrlMap(map);
      return shortUrl;
    }
  } catch (e) {
    console.error('TinyURL error:', e.message);
  }
  return null;
}

app.use(express.json({ limit: '10mb' }));
app.use(express.static('public'));

function authPassword(req, res, next) {
  if (req.headers['x-password'] !== PASSWORD) {
    return res.status(401).json({ error: '密碼錯誤' });
  }
  next();
}

function authApiKey(req, res, next) {
  if (req.headers['x-api-key'] !== API_KEY) {
    return res.status(401).json({ error: 'API Key 錯誤' });
  }
  next();
}

// 列出檔案（含短網址）
app.get('/api/files', authPassword, (req, res) => {
  try {
    const map = loadUrlMap();
    const files = fs.readdirSync(DATA_DIR)
      .filter(f => !f.startsWith('.'))
      .map(name => {
        const stat = fs.statSync(path.join(DATA_DIR, name));
        return {
          name,
          size: stat.size,
          mtime: stat.mtimeMs,
          shortUrl: map[name] || null
        };
      });
    res.json(files);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 上傳檔案
app.post('/api/upload', authApiKey, async (req, res) => {
  const { filename, content } = req.body;
  if (!filename || !content) {
    return res.status(400).json({ error: '缺少 filename 或 content' });
  }
  const safeName = path.basename(filename);
  fs.writeFileSync(path.join(DATA_DIR, safeName), content, 'utf-8');

  const shortUrl = await ensureShortUrl(safeName);
  res.json({ ok: true, filename: safeName, shortUrl });
});

// 刪除檔案（同時移除短網址記錄）
app.delete('/api/files/:name', authPassword, (req, res) => {
  const safeName = path.basename(req.params.name);
  const filePath = path.join(DATA_DIR, safeName);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: '檔案不存在' });
  }
  fs.unlinkSync(filePath);

  const map = loadUrlMap();
  delete map[safeName];
  saveUrlMap(map);

  res.json({ ok: true });
});

// 為現有檔案補建短網址
app.post('/api/shorten/:name', authPassword, async (req, res) => {
  const safeName = path.basename(req.params.name);
  if (!fs.existsSync(path.join(DATA_DIR, safeName))) {
    return res.status(404).json({ error: '檔案不存在' });
  }
  const shortUrl = await ensureShortUrl(safeName);
  res.json({ ok: true, shortUrl });
});

// 批次為所有檔案產生短網址
app.post('/api/shorten-all', authPassword, async (req, res) => {
  const map = loadUrlMap();
  const files = fs.readdirSync(DATA_DIR).filter(f => !f.startsWith('.'));
  let created = 0;

  for (const name of files) {
    if (!map[name]) {
      const shortUrl = await ensureShortUrl(name);
      if (shortUrl) created++;
      // TinyURL rate limit 防護
      await new Promise(r => setTimeout(r, 500));
    }
  }
  res.json({ ok: true, total: files.length, created });
});

// 公開瀏覽
app.get('/files/:name', (req, res) => {
  const safeName = path.basename(req.params.name);
  const filePath = path.join(DATA_DIR, safeName);
  if (!fs.existsSync(filePath)) {
    return res.status(404).send('檔案不存在');
  }
  res.sendFile(filePath);
});

app.listen(PORT, () => {
  console.log(`data-hub-server running on port ${PORT}`);
});
