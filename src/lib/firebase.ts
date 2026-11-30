import { initializeApp, getApps, getApp, FirebaseApp } from "firebase/app";
import {
  getAuth,
  GoogleAuthProvider,
  FacebookAuthProvider,
  Auth,
  inMemoryPersistence,
  setPersistence,
} from "firebase/auth";
import { getFirestore, Firestore, doc, getDocFromServer } from "firebase/firestore";
import firebaseConfig from "../../firebase-applet-config.json";
import driveConfig from "../../firebase-drive-config.json";

let app: FirebaseApp;
if (!getApps().length) {
  app = initializeApp({
    apiKey: firebaseConfig.apiKey,
    authDomain: firebaseConfig.authDomain,
    projectId: firebaseConfig.projectId,
    storageBucket: firebaseConfig.storageBucket,
    messagingSenderId: firebaseConfig.messagingSenderId,
    appId: firebaseConfig.appId,
  });
} else {
  app = getApp();
}

const auth: Auth = getAuth(app);

// Secondary isolated Firebase Auth instance dedicated strictly to Google Drive OAuth (drive.file)
const DRIVE_APP_NAME = "google-drive-oauth";
const existingDriveApp = getApps().find((a) => a.name === DRIVE_APP_NAME);
const driveApp: FirebaseApp =
  existingDriveApp ||
  initializeApp(
    {
      apiKey: driveConfig.apiKey,
      authDomain: driveConfig.authDomain,
      projectId: driveConfig.projectId,
      storageBucket: driveConfig.storageBucket,
      messagingSenderId: driveConfig.messagingSenderId,
      appId: driveConfig.appId,
    },
    DRIVE_APP_NAME
  );

const driveAuth: Auth = getAuth(driveApp);
setPersistence(driveAuth, inMemoryPersistence).catch(() => {
  // ignore persistence warning
});

// Initialize Firestore with specific databaseId from config if provided
const firestoreDatabaseId =
  (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId || "(default)";
const db: Firestore = getFirestore(app, firestoreDatabaseId);

export const GOOGLE_DRIVE_SCOPES = ["https://www.googleapis.com/auth/drive.file"];

// Primary sign-in provider: standard identity scopes only (avoids unverified-scope 403 block)
const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });

// Dedicated Google Drive OAuth provider (used only via driveAuth)
const driveProvider = new GoogleAuthProvider();
for (const scope of GOOGLE_DRIVE_SCOPES) {
  driveProvider.addScope(scope);
}
driveProvider.setCustomParameters({ prompt: "consent select_account" });

const facebookProvider = new FacebookAuthProvider();
facebookProvider.addScope("user_posts");
facebookProvider.addScope("instagram_basic");

export enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write",
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error("Firestore Error: ", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Validate Firestore connectivity on app startup
async function testConnection() {
  try {
    await getDocFromServer(doc(db, "test", "connection"));
  } catch (error) {
    if (error instanceof Error && error.message.includes("the client is offline")) {
      console.error("Please check your Firebase configuration.");
    }
  }
}
testConnection();

export { app, auth, driveAuth, db, googleProvider, driveProvider, facebookProvider };
