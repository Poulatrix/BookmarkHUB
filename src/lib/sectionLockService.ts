import {
  collection,
  doc,
  setDoc,
  deleteDoc,
  onSnapshot,
  serverTimestamp,
} from "firebase/firestore";
import { db, handleFirestoreError, OperationType } from "./firebase";
import { SectionLock } from "../types";

async function sha256Hex(input: string): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const hashBuffer = await crypto.subtle.digest("SHA-256", encoded);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function generateSaltHex(bytes = 16): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function getSectionLockDocId(sectionName: string): Promise<string> {
  return await sha256Hex(sectionName.trim().toLowerCase());
}

export async function hashSectionPassword(password: string, salt: string): Promise<string> {
  return await sha256Hex(`${salt}::${password}`);
}

export async function verifySectionPassword(lock: SectionLock, password: string): Promise<boolean> {
  if (!lock?.salt || !lock?.passwordHash || !password) return false;
  const candidate = await hashSectionPassword(password, lock.salt);
  return candidate === lock.passwordHash;
}

export function subscribeToSectionLocks(
  userId: string,
  onData: (locks: SectionLock[]) => void,
  onError?: (error: unknown) => void
) {
  const path = `users/${userId}/sectionLocks`;
  const colRef = collection(db, "users", userId, "sectionLocks");

  return onSnapshot(
    colRef,
    (snapshot) => {
      const locks: SectionLock[] = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data();
        if (data?.sectionName && data?.salt && data?.passwordHash) {
          locks.push({
            id: docSnap.id,
            sectionName: String(data.sectionName),
            salt: String(data.salt),
            passwordHash: String(data.passwordHash),
            createdAt: data.createdAt,
            updatedAt: data.updatedAt,
          });
        }
      });
      onData(locks);
    },
    (err) => {
      if (onError) onError(err);
      else handleFirestoreError(err, OperationType.LIST, path);
    }
  );
}

export async function setSectionPassword(
  userId: string,
  sectionName: string,
  password: string
): Promise<void> {
  const cleanSection = sectionName.trim().slice(0, 120);
  if (!cleanSection) throw new Error("Le nom de la section est requis.");
  if (password.length < 4) {
    throw new Error("Le mot de passe doit contenir au moins 4 caractères.");
  }

  const lockId = await getSectionLockDocId(cleanSection);
  const path = `users/${userId}/sectionLocks/${lockId}`;
  const salt = generateSaltHex(16);
  const passwordHash = await hashSectionPassword(password, salt);

  try {
    await setDoc(doc(db, "users", userId, "sectionLocks", lockId), {
      sectionName: cleanSection,
      salt,
      passwordHash,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function removeSectionPassword(userId: string, sectionName: string): Promise<void> {
  const lockId = await getSectionLockDocId(sectionName.trim());
  const path = `users/${userId}/sectionLocks/${lockId}`;

  try {
    await deleteDoc(doc(db, "users", userId, "sectionLocks", lockId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
