const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 8080;
const PASSWORD = process.env.PASSWORD || 'datahub2026';
const API_KEY = process.env.API_KEY || 'changeme';
const DATA_DIR = '/data';

// 確保 /data 目錄存在
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

app.use(express.json({ limit: '10mb' }));
app.use(express.static('public'));

// 認證中介層：管理密碼
function authPassword(req, res, next) {
  if (req.headers['x-password'] !== PASSWORD) {
    return res.status(401).json({ error: '密碼錯誤' });
  }
  next();
}

// 認證中介層：API Key（n8n 上傳用）
function authApiKey(req, res, next) {
  if (req.headers['x-api-key'] !== API_KEY) {
    return res.status(401).json({ error: 'API Key 錯誤' });
  }
  next();
}

// 列出檔案
app.get('/api/files', authPassword, (req, res) => {
  try {
    const files = fs.readdirSync(DATA_DIR)
      .filter(f => !f.startsWith('.'))
      .map(name => {
        const stat = fs.statSync(path.join(DATA_DIR, name));
        return {
          name,
          size: stat.size,
          mtime: stat.mtimeMs
        };
      });
    res.json(files);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 上傳檔案（n8n 用）
app.post('/api/upload', authApiKey, (req, res) => {
  const { filename, content } = req.body;
  if (!filename || !content) {
    return res.status(400).json({ error: '缺少 filename 或 content' });
  }
  // 防止路徑穿越
  const safeName = path.basename(filename);
  fs.writeFileSync(path.join(DATA_DIR, safeName), content, 'utf-8');
  res.json({ ok: true, filename: safeName });
});

// 刪除檔案
app.delete('/api/files/:name', authPassword, (req, res) => {
  const safeName = path.basename(req.params.name);
  const filePath = path.join(DATA_DIR, safeName);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: '檔案不存在' });
  }
  fs.unlinkSync(filePath);
  res.json({ ok: true });
});

// 公開瀏覽 HTML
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
