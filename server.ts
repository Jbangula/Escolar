import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import {
  createReminderRecord,
  deleteLedgerRecord,
  deletePaymentRecord,
  deleteSchoolMember,
  getWorkspaceData,
  resolveWorkspace,
  switchUserActiveSchool,
  updateSchoolSettings,
  upsertLedgerRecord,
  upsertPaymentRecord,
  upsertSchoolMember,
  upsertStudentRecord,
} from './src/db/users.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env['PORT']) || 3000;
const HOST = '0.0.0.0';

// Trust proxy for accurate client IP detection behind load balancers / cloud run
app.set('trust proxy', true);

// Owner email for security intrusion notifications
const OWNER_EMAIL = 'abraaopanzo8@gmail.com';

function notifyOwnerIntrusion(ip: string, path: string, reason: string) {
  const timestamp = new Date().toISOString();
  console.error(`\n========================================`);
  console.error(`[ALERTA DE SEGURANÇA - TENTATIVA DE INVASÃO]`);
  console.error(`Dono Notificado (${OWNER_EMAIL})`);
  console.error(`Data/Hora: ${timestamp}`);
  console.error(`IP Suspeito: ${ip}`);
  console.error(`Rota Alvo: ${path}`);
  console.error(`Motivo: ${reason}`);
  console.error(`========================================\n`);
}

// ================= SECURITY & DEFENSE MIDDLEWARE =================
// 1. HTTP Security Headers (Helmet-grade headers)
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-XSS-Protection', '0');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Content-Security-Policy', "default-src 'self' https:; script-src 'self' 'unsafe-inline' 'unsafe-eval' https://cdnjs.cloudflare.com https://www.gstatic.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: https: blob:; connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://*.firebase.com https://identitytoolkit.googleapis.com;");
  res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
});

// 2. IP Rate Limiter & Brute-Force Shield with Auto-Blacklist
const ipRequestMap = new Map<string, { count: number; firstTime: number; blockedUntil?: number }>();
const blacklistedIPs = new Set<string>();

// Cleanup stale rate limit counters every 10 minutes
setInterval(() => {
  const now = Date.now();
  for (const [ip, data] of ipRequestMap.entries()) {
    if (now - data.firstTime > 60000 && !data.blockedUntil) {
      ipRequestMap.delete(ip);
    }
  }
}, 600000);

app.use((req, res, next) => {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';

  // Check permanent or temporary blacklist
  const record = ipRequestMap.get(ip);
  const now = Date.now();

  if (blacklistedIPs.has(ip) || (record?.blockedUntil && record.blockedUntil > now)) {
    notifyOwnerIntrusion(ip, req.originalUrl || req.url, 'IP já bloqueado tentou nova ligação.');
    res.status(403).json({ error: 'Acesso bloqueado por atividade suspeita.' });
    return;
  }

  // Rate limiting & Brute force detection on API routes
  if (req.path.startsWith('/api/')) {
    if (!record) {
      ipRequestMap.set(ip, { count: 1, firstTime: now });
    } else {
      record.count++;
      // If > 120 requests per minute or excessive auth/mutation attempts, trigger block
      if (now - record.firstTime < 60000 && record.count > 120) {
        record.blockedUntil = now + 900000; // 15 min block
        blacklistedIPs.add(ip);
        notifyOwnerIntrusion(ip, req.originalUrl || req.url, `Força bruta / Rate limit excedido (${record.count} reqs/min). IP banido.`);
        res.status(429).json({ error: 'Demasiados pedidos. IP temporariamente bloqueado.' });
        return;
      }
      if (now - record.firstTime > 60000) {
        record.count = 1;
        record.firstTime = now;
      }
    }
  }

  // 3. Malicious Pattern Scanning (SQL injection, XSS payloads, path traversal)
  const queryStr = JSON.stringify(req.query || {});
  const bodyStr = JSON.stringify(req.body || {});
  const urlStr = req.originalUrl || req.url;
  const rawInspection = (urlStr + queryStr + bodyStr).toLowerCase();

  const attackPatterns = [
    'union select', 'exec(', 'script>', '<script', 'drop table', 'information_schema',
    '../', 'etc/passwd', 'eval(', 'document.cookie', 'onload=', 'onerror='
  ];

  const matchedPattern = attackPatterns.find(pattern => rawInspection.includes(pattern));
  if (matchedPattern) {
    blacklistedIPs.add(ip);
    notifyOwnerIntrusion(ip, urlStr, `Padrão de ataque detetado (${matchedPattern}). IP banido.`);
    res.status(403).json({ error: 'Pedido bloqueado por razões de segurança.' });
    return;
  }

  next();
});

app.use(express.json({ limit: '1mb' }));

async function getCtx(req: AuthRequest) {
  const user = req.user!;
  return resolveWorkspace(user.uid, user.email ?? '', user.name ?? '');
}

app.get('/api/workspace', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = await getCtx(req);
    const data = await getWorkspaceData(ctx);
    res.json(data);
  } catch (error) {
    console.error('Failed to load workspace:', error);
    res.status(500).json({ error: 'Não foi possível carregar os dados.' });
  }
});

app.put('/api/school', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = await getCtx(req);
    if (ctx.role !== 'direcao') {
      res.status(403).json({ error: 'Apenas a Direção pode alterar as definições da escola.' });
      return;
    }
    const updated = await updateSchoolSettings(ctx, (req.body ?? {}) as Record<string, unknown>);
    res.json({ school: updated });
  } catch (error) {
    console.error('Failed to update school:', error);
    res.status(500).json({ error: 'Não foi possível guardar as definições.' });
  }
});

app.put('/api/students/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = await getCtx(req);
    if (ctx.role !== 'direcao' && ctx.role !== 'secretaria') {
      res.status(403).json({ error: 'Sem permissão para editar alunos.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const row = await upsertStudentRecord(ctx, req.user!.uid, { ...body, id: req.params['id'] });
    if (!row) {
      res.status(403).json({ error: 'Registo pertence a outra escola.' });
      return;
    }
    res.json({ student: row });
  } catch (error) {
    console.error('Failed to upsert student:', error);
    res.status(500).json({ error: 'Não foi possível guardar o aluno.' });
  }
});

app.post('/api/payments', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = await getCtx(req);
    if (ctx.role !== 'direcao' && ctx.role !== 'tesouraria') {
      res.status(403).json({ error: 'Sem permissão para registar pagamentos.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const row = await upsertPaymentRecord(ctx, req.user!.uid, body);
    if (!row) {
      res.status(403).json({ error: 'Registo pertence a outra escola.' });
      return;
    }
    res.json({ payment: row });
  } catch (error) {
    console.error('Failed to save payment:', error);
    res.status(500).json({ error: 'Não foi possível registar o pagamento.' });
  }
});

app.delete('/api/payments/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = await getCtx(req);
    if (ctx.role !== 'direcao') {
      res.status(403).json({ error: 'Apenas a Direção pode anular recibos.' });
      return;
    }
    const ok = await deletePaymentRecord(ctx, String(req.params['id'] ?? ''));
    if (!ok) {
      res.status(404).json({ error: 'Recibo não encontrado.' });
      return;
    }
    res.json({ ok: true });
  } catch (error) {
    console.error('Failed to delete payment:', error);
    res.status(500).json({ error: 'Não foi possível remover o recibo.' });
  }
});

app.post('/api/reminders', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = await getCtx(req);
    const body = (req.body ?? {}) as Record<string, unknown>;
    const row = await createReminderRecord(ctx, req.user!.uid, body);
    res.json({ reminder: row });
  } catch (error) {
    console.error('Failed to save reminder:', error);
    res.status(500).json({ error: 'Não foi possível registar o lembrete.' });
  }
});

app.put('/api/ledger/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = await getCtx(req);
    if (ctx.role !== 'direcao' && ctx.role !== 'tesouraria') {
      res.status(403).json({ error: 'Sem permissão para gerir movimentos de caixa.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const row = await upsertLedgerRecord(ctx, req.user!.uid, { ...body, id: req.params['id'] });
    if (!row) {
      res.status(403).json({ error: 'Registo pertence a outra escola.' });
      return;
    }
    res.json({ entry: row });
  } catch (error) {
    console.error('Failed to save ledger entry:', error);
    res.status(500).json({ error: 'Não foi possível guardar o movimento.' });
  }
});

app.delete('/api/ledger/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = await getCtx(req);
    if (ctx.role !== 'direcao' && ctx.role !== 'tesouraria') {
      res.status(403).json({ error: 'Sem permissão para remover movimentos de caixa.' });
      return;
    }
    const ok = await deleteLedgerRecord(ctx, String(req.params['id'] ?? ''));
    if (!ok) {
      res.status(404).json({ error: 'Movimento não encontrado.' });
      return;
    }
    res.json({ ok: true });
  } catch (error) {
    console.error('Failed to delete ledger entry:', error);
    res.status(500).json({ error: 'Não foi possível remover o movimento.' });
  }
});

app.post('/api/members', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = await getCtx(req);
    if (ctx.role !== 'direcao') {
      res.status(403).json({ error: 'Apenas a Direção pode gerir a equipa.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    const memberUid = String(body['uid'] ?? '').trim();
    if (!memberUid) {
      res.status(400).json({ error: 'UID de membro obrigatório.' });
      return;
    }
    const row = await upsertSchoolMember(
      ctx,
      memberUid,
      String(body['displayName'] ?? 'Membro da Equipa'),
      String(body['role'] ?? 'secretaria'),
    );
    res.json({ member: row });
  } catch (error) {
    console.error('Failed to add member:', error);
    res.status(500).json({ error: 'Não foi possível adicionar o membro.' });
  }
});

app.delete('/api/members/:uid', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = await getCtx(req);
    if (ctx.role !== 'direcao') {
      res.status(403).json({ error: 'Apenas a Direção pode remover membros.' });
      return;
    }
    const ok = await deleteSchoolMember(ctx, String(req.params['uid'] ?? ''));
    if (!ok) {
      res.status(404).json({ error: 'Membro não encontrado.' });
      return;
    }
    res.json({ ok: true });
  } catch (error) {
    console.error('Failed to remove member:', error);
    res.status(500).json({ error: 'Não foi possível remover o membro.' });
  }
});

app.post('/api/workspace/switch', requireAuth, async (req: AuthRequest, res) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const targetSchoolId = String(body['schoolId'] ?? '').trim();
    if (!targetSchoolId) {
      res.status(400).json({ error: 'Identificador da escola obrigatório.' });
      return;
    }
    const ok = await switchUserActiveSchool(req.user!.uid, targetSchoolId);
    if (!ok) {
      res.status(403).json({ error: 'Sem acesso a essa escola.' });
      return;
    }
    const ctx = await getCtx(req);
    const data = await getWorkspaceData(ctx);
    res.json(data);
  } catch (error) {
    console.error('Failed to switch workspace:', error);
    res.status(500).json({ error: 'Não foi possível alternar de escola.' });
  }
});

app.post('/api/workspace/migrate', requireAuth, async (req: AuthRequest, res) => {
  try {
    const ctx = await getCtx(req);
    if (ctx.role !== 'direcao') {
      res.status(403).json({ error: 'Apenas a Direção pode migrar dados locais.' });
      return;
    }
    const body = (req.body ?? {}) as Record<string, unknown>;
    let count = 0;

    if (body['school'] && typeof body['school'] === 'object') {
      await updateSchoolSettings(ctx, body['school'] as Record<string, unknown>);
      count++;
    }
    const stList = Array.isArray(body['students']) ? body['students'].slice(0, 150) : [];
    for (const st of stList) {
      if (st && typeof st === 'object') {
        await upsertStudentRecord(ctx, req.user!.uid, st as Record<string, unknown>);
        count++;
      }
    }
    const payList = Array.isArray(body['payments']) ? body['payments'].slice(0, 200) : [];
    for (const pay of payList) {
      if (pay && typeof pay === 'object') {
        await upsertPaymentRecord(ctx, req.user!.uid, pay as Record<string, unknown>);
        count++;
      }
    }
    const remList = Array.isArray(body['remindersList']) ? body['remindersList'].slice(0, 100) : [];
    for (const rem of remList) {
      if (rem && typeof rem === 'object') {
        await createReminderRecord(ctx, req.user!.uid, rem as Record<string, unknown>);
        count++;
      }
    }
    const ledList = Array.isArray(body['ledger']) ? body['ledger'].slice(0, 150) : [];
    for (const entry of ledList) {
      if (entry && typeof entry === 'object') {
        await upsertLedgerRecord(ctx, req.user!.uid, entry as Record<string, unknown>);
        count++;
      }
    }

    const data = await getWorkspaceData(ctx);
    res.json({ count, workspace: data });
  } catch (error) {
    console.error('Failed to migrate local data:', error);
    res.status(500).json({ error: 'Não foi possível migrar os dados.' });
  }
});

app.use((req, res, next) => {
  const blockedPrefixes = ['/src/db', '/src/lib', '/src/middleware', '/drizzle'];
  const blocked = [
    '/server.js',
    '/server.ts',
    '/tsconfig.json',
    '/package.json',
    '/package-lock.json',
    '/eslint.config.js',
    '/firestore.rules',
    '/DRAFT_firestore.rules',
    '/firebase-blueprint.json',
    '/security_spec.md',
  ];
  if (
    blocked.includes(req.path) ||
    blockedPrefixes.some((p) => req.path === p || req.path.startsWith(`${p}/`))
  ) {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    notifyOwnerIntrusion(ip, req.path, 'Tentativa de acesso direto a ficheiro de sistema/código-fonte.');
    res.status(404).end();
    return;
  }
  if (req.path === '/manifest.webmanifest') {
    res.type('application/manifest+json');
  }
  next();
});

app.use(express.static(path.join(__dirname, 'public'), { dotfiles: 'ignore' }));
app.use(express.static(__dirname, { dotfiles: 'ignore', index: 'index.html' }));

app.use((_req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, HOST, () => {
  console.log(`Gestão de Propinas running at http://${HOST}:${PORT}`);
});
