import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import {
  auth,
  db,
  doc,
  setDoc,
  onSnapshot,
  onAuthStateChanged,
  Timestamp,
  PRIMARY_ADMIN_EMAIL,
  type FirebaseUser,
} from '../firebase';
import type { UserProfile } from '../types';

export type AuthModalTab = 'login' | 'register' | 'invite';

interface AuthContextType {
  user: FirebaseUser | null;
  profile: UserProfile | null;
  loading: boolean;
  isAdmin: boolean;
  canViewPrices: boolean;
  isAccessExpired: boolean;
  vipDiscount: number;
  accessModalOpen: boolean;
  accessModalTab: AuthModalTab;
  prefillInviteCode: string;
  openAccessModal: (tab?: AuthModalTab, inviteCode?: string) => void;
  closeAccessModal: () => void;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  profile: null,
  loading: true,
  isAdmin: false,
  canViewPrices: false,
  isAccessExpired: false,
  vipDiscount: 0,
  accessModalOpen: false,
  accessModalTab: 'register',
  prefillInviteCode: '',
  openAccessModal: () => {},
  closeAccessModal: () => {},
});

export const useAuth = () => useContext(AuthContext);

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [accessModalOpen, setAccessModalOpen] = useState(false);
  const [accessModalTab, setAccessModalTab] = useState<AuthModalTab>('register');
  const [prefillInviteCode, setPrefillInviteCode] = useState('');

  const openAccessModal = useCallback((tab: AuthModalTab = 'register', inviteCode = '') => {
    setAccessModalTab(tab);
    if (inviteCode) setPrefillInviteCode(inviteCode.toUpperCase());
    setAccessModalOpen(true);
  }, []);

  const closeAccessModal = useCallback(() => {
    setAccessModalOpen(false);
  }, []);

  useEffect(() => {
    let unsubscribeProfile: (() => void) | null = null;

    const unsubscribeAuth = onAuthStateChanged(auth, async (u) => {
      if (unsubscribeProfile) {
        unsubscribeProfile();
        unsubscribeProfile = null;
      }

      if (!u) {
        setUser(null);
        setProfile(null);
        setLoading(false);
        return;
      }

      setUser(u);
      const isDefaultAdmin = u.email === PRIMARY_ADMIN_EMAIL && u.emailVerified;

      // Subscribe in real-time to user profile so admin approval unlocks prices immediately
      const userRef = doc(db, 'users', u.uid);
      unsubscribeProfile = onSnapshot(
        userRef,
        async (snap) => {
          if (snap.exists()) {
            const data = snap.data() as Partial<UserProfile>;
            setProfile({
              uid: u.uid,
              email: data.email || u.email || '',
              phone: data.phone,
              displayName: data.displayName || u.displayName || '',
              photoURL: data.photoURL || u.photoURL || '',
              city: data.city,
              delivery: data.delivery,
              businessInfo: data.businessInfo,
              role: isDefaultAdmin ? 'admin' : data.role || 'client',
              accessStatus: isDefaultAdmin
                ? 'approved'
                : data.accessStatus || (data.role === 'admin' ? 'approved' : 'pending'),
              accessExpiresAt: data.accessExpiresAt ?? null,
              inviteCodeUsed: data.inviteCodeUsed,
              discountPerPair: typeof data.discountPerPair === 'number' ? data.discountPerPair : 0,
              utmSource: data.utmSource,
              utmCampaign: data.utmCampaign,
              createdAt: data.createdAt,
            });
            setLoading(false);
          } else if (isDefaultAdmin) {
            // Auto-create primary admin doc on first Google sign-in
            const adminProfile: UserProfile = {
              uid: u.uid,
              email: u.email || PRIMARY_ADMIN_EMAIL,
              displayName: u.displayName || 'Адміністратор',
              photoURL: u.photoURL || '',
              role: 'admin',
              accessStatus: 'approved',
              accessExpiresAt: null,
              createdAt: Timestamp.now(),
            };
            try {
              await setDoc(userRef, adminProfile);
            } catch (err) {
              console.error('Failed to auto-create admin doc:', err);
            }
            setProfile(adminProfile);
            setLoading(false);
          } else if (u.providerData.some((p) => p.providerId === 'google.com')) {
            // Google user without doc yet -> create pending client profile
            const pendingProfile: UserProfile = {
              uid: u.uid,
              email: u.email || '',
              displayName: u.displayName || '',
              photoURL: u.photoURL || '',
              role: 'client',
              accessStatus: 'pending',
              accessExpiresAt: null,
              createdAt: Timestamp.now(),
            };
            try {
              await setDoc(userRef, pendingProfile);
            } catch (err) {
              console.error('Failed to create Google user profile:', err);
            }
            setProfile(pendingProfile);
            setLoading(false);
          } else {
            // Phone registration creates the doc right after createUserWithEmailAndPassword;
            // keep profile null briefly until onSnapshot delivers the created doc
            setProfile(null);
            setLoading(false);
          }
        },
        (error) => {
          console.error('Profile listener error:', error);
          setLoading(false);
        }
      );
    });

    const safetyTimeout = setTimeout(() => setLoading(false), 5000);

    return () => {
      unsubscribeAuth();
      if (unsubscribeProfile) unsubscribeProfile();
      clearTimeout(safetyTimeout);
    };
  }, []);

  const isDefaultAdmin = Boolean(user && user.email === PRIMARY_ADMIN_EMAIL && user.emailVerified);
  const isAdmin = isDefaultAdmin || profile?.role === 'admin';

  const isAccessExpired = Boolean(
    !isAdmin &&
      profile?.accessStatus === 'approved' &&
      profile?.accessExpiresAt &&
      profile.accessExpiresAt.toMillis() <= Date.now()
  );

  const canViewPrices = Boolean(
    isAdmin || (profile?.accessStatus === 'approved' && !isAccessExpired)
  );

  const vipDiscount = !isAdmin && typeof profile?.discountPerPair === 'number' && profile.discountPerPair > 0
    ? profile.discountPerPair
    : 0;

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        loading,
        isAdmin,
        canViewPrices,
        isAccessExpired,
        vipDiscount,
        accessModalOpen,
        accessModalTab,
        prefillInviteCode,
        openAccessModal,
        closeAccessModal,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};
