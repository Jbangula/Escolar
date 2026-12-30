import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-app.js';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-auth.js';
import {
  getFirestore,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  limit,
  serverTimestamp,
  writeBatch
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-firestore.js';

const OperationType = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write'
};

let app = null;
let auth = null;
let db = null;
let googleProvider = null;

const state = {
  ready: false,
  configured: false,
  user: null,
  schoolId: null,
  role: 'direcao',
  isOwner: false,
  syncing: false,
  lastSync: null,
  error: null,
  members: []
};

function sanitizeId(raw) {
  const s = String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
  return s || ('id_' + Date.now().toString(36));
}

function clampStr(v, max) {
  return String(v ?? '').slice(0, max);
}

function clampNum(v, min, max) {
  const n = Number(v);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function validMonthKey(mk) {
  return /^[0-9]{4}-[0-9]{2}$/.test(String(mk || '')) ? String(mk) : new Date().toISOString().slice(0, 7);
}

function validDateISO(d) {
  return /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(String(d || '')) ? String(d) : new Date().toISOString().slice(0, 10);
}

function handleFirestoreError(error, operationType, path) {
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth?.currentUser?.uid ?? null,
      email: auth?.currentUser?.email ?? null,
      emailVerified: auth?.currentUser?.emailVerified ?? null,
      isAnonymous: auth?.currentUser?.isAnonymous ?? null,
      tenantId: auth?.currentUser?.tenantId ?? null,
      providerInfo: (auth?.currentUser?.providerData || []).map(p => ({
        providerId: p.providerId,
        email: p.email
      }))
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  state.error = errInfo.error;
  emit();
  throw new Error(JSON.stringify(errInfo));
}

function emit() {
  window.dispatchEvent(new CustomEvent('gp-cloud-change', { detail: { ...state } }));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

function buildSchoolPayload(schoolId, ownerId, school, includeCreated) {
  const p = {
    id: sanitizeId(schoolId),
    ownerId: sanitizeId(ownerId),
    name: clampStr(school?.name || 'A Minha Escola', 160) || 'A Minha Escola',
    whatsapp: clampStr(school?.whatsapp || '', 40),
    dueDay: Math.round(clampNum(school?.dueDay, 1, 28)),
    lateFeeMode: ['none', 'percent', 'fixed'].includes(school?.lateFeeMode) ? school.lateFeeMode : 'none',
    lateFeeValue: clampNum(school?.lateFeeValue, 0, 10000000),
    tpl: clampStr(school?.tpl || '', 1000),
    updatedAt: serverTimestamp()
  };
  if (includeCreated) p.createdAt = serverTimestamp();
  return p;
}

function buildStudentPayload(schoolId, ownerId, st, includeCreated) {
  const id = sanitizeId(st.id);
  const p = {
    id,
    schoolId: sanitizeId(schoolId),
    ownerId: sanitizeId(ownerId),
    name: clampStr(st.name || 'Aluno', 160) || 'Aluno',
    turma: clampStr(st.turma || 'Geral', 80) || 'Geral',
    guardian: clampStr(st.guardian || '', 160),
    whatsapp: clampStr(st.whatsapp || '', 40),
    fee: clampNum(st.fee, 0, 100000000),
    discountType: ['none', 'percent', 'fixed', 'exempt'].includes(st.discountType) ? st.discountType : 'none',
    discountValue: clampNum(st.discountValue, 0, 100000000),
    scholarshipReason: clampStr(st.scholarshipReason || '', 160),
    active: st.active !== false,
    enrolledDate: validDateISO(st.enrolledDate || st.createdAt),
    updatedAt: serverTimestamp()
  };
  if (includeCreated) p.createdAt = serverTimestamp();
  return p;
}

function buildPaymentPayload(schoolId, ownerId, pay, includeCreated) {
  const methods = ['Dinheiro', 'TPA', 'Multicaixa Express', 'Transferência'];
  const id = sanitizeId(pay.id);
  const p = {
    id,
    schoolId: sanitizeId(schoolId),
    ownerId: sanitizeId(ownerId),
    no: clampStr(pay.no || 'R-0001', 40) || 'R-0001',
    studentId: sanitizeId(pay.studentId),
    monthKey: validMonthKey(pay.monthKey),
    date: validDateISO(pay.date),
    amount: Math.max(0.01, clampNum(pay.amount, 0.01, 100000000)),
    baseFee: clampNum(pay.baseFee ?? pay.snap?.fee ?? pay.amount, 0, 100000000),
    discountAmount: clampNum(pay.discountAmount ?? 0, 0, 100000000),
    lateFeeAmount: clampNum(pay.lateFeeAmount ?? 0, 0, 100000000),
    method: methods.includes(pay.method) ? pay.method : 'Dinheiro',
    note: clampStr(pay.note || '', 400),
    hasProof: Boolean(pay.hasProof || pay.proof),
    snapName: clampStr(pay.snap?.name || pay.snapName || '', 160),
    snapTurma: clampStr(pay.snap?.turma || pay.snapTurma || '', 80),
    snapGuardian: clampStr(pay.snap?.guardian || pay.snapGuardian || '', 160),
    snapWhatsapp: clampStr(pay.snap?.whatsapp || pay.snapWhatsapp || '', 40),
    snapFee: clampNum(pay.snap?.fee ?? pay.snapFee ?? 0, 0, 100000000),
    updatedAt: serverTimestamp()
  };
  if (includeCreated) p.createdAt = serverTimestamp();
  return p;
}

function buildReminderPayload(schoolId, ownerId, rem) {
  return {
    id: sanitizeId(rem.id),
    schoolId: sanitizeId(schoolId),
    ownerId: sanitizeId(ownerId),
    studentId: sanitizeId(rem.studentId),
    studentName: clampStr(rem.studentName || '', 160),
    guardian: clampStr(rem.guardian || '', 160),
    phone: clampStr(rem.phone || '', 40),
    monthKey: validMonthKey(rem.monthKey),
    sentDate: validDateISO(rem.sentDate),
    amountDue: clampNum(rem.amountDue ?? 0, 0, 100000000),
    channel: 'whatsapp',
    createdAt: serverTimestamp()
  };
}

const VALID_CATEGORIES = [
  'Matrícula', 'Confirmação', 'Uniforme', 'Transporte', 'Material', 'Outra Receita',
  'Salários', 'Energia/Água', 'Renda', 'Manutenção', 'Outra Despesa'
];

function buildLedgerPayload(schoolId, ownerId, entry, includeCreated) {
  const methods = ['Dinheiro', 'TPA', 'Multicaixa Express', 'Transferência'];
  const id = sanitizeId(entry.id);
  const p = {
    id,
    schoolId: sanitizeId(schoolId),
    ownerId: sanitizeId(ownerId),
    kind: entry.kind === 'expense' ? 'expense' : 'income',
    category: VALID_CATEGORIES.includes(entry.category) ? entry.category : (entry.kind === 'expense' ? 'Outra Despesa' : 'Outra Receita'),
    description: clampStr(entry.description || 'Lançamento', 200) || 'Lançamento',
    amount: Math.max(0.01, clampNum(entry.amount, 0.01, 100000000)),
    method: methods.includes(entry.method) ? entry.method : 'Dinheiro',
    date: validDateISO(entry.date),
    monthKey: validMonthKey(entry.monthKey || String(entry.date || '').slice(0, 7)),
    studentId: clampStr(entry.studentId || '', 128),
    studentName: clampStr(entry.studentName || '', 160),
    note: clampStr(entry.note || '', 400),
    updatedAt: serverTimestamp()
  };
  if (includeCreated) p.createdAt = serverTimestamp();
  return p;
}

async function ensureWorkspace(user) {
  const uid = sanitizeId(user.uid);
  const userPath = `users/${uid}`;
  let activeSchoolId = uid;

  try {
    const uSnap = await getDoc(doc(db, 'users', uid));
    if (uSnap.exists() && uSnap.data().activeSchoolId) {
      activeSchoolId = sanitizeId(uSnap.data().activeSchoolId);
    } else {
      const payload = {
        uid,
        activeSchoolId: uid,
        displayName: clampStr(user.displayName || user.email?.split('@')[0] || 'Utilizador', 120),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      };
      await setDoc(doc(db, 'users', uid), payload);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, userPath);
  }

  let schoolSnap;
  try {
    schoolSnap = await getDoc(doc(db, 'schools', activeSchoolId));
  } catch (err) {
    // Fallback to user's own school if invited school became inaccessible
    activeSchoolId = uid;
    try {
      schoolSnap = await getDoc(doc(db, 'schools', uid));
    } catch (err2) {
      handleFirestoreError(err2, OperationType.GET, `schools/${uid}`);
    }
  }

  if (!schoolSnap.exists()) {
    if (activeSchoolId !== uid) activeSchoolId = uid;
    const localSchool = window.GPAppGetLocalDB?.()?.school || {};
    const schoolData = buildSchoolPayload(uid, uid, localSchool, true);
    try {
      await setDoc(doc(db, 'schools', uid), schoolData);
      schoolSnap = await getDoc(doc(db, 'schools', uid));
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `schools/${uid}`);
    }
  }

  const sData = schoolSnap.data();
  const isOwner = sData.ownerId === user.uid;
  let role = isOwner ? 'direcao' : 'secretaria';
  if (!isOwner) {
    try {
      const mSnap = await getDoc(doc(db, 'schools', activeSchoolId, 'members', uid));
      if (mSnap.exists() && mSnap.data().role) {
        role = mSnap.data().role;
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, `schools/${activeSchoolId}/members/${uid}`);
    }
  }

  state.schoolId = activeSchoolId;
  state.isOwner = isOwner;
  state.role = role;
  emit();
  return sData;
}

async function pullAll() {
  if (!state.user || !state.schoolId) return null;
  state.syncing = true;
  state.error = null;
  emit();
  const sid = state.schoolId;

  try {
    const [schoolSnap, stSnap, paySnap, remSnap, ledSnap, memSnap] = await Promise.all([
      getDoc(doc(db, 'schools', sid)),
      getDocs(query(collection(db, 'schools', sid, 'students'), limit(400))),
      getDocs(query(collection(db, 'schools', sid, 'payments'), limit(500))),
      getDocs(query(collection(db, 'schools', sid, 'reminders'), limit(300))),
      getDocs(query(collection(db, 'schools', sid, 'ledger'), limit(400))),
      getDocs(query(collection(db, 'schools', sid, 'members'), limit(50))).catch(() => ({ docs: [] }))
    ]);

    const school = schoolSnap.exists() ? schoolSnap.data() : null;
    const students = stSnap.docs.map(d => {
      const v = d.data();
      return {
        id: v.id || d.id,
        name: v.name,
        turma: v.turma,
        guardian: v.guardian || '',
        whatsapp: v.whatsapp || '',
        fee: Number(v.fee) || 0,
        discountType: v.discountType || 'none',
        discountValue: Number(v.discountValue) || 0,
        scholarshipReason: v.scholarshipReason || '',
        active: v.active !== false,
        createdAt: v.enrolledDate || ''
      };
    });
    const payments = paySnap.docs.map(d => {
      const v = d.data();
      return {
        id: v.id || d.id,
        no: v.no,
        studentId: v.studentId,
        monthKey: v.monthKey,
        date: v.date,
        amount: Number(v.amount) || 0,
        baseFee: Number(v.baseFee) || 0,
        discountAmount: Number(v.discountAmount) || 0,
        lateFeeAmount: Number(v.lateFeeAmount) || 0,
        method: v.method,
        note: v.note || '',
        hasProof: Boolean(v.hasProof),
        proof: null,
        snap: {
          name: v.snapName || '',
          turma: v.snapTurma || '',
          guardian: v.snapGuardian || '',
          whatsapp: v.snapWhatsapp || '',
          fee: Number(v.snapFee) || 0
        }
      };
    });
    const reminders = remSnap.docs.map(d => {
      const v = d.data();
      return {
        id: v.id || d.id,
        studentId: v.studentId,
        studentName: v.studentName || '',
        guardian: v.guardian || '',
        phone: v.phone || '',
        monthKey: v.monthKey,
        sentDate: v.sentDate,
        amountDue: Number(v.amountDue) || 0,
        channel: v.channel || 'whatsapp'
      };
    });
    const ledger = ledSnap.docs.map(d => {
      const v = d.data();
      return {
        id: v.id || d.id,
        kind: v.kind,
        category: v.category,
        description: v.description,
        amount: Number(v.amount) || 0,
        method: v.method,
        date: v.date,
        monthKey: v.monthKey,
        studentId: v.studentId || '',
        studentName: v.studentName || '',
        note: v.note || ''
      };
    });
    state.members = memSnap.docs.map(d => d.data());
    state.lastSync = new Date().toISOString();
    state.syncing = false;
    emit();

    const cloudData = { school, students, payments, reminders, ledger };
    window.GPAppApplyCloudData?.(cloudData);
    return cloudData;
  } catch (err) {
    state.syncing = false;
    handleFirestoreError(err, OperationType.LIST, `schools/${sid}`);
  }
}

async function saveSchool(school) {
  if (!state.user || !state.schoolId) return;
  const path = `schools/${state.schoolId}`;
  try {
    await updateDoc(doc(db, 'schools', state.schoolId), {
      name: clampStr(school.name || 'A Minha Escola', 160) || 'A Minha Escola',
      whatsapp: clampStr(school.whatsapp || '', 40),
      dueDay: Math.round(clampNum(school.dueDay, 1, 28)),
      lateFeeMode: ['none', 'percent', 'fixed'].includes(school.lateFeeMode) ? school.lateFeeMode : 'none',
      lateFeeValue: clampNum(school.lateFeeValue, 0, 10000000),
      tpl: clampStr(school.tpl || '', 1000),
      updatedAt: serverTimestamp()
    });
    state.lastSync = new Date().toISOString();
    emit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

async function upsertStudent(st, isNew) {
  if (!state.user || !state.schoolId) return;
  const id = sanitizeId(st.id);
  const path = `schools/${state.schoolId}/students/${id}`;
  try {
    if (isNew) {
      await setDoc(doc(db, 'schools', state.schoolId, 'students', id), buildStudentPayload(state.schoolId, state.user.uid, st, true));
    } else {
      await updateDoc(doc(db, 'schools', state.schoolId, 'students', id), {
        name: clampStr(st.name || 'Aluno', 160) || 'Aluno',
        turma: clampStr(st.turma || 'Geral', 80) || 'Geral',
        guardian: clampStr(st.guardian || '', 160),
        whatsapp: clampStr(st.whatsapp || '', 40),
        fee: clampNum(st.fee, 0, 100000000),
        discountType: ['none', 'percent', 'fixed', 'exempt'].includes(st.discountType) ? st.discountType : 'none',
        discountValue: clampNum(st.discountValue, 0, 100000000),
        scholarshipReason: clampStr(st.scholarshipReason || '', 160),
        active: st.active !== false,
        enrolledDate: validDateISO(st.enrolledDate || st.createdAt),
        updatedAt: serverTimestamp()
      });
    }
    state.lastSync = new Date().toISOString();
    emit();
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

async function savePayment(pay) {
  if (!state.user || !state.schoolId) return;
  const id = sanitizeId(pay.id);
  const path = `schools/${state.schoolId}/payments/${id}`;
  try {
    await setDoc(doc(db, 'schools', state.schoolId, 'payments', id), buildPaymentPayload(state.schoolId, state.user.uid, pay, true));
    state.lastSync = new Date().toISOString();
    emit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

async function removePayment(id) {
  if (!state.user || !state.schoolId) return;
  const sid = sanitizeId(id);
  const path = `schools/${state.schoolId}/payments/${sid}`;
  try {
    await deleteDoc(doc(db, 'schools', state.schoolId, 'payments', sid));
    state.lastSync = new Date().toISOString();
    emit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

async function saveReminder(rem) {
  if (!state.user || !state.schoolId) return;
  const id = sanitizeId(rem.id);
  const path = `schools/${state.schoolId}/reminders/${id}`;
  try {
    await setDoc(doc(db, 'schools', state.schoolId, 'reminders', id), buildReminderPayload(state.schoolId, state.user.uid, rem));
    state.lastSync = new Date().toISOString();
    emit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

async function saveLedgerEntry(entry, isNew) {
  if (!state.user || !state.schoolId) return;
  const id = sanitizeId(entry.id);
  const path = `schools/${state.schoolId}/ledger/${id}`;
  try {
    if (isNew) {
      await setDoc(doc(db, 'schools', state.schoolId, 'ledger', id), buildLedgerPayload(state.schoolId, state.user.uid, entry, true));
    } else {
      const p = buildLedgerPayload(state.schoolId, state.user.uid, entry, false);
      delete p.id; delete p.schoolId; delete p.ownerId;
      await updateDoc(doc(db, 'schools', state.schoolId, 'ledger', id), p);
    }
    state.lastSync = new Date().toISOString();
    emit();
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

async function removeLedgerEntry(id) {
  if (!state.user || !state.schoolId) return;
  const lid = sanitizeId(id);
  const path = `schools/${state.schoolId}/ledger/${lid}`;
  try {
    await deleteDoc(doc(db, 'schools', state.schoolId, 'ledger', lid));
    state.lastSync = new Date().toISOString();
    emit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

async function migrateLocalToCloud(localDB) {
  if (!state.user || !state.schoolId) throw new Error('Inicie sessão primeiro.');
  state.syncing = true;
  emit();
  const sid = state.schoolId;
  const uid = state.user.uid;
  try {
    await saveSchool(localDB.school);
    // Batch up to 400 writes at a time
    const ops = [];
    (localDB.students || []).slice(0, 150).forEach(st => {
      ops.push({ ref: doc(db, 'schools', sid, 'students', sanitizeId(st.id)), data: buildStudentPayload(sid, uid, st, true) });
    });
    (localDB.payments || []).slice(0, 200).forEach(pay => {
      ops.push({ ref: doc(db, 'schools', sid, 'payments', sanitizeId(pay.id)), data: buildPaymentPayload(sid, uid, pay, true) });
    });
    (localDB.remindersList || []).slice(0, 100).forEach(rem => {
      ops.push({ ref: doc(db, 'schools', sid, 'reminders', sanitizeId(rem.id)), data: buildReminderPayload(sid, uid, rem) });
    });
    (localDB.ledger || []).slice(0, 150).forEach(entry => {
      ops.push({ ref: doc(db, 'schools', sid, 'ledger', sanitizeId(entry.id)), data: buildLedgerPayload(sid, uid, entry, true) });
    });

    for (let i = 0; i < ops.length; i += 350) {
      const batch = writeBatch(db);
      ops.slice(i, i + 350).forEach(o => batch.set(o.ref, o.data));
      await batch.commit();
    }
    state.syncing = false;
    state.lastSync = new Date().toISOString();
    emit();
    await pullAll();
    return ops.length;
  } catch (err) {
    state.syncing = false;
    handleFirestoreError(err, OperationType.WRITE, `schools/${sid}`);
  }
}

async function addMember(memberUid, displayName, role) {
  if (!state.user || !state.schoolId) throw new Error('Inicie sessão primeiro.');
  const mid = sanitizeId(memberUid);
  const path = `schools/${state.schoolId}/members/${mid}`;
  try {
    await setDoc(doc(db, 'schools', state.schoolId, 'members', mid), {
      uid: mid,
      schoolId: state.schoolId,
      ownerId: state.user.uid,
      displayName: clampStr(displayName || 'Membro da Equipa', 120),
      role: ['direcao', 'secretaria', 'tesouraria'].includes(role) ? role : 'secretaria',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp()
    });
    await pullAll();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

async function removeMember(memberUid) {
  if (!state.user || !state.schoolId) return;
  const mid = sanitizeId(memberUid);
  const path = `schools/${state.schoolId}/members/${mid}`;
  try {
    await deleteDoc(doc(db, 'schools', state.schoolId, 'members', mid));
    await pullAll();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

async function switchSchool(targetSchoolId) {
  if (!state.user) return;
  const sid = sanitizeId(targetSchoolId);
  const uid = sanitizeId(state.user.uid);
  try {
    await updateDoc(doc(db, 'users', uid), {
      activeSchoolId: sid,
      updatedAt: serverTimestamp()
    });
    await ensureWorkspace(state.user);
    await pullAll();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}

async function signInGoogle() {
  if (!state.configured || !auth) throw new Error('Firebase não configurado.');
  await signInWithPopup(auth, googleProvider);
}

async function logout() {
  if (!auth) return;
  await signOut(auth);
}

async function initCloud() {
  try {
    const res = await fetch('/firebase-applet-config.json');
    if (!res.ok) throw new Error('Config indisponível');
    const cfg = await res.json();
    if (!cfg?.projectId || !cfg?.firestoreDatabaseId) throw new Error('Config incompleta');
    app = initializeApp(cfg);
    auth = getAuth(app);
    db = getFirestore(app, cfg.firestoreDatabaseId);
    googleProvider = new GoogleAuthProvider();
    state.configured = true;

    testConnection();

    onAuthStateChanged(auth, async user => {
      state.user = user ? {
        uid: user.uid,
        displayName: user.displayName || '',
        email: user.email || '',
        emailVerified: user.emailVerified,
        photoURL: user.photoURL || ''
      } : null;
      state.error = null;
      if (user) {
        try {
          await ensureWorkspace(user);
          await pullAll();
        } catch (err) {
          console.error('Workspace init error:', err);
        }
      } else {
        state.schoolId = null;
        state.role = 'direcao';
        state.isOwner = false;
        state.members = [];
      }
      state.ready = true;
      emit();
    });
  } catch (err) {
    console.warn('Cloud sync offline/unavailable:', err);
    state.configured = false;
    state.ready = true;
    emit();
  }
}

window.GPCloud = {
  getState: () => ({ ...state }),
  signInGoogle,
  logout,
  pullAll,
  saveSchool,
  upsertStudent,
  savePayment,
  removePayment,
  saveReminder,
  saveLedgerEntry,
  removeLedgerEntry,
  migrateLocalToCloud,
  addMember,
  removeMember,
  switchSchool
};

initCloud();
