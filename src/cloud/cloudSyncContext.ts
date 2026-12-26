import type { User } from 'firebase/auth'
import { createContext, useContext } from 'react'

export type CloudSyncStatus =
  | 'signed_out'
  | 'connecting'
  | 'syncing'
  | 'synced'
  | 'offline'
  | 'error'

export interface CloudSyncContextValue {
  user: User | null
  authReady: boolean
  syncStatus: CloudSyncStatus
  lastSyncedAt: number | null
  cloudExamCount: number
  cloudWrongCount: number
  syncError: string | null
  isInEmbeddedFrame: boolean
  needsOpenInBrowserFallback: boolean
  standaloneBrowserUrl: string
  signInWithGoogle: () => Promise<void>
  signOutCloud: () => Promise<void>
  syncNow: () => Promise<void>
  restoreFromCloud: () => Promise<{ examsRestored: number; wrongsRestored: number }>
}

export const CloudSyncContext = createContext<CloudSyncContextValue | null>(null)

export function useCloudSync(): CloudSyncContextValue {
  const ctx = useContext(CloudSyncContext)
  if (!ctx) {
    throw new Error('useCloudSync must be used inside CloudSyncProvider')
  }
  return ctx
}
