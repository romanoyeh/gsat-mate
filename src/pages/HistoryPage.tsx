import { ArrowLeft, CheckCircle2, Clock, Edit3, FilePlus2, Pencil, Play, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { RenameDialog } from '../components/RenameDialog'
import { SUBJECT_LIST, SUBJECTS } from '../data/subjects'
import { deleteExam, renameExam } from '../db/database'
import type { ExamRecord, SubjectId } from '../types/exam'
import { getGradableQuestions, isAnswerFilled } from '../utils/gradingEngine'
import type { AppRoute } from './HomePage'

interface HistoryPageProps {
  exams: ExamRecord[]
  onNavigate: (route: AppRoute) => void
}

export function HistoryPage({ exams, onNavigate }: HistoryPageProps) {
  const [subjectFilter, setSubjectFilter] = useState<'all' | SubjectId>('all')
  const [deleteTarget, setDeleteTarget] = useState<ExamRecord | null>(null)
  const [renameTarget, setRenameTarget] = useState<ExamRecord | null>(null)

  const filtered = exams.filter((e) => subjectFilter === 'all' || e.subject === subjectFilter)

  return (
    <div className="mx-auto w-full max-w-xl px-4 pb-8 pt-3 safe-pt space-y-5">
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onNavigate({ page: 'home' })}
            aria-label="返回"
            className="ios-btn-circle tap-target flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
          >
            <ArrowLeft className="h-5 w-5 shrink-0" />
          </button>
          <h1 className="text-2xl font-extrabold tracking-tight text-black dark:text-white">
            歷史模考
          </h1>
        </div>
        <button
          type="button"
          onClick={() => onNavigate({ page: 'create' })}
          className="tap-target shrink-0 inline-flex items-center gap-1.5 rounded-full bg-[#007AFF] dark:bg-[#0A84FF] px-4 py-2 text-xs font-bold text-white"
        >
          <FilePlus2 className="h-4 w-4 shrink-0" />
          <span>新增</span>
        </button>
      </header>

      {/* Subject Filter Chips */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setSubjectFilter('all')}
          className={`tap-target shrink-0 rounded-full px-4 py-2 text-sm font-bold border ${
            subjectFilter === 'all'
              ? 'border-black dark:border-white bg-black dark:bg-white text-white dark:text-black'
              : 'border-black/8 dark:border-white/10 bg-white dark:bg-[#1C1C1E] text-neutral-700 dark:text-neutral-200'
          }`}
        >
          全部 ({exams.length})
        </button>
        {SUBJECT_LIST.map((s) => {
          const cnt = exams.filter((e) => e.subject === s.id).length
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => setSubjectFilter(s.id)}
              className={`tap-target shrink-0 rounded-full px-4 py-2 text-sm font-bold border ${
                subjectFilter === s.id
                  ? 'border-[#007AFF] dark:border-[#0A84FF] bg-[#007AFF] dark:bg-[#0A84FF] text-white'
                  : 'border-black/8 dark:border-white/10 bg-white dark:bg-[#1C1C1E] text-neutral-700 dark:text-neutral-200'
              }`}
            >
              {s.shortName} ({cnt})
            </button>
          )
        })}
      </div>

      {/* Exam List */}
      {filtered.length === 0 ? (
        <div className="card-apple p-8 text-center space-y-4">
          <p className="text-base font-bold text-neutral-500 dark:text-[#8E8E93]">尚無紀錄</p>
          <button
            type="button"
            onClick={() => onNavigate({ page: 'create' })}
            className="tap-target rounded-full bg-[#007AFF] dark:bg-[#0A84FF] px-6 py-3 text-sm font-bold text-white"
          >
            開始新模考
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((exam) => {
            const meta = SUBJECTS[exam.subject]
            const gradable = getGradableQuestions(exam.questions)
            const answered = gradable.filter((q) => isAnswerFilled(q.userAnswer)).length

            return (
              <article key={exam.id} className="card-apple p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`rounded-lg px-2.5 py-0.5 text-xs font-bold ${meta.pillClass}`}>
                        {meta.name}
                      </span>
                      <span className="text-xs text-neutral-500 dark:text-[#8E8E93] flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5 shrink-0" />
                        <span>{exam.examDate}</span>
                      </span>
                    </div>
                    <h2 className="mt-1.5 text-base font-extrabold text-black dark:text-white">
                      {exam.title}
                    </h2>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      aria-label={`重新命名 ${exam.title}`}
                      onClick={() => setRenameTarget(exam)}
                      className="tap-target flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-600 dark:text-[#AEAEB2]"
                    >
                      <Pencil className="h-4 w-4 shrink-0" />
                    </button>
                    <button
                      type="button"
                      aria-label={`刪除 ${exam.title}`}
                      onClick={() => setDeleteTarget(exam)}
                      className="tap-target flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-500 dark:text-[#8E8E93] hover:text-[#FF3B30] dark:hover:text-[#FF453A]"
                    >
                      <Trash2 className="h-4 w-4 shrink-0" />
                    </button>
                  </div>
                </div>

                {exam.status === 'graded' && exam.summary ? (
                  <div className="flex items-center justify-between gap-2 rounded-2xl bg-[#34C759]/12 dark:bg-[#30D158]/16 px-3.5 py-2.5 text-sm">
                    <span className="inline-flex items-center gap-1.5 font-bold text-[#248A3D] dark:text-[#30D158]">
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                      <span>
                        {exam.subject === 'science' &&
                        exam.summary.scaledScore !== undefined &&
                        exam.summary.maxPoints !== 128
                          ? `換算 ${exam.summary.scaledScore} / 128（原 ${exam.summary.earnedPoints}/${exam.summary.maxPoints}）`
                          : `得分 ${exam.summary.earnedPoints} / ${exam.summary.maxPoints}`}
                      </span>
                    </span>
                    <span className="shrink-0 font-extrabold text-[#248A3D] dark:text-[#30D158] tabular-nums">
                      正確率 {exam.summary.accuracy}%
                    </span>
                  </div>
                ) : (
                  <div className="text-xs font-semibold text-neutral-500 dark:text-[#8E8E93]">
                    作答進度：{answered} / {gradable.length} 題（尚未批改）
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  {exam.status === 'graded' ? (
                    <>
                      <button
                        type="button"
                        onClick={() => onNavigate({ page: 'result', examId: exam.id })}
                        className="tap-target rounded-2xl bg-black dark:bg-white py-2.5 text-sm font-bold text-white dark:text-black"
                      >
                        查看報告
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigate({ page: 'answerKey', examId: exam.id })}
                        className="tap-target flex items-center justify-center gap-1.5 rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] py-2.5 text-sm font-bold text-black dark:text-white"
                      >
                        <Edit3 className="h-4 w-4 shrink-0" />
                        <span>修改解答</span>
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => onNavigate({ page: 'take', examId: exam.id })}
                        className="tap-target flex items-center justify-center gap-1.5 rounded-2xl bg-[#007AFF] dark:bg-[#0A84FF] py-2.5 text-sm font-bold text-white"
                      >
                        <Play className="h-4 w-4 shrink-0 fill-current" />
                        <span>繼續作答</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigate({ page: 'answerKey', examId: exam.id })}
                        className="tap-target rounded-2xl bg-[#34C759] dark:bg-[#30D158] py-2.5 text-sm font-bold text-white dark:text-black"
                      >
                        輸入解答
                      </button>
                    </>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="刪除此份模考紀錄？"
        description={`確定要刪除「${deleteTarget?.title ?? ''}」嗎？此操作也會一併移除該次模考產生的錯題紀錄。`}
        confirmLabel="確定刪除"
        danger
        onConfirm={async () => {
          if (deleteTarget) {
            await deleteExam(deleteTarget.id)
          }
          setDeleteTarget(null)
        }}
        onCancel={() => setDeleteTarget(null)}
      />

      <RenameDialog
        open={Boolean(renameTarget)}
        title="重新命名模考／題本"
        label="名稱（例如：刷霸 8）"
        initialValue={renameTarget?.title ?? ''}
        helperText="錯題本會自動同步更新名稱與歸類。"
        onConfirm={async (nextTitle) => {
          if (renameTarget) {
            await renameExam(renameTarget.id, nextTitle)
          }
          setRenameTarget(null)
        }}
        onCancel={() => setRenameTarget(null)}
      />
    </div>
  )
}
