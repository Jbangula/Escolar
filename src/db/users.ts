import { and, eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  ledgerEntries,
  payments,
  reminders,
  schoolMembers,
  schools,
  students,
  users,
} from './schema.ts';

export type SchoolRole = 'direcao' | 'secretaria' | 'tesouraria';

export interface WorkspaceContext {
  schoolId: string;
  isOwner: boolean;
  role: SchoolRole;
  school: typeof schools.$inferSelect;
}

export function sanitizeId(raw: unknown): string {
  const s = String(raw ?? '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  return s || `id_${Date.now().toString(36)}`;
}

export function clampStr(raw: unknown, max: number): string {
  return String(raw ?? '').slice(0, max);
}

export function clampNum(raw: unknown, min: number, max: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

export function validMonthKey(raw: unknown): string {
  const s = String(raw ?? '');
  return /^[0-9]{4}-[0-9]{2}$/.test(s) ? s : new Date().toISOString().slice(0, 7);
}

export function validDateISO(raw: unknown): string {
  const s = String(raw ?? '');
  return /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(s) ? s : new Date().toISOString().slice(0, 10);
}

function dbError(label: string, error: unknown): never {
  console.error(`Database ${label} failed:`, error);
  throw new Error('Database query failed. Please try again later.', { cause: error });
}

export async function getOrCreateUser(uid: string, email: string, displayName: string) {
  try {
    const safeUid = sanitizeId(uid);
    const safeEmail = clampStr(email || '', 200);
    const safeName = clampStr(displayName || email.split('@')[0] || 'Utilizador', 120);
    const result = await db
      .insert(users)
      .values({
        uid: safeUid,
        email: safeEmail,
        displayName: safeName,
        activeSchoolId: safeUid,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: safeEmail,
          displayName: safeName,
          updatedAt: new Date(),
        },
      })
      .returning();
    return result[0];
  } catch (error) {
    dbError('user upsert', error);
  }
}

export async function resolveWorkspace(
  uid: string,
  email: string,
  displayName: string,
): Promise<WorkspaceContext> {
  try {
    const userRow = await getOrCreateUser(uid, email, displayName);
    let activeSchoolId = sanitizeId(userRow.activeSchoolId || uid);

    let [school] = await db
      .select()
      .from(schools)
      .where(eq(schools.id, activeSchoolId))
      .limit(1);

    let isOwner = false;
    let role: SchoolRole = 'secretaria';

    if (school) {
      if (school.ownerId === userRow.uid) {
        isOwner = true;
        role = 'direcao';
      } else {
        const [member] = await db
          .select()
          .from(schoolMembers)
          .where(
            and(
              eq(schoolMembers.schoolId, school.id),
              eq(schoolMembers.memberUid, userRow.uid),
            ),
          )
          .limit(1);
        if (member) {
          role = (['direcao', 'secretaria', 'tesouraria'].includes(member.role)
            ? member.role
            : 'secretaria') as SchoolRole;
        } else {
          // Member access revoked — fall back to user's own workspace
          school = undefined as unknown as typeof schools.$inferSelect;
          activeSchoolId = userRow.uid;
        }
      }
    } else {
      activeSchoolId = userRow.uid;
    }

    if (!school) {
      const [ownSchool] = await db
        .select()
        .from(schools)
        .where(eq(schools.id, userRow.uid))
        .limit(1);
      if (ownSchool) {
        school = ownSchool;
      } else {
        const [created] = await db
          .insert(schools)
          .values({
            id: userRow.uid,
            ownerId: userRow.uid,
            name: 'A Minha Escola',
            whatsapp: '',
            dueDay: 5,
            lateFeeMode: 'none',
            lateFeeValue: 0,
            tpl: '',
          })
          .onConflictDoNothing()
          .returning();
        if (created) {
          school = created;
        } else {
          const [refetched] = await db
            .select()
            .from(schools)
            .where(eq(schools.id, userRow.uid))
            .limit(1);
          school = refetched;
        }
      }
      activeSchoolId = school.id;
      isOwner = school.ownerId === userRow.uid;
      role = 'direcao';

      if (userRow.activeSchoolId !== activeSchoolId) {
        await db
          .update(users)
          .set({ activeSchoolId, updatedAt: new Date() })
          .where(eq(users.uid, userRow.uid));
      }
    }

    return { schoolId: school.id, isOwner, role, school };
  } catch (error) {
    if (error instanceof Error && error.message === 'Database query failed. Please try again later.') {
      throw error;
    }
    dbError('resolveWorkspace', error);
  }
}

export async function getWorkspaceData(ctx: WorkspaceContext) {
  try {
    const sid = ctx.schoolId;
    const [stRows, payRows, remRows, ledRows, memRows] = await Promise.all([
      db.select().from(students).where(eq(students.schoolId, sid)).limit(400),
      db.select().from(payments).where(eq(payments.schoolId, sid)).limit(500),
      db.select().from(reminders).where(eq(reminders.schoolId, sid)).limit(300),
      db.select().from(ledgerEntries).where(eq(ledgerEntries.schoolId, sid)).limit(400),
      db.select().from(schoolMembers).where(eq(schoolMembers.schoolId, sid)).limit(50),
    ]);

    return {
      schoolId: ctx.schoolId,
      isOwner: ctx.isOwner,
      role: ctx.role,
      school: {
        id: ctx.school.id,
        ownerId: ctx.school.ownerId,
        name: ctx.school.name,
        whatsapp: ctx.school.whatsapp,
        dueDay: ctx.school.dueDay,
        lateFeeMode: ctx.school.lateFeeMode,
        lateFeeValue: ctx.school.lateFeeValue,
        tpl: ctx.school.tpl,
      },
      students: stRows.map((v) => ({
        id: v.id,
        name: v.name,
        turma: v.turma,
        guardian: v.guardian,
        whatsapp: v.whatsapp,
        fee: Number(v.fee) || 0,
        discountType: v.discountType || 'none',
        discountValue: Number(v.discountValue) || 0,
        scholarshipReason: v.scholarshipReason || '',
        active: v.active,
        createdAt: v.enrolledDate,
      })),
      payments: payRows.map((v) => ({
        id: v.id,
        no: v.no,
        studentId: v.studentId,
        monthKey: v.monthKey,
        date: v.date,
        amount: Number(v.amount) || 0,
        baseFee: Number(v.baseFee) || 0,
        discountAmount: Number(v.discountAmount) || 0,
        lateFeeAmount: Number(v.lateFeeAmount) || 0,
        method: v.method,
        note: v.note,
        hasProof: v.hasProof,
        proof: null,
        snap: {
          name: v.snapName,
          turma: v.snapTurma,
          guardian: v.snapGuardian,
          whatsapp: v.snapWhatsapp,
          fee: Number(v.snapFee) || 0,
        },
      })),
      reminders: remRows.map((v) => ({
        id: v.id,
        studentId: v.studentId,
        studentName: v.studentName,
        guardian: v.guardian,
        phone: v.phone,
        monthKey: v.monthKey,
        sentDate: v.sentDate,
        amountDue: Number(v.amountDue) || 0,
        channel: v.channel,
      })),
      ledger: ledRows.map((v) => ({
        id: v.id,
        kind: v.kind,
        category: v.category,
        description: v.description,
        amount: Number(v.amount) || 0,
        method: v.method,
        date: v.date,
        monthKey: v.monthKey,
        studentId: v.studentId,
        studentName: v.studentName,
        note: v.note,
      })),
      members: memRows.map((v) => ({
        uid: v.memberUid,
        schoolId: v.schoolId,
        displayName: v.displayName,
        role: v.role,
      })),
    };
  } catch (error) {
    dbError('getWorkspaceData', error);
  }
}

export async function updateSchoolSettings(ctx: WorkspaceContext, input: Record<string, unknown>) {
  try {
    const lateFeeMode = ['none', 'percent', 'fixed'].includes(String(input['lateFeeMode']))
      ? String(input['lateFeeMode'])
      : 'none';
    const [updated] = await db
      .update(schools)
      .set({
        name: clampStr(input['name'] || 'A Minha Escola', 160) || 'A Minha Escola',
        whatsapp: clampStr(input['whatsapp'] || '', 40),
        dueDay: Math.round(clampNum(input['dueDay'], 1, 28)),
        lateFeeMode,
        lateFeeValue: clampNum(input['lateFeeValue'], 0, 10000000),
        tpl: clampStr(input['tpl'] || '', 1000),
        updatedAt: new Date(),
      })
      .where(eq(schools.id, ctx.schoolId))
      .returning();
    return updated;
  } catch (error) {
    dbError('updateSchoolSettings', error);
  }
}

export async function upsertStudentRecord(
  ctx: WorkspaceContext,
  uid: string,
  input: Record<string, unknown>,
) {
  try {
    const id = sanitizeId(input['id']);
    const discountType = ['none', 'percent', 'fixed', 'exempt'].includes(String(input['discountType']))
      ? String(input['discountType'])
      : 'none';
    const values = {
      id,
      schoolId: ctx.schoolId,
      ownerId: sanitizeId(uid),
      name: clampStr(input['name'] || 'Aluno', 160) || 'Aluno',
      turma: clampStr(input['turma'] || 'Geral', 80) || 'Geral',
      guardian: clampStr(input['guardian'] || '', 160),
      whatsapp: clampStr(input['whatsapp'] || '', 40),
      fee: clampNum(input['fee'], 0, 100000000),
      discountType,
      discountValue: clampNum(input['discountValue'], 0, 100000000),
      scholarshipReason: clampStr(input['scholarshipReason'] || '', 160),
      active: input['active'] !== false,
      enrolledDate: validDateISO(input['enrolledDate'] ?? input['createdAt']),
      updatedAt: new Date(),
    };
    const [existing] = await db.select({ schoolId: students.schoolId }).from(students).where(eq(students.id, id)).limit(1);
    if (existing && existing.schoolId !== ctx.schoolId) {
      return null;
    }
    const [row] = await db
      .insert(students)
      .values(values)
      .onConflictDoUpdate({
        target: students.id,
        set: {
          name: values.name,
          turma: values.turma,
          guardian: values.guardian,
          whatsapp: values.whatsapp,
          fee: values.fee,
          discountType: values.discountType,
          discountValue: values.discountValue,
          scholarshipReason: values.scholarshipReason,
          active: values.active,
          enrolledDate: values.enrolledDate,
          updatedAt: new Date(),
        },
      })
      .returning();
    return row;
  } catch (error) {
    dbError('upsertStudentRecord', error);
  }
}

export async function upsertPaymentRecord(
  ctx: WorkspaceContext,
  uid: string,
  input: Record<string, unknown>,
) {
  try {
    const methods = ['Dinheiro', 'TPA', 'Multicaixa Express', 'Transferência'];
    const id = sanitizeId(input['id']);
    const [existing] = await db.select({ schoolId: payments.schoolId }).from(payments).where(eq(payments.id, id)).limit(1);
    if (existing && existing.schoolId !== ctx.schoolId) {
      return null;
    }
    const snap = (input['snap'] && typeof input['snap'] === 'object' ? input['snap'] : {}) as Record<string, unknown>;
    const values = {
      id,
      schoolId: ctx.schoolId,
      ownerId: sanitizeId(uid),
      no: clampStr(input['no'] || 'R-0001', 40) || 'R-0001',
      studentId: sanitizeId(input['studentId']),
      monthKey: validMonthKey(input['monthKey']),
      date: validDateISO(input['date']),
      amount: Math.max(0.01, clampNum(input['amount'], 0.01, 100000000)),
      baseFee: clampNum(input['baseFee'] ?? snap['fee'] ?? input['amount'], 0, 100000000),
      discountAmount: clampNum(input['discountAmount'] ?? 0, 0, 100000000),
      lateFeeAmount: clampNum(input['lateFeeAmount'] ?? 0, 0, 100000000),
      method: methods.includes(String(input['method'])) ? String(input['method']) : 'Dinheiro',
      note: clampStr(input['note'] || '', 400),
      hasProof: Boolean(input['hasProof'] || input['proof']),
      snapName: clampStr(snap['name'] ?? input['snapName'] ?? '', 160),
      snapTurma: clampStr(snap['turma'] ?? input['snapTurma'] ?? '', 80),
      snapGuardian: clampStr(snap['guardian'] ?? input['snapGuardian'] ?? '', 160),
      snapWhatsapp: clampStr(snap['whatsapp'] ?? input['snapWhatsapp'] ?? '', 40),
      snapFee: clampNum(snap['fee'] ?? input['snapFee'] ?? 0, 0, 100000000),
      updatedAt: new Date(),
    };
    const [row] = await db
      .insert(payments)
      .values(values)
      .onConflictDoUpdate({
        target: payments.id,
        set: {
          note: values.note,
          hasProof: values.hasProof,
          updatedAt: new Date(),
        },
      })
      .returning();
    return row;
  } catch (error) {
    dbError('upsertPaymentRecord', error);
  }
}

export async function deletePaymentRecord(ctx: WorkspaceContext, id: string) {
  try {
    const safeId = sanitizeId(id);
    const deleted = await db
      .delete(payments)
      .where(and(eq(payments.id, safeId), eq(payments.schoolId, ctx.schoolId)))
      .returning({ id: payments.id });
    return deleted.length > 0;
  } catch (error) {
    dbError('deletePaymentRecord', error);
  }
}

export async function createReminderRecord(
  ctx: WorkspaceContext,
  uid: string,
  input: Record<string, unknown>,
) {
  try {
    const id = sanitizeId(input['id']);
    const values = {
      id,
      schoolId: ctx.schoolId,
      ownerId: sanitizeId(uid),
      studentId: sanitizeId(input['studentId']),
      studentName: clampStr(input['studentName'] || '', 160),
      guardian: clampStr(input['guardian'] || '', 160),
      phone: clampStr(input['phone'] || '', 40),
      monthKey: validMonthKey(input['monthKey']),
      sentDate: validDateISO(input['sentDate']),
      amountDue: clampNum(input['amountDue'] ?? 0, 0, 100000000),
      channel: 'whatsapp',
    };
    const [row] = await db
      .insert(reminders)
      .values(values)
      .onConflictDoNothing()
      .returning();
    return row ?? values;
  } catch (error) {
    dbError('createReminderRecord', error);
  }
}

const VALID_CATEGORIES = [
  'Matrícula', 'Confirmação', 'Uniforme', 'Transporte', 'Material', 'Outra Receita',
  'Salários', 'Energia/Água', 'Renda', 'Manutenção', 'Outra Despesa',
];

export async function upsertLedgerRecord(
  ctx: WorkspaceContext,
  uid: string,
  input: Record<string, unknown>,
) {
  try {
    const methods = ['Dinheiro', 'TPA', 'Multicaixa Express', 'Transferência'];
    const id = sanitizeId(input['id']);
    const [existing] = await db.select({ schoolId: ledgerEntries.schoolId }).from(ledgerEntries).where(eq(ledgerEntries.id, id)).limit(1);
    if (existing && existing.schoolId !== ctx.schoolId) {
      return null;
    }
    const kind = input['kind'] === 'expense' ? 'expense' : 'income';
    const rawCat = String(input['category'] || '');
    const category = VALID_CATEGORIES.includes(rawCat)
      ? rawCat
      : kind === 'expense'
        ? 'Outra Despesa'
        : 'Outra Receita';
    const date = validDateISO(input['date']);
    const values = {
      id,
      schoolId: ctx.schoolId,
      ownerId: sanitizeId(uid),
      kind,
      category,
      description: clampStr(input['description'] || 'Lançamento', 200) || 'Lançamento',
      amount: Math.max(0.01, clampNum(input['amount'], 0.01, 100000000)),
      method: methods.includes(String(input['method'])) ? String(input['method']) : 'Dinheiro',
      date,
      monthKey: validMonthKey(input['monthKey'] || date.slice(0, 7)),
      studentId: clampStr(input['studentId'] || '', 128),
      studentName: clampStr(input['studentName'] || '', 160),
      note: clampStr(input['note'] || '', 400),
      updatedAt: new Date(),
    };
    const [row] = await db
      .insert(ledgerEntries)
      .values(values)
      .onConflictDoUpdate({
        target: ledgerEntries.id,
        set: {
          kind: values.kind,
          category: values.category,
          description: values.description,
          amount: values.amount,
          method: values.method,
          date: values.date,
          monthKey: values.monthKey,
          studentId: values.studentId,
          studentName: values.studentName,
          note: values.note,
          updatedAt: new Date(),
        },
      })
      .returning();
    return row;
  } catch (error) {
    dbError('upsertLedgerRecord', error);
  }
}

export async function deleteLedgerRecord(ctx: WorkspaceContext, id: string) {
  try {
    const safeId = sanitizeId(id);
    const deleted = await db
      .delete(ledgerEntries)
      .where(and(eq(ledgerEntries.id, safeId), eq(ledgerEntries.schoolId, ctx.schoolId)))
      .returning({ id: ledgerEntries.id });
    return deleted.length > 0;
  } catch (error) {
    dbError('deleteLedgerRecord', error);
  }
}

export async function upsertSchoolMember(
  ctx: WorkspaceContext,
  memberUid: string,
  displayName: string,
  role: string,
) {
  try {
    const mid = sanitizeId(memberUid);
    const safeRole: SchoolRole = (['direcao', 'secretaria', 'tesouraria'].includes(role)
      ? role
      : 'secretaria') as SchoolRole;
    const safeName = clampStr(displayName || 'Membro da Equipa', 120);
    const [row] = await db
      .insert(schoolMembers)
      .values({
        schoolId: ctx.schoolId,
        memberUid: mid,
        displayName: safeName,
        role: safeRole,
      })
      .onConflictDoUpdate({
        target: [schoolMembers.schoolId, schoolMembers.memberUid],
        set: {
          displayName: safeName,
          role: safeRole,
          updatedAt: new Date(),
        },
      })
      .returning();
    return row;
  } catch (error) {
    dbError('upsertSchoolMember', error);
  }
}

export async function deleteSchoolMember(ctx: WorkspaceContext, memberUid: string) {
  try {
    const mid = sanitizeId(memberUid);
    const deleted = await db
      .delete(schoolMembers)
      .where(and(eq(schoolMembers.schoolId, ctx.schoolId), eq(schoolMembers.memberUid, mid)))
      .returning({ id: schoolMembers.id });
    return deleted.length > 0;
  } catch (error) {
    dbError('deleteSchoolMember', error);
  }
}

export async function switchUserActiveSchool(uid: string, targetSchoolId: string) {
  try {
    const safeUid = sanitizeId(uid);
    const safeTarget = sanitizeId(targetSchoolId);
    const [school] = await db.select().from(schools).where(eq(schools.id, safeTarget)).limit(1);
    if (!school) return false;
    if (school.ownerId !== safeUid) {
      const [member] = await db
        .select()
        .from(schoolMembers)
        .where(
          and(
            eq(schoolMembers.schoolId, safeTarget),
            eq(schoolMembers.memberUid, safeUid),
          ),
        )
        .limit(1);
      if (!member) return false;
    }
    await db
      .update(users)
      .set({ activeSchoolId: safeTarget, updatedAt: new Date() })
      .where(eq(users.uid, safeUid));
    return true;
  } catch (error) {
    dbError('switchUserActiveSchool', error);
  }
}
