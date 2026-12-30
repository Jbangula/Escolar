import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

app.use((req, res, next) => {
  const blocked = [
    '/server.js',
    '/package.json',
    '/package-lock.json',
    '/eslint.config.js',
    '/firestore.rules',
    '/DRAFT_firestore.rules',
    '/firebase-blueprint.json',
    '/security_spec.md'
  ];
  if (blocked.includes(req.path)) {
    return res.status(404).end();
  }
  if (req.path === '/manifest.webmanifest') {
    res.type('application/manifest+json');
  }
  next();
});

app.use(express.static(path.join(__dirname, 'public'), { dotfiles: 'ignore' }));
app.use(express.static(__dirname, { dotfiles: 'ignore', index: 'index.html' }));

app.use((req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, HOST, () => {
  console.log(`PropinaZap running at http://${HOST}:${PORT}`);
});
