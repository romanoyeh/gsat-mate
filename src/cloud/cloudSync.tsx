import { type User, onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth'
import {
  type Unsubscribe,
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  where,
  writeBatch,
} from 'firebase/firestore'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import {
  db,
  getSettings,
  onLocalDbChanged,
  runApplyingRemoteChanges,
} from '../db/database'
import {
  CloudSyncContext,
  type CloudSyncContextValue,
  type CloudSyncStatus,
} from './cloudSyncContext'
import {
  OperationType,
  auth,
  firestoreDb,
  googleProvider,
  handleFirestoreError,
  isNetworkUnavailableError,
  isPermissionDeniedError,
} from './firebase'
import {
  type CloudExamDoc,
  type CloudSettingsDoc,
  type CloudWrongDoc,
  type OutboundWrite,
  type RemoteExamMeta,
  type RemoteSettingsMeta,
  type RemoteWrongMeta,
  computeOutboundDiffs,
  reconcileExamsSnapshot,
  reconcileSettingsSnapshot,
  reconcileWrongsSnapshot,
} from './syncMerge'

function getStandaloneUrl(): string {
  if (typeof window === 'undefined') return ''
  try {
    const url = new URL(window.location.href)
    if (url.hostname === '127.0.0.1') {
      url.hostname = 'localhost'
    }
    return url.toString()
  } catch {
    return window.location.href
  }
}

function detectEmbeddedFrame(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return window.self !== window.top
  } catch {
    return true
  }
}

function mapAuthErrorToMessage(err: unknown): { message: string; showOpenLink: boolean } {
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code: unknown }).code)
      : ''
  if (code === 'auth/popup-blocked') {
    return {
      message: 'Pop-up was blocked. Allow pop-ups or open in a new tab to sign in.',
      showOpenLink: true,
    }
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return {
      message: 'Google sign-in canceled. If using an embedded view, open in a new tab below.',
      showOpenLink: true,
    }
  }
  if (code === 'auth/unauthorized-domain') {
    return {
      message: 'This domain is syncing Google Sign-In settings. Wait a minute and refresh.',
      showOpenLink: true,
    }
  }
  if (code === 'auth/network-request-failed') {
    return {
      message: 'Network unavailable. Check your connection and retry (local data is safe).',
      showOpenLink: false,
    }
  }
  return {
    message: err instanceof Error ? err.message : 'Google sign-in failed. Please retry.',
    showOpenLink: false,
  }
}

async function commitWritesInChunks(writes: OutboundWrite[]): Promise<void> {
  const CHUNK_SIZE = 400
  for (let i = 0; i < writes.length; i += CHUNK_SIZE) {
    const chunk = writes.slice(i, i + CHUNK_SIZE)
    const batch = writeBatch(firestoreDb)
    for (const item of chunk) {
      batch.set(doc(firestoreDb, item.collection, item.docId), item.data)
    }
    await batch.commit()
  }
}

export function CloudSyncProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [authReady, setAuthReady] = useState(false)
  const [syncStatus, setSyncStatus] = useState<CloudSyncStatus>('signed_out')
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null)
  const [cloudExamCount, setCloudExamCount] = useState(0)
  const [cloudWrongCount, setCloudWrongCount] = useState(0)
  const [syncError, setSyncError] = useState<string | null>(null)
  const [needsOpenInBrowserFallback, setNeedsOpenInBrowserFallback] = useState<boolean>(() =>
    detectEmbeddedFrame(),
  )

  const isInEmbeddedFrame = useMemo(() => detectEmbeddedFrame(), [])
  const standaloneBrowserUrl = useMemo(() => getStandaloneUrl(), [])

  const activeUserRef = useRef<User | null>(null)
  const remoteExamMapRef = useRef<Map<string, RemoteExamMeta>>(new Map())
  const remoteWrongMapRef = useRef<Map<string, RemoteWrongMeta>>(new Map())
  const remoteSettingsMetaRef = useRef<RemoteSettingsMeta | null>(null)
  const readyFlagsRef = useRef<{ exams: boolean; wrongs: boolean; settings: boolean }>({
    exams: false,
    wrongs: false,
    settings: false,
  })
  const pushTimerRef = useRef<number | null>(null)
  const pushingRef = useRef(false)
  const pushQueuedRef = useRef(false)

  const clearPushTimer = useCallback(() => {
    if (pushTimerRef.current !== null) {
      window.clearTimeout(pushTimerRef.current)
      pushTimerRef.current = null
    }
  }, [])

  const pushLocalChangesToCloud = useCallback(async (forceAllReady = false) => {
    const initialUser = activeUserRef.current
    if (!initialUser) return
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setSyncStatus('offline')
      return
    }
    const flags = readyFlagsRef.current
    if (!forceAllReady && (!flags.exams || !flags.wrongs || !flags.settings)) {
      return
    }
    if (pushingRef.current) {
      pushQueuedRef.current = true
      return
    }

    pushingRef.current = true
    try {
      do {
        pushQueuedRef.current = false
        const currentUser = activeUserRef.current
        if (!currentUser) break
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          setSyncStatus('offline')
          break
        }

        const [localExams, localWrongs, localSettings, localTombstones] = await Promise.all([
          db.exams.toArray(),
          db.wrongQuestions.toArray(),
          getSettings(),
          db.deletedRecords.toArray(),
        ])

        const writes = computeOutboundDiffs({
          uid: currentUser.uid,
          localExams,
          localWrongs,
          localSettings,
          localTombstones,
          remoteExamMap: remoteExamMapRef.current,
          remoteWrongMap: remoteWrongMapRef.current,
          remoteSettingsMeta: remoteSettingsMetaRef.current,
        })

        if (writes.length > 0) {
          setSyncStatus('syncing')
          await commitWritesInChunks(writes)
          for (const w of writes) {
            if (w.collection === 'cloudExams') {
              const d = w.data as CloudExamDoc
              remoteExamMapRef.current.set(d.recordId, {
                docId: w.docId,
                recordId: d.recordId,
                subject: d.subject,
                deleted: d.deleted,
                createdAt: d.createdAt,
                updatedAt: d.updatedAt,
              })
            } else if (w.collection === 'cloudWrongs') {
              const d = w.data as CloudWrongDoc
              remoteWrongMapRef.current.set(d.recordId, {
                docId: w.docId,
                recordId: d.recordId,
                examId: d.examId,
                subject: d.subject,
                deleted: d.deleted,
                createdAt: d.createdAt,
                updatedAt: d.updatedAt,
              })
            } else {
              const d = w.data as CloudSettingsDoc
              remoteSettingsMetaRef.current = { updatedAt: d.updatedAt }
            }
          }
          setCloudExamCount(
            Array.from(remoteExamMapRef.current.values()).filter((e) => !e.deleted).length,
          )
          setCloudWrongCount(
            Array.from(remoteWrongMapRef.current.values()).filter((w) => !w.deleted).length,
          )
        }

        setSyncError(null)
        setLastSyncedAt(Date.now())
        setSyncStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'synced')
      } while (pushQueuedRef.current)
    } catch (err) {
      pushQueuedRef.current = false
      if (isPermissionDeniedError(err)) {
        setSyncError('Cloud permission error. Please sign in with Google again.')
        setSyncStatus('error')
        handleFirestoreError(err, OperationType.WRITE, 'cloudSync/batch')
      } else if (isNetworkUnavailableError(err) || (typeof navigator !== 'undefined' && !navigator.onLine)) {
        setSyncError(null)
        setSyncStatus('offline')
      } else {
        setSyncError(err instanceof Error ? err.message : 'Cloud sync temporarily failed; retrying automatically.')
        setSyncStatus('error')
      }
    } finally {
      pushingRef.current = false
    }
  }, [])

  const schedulePush = useCallback(
    (delayMs = 750) => {
      if (!activeUserRef.current) return
      clearPushTimer()
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setSyncStatus('offline')
        return
      }
      pushTimerRef.current = window.setTimeout(() => {
        pushTimerRef.current = null
        void pushLocalChangesToCloud()
      }, delayMs)
    },
    [clearPushTimer, pushLocalChangesToCloud],
  )

  useEffect(() => {
    let unsubs: Unsubscribe[] = []

    const teardownListeners = () => {
      for (const unsub of unsubs) {
        unsub()
      }
      unsubs = []
      clearPushTimer()
      remoteExamMapRef.current = new Map()
      remoteWrongMapRef.current = new Map()
      remoteSettingsMetaRef.current = null
      readyFlagsRef.current = { exams: false, wrongs: false, settings: false }
    }

    const unsubAuth = onAuthStateChanged(auth, (nextUser) => {
      teardownListeners()
      activeUserRef.current = nextUser
      setUser(nextUser)
      setAuthReady(true)

      if (!nextUser) {
        setSyncStatus('signed_out')
        setCloudExamCount(0)
        setCloudWrongCount(0)
        setSyncError(null)
        return
      }

      setSyncError(null)
      setSyncStatus(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'connecting')

      const maybeInitialPush = () => {
        const flags = readyFlagsRef.current
        if (flags.exams && flags.wrongs && flags.settings) {
          void pushLocalChangesToCloud(true)
        }
      }

      const examsQuery = query(
        collection(firestoreDb, 'cloudExams'),
        where('ownerId', '==', nextUser.uid),
      )
      const wrongsQuery = query(
        collection(firestoreDb, 'cloudWrongs'),
        where('ownerId', '==', nextUser.uid),
      )
      const settingsDocRef = doc(firestoreDb, 'cloudSettings', nextUser.uid)

      unsubs.push(
        onSnapshot(
          examsQuery,
          async (snap) => {
            const docs: CloudExamDoc[] = []
            const nextMeta = new Map<string, RemoteExamMeta>()
            let activeCount = 0
            for (const docSnap of snap.docs) {
              const data = docSnap.data() as CloudExamDoc
              docs.push(data)
              if (!data.deleted) activeCount += 1
              nextMeta.set(data.recordId, {
                docId: docSnap.id,
                recordId: data.recordId,
                subject: data.subject,
                deleted: Boolean(data.deleted),
                createdAt: data.createdAt,
                updatedAt: data.updatedAt,
              })
            }
            remoteExamMapRef.current = nextMeta
            setCloudExamCount(activeCount)

            const [localExams, localTombstones] = await Promise.all([
              db.exams.toArray(),
              db.deletedRecords.toArray(),
            ])
            const result = reconcileExamsSnapshot(docs, localExams, localTombstones)
            if (
              result.toPut.length > 0 ||
              result.toDeleteIds.length > 0 ||
              result.clearTombstoneIds.length > 0 ||
              result.putTombstones.length > 0
            ) {
              await runApplyingRemoteChanges(() =>
                db.transaction('rw', db.exams, db.deletedRecords, async () => {
                  if (result.toPut.length > 0) await db.exams.bulkPut(result.toPut)
                  if (result.toDeleteIds.length > 0) await db.exams.bulkDelete(result.toDeleteIds)
                  if (result.clearTombstoneIds.length > 0) {
                    await db.deletedRecords.bulkDelete(result.clearTombstoneIds)
                  }
                  if (result.putTombstones.length > 0) {
                    await db.deletedRecords.bulkPut(result.putTombstones)
                  }
                }),
              )
            }

            if (!readyFlagsRef.current.exams) {
              readyFlagsRef.current.exams = true
              maybeInitialPush()
            } else if (!snap.metadata.fromCache) {
              setLastSyncedAt(Date.now())
              if (!pushingRef.current) setSyncStatus('synced')
            }
          },
          (err) => {
            if (isPermissionDeniedError(err)) {
              setSyncError('Cloud exams permission error. Please sign in again.')
              setSyncStatus('error')
              handleFirestoreError(err, OperationType.LIST, 'cloudExams')
            } else {
              setSyncStatus('offline')
            }
          },
        ),
      )

      unsubs.push(
        onSnapshot(
          wrongsQuery,
          async (snap) => {
            const docs: CloudWrongDoc[] = []
            const nextMeta = new Map<string, RemoteWrongMeta>()
            let activeCount = 0
            for (const docSnap of snap.docs) {
              const data = docSnap.data() as CloudWrongDoc
              docs.push(data)
              if (!data.deleted) activeCount += 1
              nextMeta.set(data.recordId, {
                docId: docSnap.id,
                recordId: data.recordId,
                examId: data.examId,
                subject: data.subject,
                deleted: Boolean(data.deleted),
                createdAt: data.createdAt,
                updatedAt: data.updatedAt,
              })
            }
            remoteWrongMapRef.current = nextMeta
            setCloudWrongCount(activeCount)

            const [localWrongs, localTombstones] = await Promise.all([
              db.wrongQuestions.toArray(),
              db.deletedRecords.toArray(),
            ])
            const result = reconcileWrongsSnapshot(docs, localWrongs, localTombstones)
            if (
              result.toPut.length > 0 ||
              result.toDeleteIds.length > 0 ||
              result.clearTombstoneIds.length > 0 ||
              result.putTombstones.length > 0
            ) {
              await runApplyingRemoteChanges(() =>
                db.transaction('rw', db.wrongQuestions, db.deletedRecords, async () => {
                  if (result.toPut.length > 0) await db.wrongQuestions.bulkPut(result.toPut)
                  if (result.toDeleteIds.length > 0) {
                    await db.wrongQuestions.bulkDelete(result.toDeleteIds)
                  }
                  if (result.clearTombstoneIds.length > 0) {
                    await db.deletedRecords.bulkDelete(result.clearTombstoneIds)
                  }
                  if (result.putTombstones.length > 0) {
                    await db.deletedRecords.bulkPut(result.putTombstones)
                  }
                }),
              )
            }

            if (!readyFlagsRef.current.wrongs) {
              readyFlagsRef.current.wrongs = true
              maybeInitialPush()
            } else if (!snap.metadata.fromCache) {
              setLastSyncedAt(Date.now())
              if (!pushingRef.current) setSyncStatus('synced')
            }
          },
          (err) => {
            if (isPermissionDeniedError(err)) {
              setSyncError('Cloud wrongs permission error. Please sign in again.')
              setSyncStatus('error')
              handleFirestoreError(err, OperationType.LIST, 'cloudWrongs')
            } else {
              setSyncStatus('offline')
            }
          },
        ),
      )

      unsubs.push(
        onSnapshot(
          settingsDocRef,
          async (snap) => {
            const data = snap.exists() ? (snap.data() as CloudSettingsDoc) : null
            remoteSettingsMetaRef.current = data ? { updatedAt: data.updatedAt } : null

            const localSettings = await getSettings()
            const nextSettings = reconcileSettingsSnapshot(data, localSettings)
            if (nextSettings) {
              await runApplyingRemoteChanges(() => db.settings.put(nextSettings))
            }

            if (!readyFlagsRef.current.settings) {
              readyFlagsRef.current.settings = true
              maybeInitialPush()
            } else if (!snap.metadata.fromCache) {
              setLastSyncedAt(Date.now())
              if (!pushingRef.current) setSyncStatus('synced')
            }
          },
          (err) => {
            if (isPermissionDeniedError(err)) {
              setSyncError('Cloud settings permission error. Please sign in again.')
              setSyncStatus('error')
              handleFirestoreError(err, OperationType.GET, `cloudSettings/${nextUser.uid}`)
            } else {
              setSyncStatus('offline')
            }
          },
        ),
      )
    })

    return () => {
      unsubAuth()
      teardownListeners()
    }
  }, [clearPushTimer, pushLocalChangesToCloud])

  useEffect(() => {
    const unsubDb = onLocalDbChanged(() => {
      schedulePush(750)
    })
    const onOnline = () => {
      if (activeUserRef.current) {
        void pushLocalChangesToCloud()
      }
    }
    const onOffline = () => {
      if (activeUserRef.current) {
        setSyncStatus('offline')
      }
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden' && activeUserRef.current) {
        clearPushTimer()
        void pushLocalChangesToCloud()
      }
    }
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      unsubDb()
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [clearPushTimer, pushLocalChangesToCloud, schedulePush])

  const signInWithGoogle = useCallback(async () => {
    const standaloneUrl = new URL(window.location.href)
    if (standaloneUrl.hostname === '127.0.0.1') {
      standaloneUrl.hostname = 'localhost'
      window.location.replace(standaloneUrl.toString())
      return
    }
    setSyncError(null)
    try {
      await signInWithPopup(auth, googleProvider)
      setNeedsOpenInBrowserFallback(false)
    } catch (err) {
      const mapped = mapAuthErrorToMessage(err)
      setSyncError(mapped.message)
      if (mapped.showOpenLink) {
        setNeedsOpenInBrowserFallback(true)
      }
    }
  }, [])

  const signOutCloud = useCallback(async () => {
    clearPushTimer()
    setSyncError(null)
    await signOut(auth)
  }, [clearPushTimer])

  const syncNow = useCallback(async () => {
    if (!activeUserRef.current) return
    clearPushTimer()
    await pushLocalChangesToCloud(true)
  }, [clearPushTimer, pushLocalChangesToCloud])

  const restoreFromCloud = useCallback(async () => {
    const currentUser = activeUserRef.current
    if (!currentUser) {
      throw new Error('Please sign in with Google first.')
    }
    setSyncStatus('syncing')
    setSyncError(null)
    try {
      const [examsSnap, wrongsSnap, settingsSnap] = await Promise.all([
        getDocs(
          query(collection(firestoreDb, 'cloudExams'), where('ownerId', '==', currentUser.uid)),
        ),
        getDocs(
          query(collection(firestoreDb, 'cloudWrongs'), where('ownerId', '==', currentUser.uid)),
        ),
        getDoc(doc(firestoreDb, 'cloudSettings', currentUser.uid)),
      ])

      const examDocs = examsSnap.docs.map((d) => d.data() as CloudExamDoc)
      const wrongDocs = wrongsSnap.docs.map((d) => d.data() as CloudWrongDoc)
      const settingsDoc = settingsSnap.exists() ? (settingsSnap.data() as CloudSettingsDoc) : null

      const [localExams, localWrongs, localSettings, localTombstones] = await Promise.all([
        db.exams.toArray(),
        db.wrongQuestions.toArray(),
        getSettings(),
        db.deletedRecords.toArray(),
      ])

      const examResult = reconcileExamsSnapshot(examDocs, localExams, localTombstones, {
        restoreMode: true,
      })
      const wrongResult = reconcileWrongsSnapshot(wrongDocs, localWrongs, localTombstones, {
        restoreMode: true,
      })
      const nextSettings = reconcileSettingsSnapshot(settingsDoc, localSettings)

      await runApplyingRemoteChanges(() =>
        db.transaction('rw', db.exams, db.wrongQuestions, db.settings, db.deletedRecords, async () => {
          if (examResult.toPut.length > 0) await db.exams.bulkPut(examResult.toPut)
          if (wrongResult.toPut.length > 0) await db.wrongQuestions.bulkPut(wrongResult.toPut)
          const clearIds = [...examResult.clearTombstoneIds, ...wrongResult.clearTombstoneIds]
          if (clearIds.length > 0) await db.deletedRecords.bulkDelete(clearIds)
          if (nextSettings) await db.settings.put(nextSettings)
        }),
      )

      setLastSyncedAt(Date.now())
      setSyncStatus('synced')
      return {
        examsRestored: examResult.toPut.length,
        wrongsRestored: wrongResult.toPut.length,
      }
    } catch (err) {
      if (isPermissionDeniedError(err)) {
        setSyncError('Restore failed: cloud permission error.')
        setSyncStatus('error')
        handleFirestoreError(err, OperationType.GET, 'cloudSync/restore')
      } else if (isNetworkUnavailableError(err)) {
        setSyncError('Offline — reconnect to restore from cloud.')
        setSyncStatus('offline')
      } else {
        setSyncError(err instanceof Error ? err.message : 'Cloud restore failed.')
        setSyncStatus('error')
      }
      throw err
    }
  }, [])

  const value: CloudSyncContextValue = useMemo(
    () => ({
      user,
      authReady,
      syncStatus,
      lastSyncedAt,
      cloudExamCount,
      cloudWrongCount,
      syncError,
      isInEmbeddedFrame,
      needsOpenInBrowserFallback,
      standaloneBrowserUrl,
      signInWithGoogle,
      signOutCloud,
      syncNow,
      restoreFromCloud,
    }),
    [
      user,
      authReady,
      syncStatus,
      lastSyncedAt,
      cloudExamCount,
      cloudWrongCount,
      syncError,
      isInEmbeddedFrame,
      needsOpenInBrowserFallback,
      standaloneBrowserUrl,
      signInWithGoogle,
      signOutCloud,
      syncNow,
      restoreFromCloud,
    ],
  )

  return <CloudSyncContext.Provider value={value}>{children}</CloudSyncContext.Provider>
}

