// Collegamento a Firebase: login Google + database Firestore.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, onAuthStateChanged, signOut } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { getFirestore, doc, getDoc, setDoc, deleteDoc, collection, getDocs, onSnapshot, serverTimestamp, runTransaction } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { firebaseConfig, OWNER_EMAILS } from './config.js';

const owners = OWNER_EMAILS.map(e => e.trim().toLowerCase());
const configured = firebaseConfig.apiKey && !firebaseConfig.apiKey.startsWith('INSERISCI');
let backend;

if (!configured) {
  backend = {
    isOwner: () => false,
    onUser: cb => cb(null),
    signIn: () => Promise.reject(new Error('sito non ancora configurato (config.js)')),
    signOut: () => {}
  };
} else {
  const app = initializeApp(firebaseConfig);
  const auth = getAuth(app);
  auth.languageCode = 'it';
  const db = getFirestore(app);
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  backend = {
    isOwner: email => owners.includes(email),
    onUser: cb => onAuthStateChanged(auth, cb),
    async signIn() {
      try { await signInWithPopup(auth, provider); }
      catch (err) {
        if (['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment'].includes(err.code)) return signInWithRedirect(auth, provider);
        if (err.code === 'auth/popup-closed-by-user' || err.code === 'auth/cancelled-popup-request') return;
        throw err;
      }
    },
    signOut: () => { try { localStorage.removeItem('fc_raw'); } catch (e) {} return signOut(auth); },
    async getMember(email) {
      const s = await getDoc(doc(db, 'users', email));
      return s.exists() ? s.data() : null;
    },
    watchLeague(cb, onErr) {
      const L = {}, seen = { current: false, old: false, sync: false, ops: false };
      const emit = () => { if (seen.current && seen.old && seen.sync && seen.ops) cb({ ...L }); };
      const fail = err => { console.error(err); onErr && onErr(err); };
      const subs = ['current', 'old'].map(k => onSnapshot(doc(db, 'league', k), s => {
        seen[k] = true; if (s.exists()) L[k] = s.data(); else delete L[k]; emit();
      }, fail));
      // storico delle operazioni di mercato registrate dall'app
      // stagioni passate per lo Storico (si caricheranno più avanti)
      subs.push(onSnapshot(doc(db, 'league', 'history'), s => { L.history = s.exists() ? s.data() : null; emit(); }, fail));
      subs.push(onSnapshot(doc(db, 'league', 'ops'), s => { seen.ops = true; L.ops = s.exists() ? (s.data().list || []) : []; emit(); }, fail));
      // dati inviati automaticamente dal Google Sheet: a ogni nuovo invio si rileggono i fogli
      let lastAt = null;
      subs.push(onSnapshot(doc(db, 'league', 'sync'), async s => {
        if (!s.exists()) { delete L.sync; delete L.raw; seen.sync = true; return emit(); }
        const meta = s.data(), at = meta.at?.toMillis?.() ?? 0;
        if (at === lastAt && L.raw) return;
        lastAt = at;
        try {
          // copia locale: i dati del foglio si riscaricano solo se c'è stato un nuovo invio
          let raw = null;
          try { const c = JSON.parse(localStorage.getItem('fc_raw') || 'null'); if (c && c.at === at && c.raw) raw = c.raw; } catch (e) {}
          if (!raw) {
            const q = await getDocs(collection(db, 'raw')); raw = {};
            q.docs.forEach(d => { const x = d.data(); raw[x.name || d.id] = x.json; });
            try { localStorage.setItem('fc_raw', JSON.stringify({ at, raw })); } catch (e) {}
          }
          L.sync = { at, by: meta.by || '', file: meta.file || '' }; L.raw = raw;
        } catch (err) { fail(err); }
        seen.sync = true; emit();
      }, fail));
      return () => subs.forEach(u => u());
    },
    saveOp: op => runTransaction(db, async tx => {
      const r = doc(db, 'league', 'ops'), s = await tx.get(r);
      const list = s.exists() ? (s.data().list || []) : [];
      list.push(op); tx.set(r, { list, updatedAt: serverTimestamp() });
    }),
    // revoca (o ripristino, con restore = true) di una o più operazioni, in un colpo solo
    revokeOp: (ids, by, restore) => runTransaction(db, async tx => {
      const r = doc(db, 'league', 'ops'), s = await tx.get(r);
      const list = s.exists() ? (s.data().list || []) : [];
      for (const id of [].concat(ids)) {
        const op = list.find(x => x.id === id); if (!op) throw new Error('operazione non trovata');
        op.revoked = restore ? null : { at: new Date().toISOString(), by };
        (op.log ||= []).push({ at: new Date().toISOString(), by, what: restore ? 'ripristinata' : 'revocata' });
      }
      tx.set(r, { list, updatedAt: serverTimestamp() });
    }),
    // eliminazione definitiva di una o più operazioni dallo storico
    deleteOps: ids => runTransaction(db, async tx => {
      const r = doc(db, 'league', 'ops'), s = await tx.get(r), del = new Set([].concat(ids));
      const list = (s.exists() ? (s.data().list || []) : []).filter(x => !del.has(x.id));
      tx.set(r, { list, updatedAt: serverTimestamp() });
    }),
    saveLeague: (k, v) => setDoc(doc(db, 'league', k), { ...v, updatedAt: serverTimestamp() }),
    async listUsers() {
      const q = await getDocs(collection(db, 'users'));
      return q.docs.map(d => ({ email: d.id, ...d.data() }));
    },
    setUser: (email, v) => setDoc(doc(db, 'users', email.trim().toLowerCase()), { team: v.team || null, admin: !!v.admin }),
    delUser: email => deleteDoc(doc(db, 'users', email))
  };
}

window.FCBackend = backend;
window.dispatchEvent(new Event('fc-backend'));
