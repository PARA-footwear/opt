const { onCall, HttpsError } = require('firebase-functions/v2/https');
const admin = require('firebase-admin');
const { getFirestore } = require('firebase-admin/firestore');

admin.initializeApp();

const FIRESTORE_DB_ID = 'ai-studio-ee6890f4-e736-41d0-8a70-260bfaa177ff';
const PRIMARY_ADMIN_EMAIL = 'thecupoftea1000@gmail.com';
const db = getFirestore(FIRESTORE_DB_ID);

/**
 * Allows an authenticated admin to directly set a new password for a client account.
 */
exports.adminSetUserPassword = onCall(
  {
    region: 'europe-central2',
    cors: true,
    maxInstances: 5,
  },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Потрібна авторизація адміністратора');
    }

    const callerUid = request.auth.uid;
    const callerEmail = (request.auth.token.email || '').toLowerCase();

    let isAdmin = callerEmail === PRIMARY_ADMIN_EMAIL;
    if (!isAdmin) {
      const callerDoc = await db.collection('users').doc(callerUid).get();
      isAdmin = callerDoc.exists && callerDoc.data()?.role === 'admin';
    }

    if (!isAdmin) {
      throw new HttpsError('permission-denied', 'Тільки адміністратор може змінювати паролі');
    }

    const targetUid = typeof request.data?.targetUid === 'string' ? request.data.targetUid.trim() : '';
    const newPassword = typeof request.data?.newPassword === 'string' ? request.data.newPassword : '';

    if (!targetUid) {
      throw new HttpsError('invalid-argument', 'Не вказано ID користувача');
    }
    if (newPassword.length < 6 || newPassword.length > 64) {
      throw new HttpsError('invalid-argument', 'Пароль має містити від 6 до 64 символів');
    }

    try {
      const targetUser = await admin.auth().getUser(targetUid);
      if (
        (targetUser.email || '').toLowerCase() === PRIMARY_ADMIN_EMAIL &&
        callerEmail !== PRIMARY_ADMIN_EMAIL
      ) {
        throw new HttpsError('permission-denied', 'Неможливо змінити пароль головного адміністратора');
      }

      await admin.auth().updateUser(targetUid, { password: newPassword });
      return { ok: true, uid: targetUid };
    } catch (err) {
      if (err instanceof HttpsError) throw err;
      console.error('adminSetUserPassword error:', err);
      throw new HttpsError('internal', err?.message || 'Помилка оновлення пароля');
    }
  }
);
