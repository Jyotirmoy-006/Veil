import type { FirebaseApp } from 'firebase/app';
import type { User } from 'firebase/auth';
import type { ExplanationOutput } from '../ai/schemas';
import type { PrivacyReceipt } from '../pipeline/explain';
import type { EntityType } from '../redaction';

export interface SyncedExplanationPayload {
  readonly documentType: string;
  readonly explanation: ExplanationOutput;
  readonly entityCounts: Readonly<Partial<Record<EntityType, number>>>;
  readonly route: 'on_device' | 'cloud';
  readonly promptVersion: string;
}

export interface SyncedExplanationRecord extends SyncedExplanationPayload {
  readonly id: string;
  readonly createdAtMs: number;
}

/**
 * Builds the minimal Firestore document payload containing ONLY placeholder-safe
 * structured explanation, entity counts, and route metadata. Never includes raw PII or vault.
 */
export function buildSyncedPayload(
  explanation: ExplanationOutput,
  receipt: PrivacyReceipt,
): SyncedExplanationPayload {
  return {
    documentType: explanation.documentType.slice(0, 120),
    explanation,
    entityCounts: receipt.stats.byType,
    route: receipt.route,
    promptVersion: receipt.promptVersion,
  };
}

/**
 * Starts an Anonymous Firebase Auth session ONLY when the user opts into sync.
 * Dynamically imports `firebase/auth` so it is excluded from the initial bundle.
 */
export async function ensureAnonymousUser(app: FirebaseApp): Promise<User> {
  const { getAuth, signInAnonymously } = await import('firebase/auth');
  const auth = getAuth(app);
  if (auth.currentUser) {
    return auth.currentUser;
  }
  const cred = await signInAnonymously(auth);
  return cred.user;
}

/**
 * Saves a redacted explanation record to `users/{uid}/explanations/{id}`.
 */
export async function saveExplanationRecord(
  app: FirebaseApp,
  uid: string,
  payload: SyncedExplanationPayload,
): Promise<string> {
  const { addDoc, collection, getFirestore, serverTimestamp } = await import('firebase/firestore');
  const db = getFirestore(app);
  const colRef = collection(db, 'users', uid, 'explanations');
  const docRef = await addDoc(colRef, {
    ...payload,
    createdAt: serverTimestamp(),
  });
  return docRef.id;
}

/**
 * Lists up to 50 saved explanations for the current user, newest first.
 */
export async function listExplanationRecords(
  app: FirebaseApp,
  uid: string,
): Promise<SyncedExplanationRecord[]> {
  const { collection, getDocs, getFirestore, limit, orderBy, query, Timestamp } =
    await import('firebase/firestore');
  const db = getFirestore(app);
  const q = query(
    collection(db, 'users', uid, 'explanations'),
    orderBy('createdAt', 'desc'),
    limit(50),
  );
  const snapshot = await getDocs(q);
  const records: SyncedExplanationRecord[] = [];

  for (const snap of snapshot.docs) {
    const data = snap.data() as Partial<SyncedExplanationPayload> & { createdAt?: unknown };
    if (!data.explanation || !data.documentType || !data.route) {
      continue;
    }
    const createdAtMs =
      data.createdAt instanceof Timestamp ? data.createdAt.toMillis() : Date.now();
    records.push({
      id: snap.id,
      createdAtMs,
      documentType: data.documentType,
      explanation: data.explanation,
      entityCounts: data.entityCounts ?? {},
      route: data.route,
      promptVersion: data.promptVersion ?? 'v1',
    });
  }

  return records;
}

/**
 * Deletes a single saved explanation from `users/{uid}/explanations/{id}`.
 */
export async function deleteExplanationRecord(
  app: FirebaseApp,
  uid: string,
  id: string,
): Promise<void> {
  const { deleteDoc, doc, getFirestore } = await import('firebase/firestore');
  const db = getFirestore(app);
  await deleteDoc(doc(db, 'users', uid, 'explanations', id));
}

/**
 * Deletes all saved explanations for the current user AND deletes their
 * anonymous Firebase Auth account.
 */
export async function deleteAllUserData(app: FirebaseApp): Promise<void> {
  const { deleteUser, getAuth } = await import('firebase/auth');
  const auth = getAuth(app);
  const user = auth.currentUser;
  if (!user) {
    return;
  }

  const { collection, getDocs, getFirestore, writeBatch } = await import('firebase/firestore');
  const db = getFirestore(app);
  const snapshot = await getDocs(collection(db, 'users', user.uid, 'explanations'));
  if (!snapshot.empty) {
    const batch = writeBatch(db);
    for (const snap of snapshot.docs) {
      batch.delete(snap.ref);
    }
    await batch.commit();
  }

  await deleteUser(user);
}
