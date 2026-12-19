import { ArrowLeft, TrendingUp } from 'lucide-react'
import { useState } from 'react'
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { SUBJECT_LIST, SUBJECTS } from '../data/subjects'
import type { ExamRecord, SubjectId } from '../types/exam'

interface StatisticsPageProps {
  exams: ExamRecord[]
  resolvedTheme: 'light' | 'dark'
  onBack: () => void
  onOpenResult: (examId: string) => void
}

export function StatisticsPage({
  exams,
  resolvedTheme,
  onBack,
  onOpenResult,
}: StatisticsPageProps) {
  const [selectedSubject, setSelectedSubject] = useState<'all' | SubjectId>('all')
  const isDark = resolvedTheme === 'dark'

  const gradedExams = exams
    .filter((e) => e.status === 'graded' && e.summary)
    .sort((a, b) => a.examDate.localeCompare(b.examDate) || a.createdAt - b.createdAt)

  const filteredGraded = gradedExams.filter(
    (e) => selectedSubject === 'all' || e.subject === selectedSubject,
  )

  const totalCorrect = filteredGraded.reduce((acc, e) => acc + (e.summary?.correctCount ?? 0), 0)
  const totalWrong = filteredGraded.reduce(
    (acc, e) =>
      acc +
      (e.summary?.wrongCount ?? 0) +
      (e.summary?.partialCount ?? 0) +
      (e.summary?.unansweredCount ?? 0),
    0,
  )
  const avgAccuracy =
    filteredGraded.length > 0
      ? Math.round(
          (filteredGraded.reduce((acc, e) => acc + (e.summary?.accuracy ?? 0), 0) /
            filteredGraded.length) *
            10,
        ) / 10
      : 0

  const chartData = filteredGraded.map((exam, idx) => ({
    name: `${exam.examDate.slice(5)} #${idx + 1}`,
    title: exam.title,
    subject: SUBJECTS[exam.subject].shortName,
    accuracy: exam.summary?.accuracy ?? 0,
    score: exam.summary?.earnedPoints ?? 0,
  }))

  const subjectCards = SUBJECT_LIST.map((meta) => {
    const list = gradedExams.filter((e) => e.subject === meta.id)
    const correct = list.reduce((a, e) => a + (e.summary?.correctCount ?? 0), 0)
    const wrong = list.reduce(
      (a, e) =>
        a +
        (e.summary?.wrongCount ?? 0) +
        (e.summary?.partialCount ?? 0) +
        (e.summary?.unansweredCount ?? 0),
      0,
    )
    const avg =
      list.length > 0
        ? Math.round(
            (list.reduce((a, e) => a + (e.summary?.accuracy ?? 0), 0) / list.length) * 10,
          ) / 10
        : null
    return { meta, count: list.length, correct, wrong, avg }
  })

  return (
    <div className="mx-auto w-full max-w-xl px-4 pb-8 pt-3 safe-pt space-y-5">
      <header className="flex items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          aria-label="返回"
          className="ios-btn-circle tap-target flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
        >
          <ArrowLeft className="h-5 w-5 shrink-0" />
        </button>
        <h1 className="text-2xl font-extrabold tracking-tight text-black dark:text-white">
          成績統計
        </h1>
      </header>

      {/* Subject Filter */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setSelectedSubject('all')}
          className={`tap-target shrink-0 rounded-full px-4 py-2 text-sm font-bold border ${
            selectedSubject === 'all'
              ? 'border-black dark:border-white bg-black dark:bg-white text-white dark:text-black'
              : 'border-black/8 dark:border-white/10 bg-white dark:bg-[#1C1C1E] text-neutral-700 dark:text-neutral-200'
          }`}
        >
          全部
        </button>
        {SUBJECT_LIST.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setSelectedSubject(s.id)}
            className={`tap-target shrink-0 rounded-full px-4 py-2 text-sm font-bold border ${
              selectedSubject === s.id
                ? 'border-[#007AFF] dark:border-[#0A84FF] bg-[#007AFF] dark:bg-[#0A84FF] text-white'
                : 'border-black/8 dark:border-white/10 bg-white dark:bg-[#1C1C1E] text-neutral-700 dark:text-neutral-200'
            }`}
          >
            {s.shortName}
          </button>
        ))}
      </div>

      {/* Summary KPI Cards */}
      <section className="grid grid-cols-3 gap-2.5">
        <div className="card-apple p-4 text-center">
          <div className="text-xs font-semibold text-neutral-500 dark:text-[#8E8E93]">正確率</div>
          <div className="mt-1 text-2xl font-extrabold text-[#007AFF] dark:text-[#0A84FF] tabular-nums">
            {filteredGraded.length > 0 ? `${avgAccuracy}%` : '—'}
          </div>
        </div>
        <div className="card-apple p-4 text-center">
          <div className="text-xs font-semibold text-neutral-500 dark:text-[#8E8E93]">答對</div>
          <div className="mt-1 text-2xl font-extrabold text-[#248A3D] dark:text-[#30D158] tabular-nums">
            {totalCorrect}
          </div>
        </div>
        <div className="card-apple p-4 text-center">
          <div className="text-xs font-semibold text-neutral-500 dark:text-[#8E8E93]">錯題</div>
          <div className="mt-1 text-2xl font-extrabold text-[#FF3B30] dark:text-[#FF453A] tabular-nums">
            {totalWrong}
          </div>
        </div>
      </section>

      {/* Theme-Aware Recharts Accuracy Trend Line Chart */}
      <section className="card-apple p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-black dark:text-white flex items-center gap-2">
            <TrendingUp className="h-5 w-5 shrink-0 text-[#007AFF] dark:text-[#0A84FF]" />
            <span>正確率趨勢</span>
          </h2>
          <span className="text-xs text-neutral-500 dark:text-[#8E8E93]">%</span>
        </div>

        {chartData.length === 0 ? (
          <div className="py-8 text-center text-sm text-neutral-400 dark:text-[#8E8E93]">尚無資料</div>
        ) : (
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={chartData} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke={isDark ? '#2C2C2E' : '#E5E7EB'}
                />
                <XAxis
                  dataKey="name"
                  tick={{ fontSize: 11, fill: isDark ? '#8E8E93' : '#64748B' }}
                  axisLine={{ stroke: isDark ? '#38383A' : '#CBD5E1' }}
                />
                <YAxis
                  domain={[0, 100]}
                  tick={{ fontSize: 11, fill: isDark ? '#8E8E93' : '#64748B' }}
                  axisLine={{ stroke: isDark ? '#38383A' : '#CBD5E1' }}
                />
                <Tooltip
                  contentStyle={{
                    borderRadius: '16px',
                    backgroundColor: isDark ? '#1C1C1E' : '#FFFFFF',
                    border: isDark ? '1px solid #38383A' : '1px solid #E2E8F0',
                    color: isDark ? '#FFFFFF' : '#000000',
                    fontSize: '12px',
                  }}
                  formatter={(value) => [`${value}%`, '正確率']}
                  labelFormatter={(_, payload) =>
                    payload?.[0]?.payload
                      ? `${payload[0].payload.subject}｜${payload[0].payload.title}`
                      : ''
                  }
                />
                <Line
                  type="monotone"
                  dataKey="accuracy"
                  stroke={isDark ? '#0A84FF' : '#007AFF'}
                  strokeWidth={3}
                  dot={{
                    r: 5,
                    fill: isDark ? '#0A84FF' : '#007AFF',
                    stroke: isDark ? '#1C1C1E' : '#FFFFFF',
                    strokeWidth: 2,
                  }}
                  activeDot={{ r: 7 }}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </section>

      {/* Per-Subject Breakdown Cards */}
      <section className="space-y-2.5">
        <h2 className="text-xs font-bold uppercase tracking-wider text-neutral-500 dark:text-[#8E8E93] px-1">
          各科表現總覽
        </h2>
        <div className="space-y-2.5">
          {subjectCards.map(({ meta, count, correct, wrong, avg }) => (
            <div key={meta.id} className="card-apple p-4 flex items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className={`rounded-lg px-2.5 py-0.5 text-xs font-bold ${meta.pillClass}`}>
                    {meta.name}
                  </span>
                  <span className="text-xs text-neutral-500 dark:text-[#8E8E93]">{count} 次模考</span>
                </div>
                <div className="mt-1.5 text-xs text-neutral-600 dark:text-[#AEAEB2] tabular-nums">
                  答對 <strong className="text-[#248A3D] dark:text-[#30D158]">{correct}</strong> 題
                  ・ 錯題 <strong className="text-[#FF3B30] dark:text-[#FF453A]">{wrong}</strong> 題
                </div>
              </div>
              <div className="text-right tabular-nums">
                <div className="text-xl font-extrabold text-black dark:text-white">
                  {avg !== null ? `${avg}%` : '—'}
                </div>
                <div className="text-[11px] text-neutral-400 dark:text-[#8E8E93]">平均正確率</div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Graded History List */}
      {filteredGraded.length > 0 && (
        <section className="space-y-2.5">
          <h2 className="text-xs font-bold uppercase tracking-wider text-neutral-500 dark:text-[#8E8E93] px-1">
            模考成績紀錄
          </h2>
          <div className="space-y-2">
            {[...filteredGraded].reverse().map((exam) => (
              <button
                key={exam.id}
                type="button"
                onClick={() => onOpenResult(exam.id)}
                className="card-apple tap-target w-full p-4 text-left flex items-center justify-between gap-3 hover:opacity-95"
              >
                <div className="min-w-0">
                  <div className="text-xs text-neutral-500 dark:text-[#8E8E93]">
                    {exam.examDate} • {SUBJECTS[exam.subject].shortName}
                  </div>
                  <div className="truncate text-sm font-bold text-black dark:text-white">
                    {exam.title}
                  </div>
                </div>
                <div className="text-right shrink-0 tabular-nums">
                  <div className="text-base font-extrabold text-[#248A3D] dark:text-[#30D158]">
                    {exam.summary?.accuracy}%
                  </div>
                  <div className="text-xs text-neutral-500 dark:text-[#8E8E93]">
                    {exam.subject === 'science' &&
                    exam.summary?.scaledScore !== undefined &&
                    exam.summary.maxPoints !== 128
                      ? `換算 ${exam.summary.scaledScore}/128 分`
                      : `${exam.summary?.earnedPoints}/${exam.summary?.maxPoints} 分`}
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
