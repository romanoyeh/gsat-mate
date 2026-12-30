import type {
  AppSettings,
  DeletedRecord,
  ExamRecord,
  ExamStatus,
  SubjectId,
  WrongQuestionRecord,
} from '../types/exam'
import type { PlannerSectionKey } from '../types/planner'
import {
  mergePlannerStates,
  normalizePlannerState,
  prunePlannerForCloudLimit,
} from '../utils/plannerUtils'

const MAX_CLOUD_SETTINGS_BYTES = 49000
const PLANNER_SECTION_KEYS: readonly PlannerSectionKey[] = [
  'timetable',
  'swaps',
  'todos',
  'presets',
  'widgets',
]

export interface CloudExamDoc {
  ownerId: string
  recordId: string
  subject: SubjectId
  title: string
  status: ExamStatus
  deleted: boolean
  createdAt: number
  updatedAt: number
  payloadJson: string
}

export interface CloudWrongDoc {
  ownerId: string
  recordId: string
  examId: string
  subject: SubjectId
  corrected: boolean
  removed: boolean
  deleted: boolean
  createdAt: number
  updatedAt: number
  payloadJson: string
}

export interface CloudSettingsDoc {
  ownerId: string
  updatedAt: number
  payloadJson: string
}

export interface RemoteExamMeta {
  docId: string
  recordId: string
  subject: SubjectId
  deleted: boolean
  createdAt: number
  updatedAt: number
}

export interface RemoteWrongMeta {
  docId: string
  recordId: string
  examId: string
  subject: SubjectId
  deleted: boolean
  createdAt: number
  updatedAt: number
}

export interface RemoteSettingsMeta {
  updatedAt: number
}

export function sanitizeCloudRecordId(id: string, maxLen: number): string {
  const cleaned = id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, maxLen)
  return cleaned.length > 0 ? cleaned : 'rec'
}

export function makeCloudDocId(uid: string, safeRecordId: string): string {
  return `${uid}__${safeRecordId}`
}

export function toSafeEpochMs(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return 0
  }
  return Math.floor(value)
}

export function serializeExamDoc(
  uid: string,
  exam: ExamRecord,
  existingMeta?: RemoteExamMeta,
): CloudExamDoc {
  const recordId = existingMeta?.recordId ?? sanitizeCloudRecordId(exam.id, 120)
  const createdAt = existingMeta ? toSafeEpochMs(existingMeta.createdAt) : toSafeEpochMs(exam.createdAt)
  const updatedAt = toSafeEpochMs(exam.updatedAt)
  const title = (exam.title || '未命名模考').slice(0, 200)
  return {
    ownerId: uid,
    recordId,
    subject: exam.subject,
    title,
    status: exam.status,
    deleted: false,
    createdAt,
    updatedAt,
    payloadJson: JSON.stringify(exam),
  }
}

export function serializeExamTombstone(
  uid: string,
  tombstone: DeletedRecord,
  existingMeta: RemoteExamMeta,
): CloudExamDoc {
  return {
    ownerId: uid,
    recordId: existingMeta.recordId,
    subject: existingMeta.subject,
    title: 'deleted',
    status: 'in_progress',
    deleted: true,
    createdAt: toSafeEpochMs(existingMeta.createdAt),
    updatedAt: toSafeEpochMs(tombstone.deletedAt),
    payloadJson: '{}',
  }
}

export function serializeWrongDoc(
  uid: string,
  wrong: WrongQuestionRecord,
  existingMeta?: RemoteWrongMeta,
): CloudWrongDoc {
  const recordId = existingMeta?.recordId ?? sanitizeCloudRecordId(wrong.id, 200)
  const examId = existingMeta?.examId ?? sanitizeCloudRecordId(wrong.examId, 120)
  const createdAt = existingMeta ? toSafeEpochMs(existingMeta.createdAt) : toSafeEpochMs(wrong.createdAt)
  const updatedAt = toSafeEpochMs(wrong.updatedAt)
  return {
    ownerId: uid,
    recordId,
    examId,
    subject: wrong.subject,
    corrected: Boolean(wrong.corrected),
    removed: Boolean(wrong.removed),
    deleted: false,
    createdAt,
    updatedAt,
    payloadJson: JSON.stringify(wrong),
  }
}

export function serializeWrongTombstone(
  uid: string,
  tombstone: DeletedRecord,
  existingMeta: RemoteWrongMeta,
): CloudWrongDoc {
  return {
    ownerId: uid,
    recordId: existingMeta.recordId,
    examId: existingMeta.examId,
    subject: existingMeta.subject,
    corrected: false,
    removed: true,
    deleted: true,
    createdAt: toSafeEpochMs(existingMeta.createdAt),
    updatedAt: toSafeEpochMs(tombstone.deletedAt),
    payloadJson: '{}',
  }
}

export function serializeSettingsDoc(uid: string, settings: AppSettings): CloudSettingsDoc {
  const candidate: AppSettings = settings.planner
    ? { ...settings, planner: normalizePlannerState(settings.planner) }
    : settings
  let payloadJson = JSON.stringify(candidate)

  if (candidate.planner && payloadJson.length > MAX_CLOUD_SETTINGS_BYTES) {
    const baseOverhead = JSON.stringify({ ...candidate, planner: {} }).length
    const budget = Math.max(1000, MAX_CLOUD_SETTINGS_BYTES - baseOverhead)
    let prunedPlanner = prunePlannerForCloudLimit(candidate.planner, budget)
    payloadJson = JSON.stringify({ ...candidate, planner: prunedPlanner })
    if (payloadJson.length > MAX_CLOUD_SETTINGS_BYTES) {
      const tightBudget = Math.max(0, MAX_CLOUD_SETTINGS_BYTES - baseOverhead)
      prunedPlanner = prunePlannerForCloudLimit(prunedPlanner, tightBudget)
      payloadJson = JSON.stringify({ ...candidate, planner: prunedPlanner })
    }
  }

  return {
    ownerId: uid,
    updatedAt: toSafeEpochMs(settings.updatedAt ?? 0),
    payloadJson,
  }
}

function safeParseJson<T>(raw: string): T | null {
  try {
    const parsed: unknown = JSON.parse(raw)
    if (parsed && typeof parsed === 'object') {
      return parsed as T
    }
  } catch {
    // Ignore malformed cloud payload
  }
  return null
}

export interface ExamsReconcileResult {
  toPut: ExamRecord[]
  toDeleteIds: string[]
  clearTombstoneIds: string[]
  putTombstones: DeletedRecord[]
}

export function reconcileExamsSnapshot(
  remoteDocs: CloudExamDoc[],
  localExams: ExamRecord[],
  localTombstones: DeletedRecord[],
  options?: { restoreMode?: boolean },
): ExamsReconcileResult {
  const restoreMode = Boolean(options?.restoreMode)
  const localMap = new Map(localExams.map((e) => [sanitizeCloudRecordId(e.id, 120), e]))
  const tombMap = new Map(
    localTombstones
      .filter((t) => t.kind === 'exam')
      .map((t) => [sanitizeCloudRecordId(t.id, 120), t]),
  )

  const toPut: ExamRecord[] = []
  const toDeleteIds: string[] = []
  const clearTombstoneIds: string[] = []
  const putTombstones: DeletedRecord[] = []

  for (const remote of remoteDocs) {
    const key = remote.recordId
    const local = localMap.get(key)
    const localTomb = tombMap.get(key)
    const remoteUpdated = toSafeEpochMs(remote.updatedAt)

    if (remote.deleted) {
      if (restoreMode) continue
      if (local && remoteUpdated >= toSafeEpochMs(local.updatedAt)) {
        toDeleteIds.push(local.id)
        putTombstones.push({
          id: local.id,
          kind: 'exam',
          subject: remote.subject,
          createdAt: toSafeEpochMs(remote.createdAt),
          deletedAt: remoteUpdated,
        })
      }
      continue
    }

    const parsed = safeParseJson<ExamRecord>(remote.payloadJson)
    if (!parsed || typeof parsed.id !== 'string' || !Array.isArray(parsed.questions)) {
      continue
    }

    if (restoreMode) {
      toPut.push({ ...parsed, updatedAt: remoteUpdated })
      if (localTomb) clearTombstoneIds.push(localTomb.id)
      continue
    }

    const localTombWins = localTomb && toSafeEpochMs(localTomb.deletedAt) >= remoteUpdated
    if (localTombWins) continue

    if (!local || remoteUpdated > toSafeEpochMs(local.updatedAt)) {
      toPut.push({ ...parsed, updatedAt: remoteUpdated })
      if (localTomb) clearTombstoneIds.push(localTomb.id)
    }
  }

  return { toPut, toDeleteIds, clearTombstoneIds, putTombstones }
}

export interface WrongsReconcileResult {
  toPut: WrongQuestionRecord[]
  toDeleteIds: string[]
  clearTombstoneIds: string[]
  putTombstones: DeletedRecord[]
}

export function reconcileWrongsSnapshot(
  remoteDocs: CloudWrongDoc[],
  localWrongs: WrongQuestionRecord[],
  localTombstones: DeletedRecord[],
  options?: { restoreMode?: boolean },
): WrongsReconcileResult {
  const restoreMode = Boolean(options?.restoreMode)
  const localMap = new Map(localWrongs.map((w) => [sanitizeCloudRecordId(w.id, 200), w]))
  const tombMap = new Map(
    localTombstones
      .filter((t) => t.kind === 'wrong')
      .map((t) => [sanitizeCloudRecordId(t.id, 200), t]),
  )

  const toPut: WrongQuestionRecord[] = []
  const toDeleteIds: string[] = []
  const clearTombstoneIds: string[] = []
  const putTombstones: DeletedRecord[] = []

  for (const remote of remoteDocs) {
    const key = remote.recordId
    const local = localMap.get(key)
    const localTomb = tombMap.get(key)
    const remoteUpdated = toSafeEpochMs(remote.updatedAt)

    if (remote.deleted) {
      if (restoreMode) continue
      if (local && remoteUpdated >= toSafeEpochMs(local.updatedAt)) {
        toDeleteIds.push(local.id)
        putTombstones.push({
          id: local.id,
          kind: 'wrong',
          examId: local.examId,
          subject: remote.subject,
          createdAt: toSafeEpochMs(remote.createdAt),
          deletedAt: remoteUpdated,
        })
      }
      continue
    }

    const parsed = safeParseJson<WrongQuestionRecord>(remote.payloadJson)
    if (!parsed || typeof parsed.id !== 'string' || typeof parsed.examId !== 'string') {
      continue
    }

    if (restoreMode) {
      toPut.push({ ...parsed, updatedAt: remoteUpdated })
      if (localTomb) clearTombstoneIds.push(localTomb.id)
      continue
    }

    const localTombWins = localTomb && toSafeEpochMs(localTomb.deletedAt) >= remoteUpdated
    if (localTombWins) continue

    if (!local || remoteUpdated > toSafeEpochMs(local.updatedAt)) {
      toPut.push({ ...parsed, updatedAt: remoteUpdated })
      if (localTomb) clearTombstoneIds.push(localTomb.id)
    }
  }

  return { toPut, toDeleteIds, clearTombstoneIds, putTombstones }
}

export function reconcileSettingsSnapshot(
  remoteDoc: CloudSettingsDoc | null,
  localSettings: AppSettings,
): AppSettings | null {
  if (!remoteDoc) return null
  const remoteUpdated = toSafeEpochMs(remoteDoc.updatedAt)
  const localUpdated = toSafeEpochMs(localSettings.updatedAt ?? 0)
  const parsed = safeParseJson<AppSettings>(remoteDoc.payloadJson)
  if (!parsed) return null

  if (!localSettings.planner && !parsed.planner) {
    if (remoteUpdated <= localUpdated) return null
    return {
      ...localSettings,
      ...parsed,
      id: 'default',
      updatedAt: remoteUpdated,
    }
  }

  const localPlanner = normalizePlannerState(localSettings.planner)
  const remotePlanner = normalizePlannerState(parsed.planner)
  const remoteHasNewerPlannerSection = PLANNER_SECTION_KEYS.some(
    (key) => remotePlanner.sectionUpdatedAt[key] > localPlanner.sectionUpdatedAt[key],
  )

  if (remoteUpdated <= localUpdated && !remoteHasNewerPlannerSection) {
    return null
  }

  const mergedPlanner = mergePlannerStates(localPlanner, remotePlanner)
  const base =
    remoteUpdated > localUpdated ? { ...localSettings, ...parsed } : { ...localSettings }

  return {
    ...base,
    planner: mergedPlanner,
    id: 'default',
    updatedAt: Math.max(localUpdated, remoteUpdated),
  }
}

export interface OutboundWrite {
  collection: 'cloudExams' | 'cloudWrongs' | 'cloudSettings'
  docId: string
  data: CloudExamDoc | CloudWrongDoc | CloudSettingsDoc
}

export function computeOutboundDiffs(params: {
  uid: string
  localExams: ExamRecord[]
  localWrongs: WrongQuestionRecord[]
  localSettings: AppSettings
  localTombstones: DeletedRecord[]
  remoteExamMap: Map<string, RemoteExamMeta>
  remoteWrongMap: Map<string, RemoteWrongMeta>
  remoteSettingsMeta: RemoteSettingsMeta | null
}): OutboundWrite[] {
  const {
    uid,
    localExams,
    localWrongs,
    localSettings,
    localTombstones,
    remoteExamMap,
    remoteWrongMap,
    remoteSettingsMeta,
  } = params

  const writes: OutboundWrite[] = []
  const localExamIds = new Set<string>()
  const localWrongIds = new Set<string>()

  for (const exam of localExams) {
    const safeId = sanitizeCloudRecordId(exam.id, 120)
    localExamIds.add(safeId)
    const remote = remoteExamMap.get(safeId)
    const localUpdated = toSafeEpochMs(exam.updatedAt)
    if (!remote || remote.deleted || localUpdated > toSafeEpochMs(remote.updatedAt)) {
      if (!remote || localUpdated > toSafeEpochMs(remote.updatedAt)) {
        writes.push({
          collection: 'cloudExams',
          docId: remote?.docId ?? makeCloudDocId(uid, safeId),
          data: serializeExamDoc(uid, exam, remote),
        })
      }
    }
  }

  for (const tomb of localTombstones) {
    if (tomb.kind !== 'exam') continue
    const safeId = sanitizeCloudRecordId(tomb.id, 120)
    if (localExamIds.has(safeId)) continue
    const remote = remoteExamMap.get(safeId)
    if (remote && !remote.deleted && toSafeEpochMs(tomb.deletedAt) > toSafeEpochMs(remote.updatedAt)) {
      writes.push({
        collection: 'cloudExams',
        docId: remote.docId,
        data: serializeExamTombstone(uid, tomb, remote),
      })
    }
  }

  for (const wrong of localWrongs) {
    const safeId = sanitizeCloudRecordId(wrong.id, 200)
    localWrongIds.add(safeId)
    const remote = remoteWrongMap.get(safeId)
    const localUpdated = toSafeEpochMs(wrong.updatedAt)
    if (!remote || localUpdated > toSafeEpochMs(remote.updatedAt)) {
      writes.push({
        collection: 'cloudWrongs',
        docId: remote?.docId ?? makeCloudDocId(uid, safeId),
        data: serializeWrongDoc(uid, wrong, remote),
      })
    }
  }

  for (const tomb of localTombstones) {
    if (tomb.kind !== 'wrong') continue
    const safeId = sanitizeCloudRecordId(tomb.id, 200)
    if (localWrongIds.has(safeId)) continue
    const remote = remoteWrongMap.get(safeId)
    if (remote && !remote.deleted && toSafeEpochMs(tomb.deletedAt) > toSafeEpochMs(remote.updatedAt)) {
      writes.push({
        collection: 'cloudWrongs',
        docId: remote.docId,
        data: serializeWrongTombstone(uid, tomb, remote),
      })
    }
  }

  const localSettingsUpdated = toSafeEpochMs(localSettings.updatedAt ?? 0)
  const remoteSettingsUpdated = remoteSettingsMeta ? toSafeEpochMs(remoteSettingsMeta.updatedAt) : -1
  if (localSettingsUpdated > 0 && localSettingsUpdated > remoteSettingsUpdated) {
    writes.push({
      collection: 'cloudSettings',
      docId: uid,
      data: serializeSettingsDoc(uid, localSettings),
    })
  }

  return writes
}
