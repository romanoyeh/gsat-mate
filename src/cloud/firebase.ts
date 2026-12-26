import { initializeApp } from 'firebase/app'
import { GoogleAuthProvider, getAuth } from 'firebase/auth'
import { getFirestore } from 'firebase/firestore'
import firebaseConfig from '../../firebase-applet-config.json'

export const app = initializeApp(firebaseConfig)
export const firestoreDb = getFirestore(app, firebaseConfig.firestoreDatabaseId)
export const auth = getAuth(app)
export const googleProvider = new GoogleAuthProvider()
googleProvider.setCustomParameters({ prompt: 'select_account' })

export const OperationType = {
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
} as const

export type OperationType = (typeof OperationType)[keyof typeof OperationType]

export interface FirestoreErrorInfo {
  error: string
  operationType: OperationType
  path: string | null
  authInfo: {
    userId?: string | null
    email?: string | null
    emailVerified?: boolean | null
    isAnonymous?: boolean | null
    tenantId?: string | null
    providerInfo?: { providerId?: string | null; email?: string | null }[]
  }
}

export function isPermissionDeniedError(error: unknown): boolean {
  const code =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code: unknown }).code)
      : ''
  const msg = error instanceof Error ? error.message : String(error)
  return (
    code.includes('permission-denied') ||
    msg.includes('permission-denied') ||
    msg.includes('Missing or insufficient permissions')
  )
}

export function isNetworkUnavailableError(error: unknown): boolean {
  const code =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code: unknown }).code)
      : ''
  const msg = error instanceof Error ? error.message : String(error)
  return (
    code.includes('unavailable') ||
    msg.includes('unavailable') ||
    msg.includes('the client is offline') ||
    msg.includes('network-request-failed')
  )
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const u = auth.currentUser
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    authInfo: {
      userId: u?.uid,
      email: u?.email,
      emailVerified: u?.emailVerified,
      isAnonymous: u?.isAnonymous,
      tenantId: u?.tenantId,
      providerInfo:
        u?.providerData?.map((p) => ({ providerId: p.providerId, email: p.email })) || [],
    },
  }
  console.error('Firestore Error: ', JSON.stringify(errInfo))
  throw new Error(JSON.stringify(errInfo))
}
