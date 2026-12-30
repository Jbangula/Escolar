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

app.use(express.json({ limit: '2mb' }));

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
