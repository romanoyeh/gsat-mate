import { Mic, Square } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { QuestionType } from '../types/exam'
import { triggerHaptic } from '../utils/haptics'
import { parseSpokenCommand, type VoiceAction } from '../utils/voiceParser'

interface SpeechRecognitionAlternativeLike {
  transcript: string
}

interface SpeechRecognitionResultLike {
  isFinal: boolean
  0: SpeechRecognitionAlternativeLike
}

interface SpeechRecognitionEventLike {
  resultIndex: number
  results: ArrayLike<SpeechRecognitionResultLike>
}

interface SpeechRecognitionInstance {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((event: SpeechRecognitionEventLike) => void) | null
  onerror: ((event: { error: string }) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null
  const w = window as Window & {
    SpeechRecognition?: SpeechRecognitionCtor
    webkitSpeechRecognition?: SpeechRecognitionCtor
  }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

interface LiquidGlassVoiceBarProps {
  questionType: QuestionType
  optionCount: number
  activeMathFieldId?: string
  hapticEnabled?: boolean
  onVoiceAction: (action: VoiceAction) => void
}

export function LiquidGlassVoiceBar({
  questionType,
  optionCount,
  activeMathFieldId = 'main',
  hapticEnabled = true,
  onVoiceAction,
}: LiquidGlassVoiceBarProps) {
  const [recording, setRecording] = useState(false)
  const [elapsedSec, setElapsedSec] = useState(0)
  const [heardText, setHeardText] = useState('')
  const [errorNote, setErrorNote] = useState('')

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null)
  const wantRecordingRef = useRef(false)
  const propsRef = useRef({ questionType, optionCount, activeMathFieldId, onVoiceAction })
  useEffect(() => {
    propsRef.current = { questionType, optionCount, activeMathFieldId, onVoiceAction }
  }, [questionType, optionCount, activeMathFieldId, onVoiceAction])

  // Recording timer (00:00)
  useEffect(() => {
    if (!recording) return
    const timer = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1)
    }, 1000)
    return () => window.clearInterval(timer)
  }, [recording])

  // Stop speech recognition on unmount
  useEffect(() => {
    return () => {
      wantRecordingRef.current = false
      try {
        recognitionRef.current?.stop()
      } catch {
        // Ignore
      }
    }
  }, [])

  const formatTimer = (sec: number) => {
    const m = String(Math.floor(sec / 60)).padStart(2, '0')
    const s = String(sec % 60).padStart(2, '0')
    return `${m}:${s}`
  }

  const startRecording = () => {
    triggerHaptic(hapticEnabled)
    setErrorNote('')
    const Ctor = getSpeechRecognitionCtor()
    if (!Ctor) {
      setErrorNote('此瀏覽器不支援語音輸入')
      window.setTimeout(() => setErrorNote(''), 2400)
      return
    }

    wantRecordingRef.current = true
    setElapsedSec(0)
    setHeardText('')
    setRecording(true)

    const launchRecognizer = () => {
      if (!wantRecordingRef.current) return
      const rec = new Ctor()
      rec.lang = 'zh-TW'
      rec.continuous = true
      rec.interimResults = false

      rec.onresult = (event) => {
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const res = event.results[i]
          if (!res?.isFinal) continue
          const transcript = res[0]?.transcript?.trim() ?? ''
          if (!transcript) continue

          const { questionType: qType, optionCount: oCount, activeMathFieldId: fieldId, onVoiceAction: cb } =
            propsRef.current
          const action = parseSpokenCommand(transcript, qType, oCount, fieldId)
          if (action) {
            triggerHaptic(hapticEnabled, 18)
            const badge =
              action.kind === 'answer'
                ? action.display
                : action.kind === 'next'
                  ? '下一題'
                  : action.kind === 'prev'
                    ? '上一題'
                    : action.kind === 'flag'
                      ? '標記'
                      : action.kind === 'clear'
                        ? '已清除'
                        : action.questionType === 'multi'
                          ? '多選'
                          : action.questionType === 'single'
                            ? '單選'
                            : '手寫'
            setHeardText(badge)
            cb(action)
            window.setTimeout(() => setHeardText(''), 1500)
          } else {
            setHeardText(transcript.slice(0, 10))
            window.setTimeout(() => setHeardText(''), 1200)
          }
        }
      }

      rec.onerror = (e) => {
        if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
          wantRecordingRef.current = false
          setRecording(false)
          setErrorNote('請允許麥克風權限')
          window.setTimeout(() => setErrorNote(''), 2600)
        }
      }

      rec.onend = () => {
        if (wantRecordingRef.current) {
          // Auto-restart seamlessly for continuous hands-free answering on iOS Safari
          window.setTimeout(launchRecognizer, 200)
        }
      }

      recognitionRef.current = rec
      try {
        rec.start()
      } catch {
        wantRecordingRef.current = false
        setRecording(false)
      }
    }

    launchRecognizer()
  }

  const stopRecording = () => {
    triggerHaptic(hapticEnabled)
    wantRecordingRef.current = false
    setRecording(false)
    setHeardText('')
    try {
      recognitionRef.current?.stop()
    } catch {
      // Ignore
    }
    recognitionRef.current = null
  }

  return (
    <div className="flex flex-col items-center gap-1.5">
      {errorNote && (
        <div className="rounded-full bg-black/80 dark:bg-white/15 px-3 py-1 text-[11px] font-semibold text-white backdrop-blur-md">
          {errorNote}
        </div>
      )}

      {/* Liquid Glass Morphing Recorder Capsule */}
      <div
        className={`liquid-glass-pill rounded-full flex items-center justify-between overflow-hidden ${
          recording ? 'w-[244px] h-[64px] pl-5 pr-2' : 'w-[144px] h-[54px] px-4 justify-center'
        }`}
      >
        {!recording ? (
          <button
            type="button"
            id="liquid-voice-start"
            aria-label="語音作答"
            onClick={startRecording}
            className="flex h-full w-full items-center justify-center gap-2 text-sm font-bold text-black dark:text-white"
          >
            <Mic className="h-5 w-5 stroke-[2.2]" />
            <span>語音作答</span>
          </button>
        ) : (
          <>
            <div className="flex items-center gap-2.5">
              <span className="relative flex h-8 w-8 items-center justify-center">
                <span className="liquid-mic-pulse absolute inset-0 rounded-full bg-[#0A84FF]/30" />
                <Mic className="relative h-5 w-5 text-black dark:text-white stroke-[2.3]" />
              </span>
            </div>

            <div className="flex-1 text-center px-2">
              {heardText ? (
                <span className="inline-block rounded-full bg-[#0A84FF]/25 px-2.5 py-0.5 text-base font-extrabold text-[#005FCC] dark:text-[#64D2FF] tabular-nums">
                  {heardText}
                </span>
              ) : (
                <span
                  data-testid="liquid-voice-timer"
                  className="text-[26px] font-semibold tracking-wider text-black dark:text-white tabular-nums leading-none"
                >
                  {formatTimer(elapsedSec)}
                </span>
              )}
            </div>

            <button
              type="button"
              id="liquid-voice-stop"
              aria-label="停止語音作答"
              onClick={stopRecording}
              className="liquid-glass-orb tap-target flex h-[48px] w-[48px] shrink-0 items-center justify-center rounded-full"
            >
              <Square className="h-4 w-4 fill-black text-black dark:fill-white dark:text-white rounded-[3px]" />
            </button>
          </>
        )}
      </div>
    </div>
  )
}
