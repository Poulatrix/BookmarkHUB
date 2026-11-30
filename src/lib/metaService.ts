import { signInWithPopup, FacebookAuthProvider } from "firebase/auth";
import { doc, setDoc, onSnapshot, serverTimestamp, deleteDoc } from "firebase/firestore";
import { auth, db, facebookProvider, handleFirestoreError, OperationType } from "./firebase";

export interface MetaTokenData {
  accessToken: string | null;
  provider: string;
  scopes: string[];
  status: "connected" | "disconnected";
  updatedAt?: any;
  userMetaName?: string;
  instagramBusinessId?: string;
}

/**
 * Connect to Meta (Facebook & Instagram) via Firebase Auth
 */
export async function connectMetaAccount(userId: string): Promise<{ success: boolean; token?: string; error?: string }> {
  try {
    const result = await signInWithPopup(auth, facebookProvider);
    const credential = FacebookAuthProvider.credentialFromResult(result);
    const accessToken = credential?.accessToken || null;

    if (!accessToken) {
      throw new Error("Impossible d'extraire le token d'accès Meta de l'authentification.");
    }

    const path = `users/${userId}/tokens/meta`;
    const metaDocRef = doc(db, "users", userId, "tokens", "meta");
    try {
      await setDoc(metaDocRef, {
        accessToken: accessToken.trim().slice(0, 2048),
        provider: "facebook_instagram",
        scopes: ["user_posts", "instagram_basic"],
        status: "connected",
        userMetaName: (result.user.displayName || "Compte Meta").slice(0, 120),
        updatedAt: serverTimestamp(),
      });
    } catch (fsErr) {
      handleFirestoreError(fsErr, OperationType.WRITE, path);
    }

    return { success: true, token: accessToken };
  } catch (error: any) {
    console.warn("Meta OAuth connection issue:", error);
    let friendlyMessage = error?.message || "Échec de l'authentification avec Meta.";

    const errCode = error?.code || "";
    if (errCode === "auth/configuration-not-found" || friendlyMessage.includes("configuration-not-found")) {
      friendlyMessage =
        "L'authentification OAuth Facebook directe nécessite l'activation du fournisseur Facebook dans votre console Firebase avec votre App ID Meta. Utilisez l'import direct de liens Facebook/Instagram ci-dessous ou la synchronisation rapide.";
    } else if (errCode === "auth/popup-blocked") {
      friendlyMessage = "La fenêtre popup de connexion a été bloquée par votre navigateur. Veuillez autoriser les popups pour ce site.";
    } else if (errCode === "auth/popup-closed-by-user") {
      friendlyMessage = "La fenêtre de connexion Facebook a été fermée avant la validation.";
    } else if (errCode === "auth/cancelled-popup-request") {
      friendlyMessage = "Une tentative de connexion est déjà en cours.";
    }

    return {
      success: false,
      error: friendlyMessage,
    };
  }
}

/**
 * Manually save or update a Meta Access Token (for developer/test tokens or Graph API Explorer tokens)
 */
export async function saveManualMetaToken(userId: string, accessToken: string, userMetaName = "Compte Meta"): Promise<void> {
  const path = `users/${userId}/tokens/meta`;
  const metaDocRef = doc(db, "users", userId, "tokens", "meta");
  try {
    await setDoc(metaDocRef, {
      accessToken: accessToken.trim().slice(0, 2048),
      provider: "facebook_instagram",
      scopes: ["user_posts", "instagram_basic"],
      status: "connected",
      userMetaName: userMetaName.trim().slice(0, 120),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

/**
 * Disconnect Meta account
 */
export async function disconnectMetaAccount(userId: string): Promise<void> {
  const path = `users/${userId}/tokens/meta`;
  const metaDocRef = doc(db, "users", userId, "tokens", "meta");
  try {
    await deleteDoc(metaDocRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

/**
 * Subscribe to Meta Token status in Firestore
 */
export function subscribeToMetaToken(
  userId: string,
  onData: (data: MetaTokenData | null) => void
) {
  const path = `users/${userId}/tokens/meta`;
  const metaDocRef = doc(db, "users", userId, "tokens", "meta");
  return onSnapshot(
    metaDocRef,
    (snapshot) => {
      if (snapshot.exists()) {
        onData(snapshot.data() as MetaTokenData);
      } else {
        onData(null);
      }
    },
    (err) => {
      console.warn("Meta token snapshot warning:", path, err);
      onData(null);
    }
  );
}

/**
 * Trigger backend social sync: POST /api/social/sync
 */
export async function triggerSocialSync(params: {
  userId: string;
  accessToken?: string | null;
  sources?: ("instagram" | "facebook")[];
  useDemoDataIfNoToken?: boolean;
}): Promise<{
  success: boolean;
  imported: number;
  skipped: number;
  items: any[];
  error?: string;
}> {
  const response = await fetch("/api/social/sync", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({ error: "Erreur de synchronisation réseau." }));
    throw new Error(err.error || "Erreur de synchronisation.");
  }

  return response.json();
}
