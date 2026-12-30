import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  initializeAuth,
  browserLocalPersistence,
  indexedDBLocalPersistence,
  browserPopupRedirectResolver,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut,
  onAuthStateChanged,
  User as FirebaseUser,
} from 'firebase/auth';
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  deleteField,
  increment,
  onSnapshot,
  query,
  where,
  orderBy,
  limit,
  getDocFromServer,
  Timestamp,
  writeBatch,
} from 'firebase/firestore';
import { getStorage, ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { toast } from 'sonner';
import firebaseConfig from '../firebase-applet-config.json';

// Initialize primary Firebase SDK
const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = initializeAuth(app, {
  persistence: [browserLocalPersistence, indexedDBLocalPersistence],
  popupRedirectResolver: browserPopupRedirectResolver,
});
auth.languageCode = 'uk';
export const storage = getStorage(app);
export const functions = getFunctions(app, 'europe-central2');
export const googleProvider = new GoogleAuthProvider();

export const PRIMARY_ADMIN_EMAIL = 'thecupoftea1000@gmail.com';
const PHONE_EMAIL_DOMAIN = 'braxton-opt.local';

const UA_MOBILE_REGEX = /^380(39|50|63|66|67|68|73|75|77|91|92|93|94|95|96|97|98|99)\d{7}$/;

/**
 * Normalizes Ukrainian phone numbers to 12 digits (e.g. "380671234567").
 */
export function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 10 && digits.startsWith('0')) {
    return `38${digits}`;
  }
  if (digits.length === 9 && !digits.startsWith('0')) {
    return `380${digits}`;
  }
  return digits;
}

/**
 * Live input mask for Ukrainian phone numbers: +380 (XX) XXX-XX-XX (max 12 digits).
 */
export function formatUaPhoneInput(raw: string): string {
  let digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('380')) {
    digits = digits.slice(0, 12);
  } else if (digits.startsWith('80')) {
    digits = `3${digits}`.slice(0, 12);
  } else if (digits.startsWith('0')) {
    digits = `38${digits}`.slice(0, 12);
  } else if (digits.startsWith('38')) {
    digits = digits.slice(0, 12);
  } else {
    digits = `380${digits}`.slice(0, 12);
  }

  const local = digits.slice(3); // up to 9 digits after 380
  if (digits.length <= 3) return `+${digits}`;
  if (local.length <= 2) return `+380 (${local}`;
  if (local.length <= 5) return `+380 (${local.slice(0, 2)}) ${local.slice(2)}`;
  if (local.length <= 7)
    return `+380 (${local.slice(0, 2)}) ${local.slice(2, 5)}-${local.slice(5)}`;
  return `+380 (${local.slice(0, 2)}) ${local.slice(2, 5)}-${local.slice(5, 7)}-${local.slice(7, 9)}`;
}

export function formatPhoneDisplay(raw: string): string {
  const digits = normalizePhone(raw);
  if (digits.length === 12 && digits.startsWith('380')) {
    return `+380 (${digits.slice(3, 5)}) ${digits.slice(5, 8)}-${digits.slice(8, 10)}-${digits.slice(10, 12)}`;
  }
  return digits ? `+${digits}` : raw;
}

export function phoneToAuthEmail(rawPhone: string): string {
  const digits = normalizePhone(rawPhone);
  return `${digits}@${PHONE_EMAIL_DOMAIN}`;
}

export function isValidPhone(rawPhone: string): boolean {
  const digits = normalizePhone(rawPhone);
  if (!UA_MOBILE_REGEX.test(digits)) return false;
  const subscriber = digits.slice(5); // last 7 digits
  if (/^(\d)\1{6}$/.test(subscriber)) return false; // reject 0000000, 1111111, etc.
  if (subscriber === '1234567' || subscriber === '7654321') return false;
  return true;
}

// Secondary Firebase app used solely by admins to create client accounts without signing out
function getSecondaryAuth() {
  const existing = getApps().find((a) => a.name === 'admin-client-creator');
  const secondaryApp = existing || initializeApp(firebaseConfig, 'admin-client-creator');
  return getAuth(secondaryApp);
}

export async function createClientAccountAsAdmin(
  rawPhone: string,
  password: string,
  rawEmail?: string
): Promise<{ uid: string; email: string; phone: string }> {
  const digits = normalizePhone(rawPhone);
  if (!isValidPhone(digits)) {
    throw new Error('Некоректний номер телефону');
  }
  if (password.length < 6) {
    throw new Error('Пароль має містити щонайменше 6 символів');
  }
  const cleanEmail = (rawEmail || '').trim().toLowerCase();
  const email = cleanEmail.includes('@') ? cleanEmail : phoneToAuthEmail(digits);
  const secondaryAuth = getSecondaryAuth();
  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, email, password);
    const uid = cred.user.uid;
    await signOut(secondaryAuth);
    return { uid, email, phone: `+${digits}` };
  } catch (error: any) {
    await signOut(secondaryAuth).catch(() => {});
    throw error;
  }
}

// Auth Helpers
export const signInWithGoogle = async () => {
  try {
    const result = await signInWithPopup(auth, googleProvider);
    return result;
  } catch (error: any) {
    console.error('Firebase Sign-In Error:', error.code, error.message);
    if (error.code === 'auth/popup-blocked') {
      toast.error('Спливаюче вікно заблоковано браузером. Дозвольте спливаючі вікна для цього сайту.');
    } else if (error.code === 'auth/unauthorized-domain') {
      toast.error('Цей домен не дозволений для авторизації. Перевірте налаштування Firebase Console.');
    } else if (error.code !== 'auth/popup-closed-by-user') {
      toast.error(`Помилка входу: ${error.message}`);
    }
    throw error;
  }
};

export const signInWithEmailOrPhone = async (identifier: string, password: string) => {
  const clean = identifier.trim();
  const email = clean.includes('@') ? clean.toLowerCase() : phoneToAuthEmail(clean);
  return signInWithEmailAndPassword(auth, email, password);
};

export const signInWithPhoneAndPassword = async (rawPhone: string, password: string) => {
  const email = phoneToAuthEmail(rawPhone);
  return signInWithEmailAndPassword(auth, email, password);
};

export const registerWithEmailAndPassword = async (rawEmail: string, password: string) => {
  return createUserWithEmailAndPassword(auth, rawEmail.trim().toLowerCase(), password);
};

export const registerWithPhoneAndPassword = async (rawPhone: string, password: string) => {
  const email = phoneToAuthEmail(rawPhone);
  return createUserWithEmailAndPassword(auth, email, password);
};

export const resetPasswordByEmail = async (rawEmail: string) => {
  return sendPasswordResetEmail(auth, rawEmail.trim().toLowerCase());
};

export const adminSetClientPassword = async (targetUid: string, newPassword: string) => {
  const callable = httpsCallable<{ targetUid: string; newPassword: string }, { ok: boolean; uid: string }>(
    functions,
    'adminSetUserPassword'
  );
  const res = await callable({ targetUid, newPassword });
  return res.data;
};

export const logout = async () => {
  try {
    await signOut(auth);
  } catch (error) {
    console.error('Logout error:', error);
    toast.error('Помилка при виході з акаунта');
  }
};

// Error Handling
export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Connection Test
async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
testConnection();

export {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  deleteField,
  increment,
  onSnapshot,
  query,
  where,
  orderBy,
  limit,
  Timestamp,
  writeBatch,
  onAuthStateChanged,
  getStorage,
  ref,
  uploadBytes,
  getDownloadURL,
};
export type { FirebaseUser };
