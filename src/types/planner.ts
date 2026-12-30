export interface TimeSlotPreset {
  label: string
  start: string
  end: string
}

export interface SwapRecord {
  id: string
  fromDate: string
  fromPeriod: number
  toDate: string
  toPeriod: number
  note: string
  chainGroup: string
}

export interface QuickLinkItem {
  name: string
  url: string
}

export interface TodoItem {
  id: string
  title: string
  done: boolean
  createdAt: number
  updatedAt: number
}

export interface CalendarInfo {
  id: string
  name: string
}

export interface UpcomingEventItem {
  title: string
  calendarName?: string
  timeLabel?: string
}

export interface AddCalendarEventPayload {
  calendarId: string
  title: string
  date: string
  start: string
  end: string
  location: string
  description: string
}

export interface QueuedCalendarEvent {
  id: string
  action: 'addCalendarEvent'
  payload: AddCalendarEventPayload
  queuedAt: number
}

export type PlannerSectionKey = 'timetable' | 'swaps' | 'todos' | 'presets' | 'widgets'

export interface PlannerSectionTimestamps {
  timetable: number
  swaps: number
  todos: number
  presets: number
  widgets: number
}

export interface PlannerState {
  timetable: string[][]
  swaps: SwapRecord[]
  totalPeriods: number
  showSwapPulse: boolean
  subjects: string[]
  subjectColors: Record<string, string>
  timeSlots: TimeSlotPreset[]
  titlePresets: string[]
  gsatTargetDate: string
  carrierCode: string
  quickLinks: QuickLinkItem[]
  todos: TodoItem[]
  visibleCalendarIds: string[]
  selectedCalendarId: string
  upcomingEventsLimit: number
  gasApiUrl: string
  legacyAllInOneImported?: boolean
  sectionUpdatedAt: PlannerSectionTimestamps
}

export const UPCOMING_EVENTS_LIMIT_OPTIONS = [2, 3, 4, 5, 6] as const

export const DEFAULT_GAS_API_URL =
  'https://script.google.com/macros/s/AKfycbwO5uOOWyuU3wmYwcZuiTpM7JlUTBtcgPtZrsVvG5DWjJJo5sY7-ciN9zSdm0GhGRWj/exec'

export const SUBJECT_COLOR_SWATCHES = [
  '#111111',
  '#8C6239',
  '#EA4335',
  '#F28B30',
  '#F5B82E',
  '#34C77B',
  '#2CC597',
  '#3B96F3',
  '#7B61FF',
  '#E5489A',
  '#8E9297',
] as const

export const DEFAULT_TIMETABLE_SUBJECTS: string[] = [
  '國文',
  '英文',
  '數學',
  '物理',
  '化學',
  '生物',
  '地科',
  '歷史',
  '地理',
  '公民',
  '體育',
  '自習',
]

export const DEFAULT_SUBJECT_COLORS: Record<string, string> = {
  國文: '#EA4335',
  英文: '#3B96F3',
  數學: '#F28B30',
  物理: '#34C77B',
  化學: '#7B61FF',
  生物: '#2CC597',
  地科: '#8C6239',
  體育: '#E5489A',
}

export const DEFAULT_TIME_SLOTS: TimeSlotPreset[] = [
  { label: '第一節', start: '08:10', end: '09:00' },
  { label: '第二節', start: '09:10', end: '10:00' },
  { label: '第三節', start: '10:10', end: '11:00' },
  { label: '第四節', start: '11:10', end: '12:00' },
  { label: '第五節', start: '13:15', end: '14:05' },
  { label: '第六節', start: '14:15', end: '15:05' },
  { label: '第七節', start: '15:15', end: '16:05' },
  { label: '第八節', start: '16:10', end: '17:00' },
]

export const DEFAULT_TITLE_PRESETS_PLANNER: string[] = [
  '國文作業',
  '國文考試',
  '數學作業',
  '數學考試',
  '英文作業',
  '英文考試',
  '物理作業',
  '物理考試',
  '化學作業',
  '化學考試',
  '自習',
  '讀書',
]

export const DEFAULT_QUICK_LINKS: QuickLinkItem[] = [
  { name: '建功校網', url: 'https://www.cksh.hc.edu.tw/' },
  { name: '學習歷程', url: 'https://epf.mlife.org.tw/' },
  { name: '大考中心', url: 'https://www.ceec.edu.tw/' },
  { name: 'Google Classroom', url: 'https://classroom.google.com/' },
  { name: '酷課雲 / 單一入口', url: 'https://ono.tp.edu.tw/' },
  { name: 'YouTube', url: 'https://www.youtube.com/' },
]

export function createEmptyTimetable(): string[][] {
  return Array.from({ length: 10 }, () => Array.from({ length: 5 }, () => ''))
}

export const DEFAULT_PLANNER_STATE: PlannerState = {
  timetable: createEmptyTimetable(),
  swaps: [],
  totalPeriods: 8,
  showSwapPulse: true,
  subjects: [...DEFAULT_TIMETABLE_SUBJECTS],
  subjectColors: { ...DEFAULT_SUBJECT_COLORS },
  timeSlots: DEFAULT_TIME_SLOTS.map((slot) => ({ ...slot })),
  titlePresets: [...DEFAULT_TITLE_PRESETS_PLANNER],
  gsatTargetDate: '2027-01-22',
  carrierCode: '/ABC1234',
  quickLinks: DEFAULT_QUICK_LINKS.map((link) => ({ ...link })),
  todos: [],
  visibleCalendarIds: ['primary'],
  selectedCalendarId: 'primary',
  upcomingEventsLimit: 3,
  gasApiUrl: DEFAULT_GAS_API_URL,
  sectionUpdatedAt: {
    timetable: 0,
    swaps: 0,
    todos: 0,
    presets: 0,
    widgets: 0,
  },
}
