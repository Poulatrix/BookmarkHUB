import React, { createContext, useContext, useEffect, useState } from "react";
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithPopup,
  signInAnonymously,
  signOut,
  updateProfile,
  GoogleAuthProvider,
  User as FirebaseUser,
} from "firebase/auth";
import { doc, getDoc, setDoc, serverTimestamp } from "firebase/firestore";
import { auth, driveAuth, db, googleProvider, driveProvider } from "../lib/firebase";
import { UserProfile } from "../types";

// Strictly in-memory OAuth token cache (never stored in localStorage or sessionStorage)
let cachedDriveAccessToken: string | null = null;
let cachedDriveTokenUid: string | null = null;

interface AuthContextType {
  user: UserProfile | null;
  firebaseUser: FirebaseUser | null;
  loading: boolean;
  driveAccessToken: string | null;
  isDriveConnected: boolean;
  signInWithEmail: (email: string, pass: string) => Promise<void>;
  signUpWithEmail: (email: string, pass: string, name: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  connectGoogleDrive: () => Promise<string | null>;
  clearDriveToken: () => void;
  signInDemo: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [driveAccessToken, setDriveAccessToken] = useState<string | null>(null);

  // Sync user profile to Firestore `users/{userId}`
  const syncUserDoc = async (fUser: FirebaseUser, displayName?: string) => {
    try {
      const userRef = doc(db, "users", fUser.uid);
      const userSnap = await getDoc(userRef);
      if (!userSnap.exists()) {
        await setDoc(userRef, {
          email: fUser.email || (fUser.isAnonymous ? "demo@bookmark-ia.saas" : ""),
          displayName:
            displayName ||
            fUser.displayName ||
            (fUser.isAnonymous ? "Invité Démo" : "Utilisateur"),
          createdAt: serverTimestamp(),
        });
      }
    } catch (err) {
      console.warn("User sync warning:", err);
    }
  };

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currUser) => {
      setFirebaseUser(currUser);
      if (currUser) {
        if (cachedDriveTokenUid && cachedDriveTokenUid !== currUser.uid) {
          cachedDriveAccessToken = null;
          cachedDriveTokenUid = null;
          setDriveAccessToken(null);
        } else if (cachedDriveAccessToken && cachedDriveTokenUid === currUser.uid) {
          setDriveAccessToken(cachedDriveAccessToken);
        }

        setUser({
          uid: currUser.uid,
          email: currUser.email,
          displayName:
            currUser.displayName || (currUser.isAnonymous ? "Invité Démo" : "Utilisateur"),
          photoURL: currUser.photoURL,
          isAnonymous: currUser.isAnonymous,
        });
        await syncUserDoc(currUser);
      } else {
        cachedDriveAccessToken = null;
        cachedDriveTokenUid = null;
        setDriveAccessToken(null);
        setUser(null);
      }
      setLoading(false);
    });

    return () => unsubscribe();
  }, []);

  const signInWithEmail = async (email: string, pass: string) => {
    const cred = await signInWithEmailAndPassword(auth, email, pass);
    await syncUserDoc(cred.user);
  };

  const signUpWithEmail = async (email: string, pass: string, name: string) => {
    const cred = await createUserWithEmailAndPassword(auth, email, pass);
    if (name) {
      await updateProfile(cred.user, { displayName: name });
    }
    await syncUserDoc(cred.user, name);
  };

  const signInWithGoogle = async () => {
    const cred = await signInWithPopup(auth, googleProvider);
    await syncUserDoc(cred.user);
  };

  const connectGoogleDrive = async (): Promise<string | null> => {
    const result = await signInWithPopup(driveAuth, driveProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const token = credential?.accessToken || null;
    if (!token) {
      throw new Error("Impossible d'obtenir le jeton d'accès Google Drive.");
    }

    cachedDriveAccessToken = token;
    cachedDriveTokenUid = auth.currentUser?.uid || null;
    setDriveAccessToken(token);
    return token;
  };

  const clearDriveToken = () => {
    cachedDriveAccessToken = null;
    cachedDriveTokenUid = null;
    setDriveAccessToken(null);
    signOut(driveAuth).catch(() => {});
  };

  const signInDemo = async () => {
    const cred = await signInAnonymously(auth);
    await syncUserDoc(cred.user, "Utilisateur Démo");
  };

  const logout = async () => {
    cachedDriveAccessToken = null;
    cachedDriveTokenUid = null;
    setDriveAccessToken(null);
    await Promise.allSettled([signOut(auth), signOut(driveAuth)]);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        firebaseUser,
        loading,
        driveAccessToken,
        isDriveConnected: Boolean(driveAccessToken),
        signInWithEmail,
        signUpWithEmail,
        signInWithGoogle,
        connectGoogleDrive,
        clearDriveToken,
        signInDemo,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth doit être utilisé à l'intérieur d'un AuthProvider");
  }
  return context;
}
