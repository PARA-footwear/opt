import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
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
import { toast } from 'sonner';
import firebaseConfig from '../firebase-applet-config.json';

// Initialize primary Firebase SDK
const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
auth.languageCode = 'uk';
export const storage = getStorage(app);
export const googleProvider = new GoogleAuthProvider();

export const PRIMARY_ADMIN_EMAIL = 'thecupoftea1000@gmail.com';
const PHONE_EMAIL_DOMAIN = 'braxton-opt.local';

/**
 * Normalizes Ukrainian/international phone numbers to digits only (e.g. "380671234567").
 */
export function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 10 && digits.startsWith('0')) {
    return `38${digits}`;
  }
  if (digits.length === 9) {
    return `380${digits}`;
  }
  return digits;
}

export function formatPhoneDisplay(raw: string): string {
  const digits = normalizePhone(raw);
  if (digits.length === 12 && digits.startsWith('380')) {
    return `+38 (${digits.slice(2, 5)}) ${digits.slice(5, 8)}-${digits.slice(8, 10)}-${digits.slice(10, 12)}`;
  }
  return digits ? `+${digits}` : raw;
}

export function phoneToAuthEmail(rawPhone: string): string {
  const digits = normalizePhone(rawPhone);
  return `${digits}@${PHONE_EMAIL_DOMAIN}`;
}

export function isValidPhone(rawPhone: string): boolean {
  const digits = normalizePhone(rawPhone);
  return digits.length >= 10 && digits.length <= 15;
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
