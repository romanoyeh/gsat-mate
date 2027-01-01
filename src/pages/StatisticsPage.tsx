import { ArrowLeft, Clock, TrendingUp } from 'lucide-react'
import { useEffect, useState } from 'react'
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
import { describeExamTimeSpent, formatDurationCompact } from '../utils/haptics'
import { getStatsViewState, patchStatsViewState } from '../utils/navHistory'

interface StatisticsPageProps {
  exams: ExamRecord[]
  onBack: () => void
  onOpenResult: (examId: string) => void
  embedded?: boolean
}

export function StatisticsPage({
  exams,
  onBack,
  onOpenResult,
  embedded = false,
}: StatisticsPageProps) {
  const [selectedSubject, setSelectedSubject] = useState<'all' | SubjectId>(
    () => getStatsViewState().selectedSubject,
  )

  useEffect(() => {
    patchStatsViewState({ selectedSubject })
  }, [selectedSubject])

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

  const timedGraded = filteredGraded.filter((e) => e.timerEnabled || e.elapsedSec > 0)
  const totalTimeSec = timedGraded.reduce(
    (acc, e) => acc + describeExamTimeSpent(e).elapsedSec,
    0,
  )
  const avgTimeSec = timedGraded.length > 0 ? Math.round(totalTimeSec / timedGraded.length) : 0
  const overtimeCount = timedGraded.filter((e) => describeExamTimeSpent(e).isOvertime).length

  const chartData = filteredGraded.map((exam, idx) => ({
    name: `${exam.examDate.slice(5)} #${idx + 1}`,
    title: exam.title,
    subject: SUBJECTS[exam.subject].shortName,
    accuracy: exam.summary?.accuracy ?? 0,
    score: exam.summary?.earnedPoints ?? 0,
    timeLabel: describeExamTimeSpent(exam).compactBadgeLabel,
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
    const timedList = list.filter((e) => e.timerEnabled || e.elapsedSec > 0)
    const avgSubTimeSec =
      timedList.length > 0
        ? Math.round(
            timedList.reduce((a, e) => a + describeExamTimeSpent(e).elapsedSec, 0) /
              timedList.length,
          )
        : null
    return { meta, count: list.length, correct, wrong, avg, avgTimeSec: avgSubTimeSec }
  })

  return (
    <div
      className={
        embedded
          ? 'space-y-5'
          : 'mx-auto w-full max-w-xl px-4 pb-8 pt-3 safe-pt space-y-5'
      }
    >
      {!embedded && (
        <header className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back"
            className="ios-btn-circle tap-target flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
          >
            <ArrowLeft className="h-5 w-5 shrink-0" />
          </button>
          <h1 className="text-2xl font-extrabold tracking-tight text-white">
            Stats
          </h1>
        </header>
      )}

      {/* Subject Filter */}
      <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
        <button
          type="button"
          onClick={() => setSelectedSubject('all')}
          className={`tap-target shrink-0 rounded-full px-4 py-2 text-sm font-bold transition-colors ${
            selectedSubject === 'all'
              ? 'bg-[#F4F4F6] text-[#09090B]'
              : 'bg-[#16161A] text-[#A1A1AA]'
          }`}
        >
          All
        </button>
        {SUBJECT_LIST.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setSelectedSubject(s.id)}
            className={`tap-target shrink-0 inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-bold transition-colors ${
              selectedSubject === s.id
                ? 'bg-[#F4F4F6] text-[#09090B]'
                : 'bg-[#16161A] text-[#A1A1AA]'
            }`}
          >
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: s.accentColor }}
            />
            <span>{s.shortName}</span>
          </button>
        ))}
      </div>

      {/* Summary KPI Cards */}
      <section className="grid grid-cols-3 gap-2.5">
        <div className="card-apple p-4 text-center">
          <div className="text-xs font-semibold text-[#8E9297]">Accuracy</div>
          <div className="mt-1 text-2xl font-extrabold text-[#60A5FA] tabular-nums">
            {filteredGraded.length > 0 ? `${avgAccuracy}%` : '—'}
          </div>
        </div>
        <div className="card-apple p-4 text-center">
          <div className="text-xs font-semibold text-[#8E9297]">Correct</div>
          <div className="mt-1 text-2xl font-extrabold text-[#4ADE80] tabular-nums">
            {totalCorrect}
          </div>
        </div>
        <div className="card-apple p-4 text-center">
          <div className="text-xs font-semibold text-[#8E9297]">Wrongs</div>
          <div className="mt-1 text-2xl font-extrabold text-[#F87171] tabular-nums">
            {totalWrong}
          </div>
        </div>
      </section>

      {/* Study Time Summary */}
      <section
        data-testid="stats-time-summary"
        className="card-apple px-4 py-3 flex items-center justify-between gap-2 flex-wrap text-xs tabular-nums"
      >
        <div className="flex items-center gap-2">
          <Clock className="h-4 w-4 shrink-0 text-[#60A5FA]" />
          <span className="font-semibold text-[#A1A1AA]">Avg Time</span>
          <strong className="text-sm font-extrabold text-[#F4F4F6]">
            {timedGraded.length > 0 ? formatDurationCompact(avgTimeSec) : '—'}
          </strong>
        </div>
        <div className="flex items-center gap-2">
          <span className="font-semibold text-[#8E9297]">
            Total {timedGraded.length > 0 ? formatDurationCompact(totalTimeSec) : '—'}
          </span>
          {overtimeCount > 0 && (
            <span className="rounded-full bg-[#EA4335]/[0.16] px-2 py-0.5 text-[11px] font-bold text-[#F87171]">
              {overtimeCount} OT
            </span>
          )}
        </div>
      </section>

      {/* Theme-Aware Recharts Accuracy Trend Line Chart */}
      {(() => {
        const lineColor =
          selectedSubject === 'all' ? '#3B96F3' : SUBJECTS[selectedSubject].accentColor
        return (
          <section className="card-apple p-4 space-y-3">
            <h2 className="text-base font-bold text-[#F4F4F6] flex items-center gap-2">
              <TrendingUp className="h-5 w-5 shrink-0" style={{ color: lineColor }} />
              <span>Accuracy Trend</span>
            </h2>

            {chartData.length === 0 ? (
              <div className="py-8 text-center text-sm text-[#8E9297]">No graded exams yet</div>
            ) : (
              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={chartData} margin={{ top: 10, right: 12, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255, 255, 255, 0.07)" />
                    <XAxis
                      dataKey="name"
                      tick={{ fontSize: 11, fill: '#8E9297' }}
                      axisLine={{ stroke: 'rgba(255, 255, 255, 0.12)' }}
                    />
                    <YAxis
                      domain={[0, 100]}
                      tick={{ fontSize: 11, fill: '#8E9297' }}
                      axisLine={{ stroke: 'rgba(255, 255, 255, 0.12)' }}
                    />
                    <Tooltip
                      contentStyle={{
                        borderRadius: '14px',
                        backgroundColor: '#1C1C21',
                        border: '1px solid rgba(255, 255, 255, 0.10)',
                        color: '#F4F4F6',
                        fontSize: '12px',
                      }}
                      formatter={(value) => [`${value}%`, 'Accuracy']}
                      labelFormatter={(_, payload) =>
                        payload?.[0]?.payload
                          ? `${payload[0].payload.subject} | ${payload[0].payload.title} · ${payload[0].payload.timeLabel}`
                          : ''
                      }
                    />
                    <Line
                      type="monotone"
                      dataKey="accuracy"
                      stroke={lineColor}
                      strokeWidth={2.5}
                      dot={{
                        r: 4.5,
                        fill: lineColor,
                        stroke: '#131316',
                        strokeWidth: 2,
                      }}
                      activeDot={{ r: 6.5 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            )}
          </section>
        )
      })()}

      {/* Per-Subject Breakdown */}
      <section className="space-y-2.5">
        <h2 className="text-xs font-bold uppercase tracking-wider text-[#8E9297] px-1">
          By Subject
        </h2>
        <div className="card-apple divide-y divide-white/[0.06] overflow-hidden">
          {subjectCards.map(({ meta, count, correct, wrong, avg, avgTimeSec: subAvgTime }) => (
            <div key={meta.id} className="px-4 py-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className={`rounded-lg px-2.5 py-0.5 text-xs font-bold ${meta.pillClass}`}>
                      {meta.name}
                    </span>
                    <span className="text-xs text-[#8E9297] tabular-nums">
                      {count} exam{count === 1 ? '' : 's'}
                    </span>
                  </div>
                  <div className="mt-1.5 text-xs text-[#8E9297] tabular-nums">
                    <strong className="text-[#4ADE80]">✓ {correct}</strong>
                    {' · '}
                    <strong className="text-[#F87171]">✕ {wrong}</strong>
                    {subAvgTime !== null && (
                      <span> · Avg {formatDurationCompact(subAvgTime)}</span>
                    )}
                  </div>
                </div>
                <div className="text-right tabular-nums">
                  <div className="text-xl font-extrabold text-[#F4F4F6]">
                    {avg !== null ? `${avg}%` : '—'}
                  </div>
                </div>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                <div
                  className="h-full rounded-full transition-[width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
                  style={{
                    width: `${avg !== null ? Math.max(0, Math.min(100, avg)) : 0}%`,
                    backgroundColor: meta.accentColor,
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Graded History List */}
      {filteredGraded.length > 0 && (
        <section className="space-y-2.5">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[#8E9297] px-1">
            Graded Exams
          </h2>
          <div className="card-apple divide-y divide-white/[0.06] overflow-hidden">
            {[...filteredGraded].reverse().map((exam) => {
              const timeInfo = describeExamTimeSpent(exam)
              return (
                <button
                  key={exam.id}
                  type="button"
                  onClick={() => onOpenResult(exam.id)}
                  className="tap-target w-full px-4 py-3.5 text-left flex items-center justify-between gap-3 hover:bg-white/[0.03] transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-x-1.5 gap-y-0.5 flex-wrap text-xs text-[#8E9297] tabular-nums">
                      <span>
                        {exam.examDate} • {SUBJECTS[exam.subject].shortName} •
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 ${
                          timeInfo.isOvertime ? 'font-semibold text-[#F87171]' : ''
                        }`}
                      >
                        <Clock className="h-3 w-3 shrink-0" />
                        <span>{timeInfo.compactBadgeLabel}</span>
                      </span>
                    </div>
                    <div className="truncate text-sm font-bold text-[#F4F4F6]">
                      {exam.title}
                    </div>
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    <div className="text-base font-extrabold text-[#4ADE80]">
                      {exam.summary?.accuracy}%
                    </div>
                    <div className="text-xs text-[#8E9297]">
                      {exam.subject === 'science' &&
                      exam.summary?.scaledScore !== undefined &&
                      exam.summary.maxPoints !== 128
                        ? `Scaled ${exam.summary.scaledScore}/128`
                        : `${exam.summary?.earnedPoints}/${exam.summary?.maxPoints} pts`}
                    </div>
                  </div>
                </button>
              )
            })}
          </div>
        </section>
      )}
    </div>
  )
}
