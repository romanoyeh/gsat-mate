import { ArrowLeft, CheckCircle2, Clock, Edit3, FilePlus2, Play, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { SUBJECT_LIST, SUBJECTS } from '../data/subjects'
import { deleteExam } from '../db/database'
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

  const filtered = exams.filter((e) => subjectFilter === 'all' || e.subject === subjectFilter)

  return (
    <div className="mx-auto w-full max-w-xl px-4 pb-24 pt-3 safe-pt space-y-5">
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onNavigate({ page: 'home' })}
            aria-label="返回首頁"
            className="tap-target flex h-11 w-11 items-center justify-center rounded-2xl bg-white border border-slate-200 text-slate-700"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div>
            <h1 className="text-xl font-extrabold text-slate-900">歷史模考</h1>
            <p className="text-xs text-slate-500">共 {exams.length} 份本機考試紀錄</p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onNavigate({ page: 'create' })}
          className="tap-target inline-flex items-center gap-1.5 rounded-2xl bg-[#007AFF] px-3.5 py-2 text-xs font-bold text-white"
        >
          <FilePlus2 className="h-4 w-4" />
          新模考
        </button>
      </header>

      {/* Subject Filter Chips */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setSubjectFilter('all')}
          className={`tap-target shrink-0 rounded-2xl px-4 py-2 text-sm font-bold border ${
            subjectFilter === 'all'
              ? 'border-slate-900 bg-slate-900 text-white'
              : 'border-slate-200 bg-white text-slate-700'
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
              className={`tap-target shrink-0 rounded-2xl px-4 py-2 text-sm font-bold border ${
                subjectFilter === s.id
                  ? 'border-[#007AFF] bg-[#007AFF] text-white'
                  : 'border-slate-200 bg-white text-slate-700'
              }`}
            >
              {s.shortName} ({cnt})
            </button>
          )
        })}
      </div>

      {/* Exam List */}
      {filtered.length === 0 ? (
        <div className="card-apple p-8 text-center space-y-3">
          <p className="text-base font-bold text-slate-700">目前沒有符合條件的模考紀錄</p>
          <p className="text-sm text-slate-500">建立一份新模考開始記錄您的紙本答案吧！</p>
          <button
            type="button"
            onClick={() => onNavigate({ page: 'create' })}
            className="tap-target rounded-2xl bg-[#007AFF] px-6 py-3 text-sm font-bold text-white"
          >
            建立新模考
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
                      <span
                        className="rounded-lg px-2.5 py-0.5 text-xs font-bold"
                        style={{ backgroundColor: meta.softBg, color: meta.badgeText }}
                      >
                        {meta.name}
                      </span>
                      <span className="text-xs text-slate-500 flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5" />
                        {exam.examDate}
                      </span>
                    </div>
                    <h2 className="mt-1.5 text-base font-extrabold text-slate-900">{exam.title}</h2>
                  </div>

                  <button
                    type="button"
                    aria-label={`刪除 ${exam.title}`}
                    onClick={() => setDeleteTarget(exam)}
                    className="tap-target flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>

                {exam.status === 'graded' && exam.summary ? (
                  <div className="flex items-center justify-between rounded-xl bg-emerald-50/80 px-3.5 py-2.5 text-sm">
                    <span className="inline-flex items-center gap-1.5 font-bold text-emerald-800">
                      <CheckCircle2 className="h-4 w-4" />
                      得分 {exam.summary.earnedPoints} / {exam.summary.maxPoints}
                    </span>
                    <span className="font-extrabold text-emerald-700 tabular-nums">
                      正確率 {exam.summary.accuracy}%
                    </span>
                  </div>
                ) : (
                  <div className="text-xs font-semibold text-slate-500">
                    作答進度：{answered} / {gradable.length} 題（尚未批改）
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  {exam.status === 'graded' ? (
                    <>
                      <button
                        type="button"
                        onClick={() => onNavigate({ page: 'result', examId: exam.id })}
                        className="tap-target rounded-xl bg-slate-900 py-2.5 text-sm font-bold text-white"
                      >
                        查看報告
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigate({ page: 'answerKey', examId: exam.id })}
                        className="tap-target flex items-center justify-center gap-1.5 rounded-xl bg-slate-100 py-2.5 text-sm font-bold text-slate-700"
                      >
                        <Edit3 className="h-4 w-4" />
                        修改解答
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => onNavigate({ page: 'take', examId: exam.id })}
                        className="tap-target flex items-center justify-center gap-1.5 rounded-xl bg-[#007AFF] py-2.5 text-sm font-bold text-white"
                      >
                        <Play className="h-4 w-4 fill-current" />
                        繼續作答
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigate({ page: 'answerKey', examId: exam.id })}
                        className="tap-target rounded-xl bg-emerald-600 py-2.5 text-sm font-bold text-white"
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
    </div>
  )
}
