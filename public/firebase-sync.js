import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-app.js';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-auth.js';

let app = null;
let auth = null;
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

function emit() {
  window.dispatchEvent(new CustomEvent('gp-cloud-change', { detail: { ...state } }));
}

async function authFetch(input, init = {}) {
  if (!auth?.currentUser) {
    throw new Error('Inicie sessão primeiro.');
  }
  const token = await auth.currentUser.getIdToken();
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(input, { ...init, headers });
  if (!res.ok) {
    let msg = 'Não foi possível comunicar com o servidor.';
    try {
      const data = await res.json();
      if (data?.error) msg = data.error;
    } catch {}
    throw new Error(msg);
  }
  return res.json();
}

function applyWorkspacePayload(data) {
  state.schoolId = data.schoolId || null;
  state.isOwner = Boolean(data.isOwner);
  state.role = data.role || 'direcao';
  state.members = Array.isArray(data.members) ? data.members : [];
  state.lastSync = new Date().toISOString();
  state.syncing = false;
  state.error = null;
  emit();

  window.GPAppApplyCloudData?.({
    school: data.school,
    students: data.students || [],
    payments: data.payments || [],
    reminders: data.reminders || [],
    ledger: data.ledger || []
  });
}

async function pullAll() {
  if (!state.user) return null;
  state.syncing = true;
  state.error = null;
  emit();
  try {
    const data = await authFetch('/api/workspace');
    applyWorkspacePayload(data);
    return data;
  } catch (err) {
    state.syncing = false;
    state.error = err instanceof Error ? err.message : 'Erro ao sincronizar.';
    emit();
    throw err;
  }
}

async function saveSchool(school) {
  if (!state.user) return;
  try {
    await authFetch('/api/school', {
      method: 'PUT',
      body: JSON.stringify(school)
    });
    state.lastSync = new Date().toISOString();
    state.error = null;
    emit();
  } catch (err) {
    state.error = err instanceof Error ? err.message : 'Erro ao guardar definições.';
    emit();
    throw err;
  }
}

async function upsertStudent(st) {
  if (!state.user) return;
  try {
    await authFetch(`/api/students/${encodeURIComponent(st.id)}`, {
      method: 'PUT',
      body: JSON.stringify(st)
    });
    state.lastSync = new Date().toISOString();
    state.error = null;
    emit();
  } catch (err) {
    state.error = err instanceof Error ? err.message : 'Erro ao guardar aluno.';
    emit();
    throw err;
  }
}

async function savePayment(pay) {
  if (!state.user) return;
  try {
    await authFetch('/api/payments', {
      method: 'POST',
      body: JSON.stringify({
        ...pay,
        hasProof: Boolean(pay.hasProof || pay.proof),
        proof: undefined
      })
    });
    state.lastSync = new Date().toISOString();
    state.error = null;
    emit();
  } catch (err) {
    state.error = err instanceof Error ? err.message : 'Erro ao guardar pagamento.';
    emit();
    throw err;
  }
}

async function removePayment(id) {
  if (!state.user) return;
  try {
    await authFetch(`/api/payments/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
    state.lastSync = new Date().toISOString();
    state.error = null;
    emit();
  } catch (err) {
    state.error = err instanceof Error ? err.message : 'Erro ao remover recibo.';
    emit();
    throw err;
  }
}

async function saveReminder(rem) {
  if (!state.user) return;
  try {
    await authFetch('/api/reminders', {
      method: 'POST',
      body: JSON.stringify(rem)
    });
    state.lastSync = new Date().toISOString();
    state.error = null;
    emit();
  } catch (err) {
    state.error = err instanceof Error ? err.message : 'Erro ao registar lembrete.';
    emit();
    throw err;
  }
}

async function saveLedgerEntry(entry) {
  if (!state.user) return;
  try {
    await authFetch(`/api/ledger/${encodeURIComponent(entry.id)}`, {
      method: 'PUT',
      body: JSON.stringify(entry)
    });
    state.lastSync = new Date().toISOString();
    state.error = null;
    emit();
  } catch (err) {
    state.error = err instanceof Error ? err.message : 'Erro ao guardar movimento.';
    emit();
    throw err;
  }
}

async function removeLedgerEntry(id) {
  if (!state.user) return;
  try {
    await authFetch(`/api/ledger/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
    state.lastSync = new Date().toISOString();
    state.error = null;
    emit();
  } catch (err) {
    state.error = err instanceof Error ? err.message : 'Erro ao remover movimento.';
    emit();
    throw err;
  }
}

async function migrateLocalToCloud(localDB) {
  if (!state.user) throw new Error('Inicie sessão primeiro.');
  state.syncing = true;
  state.error = null;
  emit();
  try {
    const cleanPayments = (localDB.payments || []).map(p => ({
      ...p,
      hasProof: Boolean(p.hasProof || p.proof),
      proof: undefined
    }));
    const result = await authFetch('/api/workspace/migrate', {
      method: 'POST',
      body: JSON.stringify({
        school: localDB.school,
        students: localDB.students || [],
        payments: cleanPayments,
        remindersList: localDB.remindersList || [],
        ledger: localDB.ledger || []
      })
    });
    if (result.workspace) {
      applyWorkspacePayload(result.workspace);
    } else {
      await pullAll();
    }
    return result.count || 0;
  } catch (err) {
    state.syncing = false;
    state.error = err instanceof Error ? err.message : 'Erro ao migrar dados.';
    emit();
    throw err;
  }
}

async function addMember(memberUid, displayName, role) {
  if (!state.user) throw new Error('Inicie sessão primeiro.');
  await authFetch('/api/members', {
    method: 'POST',
    body: JSON.stringify({ uid: memberUid, displayName, role })
  });
  await pullAll();
}

async function removeMember(memberUid) {
  if (!state.user) return;
  await authFetch(`/api/members/${encodeURIComponent(memberUid)}`, {
    method: 'DELETE'
  });
  await pullAll();
}

async function switchSchool(targetSchoolId) {
  if (!state.user) return;
  const data = await authFetch('/api/workspace/switch', {
    method: 'POST',
    body: JSON.stringify({ schoolId: targetSchoolId })
  });
  applyWorkspacePayload(data);
}

async function signInGoogle() {
  if (!state.configured || !auth) throw new Error('Autenticação não configurada.');
  const result = await signInWithPopup(auth, googleProvider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (credential?.accessToken) {
    state.accessToken = credential.accessToken;
  }
}

async function getAccessToken() {
  return state.accessToken || null;
}

async function logout() {
  if (!auth) return;
  state.accessToken = null;
  await signOut(auth);
}

async function initCloud() {
  try {
    const res = await fetch('/firebase-applet-config.json');
    if (!res.ok) throw new Error('Config indisponível');
    const cfg = await res.json();
    if (!cfg?.projectId || !cfg?.apiKey) throw new Error('Config incompleta');
    app = initializeApp(cfg);
    auth = getAuth(app);
    googleProvider = new GoogleAuthProvider();
    googleProvider.addScope('https://www.googleapis.com/auth/gmail.send');
    googleProvider.addScope('https://www.googleapis.com/auth/gmail.compose');
    state.configured = true;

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
          await pullAll();
        } catch (err) {
          console.error('Workspace sync error:', err);
        }
      } else {
        state.schoolId = null;
        state.role = 'direcao';
        state.isOwner = false;
        state.members = [];
        state.accessToken = null;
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
  getAccessToken,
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
