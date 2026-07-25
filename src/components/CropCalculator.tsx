'use client'

import { useMemo, useState, useEffect, useRef, useCallback } from 'react'
import LiveTimer from './LiveTimer'
import CustomSelect from './CustomSelect'
import CustomRange from './CustomRange'
import { farmRules } from '@/lib/farmRules'
import {
  calculateProfit,
  getRuleByKey,
} from '@/lib/farmCalculator'
import {
  REMINDER_STORAGE_KEY,
  REMINDER_MAX_LEAD,
  type TimelineKind,
  type NotifierPermission,
  type TimelineReminder,
  type ReminderCandidate,
  clampReminderLead,
  clampEarlyReminderLead,
  isOffsetPast,
  formatReminderCropName,
  formatReminderTitle,
  createReminderFromCandidate,
  applyLeadToReminders,
  restoreReminders,
  sortRemindersByFireTime,
  getReminderPermission,
  getNotificationStatusView,
  buildIcsCalendar,
  formatIcsFilename,
  exportIcsForCalendar,
  isDesktopApp,
  getDesktopApi,
  buildRemindersExport,
  parseRemindersExport,
  downloadRemindersJson,
  formatRemindersJsonFilename,
} from '@/lib/reminders'

const cropPrices = [
  { id: 'yanxia', name: '炎霞辣椒', price: 50 },
  { id: 'canjin', name: '灿金云棉', price: 60 },
  { id: 'yezi', name: '曳紫云棉', price: 80 },
  { id: 'xuri', name: '旭日辣椒', price: 97 },
  { id: 'yansha', name: '胭纱云棉', price: 123 },
  { id: 'xingye', name: '星夜龙眼', price: 157 },
  { id: 'dieying', name: '蝶影莲子', price: 184 },
]

// ---------- 辅助函数 ----------
function formatDurationShort(hours: number): string {
  const totalMin = Math.round(hours * 60)
  const h = Math.floor(totalMin / 60)
  const m = totalMin % 60
  return `${h}小时${m}分钟`
}

function formatAbsoluteTime(offsetMinutes: number, currentHour: number, currentMinute: number): string {
  let totalMinutes = currentHour * 60 + currentMinute + Math.round(offsetMinutes)
  let dayOffset = 0
  while (totalMinutes >= 1440) {
    totalMinutes -= 1440
    dayOffset++
  }
  const h = Math.floor(totalMinutes / 60)
  const m = totalMinutes % 60
  const prefix = dayOffset === 0 ? '今天' : dayOffset === 1 ? '明天' : `${dayOffset}天后`
  return `${prefix} ${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`
}

// ---------- 种植日程表（从零开始，含首次浇水）----------
interface PlantEvent {
  type: 'plant' | 'friend' | 'water' | 'harvest'
  timeOffsetHours: number
  reductionHours?: number
  remainingHours?: number
  waitHours?: number
  friendCount?: number
}

type BaseWaitMode = 'min' | 'best' | 'manual'
type RealWaitMode = 'fastest' | BaseWaitMode | 'two'
type PlantWaitMode = BaseWaitMode | 'two'
interface AppAlert {
  id: number
  message: string
  eventId?: string
}

interface HoverHint {
  text: string
  top: number
  left: number
}

interface ReminderPanelPosition {
  top: number
  left: number
}

const SETTINGS_STORAGE_KEY = 'farm-calculator-settings-v1'

interface CalculatorSettings {
  realCropKey: string
  realFriendCount: number
  realWaitMode: RealWaitMode
  realManualPercent: number
  realMode: 'nextWater' | 'nextReduce'
  nextWaterHours: number
  nextWaterMins: number
  reduceHours: number
  reduceMins: number
  currentHour: number
  currentMinute: number
  remainingHours: number
  remainingMins: number
  plantCropKey: string
  plantFriendCount: number
  plantWaitMode: PlantWaitMode
  plantManualPercent: number
  selectedCropId: string
  amount: number
  stallLevel: number
  merchantMultiplier: number
  baijiaBonus: boolean
  proficiencyLevel: number
}

const realWaitModes: RealWaitMode[] = ['fastest', 'min', 'best', 'two', 'manual']
const realModes: Array<CalculatorSettings['realMode']> = ['nextWater', 'nextReduce']
const plantWaitModes: PlantWaitMode[] = ['min', 'best', 'manual', 'two']

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function clampNumber(value: unknown, fallback: number, min: number, max: number) {
  const numberValue = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(numberValue)) return fallback
  return Math.min(max, Math.max(min, numberValue))
}

function clampInteger(value: unknown, fallback: number, min: number, max: number) {
  return Math.floor(clampNumber(value, fallback, min, max))
}

function pickOption<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return typeof value === 'string' && options.includes(value as T) ? value as T : fallback
}

function pickRuleKey(value: unknown, fallback: string) {
  return typeof value === 'string' && getRuleByKey(value) ? value : fallback
}

function pickCropId(value: unknown, fallback: string) {
  return typeof value === 'string' && cropPrices.some(crop => crop.id === value) ? value : fallback
}

function normalizeRemainingTime(hours: number, mins: number, maxMinutes: number) {
  const total = hours * 60 + mins
  if (total <= maxMinutes) return { hours, mins }
  return {
    hours: Math.floor(maxMinutes / 60),
    mins: maxMinutes % 60,
  }
}

function parseCalculatorSettings(raw: unknown): CalculatorSettings | null {
  if (!isRecord(raw)) return null

  const realCropKey = pickRuleKey(raw.realCropKey, '20h')
  const maxRemainingMinutes = getRuleByKey(realCropKey)?.totalMinutes ?? 1200
  const remaining = normalizeRemainingTime(
    clampInteger(raw.remainingHours, 15, 0, Math.floor(maxRemainingMinutes / 60)),
    clampInteger(raw.remainingMins, 12, 0, 59),
    maxRemainingMinutes
  )

  return {
    realCropKey,
    realFriendCount: clampInteger(raw.realFriendCount, 1, 0, 4),
    realWaitMode: pickOption(raw.realWaitMode, realWaitModes, 'best'),
    realManualPercent: clampInteger(raw.realManualPercent, 15, 6, 24),
    realMode: pickOption(raw.realMode, realModes, 'nextWater'),
    nextWaterHours: clampNumber(raw.nextWaterHours, 0, 0, Number.MAX_SAFE_INTEGER),
    nextWaterMins: clampInteger(raw.nextWaterMins, 0, 0, 59),
    reduceHours: clampNumber(raw.reduceHours, 0, 0, Number.MAX_SAFE_INTEGER),
    reduceMins: clampInteger(raw.reduceMins, 0, 0, 59),
    currentHour: clampInteger(raw.currentHour, new Date().getHours(), 0, 23),
    currentMinute: clampInteger(raw.currentMinute, new Date().getMinutes(), 0, 59),
    remainingHours: remaining.hours,
    remainingMins: remaining.mins,
    plantCropKey: pickRuleKey(raw.plantCropKey, '28h'),
    plantFriendCount: clampInteger(raw.plantFriendCount, 4, 0, 4),
    plantWaitMode: pickOption(raw.plantWaitMode, plantWaitModes, 'min'),
    plantManualPercent: clampInteger(raw.plantManualPercent, 15, 6, 24),
    selectedCropId: pickCropId(raw.selectedCropId, 'xuri'),
    amount: clampNumber(raw.amount, 1920, 0, 999999),
    stallLevel: clampInteger(raw.stallLevel, 40, 1, 100),
    merchantMultiplier: clampNumber(raw.merchantMultiplier, 2, 0, Number.MAX_SAFE_INTEGER),
    baijiaBonus: typeof raw.baijiaBonus === 'boolean' ? raw.baijiaBonus : true,
    proficiencyLevel: clampInteger(raw.proficiencyLevel, 10, 1, 10),
  }
}

function getCropRuleName(key: string) {
  return getRuleByKey(key)?.name ?? '作物'
}

function buildRealEventId(index: number, event: RealEvent) {
  return `real-${index}-${event.type}-${Math.round(event.timeOffsetMinutes)}`
}

function buildPlantEventId(index: number, event: PlantEvent) {
  return `plant-${index}-${event.type}-${Math.round(event.timeOffsetHours * 60)}`
}

function simulatePlantSchedule(
  totalMaturityHours: number,
  waitHours: number,
  friendCount: number
) {
  const minWait = totalMaturityHours * 0.06
  const maxWait = totalMaturityHours * 0.24
  const effectiveWait = Math.min(Math.max(waitHours, minWait), maxWait)
  const maxReduction = totalMaturityHours * 0.07
  const reductionPerWait = (w: number) => Math.min(w * (7 / 24), maxReduction)

  let remaining = totalMaturityHours
  let currentTime = 0
  const events: PlantEvent[] = []

  events.push({ type: 'plant', timeOffsetHours: 0, remainingHours: remaining })

  const friendTotal = Math.min(friendCount, 4) * totalMaturityHours * 0.025
  if (friendTotal > 0) {
    remaining = Math.max(0, remaining - friendTotal)
    events.push({ type: 'friend', timeOffsetHours: 0, reductionHours: friendTotal, remainingHours: remaining, friendCount: Math.min(friendCount, 4) })
  }

  remaining = Math.max(0, remaining - maxReduction)
  events.push({ type: 'water', timeOffsetHours: 0, reductionHours: maxReduction, remainingHours: remaining, waitHours: 0 })

  let wateringCount = 1

  while (remaining > 0.001) {
    const sp = effectiveWait + reductionPerWait(effectiveWait)
    let w: number
    if (remaining <= minWait) {
      w = remaining
    } else if (remaining <= sp) {
      let opt = (24 / 31) * remaining
      if (opt * (7 / 24) > maxReduction) opt = remaining - maxReduction
      w = Math.min(Math.max(opt, minWait), effectiveWait)
    } else {
      w = effectiveWait
    }
    const naturalPass = Math.min(w, remaining)
    currentTime += naturalPass
    remaining -= naturalPass
    if (remaining <= 0.001) {
      events.push({ type: 'harvest', timeOffsetHours: currentTime, remainingHours: 0 })
      break
    }
    const reduce = reductionPerWait(w)
    remaining -= reduce
    wateringCount++
    events.push({ type: 'water', timeOffsetHours: currentTime, reductionHours: reduce, remainingHours: Math.max(0, remaining), waitHours: w })
    if (remaining <= 0.001) {
      events.push({ type: 'harvest', timeOffsetHours: currentTime, remainingHours: 0 })
      break
    }
  }

  return { events, harvestTimeHours: events.find(e => e.type === 'harvest')?.timeOffsetHours ?? currentTime, totalWaterings: wateringCount }
}

function simulateTwoWaterPlantSchedule(
  totalMaturityHours: number,
  friendCount: number
) {
  const maxReduction = totalMaturityHours * 0.07

  let remaining = totalMaturityHours
  let currentTime = 0
  const events: PlantEvent[] = []

  events.push({ type: 'plant', timeOffsetHours: 0, remainingHours: remaining })

  const friendTotal = Math.min(friendCount, 4) * totalMaturityHours * 0.025
  if (friendTotal > 0) {
    remaining = Math.max(0, remaining - friendTotal)
    events.push({ type: 'friend', timeOffsetHours: 0, reductionHours: friendTotal, remainingHours: remaining, friendCount: Math.min(friendCount, 4) })
  }

  const firstReduce = Math.min(maxReduction, remaining)
  remaining = Math.max(0, remaining - firstReduce)
  events.push({ type: 'water', timeOffsetHours: 0, reductionHours: firstReduce, remainingHours: remaining, waitHours: 0 })

  if (remaining <= 0.001) {
    events.push({ type: 'harvest', timeOffsetHours: currentTime, remainingHours: 0 })
    return { events, harvestTimeHours: currentTime, totalWaterings: 1 }
  }

  const waitHours = Math.max(0, remaining - maxReduction)
  currentTime += waitHours
  remaining = Math.max(0, remaining - waitHours)

  const finalReduce = Math.min(maxReduction, remaining)
  remaining = Math.max(0, remaining - finalReduce)
  events.push({ type: 'water', timeOffsetHours: currentTime, reductionHours: finalReduce, remainingHours: remaining, waitHours })
  events.push({ type: 'harvest', timeOffsetHours: currentTime, remainingHours: 0 })

  return { events, harvestTimeHours: currentTime, totalWaterings: 2 }
}

// ---------- 实时浇水（当前状态，不含首次浇水）----------
interface RealEvent {
  type: 'friend' | 'water' | 'harvest'
  timeOffsetMinutes: number
  reductionMinutes?: number
  remainingMinutes?: number
  waitFromPrevMinutes?: number
  friendCount?: number
}

function simulateRealTime(
  totalMaturityMinutes: number,
  remainingMinutes: number,
  mode: 'nextWater' | 'nextReduce',
  inputHours: number,
  inputMins: number,
  waitMinutes: number,
  friendCount: number
) {
  const X = totalMaturityMinutes / 60;
  let remaining = remainingMinutes / 60;
  const minWait = X * 0.06;
  const maxWait = X * 0.24;
  const effectiveWait = Math.min(Math.max(waitMinutes / 60, minWait), maxWait);
  const maxReduction = X * 0.07;
  const reductionPerWait = (w: number) => Math.min(w * 7 / 24, maxReduction);

  let currentTime = 0;
  const events: RealEvent[] = [];

  const friendTimes = Math.min(friendCount, 4);
  const friendReductionHours = X * 0.025 * friendTimes;
  if (friendReductionHours > 0) {
    remaining = Math.max(0, remaining - friendReductionHours);
    events.push({
      type: 'friend',
      timeOffsetMinutes: 0,
      reductionMinutes: friendReductionHours * 60,
      remainingMinutes: remaining * 60,
      friendCount: friendTimes
    });
    if (remaining <= 0.001) {
      events.push({ type: 'harvest', timeOffsetMinutes: 0, remainingMinutes: 0 });
      return { events, harvestTimeOffsetMinutes: 0, totalWaterings: 0 };
    }
  }

  let alreadyWaited = 0;
  if (mode === 'nextWater') {
    const remainingWait = inputHours + inputMins / 60;
    alreadyWaited = Math.max(0, minWait - Math.max(remainingWait, 0));
  } else {
    const reductionExpected = inputHours + inputMins / 60;
    if (reductionExpected > 0) {
      alreadyWaited = reductionExpected * 24 / 7;
      if (alreadyWaited > maxWait) alreadyWaited = maxWait;
    }
  }

  let firstWait = effectiveWait - alreadyWaited;
  if (firstWait < 0) firstWait = 0;
  firstWait = Math.min(firstWait, remaining);

  const sp = effectiveWait + reductionPerWait(effectiveWait);
  if (remaining <= sp) {
    let optW = (24 / 31) * remaining;
    if (optW * 7 / 24 > maxReduction) optW = remaining - maxReduction;
    firstWait = Math.min(Math.max(optW, minWait), firstWait);
  }

  if (firstWait > 0) {
    currentTime += firstWait;
    remaining -= firstWait;
    if (remaining <= 0.001) {
      events.push({ type: 'harvest', timeOffsetMinutes: currentTime * 60, remainingMinutes: 0 });
      return { events, harvestTimeOffsetMinutes: currentTime * 60, totalWaterings: 0 };
    }
  }

  const totalWaitBeforeWater = alreadyWaited + firstWait;
  let reduction = reductionPerWait(totalWaitBeforeWater);
  if (reduction > remaining) reduction = remaining;
  remaining -= reduction;
  events.push({
    type: 'water',
    timeOffsetMinutes: currentTime * 60,
    reductionMinutes: reduction * 60,
    remainingMinutes: remaining * 60,
    waitFromPrevMinutes: firstWait * 60
  });

  let wateringCount = events.filter(e => e.type === 'water').length;

  while (remaining > 0.001) {
    const sp = effectiveWait + reductionPerWait(effectiveWait);
    let w: number;
    if (remaining <= minWait) {
      w = remaining;
    } else if (remaining <= sp) {
      let optW = (24 / 31) * remaining;
      if (optW * 7 / 24 > maxReduction) optW = remaining - maxReduction;
      w = Math.min(Math.max(optW, minWait), effectiveWait);
    } else {
      w = effectiveWait;
    }
    const naturalPass = Math.min(w, remaining);
    currentTime += naturalPass;
    remaining -= naturalPass;
    if (remaining <= 0.001) {
      events.push({ type: 'harvest', timeOffsetMinutes: currentTime * 60, remainingMinutes: 0 });
      break;
    }
    const r = reductionPerWait(w);
    remaining -= r;
    wateringCount++;
    events.push({
      type: 'water',
      timeOffsetMinutes: currentTime * 60,
      reductionMinutes: r * 60,
      remainingMinutes: Math.max(0, remaining) * 60,
      waitFromPrevMinutes: w * 60
    });
    if (remaining <= 0.001) {
      events.push({ type: 'harvest', timeOffsetMinutes: currentTime * 60, remainingMinutes: 0 });
      break;
    }
  }

  const harvestTimeOffsetMinutes = events.find(e => e.type === 'harvest')?.timeOffsetMinutes ?? currentTime * 60;
  return { events, harvestTimeOffsetMinutes, totalWaterings: wateringCount };
}

function getFastestWaitPlan(
  remaining: number,
  minWait: number,
  maxWait: number,
  maxCount = Number.POSITIVE_INFINITY
) {
  if (maxCount <= 0 || remaining <= 0.001) return [] as number[]

  const waterEfficiency = 31 / 24
  const targetWaitTotal = remaining / waterEfficiency
  const maxCycles = Math.min(
    Math.ceil(remaining / minWait) + 1,
    Math.floor(maxCount)
  )
  let bestTotalWait = remaining
  let bestWaits: number[] = []

  for (let count = 1; count <= maxCycles; count++) {
    const minTotal = count * minWait
    const maxTotal = count * maxWait
    if (targetWaitTotal > maxTotal + 0.001) continue

    const totalWait = Math.max(targetWaitTotal, minTotal)
    if (totalWait > maxTotal + 0.001) continue
    if (totalWait >= bestTotalWait - 0.001) continue

    const waits = Array(count).fill(minWait)
    let extra = totalWait - minTotal
    for (let i = 0; i < waits.length && extra > 0.001; i++) {
      const add = Math.min(maxWait - minWait, extra)
      waits[i] += add
      extra -= add
    }

    bestTotalWait = totalWait
    bestWaits = waits
  }

  return bestWaits
}

function appendFastestWaitPlan(
  events: RealEvent[],
  remaining: number,
  currentTime: number,
  minWait: number,
  maxWait: number,
  reductionPerWait: (wait: number) => number
) {
  let wateringCount = 0
  const waits = getFastestWaitPlan(remaining, minWait, maxWait)

  if (waits.length === 0) {
    currentTime += remaining
    events.push({ type: 'harvest', timeOffsetMinutes: currentTime * 60, remainingMinutes: 0 })
    return { remaining: 0, currentTime, wateringCount }
  }

  for (const wait of waits) {
    const naturalPass = Math.min(wait, remaining)
    currentTime += naturalPass
    remaining -= naturalPass

    if (remaining <= 0.001) {
      events.push({ type: 'harvest', timeOffsetMinutes: currentTime * 60, remainingMinutes: 0 })
      return { remaining: 0, currentTime, wateringCount }
    }

    const reduction = Math.min(reductionPerWait(wait), remaining)
    remaining -= reduction
    wateringCount++
    events.push({
      type: 'water',
      timeOffsetMinutes: currentTime * 60,
      reductionMinutes: reduction * 60,
      remainingMinutes: Math.max(0, remaining) * 60,
      waitFromPrevMinutes: wait * 60
    })

    if (remaining <= 0.001) {
      events.push({ type: 'harvest', timeOffsetMinutes: currentTime * 60, remainingMinutes: 0 })
      return { remaining: 0, currentTime, wateringCount }
    }
  }

  currentTime += remaining
  events.push({ type: 'harvest', timeOffsetMinutes: currentTime * 60, remainingMinutes: 0 })
  return { remaining: 0, currentTime, wateringCount }
}

function simulateFastestRealTime(
  totalMaturityMinutes: number,
  remainingMinutes: number,
  mode: 'nextWater' | 'nextReduce',
  inputHours: number,
  inputMins: number,
  friendCount: number
) {
  const totalMaturityHours = totalMaturityMinutes / 60
  let remaining = remainingMinutes / 60
  const minWait = totalMaturityHours * 0.06
  const maxWait = totalMaturityHours * 0.24
  const maxReduction = totalMaturityHours * 0.07
  const reductionPerWait = (wait: number) => Math.min(wait * 7 / 24, maxReduction)

  let currentTime = 0
  const events: RealEvent[] = []

  const friendTimes = Math.min(friendCount, 4)
  const friendReductionHours = totalMaturityHours * 0.025 * friendTimes
  if (friendReductionHours > 0) {
    remaining = Math.max(0, remaining - friendReductionHours)
    events.push({
      type: 'friend',
      timeOffsetMinutes: 0,
      reductionMinutes: friendReductionHours * 60,
      remainingMinutes: remaining * 60,
      friendCount: friendTimes
    })
    if (remaining <= 0.001) {
      events.push({ type: 'harvest', timeOffsetMinutes: 0, remainingMinutes: 0 })
      return { events, harvestTimeOffsetMinutes: 0, totalWaterings: 0 }
    }
  }

  let alreadyWaited = 0
  if (mode === 'nextWater') {
    const remainingWait = inputHours + inputMins / 60
    alreadyWaited = Math.max(0, minWait - Math.max(remainingWait, 0))
  } else {
    const reductionExpected = inputHours + inputMins / 60
    if (reductionExpected > 0) {
      alreadyWaited = Math.min(reductionExpected * 24 / 7, maxWait)
    }
  }

  const firstCandidates: number[] = []
  if (alreadyWaited >= maxWait) {
    firstCandidates.push(maxWait)
  } else {
    const firstTotalWait = Math.max(minWait, alreadyWaited)
    for (let wait = firstTotalWait; wait <= maxWait + 0.001; wait += 1 / 60) {
      firstCandidates.push(Math.min(wait, maxWait))
    }
    if (!firstCandidates.includes(maxWait)) firstCandidates.push(maxWait)
  }

  let bestFirstWait: number | null = null
  let bestTotalTime = remaining
  let bestWaterings = 0

  for (const totalWaitBeforeFirstWater of firstCandidates) {
    const waitFromNow = Math.max(0, totalWaitBeforeFirstWater - alreadyWaited)
    if (waitFromNow >= remaining) continue

    const afterNatural = remaining - waitFromNow
    const afterWater = Math.max(0, afterNatural - reductionPerWait(totalWaitBeforeFirstWater))
    const followUpWaits = getFastestWaitPlan(afterWater, minWait, maxWait)
    const followUpTime = followUpWaits.reduce((sum, wait) => sum + wait, 0)
    const totalTime = waitFromNow + (followUpWaits.length > 0 ? followUpTime : afterWater)
    const waterings = 1 + followUpWaits.length

    if (totalTime < bestTotalTime - 0.001 || (Math.abs(totalTime - bestTotalTime) <= 0.001 && waterings < bestWaterings)) {
      bestTotalTime = totalTime
      bestFirstWait = totalWaitBeforeFirstWater
      bestWaterings = waterings
    }
  }

  if (bestFirstWait === null) {
    currentTime += remaining
    events.push({ type: 'harvest', timeOffsetMinutes: currentTime * 60, remainingMinutes: 0 })
    return { events, harvestTimeOffsetMinutes: currentTime * 60, totalWaterings: 0 }
  }

  const firstWaitFromNow = Math.max(0, bestFirstWait - alreadyWaited)
  currentTime += firstWaitFromNow
  remaining -= firstWaitFromNow

  if (remaining <= 0.001) {
    events.push({ type: 'harvest', timeOffsetMinutes: currentTime * 60, remainingMinutes: 0 })
    return { events, harvestTimeOffsetMinutes: currentTime * 60, totalWaterings: 0 }
  }

  const firstReduction = Math.min(reductionPerWait(bestFirstWait), remaining)
  remaining -= firstReduction
  events.push({
    type: 'water',
    timeOffsetMinutes: currentTime * 60,
    reductionMinutes: firstReduction * 60,
    remainingMinutes: Math.max(0, remaining) * 60,
    waitFromPrevMinutes: firstWaitFromNow * 60
  })

  if (remaining <= 0.001) {
    events.push({ type: 'harvest', timeOffsetMinutes: currentTime * 60, remainingMinutes: 0 })
    return { events, harvestTimeOffsetMinutes: currentTime * 60, totalWaterings: 1 }
  }

  const result = appendFastestWaitPlan(events, remaining, currentTime, minWait, maxWait, reductionPerWait)
  const harvestTimeOffsetMinutes = events.find(event => event.type === 'harvest')?.timeOffsetMinutes ?? result.currentTime * 60
  return { events, harvestTimeOffsetMinutes, totalWaterings: 1 + result.wateringCount }
}

function simulateTwoWaterRealTime(
  totalMaturityMinutes: number,
  remainingMinutes: number,
  mode: 'nextWater' | 'nextReduce',
  inputHours: number,
  inputMins: number,
  friendCount: number
) {
  const X = totalMaturityMinutes / 60
  let remaining = remainingMinutes / 60
  const minWait = X * 0.06
  const maxWait = X * 0.24
  const maxReduction = X * 0.07
  const reductionPerWait = (w: number) => Math.min(w * 7 / 24, maxReduction)

  let currentTime = 0
  const events: RealEvent[] = []

  const friendTimes = Math.min(friendCount, 4)
  const friendReductionHours = X * 0.025 * friendTimes
  if (friendReductionHours > 0) {
    remaining = Math.max(0, remaining - friendReductionHours)
    events.push({
      type: 'friend',
      timeOffsetMinutes: 0,
      reductionMinutes: friendReductionHours * 60,
      remainingMinutes: remaining * 60,
      friendCount: friendTimes
    })
    if (remaining <= 0.001) {
      events.push({ type: 'harvest', timeOffsetMinutes: 0, remainingMinutes: 0 })
      return { events, harvestTimeOffsetMinutes: 0, totalWaterings: 0 }
    }
  }

  let alreadyWaited = 0
  if (mode === 'nextWater') {
    const remainingWait = inputHours + inputMins / 60
    alreadyWaited = Math.max(0, minWait - Math.max(remainingWait, 0))
  } else {
    const reductionExpected = inputHours + inputMins / 60
    if (reductionExpected > 0) {
      alreadyWaited = Math.min(reductionExpected * 24 / 7, maxWait)
    }
  }

  type TwoWaterPlan = {
    firstTotalWait: number | null
    secondWait: number | null
    totalTime: number
    waterings: number
    endsWithWater: boolean
  }

  let best: TwoWaterPlan = {
    firstTotalWait: null,
    secondWait: null,
    totalTime: remaining,
    waterings: 0,
    endsWithWater: false
  }

  const isBetter = (candidate: TwoWaterPlan) => {
    // 1) 优先最快成熟
    if (candidate.totalTime < best.totalTime - 0.001) return true
    if (candidate.totalTime > best.totalTime + 0.001) return false
    // 2) 优先结束：最后一次浇水后立刻收获
    if (candidate.endsWithWater !== best.endsWithWater) return candidate.endsWithWater
    // 3) 下次尽量满减
    const candidateFirst = candidate.firstTotalWait ?? -1
    const bestFirst = best.firstTotalWait ?? -1
    if (candidateFirst > bestFirst + 0.001) return true
    if (candidateFirst < bestFirst - 0.001) return false
    // 同等条件下少浇水（不为了浇两次而浇水）
    return candidate.waterings < best.waterings
  }

  const firstCandidates: number[] = []
  if (alreadyWaited >= maxWait) {
    firstCandidates.push(maxWait)
  } else {
    const firstTotalWait = Math.max(minWait, alreadyWaited)
    for (let wait = firstTotalWait; wait <= maxWait + 0.001; wait += 1 / 60) {
      firstCandidates.push(Math.min(wait, maxWait))
    }
    if (!firstCandidates.includes(maxWait)) firstCandidates.push(maxWait)
  }

  const evaluateSecondWait = (remainingAfterFirst: number) => {
    let secondWait: number | null = null
    let totalExtra = remainingAfterFirst
    let waterings = 0
    let endsWithWater = false

    if (remainingAfterFirst <= minWait + 0.001) {
      return { secondWait, totalExtra, waterings, endsWithWater }
    }

    for (let wait = minWait; wait <= maxWait + 0.001; wait += 1 / 60) {
      const w = Math.min(wait, maxWait)
      if (w >= remainingAfterFirst - 0.001) break

      const afterNatural = remainingAfterFirst - w
      const reduction = Math.min(reductionPerWait(w), afterNatural)
      const afterWater = afterNatural - reduction
      const extra = afterWater <= 0.001 ? w : w + afterWater
      const ends = afterWater <= 0.001

      const betterExtra =
        extra < totalExtra - 0.001 ||
        (Math.abs(extra - totalExtra) <= 0.001 && ends && !endsWithWater) ||
        (Math.abs(extra - totalExtra) <= 0.001 && ends === endsWithWater && (secondWait === null || w > secondWait))

      if (betterExtra) {
        totalExtra = extra
        secondWait = w
        waterings = 1
        endsWithWater = ends
      }
    }

    return { secondWait, totalExtra, waterings, endsWithWater }
  }

  for (const firstTotalWait of firstCandidates) {
    const waitFromNow = Math.max(0, firstTotalWait - alreadyWaited)
    if (waitFromNow >= remaining - 0.001) continue

    const afterNatural = remaining - waitFromNow
    const firstReduction = Math.min(reductionPerWait(firstTotalWait), afterNatural)
    const afterFirst = Math.max(0, afterNatural - firstReduction)

    if (afterFirst <= 0.001) {
      const candidate: TwoWaterPlan = {
        firstTotalWait,
        secondWait: null,
        totalTime: waitFromNow,
        waterings: 1,
        endsWithWater: true
      }
      if (isBetter(candidate)) best = candidate
      continue
    }

    // 仅浇下一次，然后自然成熟
    const oneWaterPlan: TwoWaterPlan = {
      firstTotalWait,
      secondWait: null,
      totalTime: waitFromNow + afterFirst,
      waterings: 1,
      endsWithWater: false
    }
    if (isBetter(oneWaterPlan)) best = oneWaterPlan

    // 下次 + 结束，最多两次
    const second = evaluateSecondWait(afterFirst)
    const twoWaterPlan: TwoWaterPlan = {
      firstTotalWait,
      secondWait: second.secondWait,
      totalTime: waitFromNow + second.totalExtra,
      waterings: 1 + second.waterings,
      endsWithWater: second.endsWithWater
    }
    if (isBetter(twoWaterPlan)) best = twoWaterPlan
  }

  // 执行最优方案，生成时间轴
  if (best.firstTotalWait === null) {
    currentTime += remaining
    events.push({ type: 'harvest', timeOffsetMinutes: currentTime * 60, remainingMinutes: 0 })
    return { events, harvestTimeOffsetMinutes: currentTime * 60, totalWaterings: 0 }
  }

  const firstWaitFromNow = Math.max(0, best.firstTotalWait - alreadyWaited)
  currentTime += firstWaitFromNow
  remaining -= firstWaitFromNow

  if (remaining <= 0.001) {
    events.push({ type: 'harvest', timeOffsetMinutes: currentTime * 60, remainingMinutes: 0 })
    return { events, harvestTimeOffsetMinutes: currentTime * 60, totalWaterings: 0 }
  }

  const firstReduction = Math.min(reductionPerWait(best.firstTotalWait), remaining)
  remaining -= firstReduction
  events.push({
    type: 'water',
    timeOffsetMinutes: currentTime * 60,
    reductionMinutes: firstReduction * 60,
    remainingMinutes: Math.max(0, remaining) * 60,
    waitFromPrevMinutes: firstWaitFromNow * 60
  })

  if (remaining <= 0.001) {
    events.push({ type: 'harvest', timeOffsetMinutes: currentTime * 60, remainingMinutes: 0 })
    return { events, harvestTimeOffsetMinutes: currentTime * 60, totalWaterings: 1 }
  }

  if (best.secondWait === null) {
    currentTime += remaining
    events.push({ type: 'harvest', timeOffsetMinutes: currentTime * 60, remainingMinutes: 0 })
    return { events, harvestTimeOffsetMinutes: currentTime * 60, totalWaterings: 1 }
  }

  const secondWait = best.secondWait
  const naturalPass = Math.min(secondWait, remaining)
  currentTime += naturalPass
  remaining -= naturalPass

  if (remaining <= 0.001) {
    events.push({ type: 'harvest', timeOffsetMinutes: currentTime * 60, remainingMinutes: 0 })
    return { events, harvestTimeOffsetMinutes: currentTime * 60, totalWaterings: 1 }
  }

  const secondReduction = Math.min(reductionPerWait(secondWait), remaining)
  remaining -= secondReduction
  events.push({
    type: 'water',
    timeOffsetMinutes: currentTime * 60,
    reductionMinutes: secondReduction * 60,
    remainingMinutes: Math.max(0, remaining) * 60,
    waitFromPrevMinutes: naturalPass * 60
  })

  if (remaining > 0.001) {
    currentTime += remaining
    remaining = 0
  }
  events.push({ type: 'harvest', timeOffsetMinutes: currentTime * 60, remainingMinutes: 0 })
  return { events, harvestTimeOffsetMinutes: currentTime * 60, totalWaterings: 2 }
}

const waitOptions = [
  { value: 'fastest', label: '极限最快成熟 (动态计算)' },
  { value: 'min', label: '最短等待 (6%)' },
  { value: 'best', label: '最佳等待 (24%)' },
  { value: 'two', label: '只浇两次（下次和结束）' },
  { value: 'manual', label: '手动设置' },
]

// ========== 紧凑型时间轴组件 ==========
const plantWaitOptions = [
  { value: 'min', label: '最短等待 (6%)' },
  { value: 'best', label: '最佳等待 (24%)' },
  { value: 'two', label: '只浇两次 (开始和结束)' },
  { value: 'manual', label: '手动设置' },
]

function TimelineCardPlant({
  event,
  index,
  totalEvents,
  reminderCandidate,
  hasReminder,
  active,
  highlighted,
  attention,
  onOpenReminderPanel,
  onHoverHint,
}: {
  event: PlantEvent
  index: number
  totalEvents: number
  reminderCandidate?: ReminderCandidate
  hasReminder?: boolean
  active?: boolean
  highlighted?: boolean
  attention?: boolean
  onOpenReminderPanel?: (candidate: ReminderCandidate, rect: DOMRect) => void
  onHoverHint?: (hint: HoverHint | null) => void
}) {
  const isLast = index === totalEvents - 1
  let dotColor = "bg-emerald-500"
  let eventIcon = ""
  let eventLabel = ""
  let extraInfo = ""

  switch (event.type) {
    case 'plant':
      dotColor = "bg-emerald-400"
      eventIcon = "🌱"
      eventLabel = "种植"
      extraInfo = `初始 ${formatDurationShort(event.remainingHours!)}`
      break
    case 'friend':
      dotColor = "bg-purple-500"
      eventIcon = "👥"
      eventLabel = `好友浇水 ×${event.friendCount}`
      extraInfo = `-${formatDurationShort(event.reductionHours!)}`
      break
    case 'water':
      dotColor = "bg-blue-500"
      eventIcon = event.waitHours === 0 ? "🚀" : "💧"
      eventLabel = event.waitHours === 0 ? "首次浇水" : "浇水"
      extraInfo = `等待 ${formatDurationShort(event.waitHours!)} / 减少 ${formatDurationShort(event.reductionHours!)}`
      break
    case 'harvest':
      dotColor = "bg-yellow-500"
      eventIcon = "🍀"
      eventLabel = "收获"
      extraInfo = ""
      break
  }

  const timeStr = event.timeOffsetHours === 0 ? "开始" : formatDurationShort(event.timeOffsetHours)

  return (
    <div id={reminderCandidate?.eventId} className="relative flex items-center gap-3 py-1.5 group scroll-mt-24">
      <div className="w-20 text-right text-xs font-mono text-slate-400 shrink-0">{timeStr}</div>
      <div className="relative flex flex-col items-center w-4 shrink-0">
        <div className={`relative z-10 w-2 h-2 rounded-full ${dotColor} ring-1 ring-slate-800`}></div>
        {!isLast && <div className="absolute top-2 bottom-0 w-px bg-slate-600"></div>}
      </div>
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation()
          if (reminderCandidate) {
            onOpenReminderPanel?.(reminderCandidate, event.currentTarget.getBoundingClientRect())
          }
        }}
        onMouseMove={(event) => {
          if (!reminderCandidate) return
          onHoverHint?.({
            text: reminderCandidate.disabled ? '当前无需提醒' : '点击设置提醒',
            top: event.clientY + window.scrollY + 14,
            left: event.clientX + window.scrollX + 14,
          })
        }}
        onMouseLeave={() => onHoverHint?.(null)}
        disabled={!reminderCandidate}
        className={`relative flex-1 rounded-lg p-2 text-left transition-all duration-200 hover:scale-[1.01] disabled:cursor-default ${attention ? 'animate-[reminder-attention_0.8s_ease-in-out_2]' : ''} ${highlighted ? 'bg-amber-500/20 ring-1 ring-amber-400' : active ? 'bg-emerald-500/10 ring-1 ring-emerald-400/60' : hasReminder ? 'bg-emerald-500/10 ring-1 ring-emerald-400/50 hover:bg-emerald-500/15' : 'bg-slate-800/40 hover:bg-slate-800/60'}`}
      >
        <div className="flex items-center justify-between flex-wrap gap-x-2 text-xs">
          <div className="flex items-center flex-wrap gap-x-2">
            <span className="font-medium text-white">{eventIcon} {eventLabel}</span>
            {extraInfo && <span className="text-slate-300">{extraInfo}</span>}
          </div>
          {event.remainingHours !== undefined && event.type !== 'harvest' && (
            <span className="text-slate-400 ml-auto">剩余 {formatDurationShort(event.remainingHours)}</span>
          )}
        </div>
      </button>
    </div>
  )
}

function TimelineCardReal({
  event,
  index,
  totalEvents,
  currentHour,
  currentMinute,
  reminderCandidate,
  hasReminder,
  active,
  highlighted,
  attention,
  onOpenReminderPanel,
  onHoverHint,
}: {
  event: RealEvent
  index: number
  totalEvents: number
  currentHour: number
  currentMinute: number
  reminderCandidate?: ReminderCandidate
  hasReminder?: boolean
  active?: boolean
  highlighted?: boolean
  attention?: boolean
  onOpenReminderPanel?: (candidate: ReminderCandidate, rect: DOMRect) => void
  onHoverHint?: (hint: HoverHint | null) => void
}) {
  const isLast = index === totalEvents - 1
  let dotColor = "bg-blue-500"
  let eventIcon = ""
  let eventLabel = ""
  let extraInfo = ""
  const absoluteTime = formatAbsoluteTime(event.timeOffsetMinutes, currentHour, currentMinute)

  switch (event.type) {
    case 'friend':
      dotColor = "bg-purple-500"
      eventIcon = "👥"
      eventLabel = `好友浇水 ×${event.friendCount}`
      extraInfo = `-${formatDurationShort(event.reductionMinutes! / 60)}`
      break
    case 'water':
      dotColor = "bg-blue-500"
      eventIcon = "💧"
      eventLabel = "浇水"
      if (event.waitFromPrevMinutes !== undefined && event.waitFromPrevMinutes > 0) {
        extraInfo = `等待 ${formatDurationShort(event.waitFromPrevMinutes / 60)} / 减少 ${formatDurationShort(event.reductionMinutes! / 60)}`
      } else {
        extraInfo = `减少 ${formatDurationShort(event.reductionMinutes! / 60)}`
      }
      break
    case 'harvest':
      dotColor = "bg-yellow-500"
      eventIcon = "🍀"
      eventLabel = "收获"
      extraInfo = ""
      break
  }

  return (
    <div id={reminderCandidate?.eventId} className="relative flex items-center gap-3 py-1.5 group scroll-mt-24">
      <div className="w-24 text-right text-xs font-mono text-slate-400 shrink-0">{absoluteTime}</div>
      <div className="relative flex flex-col items-center w-4 shrink-0">
        <div className={`relative z-10 w-2 h-2 rounded-full ${dotColor} ring-1 ring-slate-800`}></div>
        {!isLast && <div className="absolute top-2 bottom-0 w-px bg-slate-600"></div>}
      </div>
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation()
          if (reminderCandidate) {
            onOpenReminderPanel?.(reminderCandidate, event.currentTarget.getBoundingClientRect())
          }
        }}
        onMouseMove={(event) => {
          if (!reminderCandidate) return
          onHoverHint?.({
            text: reminderCandidate.disabled ? '当前无需提醒' : '点击设置提醒',
            top: event.clientY + window.scrollY + 14,
            left: event.clientX + window.scrollX + 14,
          })
        }}
        onMouseLeave={() => onHoverHint?.(null)}
        disabled={!reminderCandidate}
        className={`relative flex-1 rounded-lg p-2 text-left transition-all duration-200 hover:scale-[1.01] disabled:cursor-default ${attention ? 'animate-[reminder-attention_0.8s_ease-in-out_2]' : ''} ${highlighted ? 'bg-amber-500/20 ring-1 ring-amber-400' : active ? 'bg-blue-500/10 ring-1 ring-blue-400/60' : hasReminder ? 'bg-blue-500/10 ring-1 ring-blue-400/50 hover:bg-blue-500/15' : 'bg-slate-800/40 hover:bg-slate-800/60'}`}
      >
        <div className="flex items-center justify-between flex-wrap gap-x-2 text-xs">
          <div className="flex items-center flex-wrap gap-x-2">
            <span className="font-medium text-white">{eventIcon} {eventLabel}</span>
            {extraInfo && <span className="text-slate-300">{extraInfo}</span>}
          </div>
          {event.remainingMinutes !== undefined && event.type !== 'harvest' && (
            <span className="text-slate-400 ml-auto">剩余 {formatDurationShort(event.remainingMinutes / 60)}</span>
          )}
        </div>
      </button>
    </div>
  )
}

// ========== 主组件 ==========
export default function CropCalculator() {
  const [realCropKey, setRealCropKey] = useState('20h')
  const [realFriendCount, setRealFriendCount] = useState(1)
  const [realWaitMode, setRealWaitMode] = useState<RealWaitMode>('best')
  const [realManualPercent, setRealManualPercent] = useState(15)
  const [realMode, setRealMode] = useState<'nextWater' | 'nextReduce'>('nextWater')
  const [nextWaterHours, setNextWaterHours] = useState(0)
  const [nextWaterMins, setNextWaterMins] = useState(0)
  const [reduceHours, setReduceHours] = useState(0)
  const [reduceMins, setReduceMins] = useState(0)

  const [currentHour, setCurrentHour] = useState(0)
  const [currentMinute, setCurrentMinute] = useState(0)
  const [remainingHours, setRemainingHours] = useState(15)
  const [remainingMins, setRemainingMins] = useState(12)

  const [plantCropKey, setPlantCropKey] = useState('28h')
  const [plantFriendCount, setPlantFriendCount] = useState(4)
  const [plantWaitMode, setPlantWaitMode] = useState<PlantWaitMode>('min')
  const [plantManualPercent, setPlantManualPercent] = useState(15)

  const [selectedCropId, setSelectedCropId] = useState('xuri')
  const [amount, setAmount] = useState(1920)
  const [stallLevel, setStallLevel] = useState(40)
  const [merchantMultiplier, setMerchantMultiplier] = useState(2)
  const [baijiaBonus, setBaijiaBonus] = useState(true)
  const [proficiencyLevel, setProficiencyLevel] = useState(10)
  const [reminderLeadMinutes, setReminderLeadMinutes] = useState(0)
  const [reminderMap, setReminderMap] = useState<Record<string, TimelineReminder>>({})
  const [alertMessage, setAlertMessage] = useState<AppAlert | null>(null)
  const [notificationPermission, setNotificationPermission] = useState<NotifierPermission>('unsupported')
  const [activeReminderCandidateId, setActiveReminderCandidateId] = useState<string | null>(null)
  const [reminderPanelPosition, setReminderPanelPosition] = useState<ReminderPanelPosition | null>(null)
  const [isReminderPanelClosing, setIsReminderPanelClosing] = useState(false)
  const [hoverHint, setHoverHint] = useState<HoverHint | null>(null)
  const [attentionEventId, setAttentionEventId] = useState<string | null>(null)
  const [shouldPulseNotificationStatus, setShouldPulseNotificationStatus] = useState(false)
  const [settingsReady, setSettingsReady] = useState(false)
  const [remindersReady, setRemindersReady] = useState(false)
  const [isDesktop, setIsDesktop] = useState(false)
  const [autostartEnabled, setAutostartEnabled] = useState(false)
  const desktopSyncSkipRef = useRef(false)
  const schedulerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const alertRef = useRef(0)
  const hasRestoredSettingsRef = useRef(false)
  const hasPulsedNotificationStatusRef = useRef(false)

  const realRule = useMemo(() => getRuleByKey(realCropKey)!, [realCropKey])
  const totalMaturityMinutes = realRule.totalMinutes
  const remainingMinutes = remainingHours * 60 + remainingMins
  const maxRemainingMinutes = totalMaturityMinutes

  useEffect(() => {
    const currentTotal = remainingHours * 60 + remainingMins
    if (currentTotal > maxRemainingMinutes) {
      const newHours = Math.floor(maxRemainingMinutes / 60)
      const newMins = maxRemainingMinutes % 60
      setRemainingHours(newHours)
      setRemainingMins(newMins)
    }
  }, [realCropKey, remainingHours, remainingMins, maxRemainingMinutes])

  const realWaitMinutes = useMemo(() => {
    let percent = 0.24
    if (realWaitMode === 'min') percent = 0.06
    else if (realWaitMode === 'manual') percent = Math.min(Math.max(realManualPercent, 6), 24) / 100
    return totalMaturityMinutes * percent
  }, [realWaitMode, realManualPercent, totalMaturityMinutes])

  const realTimeSimulation = useMemo(() => {
    if (remainingMinutes <= 0) return null
    const inputHours = realMode === 'nextWater' ? nextWaterHours : reduceHours
    const inputMins = realMode === 'nextWater' ? nextWaterMins : reduceMins
    if (realWaitMode === 'fastest') {
      return simulateFastestRealTime(
        totalMaturityMinutes,
        remainingMinutes,
        realMode,
        inputHours,
        inputMins,
        realFriendCount
      )
    }
    if (realWaitMode === 'two') {
      return simulateTwoWaterRealTime(
        totalMaturityMinutes,
        remainingMinutes,
        realMode,
        inputHours,
        inputMins,
        realFriendCount
      )
    }
    return simulateRealTime(
      totalMaturityMinutes,
      remainingMinutes,
      realMode,
      inputHours,
      inputMins,
      realWaitMinutes,
      realFriendCount
    )
  }, [totalMaturityMinutes, remainingMinutes, realMode, nextWaterHours, nextWaterMins, reduceHours, reduceMins, realWaitMinutes, realFriendCount, realWaitMode])

  const plantRule = useMemo(() => getRuleByKey(plantCropKey)!, [plantCropKey])
  const totalMaturityHours = plantRule.totalMinutes / 60
  const plantWaitHours = useMemo(() => {
    let percent = 0.24
    if (plantWaitMode === 'min') percent = 0.06
    else if (plantWaitMode === 'manual') percent = Math.min(Math.max(plantManualPercent, 6), 24) / 100
    return totalMaturityHours * percent
  }, [plantWaitMode, plantManualPercent, totalMaturityHours])
  const plantSchedule = useMemo(() => {
    if (plantWaitMode === 'two') {
      return simulateTwoWaterPlantSchedule(totalMaturityHours, plantFriendCount)
    }
    return simulatePlantSchedule(totalMaturityHours, plantWaitHours, plantFriendCount)
  }, [totalMaturityHours, plantWaitHours, plantFriendCount, plantWaitMode])

  const profit = calculateProfit({
    basePrice: cropPrices.find(c => c.id === selectedCropId)!.price,
    amount,
    stallLevel,
    merchantMultiplier,
    baijiaBonus,
    proficiencyLevel,
  })

  const ruleOptions = farmRules.map(rule => ({ value: rule.key, label: rule.name }))
  const cropOptions = cropPrices.map(crop => ({ value: crop.id, label: crop.name }))

  const showAppAlert = useCallback((message: string, eventId?: string) => {
    alertRef.current += 1
    setAlertMessage({ id: alertRef.current, message, eventId })
  }, [])

  useEffect(() => {
    const desktop = isDesktopApp()
    setIsDesktop(desktop)
    setNotificationPermission(getReminderPermission())
    if (!desktop) return
    const api = getDesktopApi()
    if (!api) return
    api.getAutostart().then((result) => setAutostartEnabled(Boolean(result.openAtLogin))).catch(() => {})
  }, [])

  useEffect(() => {
    if (typeof window === 'undefined' || hasRestoredSettingsRef.current) return
    hasRestoredSettingsRef.current = true

    const stored = window.localStorage.getItem(SETTINGS_STORAGE_KEY)
    if (!stored) {
      const now = new Date()
      setCurrentHour(now.getHours())
      setCurrentMinute(now.getMinutes())
      setSettingsReady(true)
      return
    }

    try {
      const parsed = JSON.parse(stored)
      const settings = parseCalculatorSettings(parsed)
      if (!settings) {
        setSettingsReady(true)
        return
      }

      setRealCropKey(settings.realCropKey)
      setRealFriendCount(settings.realFriendCount)
      setRealWaitMode(settings.realWaitMode)
      setRealManualPercent(settings.realManualPercent)
      setRealMode(settings.realMode)
      setNextWaterHours(settings.nextWaterHours)
      setNextWaterMins(settings.nextWaterMins)
      setReduceHours(settings.reduceHours)
      setReduceMins(settings.reduceMins)
      setCurrentHour(settings.currentHour)
      setCurrentMinute(settings.currentMinute)
      setRemainingHours(settings.remainingHours)
      setRemainingMins(settings.remainingMins)
      setPlantCropKey(settings.plantCropKey)
      setPlantFriendCount(settings.plantFriendCount)
      setPlantWaitMode(settings.plantWaitMode)
      setPlantManualPercent(settings.plantManualPercent)
      setSelectedCropId(settings.selectedCropId)
      setAmount(settings.amount)
      setStallLevel(settings.stallLevel)
      setMerchantMultiplier(settings.merchantMultiplier)
      setBaijiaBonus(settings.baijiaBonus)
      setProficiencyLevel(settings.proficiencyLevel)
    } catch {
      window.localStorage.removeItem(SETTINGS_STORAGE_KEY)
    }
    setSettingsReady(true)
  }, [])

  useEffect(() => {
    if (typeof window === 'undefined') return
    let cancelled = false

    const applyRestored = (parsed: TimelineReminder[]) => {
      const { restored, missedLeadCount, expiredCount } = restoreReminders(parsed)
      const nextMap: Record<string, TimelineReminder> = {}
      restored.forEach(item => {
        nextMap[item.id] = item
      })
      if (!cancelled) {
        setReminderMap(nextMap)
      }
      if (restored.length !== parsed.length) {
        window.localStorage.setItem(REMINDER_STORAGE_KEY, JSON.stringify(restored))
      }
      const restoreMessages = []
      if (missedLeadCount > 0) {
        restoreMessages.push(`${missedLeadCount} 条提前提醒已错过，已改为到点提醒`)
      }
      if (expiredCount > 0) {
        restoreMessages.push(`${expiredCount} 条已过期提醒已清理`)
      }
      if (restoreMessages.length > 0 && !cancelled) {
        showAppAlert(restoreMessages.join('；'))
      }
    }

    const finish = () => {
      if (!cancelled) setRemindersReady(true)
    }

    const run = async () => {
      const stored = window.localStorage.getItem(REMINDER_STORAGE_KEY)
      if (stored) {
        try {
          const parsed = JSON.parse(stored) as TimelineReminder[]
          applyRestored(parsed)
        } catch {
          window.localStorage.removeItem(REMINDER_STORAGE_KEY)
        }
        finish()
        return
      }

      // Desktop may have main-process persistence even when web storage is empty.
      if (isDesktopApp()) {
        try {
          const api = getDesktopApi()
          const remote = api ? await api.getReminders() : []
          if (!cancelled && remote.length > 0) {
            applyRestored(remote)
          }
        } catch {
          // ignore desktop restore failures
        }
      }
      finish()
    }

    void run()
    return () => {
      cancelled = true
    }
  }, [showAppAlert])

  useEffect(() => {
    if (typeof window === 'undefined') return
    if (!remindersReady) return
    const values = Object.values(reminderMap).filter(item => item.targetTime > Date.now())
    window.localStorage.setItem(REMINDER_STORAGE_KEY, JSON.stringify(values))
  }, [reminderMap, remindersReady])

  useEffect(() => {
    if (!isDesktop || !remindersReady) return
    if (desktopSyncSkipRef.current) {
      desktopSyncSkipRef.current = false
      return
    }
    const api = getDesktopApi()
    if (!api) return
    const values = Object.values(reminderMap).filter(item => item.targetTime > Date.now())
    api.syncReminders(values).catch(() => {})
  }, [reminderMap, remindersReady, isDesktop])

  useEffect(() => {
    if (!isDesktop) return
    const api = getDesktopApi()
    if (!api) return

    const unsubFired = api.onReminderFired((reminder) => {
      desktopSyncSkipRef.current = true
      setReminderMap(prev => {
        if (!prev[reminder.id]) return prev
        const next = { ...prev }
        delete next[reminder.id]
        return next
      })
      showAppAlert(formatReminderTitle(reminder), reminder.eventId)
    })

    const unsubFocus = api.onReminderFocus((reminder) => {
      showAppAlert(formatReminderTitle(reminder), reminder.eventId)
    })

    const unsubImported = api.onRemindersImported((reminders) => {
      desktopSyncSkipRef.current = true
      const nextMap: Record<string, TimelineReminder> = {}
      reminders.forEach(item => {
        nextMap[item.id] = item
      })
      setReminderMap(nextMap)
      showAppAlert('已从 JSON 导入 ' + reminders.length + ' 条提醒')
    })

    return () => {
      unsubFired()
      unsubFocus()
      unsubImported()
    }
  }, [isDesktop, showAppAlert])

  useEffect(() => {
    if (typeof window === 'undefined' || !settingsReady) return

    const settings: CalculatorSettings = {
      realCropKey,
      realFriendCount,
      realWaitMode,
      realManualPercent,
      realMode,
      nextWaterHours,
      nextWaterMins,
      reduceHours,
      reduceMins,
      currentHour,
      currentMinute,
      remainingHours,
      remainingMins,
      plantCropKey,
      plantFriendCount,
      plantWaitMode,
      plantManualPercent,
      selectedCropId,
      amount,
      stallLevel,
      merchantMultiplier,
      baijiaBonus,
      proficiencyLevel,
    }

    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings))
  }, [
    realCropKey,
    realFriendCount,
    realWaitMode,
    realManualPercent,
    realMode,
    nextWaterHours,
    nextWaterMins,
    reduceHours,
    reduceMins,
    currentHour,
    currentMinute,
    remainingHours,
    remainingMins,
    plantCropKey,
    plantFriendCount,
    plantWaitMode,
    plantManualPercent,
    selectedCropId,
    amount,
    stallLevel,
    merchantMultiplier,
    baijiaBonus,
    proficiencyLevel,
    settingsReady,
  ])

  const reminderCandidates = useMemo(() => {
    const realCandidates: ReminderCandidate[] = []
    const realCropName = getCropRuleName(realCropKey)
    if (realTimeSimulation) {
      realTimeSimulation.events.forEach((event, index) => {
        const eventId = buildRealEventId(index, event)
        const targetTime = event.timeOffsetMinutes
        realCandidates.push({
          id: `real-${eventId}`,
          timelineId: 'real',
          eventId,
          cropName: realCropName,
          action: event.type === 'water' ? '浇水' : event.type === 'harvest' ? '收获' : '操作',
          targetTime,
          disabled: isOffsetPast(targetTime, reminderLeadMinutes),
        })
      })
    }

    const plantCandidates: ReminderCandidate[] = []
    const plantCropName = getCropRuleName(plantCropKey)
    plantSchedule.events.forEach((event, index) => {
      const eventId = buildPlantEventId(index, event)
      const targetTime = event.timeOffsetHours * 60
      plantCandidates.push({
        id: `plant-${eventId}`,
        timelineId: 'plant',
        eventId,
        cropName: plantCropName,
        action: event.type === 'water' ? '浇水' : event.type === 'friend' ? '协助浇水' : event.type === 'harvest' ? '收获' : '操作',
        targetTime,
        disabled: event.type === 'plant' || isOffsetPast(targetTime, reminderLeadMinutes),
      })
    })

    return [...realCandidates, ...plantCandidates]
  }, [realTimeSimulation, plantSchedule.events, realCropKey, plantCropKey, reminderLeadMinutes])

  const reminderByEventId = useMemo(() => {
    const map = new Map<string, TimelineReminder>()
    Object.values(reminderMap).forEach(item => {
      map.set(item.eventId, item)
    })
    return map
  }, [reminderMap])

  const selectedReminderCount = useMemo(() => Object.keys(reminderMap).length, [reminderMap])
  const activeReminderCandidate = useMemo(
    () => reminderCandidates.find(candidate => candidate.id === activeReminderCandidateId) ?? null,
    [activeReminderCandidateId, reminderCandidates]
  )

  useEffect(() => {
    // Desktop main process owns scheduling so reminders fire even if UI is hidden.
    if (isDesktop) {
      if (schedulerRef.current) {
        clearTimeout(schedulerRef.current)
        schedulerRef.current = null
      }
      return
    }

    const activeReminders = sortRemindersByFireTime(Object.values(reminderMap))

    if (!activeReminders.length) {
      if (schedulerRef.current) {
        clearTimeout(schedulerRef.current)
        schedulerRef.current = null
      }
      return
    }

    const nextReminder = activeReminders[0]
    const delay = Math.max(0, nextReminder.remindAt - Date.now())

    if (schedulerRef.current) {
      clearTimeout(schedulerRef.current)
    }

    schedulerRef.current = setTimeout(() => {
      const permission = getReminderPermission()
      const title = formatReminderTitle(nextReminder)
      if (permission === 'granted') {
        const notification = new Notification(title, { body: '提醒时间到了' })
        notification.onclick = () => {
          window.focus()
          const target = document.getElementById(nextReminder.eventId)
          target?.scrollIntoView({ behavior: 'smooth', block: 'center' })
          target?.classList.add('ring-2', 'ring-amber-400')
          setTimeout(() => target?.classList.remove('ring-2', 'ring-amber-400'), 3000)
        }
      } else {
        showAppAlert(title, nextReminder.eventId)
      }
      setReminderMap(prev => {
        const next = { ...prev }
        delete next[nextReminder.id]
        return next
      })
    }, delay)

    return () => {
      if (schedulerRef.current) {
        clearTimeout(schedulerRef.current)
      }
    }
  }, [reminderMap, showAppAlert, isDesktop])

  useEffect(() => {
    if (!alertMessage?.eventId) return
    const target = document.getElementById(alertMessage.eventId)
    target?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    target?.classList.add('ring-2', 'ring-amber-400')
    const timer = setTimeout(() => target?.classList.remove('ring-2', 'ring-amber-400'), 3000)
    return () => clearTimeout(timer)
  }, [alertMessage])

  const createReminder = (candidate: ReminderCandidate, leadMinutes = reminderLeadMinutes): TimelineReminder => {
    return createReminderFromCandidate(candidate, leadMinutes)
  }

  const getActiveReminderEvents = () =>
    Object.values(reminderMap).filter(item => item.targetTime > Date.now())

  const exportRemindersForCalendar = async () => {
    const events = getActiveReminderEvents()
    if (!events.length) {
      showAppAlert('请先勾选至少一条提醒，再下载到日历。')
      return
    }
    // Keep download/share inside the user-gesture turn (no setState before it).
    const content = buildIcsCalendar(events)
    const filename = formatIcsFilename()
    try {
      const result = await exportIcsForCalendar(filename, content)
      if (result === 'shared') {
        showAppAlert(`已调起系统分享（${events.length} 条）。请选择日历或存储。`)
        return
      }
      if (result === 'downloaded') {
        showAppAlert(`已下载 ${events.length} 条：${filename}。请到下载通知/下载目录，用日历 App 打开。`)
        return
      }
      if (result === 'aborted') return
      showAppAlert('下载失败，请重试或换用系统浏览器。')
    } catch {
      showAppAlert('下载失败，请重试或换用系统浏览器。')
    }
  }

  const exportRemindersAsJson = async () => {
    const events = Object.values(reminderMap).filter(item => item.targetTime > Date.now())
    if (!events.length) {
      showAppAlert('请先勾选至少一条提醒，再导出 JSON。')
      return
    }
    if (isDesktop) {
      const api = getDesktopApi()
      const result = await api?.exportRemindersJson()
      if (!result || result.canceled) return
      if (!result.ok) {
        showAppAlert(result.error ? `导出失败：${result.error}` : '导出失败')
        return
      }
      showAppAlert(`已导出 ${result.count ?? events.length} 条提醒 JSON`)
      return
    }
    downloadRemindersJson(formatRemindersJsonFilename(), buildRemindersExport(events))
    showAppAlert(`已导出 ${events.length} 条提醒 JSON，可导入 Windows 客户端或网页。`)
  }

  const importRemindersFromJson = async () => {
    if (isDesktop) {
      const api = getDesktopApi()
      const result = await api?.importRemindersJson()
      if (!result || result.canceled) return
      if (!result.ok) {
        showAppAlert(result.error ? `导入失败：${result.error}` : '导入失败')
        return
      }
      return
    }

    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'application/json,.json'
    input.onchange = async () => {
      const file = input.files?.[0]
      if (!file) return
      try {
        const raw = JSON.parse(await file.text())
        const reminders = parseRemindersExport(raw)
        const nextMap: Record<string, TimelineReminder> = {}
        reminders.forEach(item => {
          nextMap[item.id] = item
        })
        setReminderMap(nextMap)
        showAppAlert(`已导入 ${reminders.length} 条提醒`)
      } catch {
        showAppAlert('JSON 文件无效，请选择本工具导出的提醒文件。')
      }
    }
    input.click()
  }

  const toggleAutostart = async () => {
    const api = getDesktopApi()
    if (!api) return
    const next = !autostartEnabled
    const result = await api.setAutostart(next)
    setAutostartEnabled(Boolean(result.openAtLogin))
    showAppAlert(result.openAtLogin ? '已开启开机自启（可最小化到托盘）' : '已关闭开机自启')
  }

  const requestNotificationPermission = async () => {
    if (isDesktop) {
      setNotificationPermission('granted')
      return 'granted' as NotifierPermission
    }

    const permission = getReminderPermission()
    if (permission !== 'default') {
      setNotificationPermission(permission)
      if (permission === 'denied') {
        showAppAlert('未获得通知权限，只能使用页面内提醒和高亮。')
      } else if (permission === 'unsupported') {
        showAppAlert('当前浏览器不支持系统通知，只能使用页面内提醒和高亮。')
      }
      return permission
    }

    const nextPermission = await Notification.requestPermission()
    setNotificationPermission(nextPermission)
    if (nextPermission === 'denied') {
      showAppAlert('未获得通知权限，只能使用页面内提醒和高亮。')
    }
    return nextPermission
  }

  const setReminderForCandidate = async (candidate: ReminderCandidate, checked: boolean) => {
    if (candidate.disabled) return
    if (!checked) {
      setReminderMap(prev => {
        const next = { ...prev }
        delete next[candidate.id]
        return next
      })
      return
    }

    await requestNotificationPermission()
    const reminder = createReminder(candidate)
    if (reminder.remindAt <= Date.now()) {
      showAppAlert('提醒时间已过，请减少提前分钟数或选择更晚的任务。')
      return
    }
    setReminderMap(prev => ({ ...prev, [reminder.id]: reminder }))
  }

  const setReminderWithLead = async (candidate: ReminderCandidate, leadMinutes: number) => {
    if (candidate.disabled) return
    await requestNotificationPermission()
    const reminder = createReminder(candidate, leadMinutes)
    if (reminder.remindAt <= Date.now()) {
      showAppAlert('提醒时间已过，请减少提前分钟数或选择更晚的任务。')
      return
    }
    setReminderMap(prev => ({ ...prev, [reminder.id]: reminder }))
  }

  const setRemindersForCandidates = async (candidates: ReminderCandidate[], checked: boolean) => {
    const available = candidates.filter(candidate => !candidate.disabled)
    if (!available.length) return

    if (!checked) {
      setReminderMap(prev => {
        const next = { ...prev }
        available.forEach(candidate => {
          delete next[candidate.id]
        })
        return next
      })
      return
    }

    await requestNotificationPermission()
    const now = Date.now()
    const nextReminders = available
      .map(candidate => createReminder(candidate))
      .filter(reminder => reminder.remindAt > now)
    if (!nextReminders.length) {
      showAppAlert('当前可选任务的提醒时间都已过，请减少提前分钟数或选择更晚的任务。')
      return
    }
    setReminderMap(prev => {
      const next = { ...prev }
      nextReminders.forEach(reminder => {
        next[reminder.id] = reminder
      })
      return next
    })
  }

  const handleLeadMinutesChange = (value: number) => {
    const nextLead = clampReminderLead(value)
    setReminderLeadMinutes(nextLead)
    setReminderMap(prev => {
      const next: Record<string, TimelineReminder> = {}
      applyLeadToReminders(Object.values(prev), nextLead).forEach(reminder => {
        next[reminder.id] = reminder
      })
      return next
    })
  }

  const getTimelineCandidates = (timelineId: TimelineKind) => reminderCandidates.filter(candidate => candidate.timelineId === timelineId)
  const isTimelineFullySelected = (timelineId: TimelineKind) => {
    const available = getTimelineCandidates(timelineId).filter(candidate => !candidate.disabled)
    return available.length > 0 && available.every(candidate => !!reminderMap[candidate.id])
  }
  const isAllFullySelected = () => {
    const available = reminderCandidates.filter(candidate => !candidate.disabled)
    return available.length > 0 && available.every(candidate => !!reminderMap[candidate.id])
  }
  const hasTimelineCandidates = (timelineId: TimelineKind) => getTimelineCandidates(timelineId).some(candidate => !candidate.disabled)
  const hasAllCandidates = reminderCandidates.some(candidate => !candidate.disabled)

  const closeReminderPanel = () => {
    if (!activeReminderCandidateId) return
    setIsReminderPanelClosing(true)
    window.setTimeout(() => {
      setActiveReminderCandidateId(null)
      setReminderPanelPosition(null)
      setIsReminderPanelClosing(false)
    }, 320)
  }

  const openReminderPanel = (candidate: ReminderCandidate, rect: DOMRect) => {
    if (candidate.disabled) {
      closeReminderPanel()
      setAttentionEventId(candidate.eventId)
      setTimeout(() => setAttentionEventId(current => current === candidate.eventId ? null : current), 1700)
      return
    }

    if (activeReminderCandidateId === candidate.id) {
      closeReminderPanel()
      return
    }

    const panelWidth = 420
    const panelHeight = 340
    const gap = 12
    const viewportWidth = typeof window === 'undefined' ? 1280 : window.innerWidth
    const viewportHeight = typeof window === 'undefined' ? 720 : window.innerHeight
    const scrollX = typeof window === 'undefined' ? 0 : window.scrollX
    const scrollY = typeof window === 'undefined' ? 0 : window.scrollY
    const minLeft = 16
    const maxLeft = viewportWidth - panelWidth - 16
    const fitsRight = rect.right + gap + panelWidth <= viewportWidth - 16
    const fitsLeft = rect.left - gap - panelWidth >= 16
    const preferRight = candidate.timelineId === 'real'
    const viewportLeft = preferRight
      ? fitsRight
        ? rect.right + gap
        : fitsLeft
          ? rect.left - gap - panelWidth
          : Math.max(minLeft, Math.min(rect.right + gap, maxLeft))
      : fitsLeft
        ? rect.left - gap - panelWidth
        : fitsRight
          ? rect.right + gap
          : Math.max(minLeft, Math.min(rect.left - gap - panelWidth, maxLeft))
    const spaceBelow = viewportHeight - rect.top - 16
    const spaceAbove = rect.bottom - 16
    const opensDown = spaceBelow >= panelHeight || spaceBelow >= spaceAbove
    const anchoredTop = opensDown ? rect.top : rect.bottom - panelHeight
    const viewportTop = Math.max(16, Math.min(anchoredTop, viewportHeight - panelHeight - 16))

    setActiveReminderCandidateId(candidate.id)
    setIsReminderPanelClosing(false)
    setReminderPanelPosition({ top: viewportTop + scrollY, left: viewportLeft + scrollX })
    if (!hasPulsedNotificationStatusRef.current) {
      hasPulsedNotificationStatusRef.current = true
      setShouldPulseNotificationStatus(true)
      window.setTimeout(() => setShouldPulseNotificationStatus(false), 1100)
    }
  }

  const renderReminderPanel = () => {
    if (!activeReminderCandidate) return null
    const currentReminder = reminderMap[activeReminderCandidate.id]
    const timelineName = activeReminderCandidate.timelineId === 'real' ? '实时计算' : '种植日程'
    const timelineFullySelected = isTimelineFullySelected(activeReminderCandidate.timelineId)
    const notificationStatus = getNotificationStatusView(notificationPermission)
    const position = reminderPanelPosition ?? { top: 0, left: 0 }

    return (
      <div
        key={activeReminderCandidate.id}
        onClick={(event) => event.stopPropagation()}
        className={`reminder-panel-float z-50 w-[min(420px,calc(100vw-24px))] rounded-xl border border-slate-600/80 bg-slate-950/95 p-4 text-[13px] leading-relaxed shadow-2xl shadow-black/40 backdrop-blur ${isReminderPanelClosing ? 'reminder-panel-exit' : 'reminder-panel-enter'}`}
        style={{ top: position.top, left: position.left }}
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <div className="text-sm font-bold text-white">{formatReminderCropName(activeReminderCandidate.cropName)} · {activeReminderCandidate.action}</div>
            <div className="mt-1 text-[12px] text-slate-400">{timelineName}时间轴</div>
          </div>
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation()
              closeReminderPanel()
            }}
            className="rounded-md px-2 py-1 text-[12px] text-slate-400 transition hover:bg-slate-800 hover:text-white"
          >
            关闭
          </button>
        </div>

        <div className={`rounded-lg border px-3 py-2 transition ${currentReminder ? 'border-emerald-400/40 bg-emerald-400/10 text-emerald-100' : 'border-slate-700 bg-slate-900 text-slate-200'}`}>
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-base font-bold">{currentReminder ? '当前提醒已开启' : '开启当前提醒'}</div>
              <div className="mt-0.5 text-[11px] text-slate-400">选择通知时间后自动开启</div>
            </div>
            {currentReminder && (
              <button
                type="button"
                onClick={() => setReminderForCandidate(activeReminderCandidate, false)}
                className="rounded-md border border-emerald-400/30 px-2.5 py-1 text-[12px] text-emerald-100 transition hover:bg-emerald-400/10"
              >
                取消提醒
              </button>
            )}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <span className="mr-1 text-[12px] font-semibold text-slate-300">通知时间</span>
            <button
              type="button"
              onClick={() => {
                handleLeadMinutesChange(0)
                setReminderWithLead(activeReminderCandidate, 0)
              }}
              className={`min-w-[5.5rem] rounded-md px-3 py-1.5 text-center text-[12px] whitespace-nowrap transition ${currentReminder && reminderLeadMinutes === 0 ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}
            >
              到点通知
            </button>
            <button
              type="button"
              onClick={() => {
                const nextLead = reminderLeadMinutes === 0 ? 1 : reminderLeadMinutes
                handleLeadMinutesChange(nextLead)
                setReminderWithLead(activeReminderCandidate, nextLead)
              }}
              className={`min-w-[5.5rem] rounded-md px-3 py-1.5 text-center text-[12px] whitespace-nowrap transition ${currentReminder && reminderLeadMinutes > 0 ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`}
            >
              提前通知
            </button>
            {reminderLeadMinutes > 0 && (
              <label className="flex flex-nowrap items-center gap-2 text-[12px] text-slate-300">
                <span className="whitespace-nowrap">提前</span>
                <input
                  type="number"
                  min="1"
                  max={REMINDER_MAX_LEAD}
                  step="1"
                  value={reminderLeadMinutes}
                  onChange={(event) => {
                    const nextLead = clampEarlyReminderLead(Number(event.target.value))
                    handleLeadMinutesChange(nextLead)
                    if (currentReminder) {
                      setReminderWithLead(activeReminderCandidate, nextLead)
                    }
                  }}
                  className="w-16 shrink-0 rounded-md border border-slate-700 bg-slate-950 px-2 py-1 text-center text-white"
                />
                <span className="whitespace-nowrap">分钟</span>
              </label>
            )}
          </div>
        </div>

        <div className="mt-2 grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={!hasTimelineCandidates(activeReminderCandidate.timelineId)}
            onClick={() => setRemindersForCandidates(getTimelineCandidates(activeReminderCandidate.timelineId), !timelineFullySelected)}
            className="rounded-lg border border-blue-400/30 bg-blue-400/10 px-3 py-2 text-left text-blue-100 transition hover:bg-blue-400/15 disabled:cursor-not-allowed disabled:border-slate-700 disabled:bg-slate-900 disabled:text-slate-500"
          >
            <div className="font-semibold">{timelineFullySelected ? '取消本时间轴' : '本时间轴全选'}</div>
            <div className="mt-0.5 text-[11px] text-slate-400">跳过无需提醒项</div>
          </button>
          <button
            type="button"
            disabled={!hasAllCandidates}
            onClick={() => setRemindersForCandidates(reminderCandidates, !isAllFullySelected())}
            className="rounded-lg border border-emerald-400/30 bg-emerald-400/10 px-3 py-2 text-left text-emerald-100 transition hover:bg-emerald-400/15 disabled:cursor-not-allowed disabled:border-slate-700 disabled:bg-slate-900 disabled:text-slate-500"
          >
            <div className="font-semibold">{isAllFullySelected() ? '取消全部提醒' : '全部时间轴提醒'}</div>
            <div className="mt-0.5 text-[11px] text-slate-400">当前已开启 {selectedReminderCount} 条</div>
          </button>
        </div>

        <div
          key={`${notificationPermission}-${shouldPulseNotificationStatus ? 'pulse' : 'steady'}`}
          className={`${notificationStatus.className} ${shouldPulseNotificationStatus ? 'reminder-status-pulse' : ''} mt-3`}
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2">
              <span className="reminder-status-dot shrink-0" />
              <span className="min-w-0 font-semibold">{notificationStatus.text}</span>
            </div>
            <span className="reminder-status-badge shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold">
              {notificationStatus.badge}
            </span>
          </div>
          <div className="mt-1 pl-5 text-[11px] font-medium opacity-80">{notificationStatus.accent}</div>
        </div>

        <div className="mt-3 rounded-lg border border-violet-400/25 bg-violet-400/10 px-3 py-2">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 text-[12px] font-semibold text-violet-100">
              手机日历 · {selectedReminderCount} 条
            </div>
            <button
              type="button"
              disabled={selectedReminderCount === 0}
              onClick={() => { void exportRemindersForCalendar() }}
              className="shrink-0 rounded-md bg-violet-600 px-2.5 py-1.5 text-[12px] font-semibold text-white transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
            >
              下载到日历
            </button>
          </div>
          <div className="mt-1 text-[10px] leading-4 text-slate-500">
            下载后打开系统下载通知/下载目录 → 用日历 App 打开 .ics。
            <br />
            微信内请用系统浏览器打开本页。
          </div>
        </div>

        <div className="mt-3 rounded-lg border border-sky-400/25 bg-sky-400/10 px-3 py-2">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[12px] font-semibold text-sky-100">
                {isDesktop ? 'Windows 客户端（主路线）' : 'Windows EXE 主路线'}
              </div>
              <div className="mt-0.5 text-[11px] leading-4 text-slate-400">
                {isDesktop
                  ? '当前已在桌面客户端中运行：关窗后托盘常驻，主进程继续调度提醒。'
                  : '安装 Windows 客户端后，可关浏览器仍收系统通知。点击页面底部「Windows 客户端」了解下载。'}
              </div>
            </div>
            {isDesktop ? (
              <button
                type="button"
                onClick={() => { void toggleAutostart() }}
                className={`shrink-0 rounded-md px-3 py-1.5 text-[12px] font-semibold transition ${autostartEnabled ? 'bg-emerald-600 text-white hover:bg-emerald-500' : 'bg-slate-800 text-slate-200 hover:bg-slate-700'}`}
              >
                {autostartEnabled ? '自启：开' : '自启：关'}
              </button>
            ) : (
              <a
                href="#desktop-client"
                className="shrink-0 rounded-md bg-sky-600 px-3 py-1.5 text-[12px] font-semibold text-white transition hover:bg-sky-500"
              >
                查看说明
              </a>
            )}
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={selectedReminderCount === 0}
              onClick={() => { void exportRemindersAsJson() }}
              className="rounded-md border border-sky-400/30 bg-sky-950/40 px-2.5 py-1 text-[11px] text-sky-100 transition hover:bg-sky-900/50 disabled:cursor-not-allowed disabled:border-slate-700 disabled:text-slate-500"
            >
              导出 JSON
            </button>
            <button
              type="button"
              onClick={() => { void importRemindersFromJson() }}
              className="rounded-md border border-slate-600 bg-slate-900/60 px-2.5 py-1 text-[11px] text-slate-200 transition hover:bg-slate-800"
            >
              导入 JSON
            </button>
            {isDesktop && (
              <button
                type="button"
                onClick={() => { void getDesktopApi()?.minimizeToTray() }}
                className="rounded-md border border-slate-600 bg-slate-900/60 px-2.5 py-1 text-[11px] text-slate-200 transition hover:bg-slate-800"
              >
                最小化到托盘
              </button>
            )}
          </div>
        </div>
      </div>
    )
  }

  const renderPlantTimeline = () => (
    <div className="mt-4 max-h-100 overflow-y-auto overflow-x-visible pr-2 custom-scrollbar">
      {plantSchedule.events.map((event, idx) => {
        const eventId = buildPlantEventId(idx, event)
        const candidate = reminderCandidates.find(item => item.eventId === eventId)
        return (
          <TimelineCardPlant
            key={idx}
            event={event}
            index={idx}
            totalEvents={plantSchedule.events.length}
            reminderCandidate={candidate}
            hasReminder={!!reminderByEventId.get(eventId)}
            active={activeReminderCandidateId === candidate?.id}
            highlighted={alertMessage?.eventId === eventId}
            attention={attentionEventId === eventId}
            onOpenReminderPanel={openReminderPanel}
            onHoverHint={setHoverHint}
          />
        )
      })}
    </div>
  )

  const renderRealTimeline = () => {
    if (!realTimeSimulation) return null
    return (
      <div className="mt-4 max-h-45 overflow-y-auto overflow-x-visible pr-2 custom-scrollbar">
        {realTimeSimulation.events.map((event, idx) => {
          const eventId = buildRealEventId(idx, event)
          const candidate = reminderCandidates.find(item => item.eventId === eventId)
          return (
            <TimelineCardReal
              key={idx}
              event={event}
              index={idx}
              totalEvents={realTimeSimulation.events.length}
              currentHour={currentHour}
              currentMinute={currentMinute}
              reminderCandidate={candidate}
              hasReminder={!!reminderByEventId.get(eventId)}
              active={activeReminderCandidateId === candidate?.id}
              highlighted={alertMessage?.eventId === eventId}
              attention={attentionEventId === eventId}
              onOpenReminderPanel={openReminderPanel}
              onHoverHint={setHoverHint}
            />
          )
        })}
      </div>
    )
  }

  const wateringRules = [
    { crop: '5小时作物', firstReduce: '21分', friendWater: '7分30秒', friendMax: '30分', waterInterval: '18分', maxInterval: '1时12分', minReduce: '5分15秒' },
    { crop: '16小时作物', firstReduce: '1时7分12秒', friendWater: '24分', friendMax: '1时36分', waterInterval: '57分36秒', maxInterval: '3时50分24秒', minReduce: '16分48秒' },
    { crop: '20小时作物', firstReduce: '1时24分', friendWater: '30分', friendMax: '2时', waterInterval: '1时12分', maxInterval: '4时48分', minReduce: '21分' },
    { crop: '28小时作物', firstReduce: '1时57分4秒', friendWater: '42分', friendMax: '2时48分', waterInterval: '1时40分48秒', maxInterval: '6时43分12秒', minReduce: '29分24秒' },
  ]

  return (
    <>
      <style>{`
        .input-tooltip-wrapper {
          position: relative;
          display: inline-block;
          width: 100%;
          min-width: 0;
        }
        .input-tooltip-wrapper .tooltip-text {
          visibility: hidden;
          opacity: 0;
          background-color: rgba(30, 30, 35, 0.95);
          backdrop-filter: blur(8px);
          color: #fff;
          text-align: center;
          padding: 4px 8px;
          border-radius: 6px;
          font-size: 11px;
          font-weight: 500;
          position: absolute;
          z-index: 20;
          bottom: 125%;
          left: 50%;
          transform: translateX(-50%);
          white-space: nowrap;
          transition: opacity 0.2s ease-in-out, visibility 0.2s;
          pointer-events: none;
          box-shadow: 0 4px 12px rgba(0,0,0,0.15);
          border: 1px solid rgba(255,255,255,0.1);
        }
        .input-tooltip-wrapper .tooltip-text::after {
          content: "";
          position: absolute;
          top: 100%;
          left: 50%;
          margin-left: -4px;
          border-width: 4px;
          border-style: solid;
          border-color: rgba(30,30,35,0.95) transparent transparent transparent;
        }
        .input-tooltip-wrapper:hover .tooltip-text,
        .input-tooltip-wrapper input:focus + .tooltip-text {
          visibility: visible;
          opacity: 1;
        }
        /* 保持原有输入框样式，宽度由父级决定 */
        .input-tooltip-wrapper input {
          width: 100%;
        }
        @keyframes reminder-attention {
          0%, 100% {
            background-color: rgba(30, 41, 59, 0.4);
            box-shadow: none;
          }
          50% {
            background-color: rgba(245, 158, 11, 0.18);
            box-shadow: 0 0 0 1px rgba(245, 158, 11, 0.7);
          }
        }
        .reminder-panel-enter {
          animation: reminder-panel-enter 0.32s cubic-bezier(0.16, 1, 0.3, 1) both;
          transform-origin: top center;
        }
        .reminder-panel-exit {
          animation: reminder-panel-exit 0.32s ease-in both;
          transform-origin: top center;
          pointer-events: none;
        }
        .reminder-panel-float {
          position: absolute;
        }
        @media (max-width: 767px) {
          .reminder-panel-float {
            position: fixed !important;
            top: auto !important;
            left: 12px !important;
            right: 12px !important;
            bottom: max(12px, env(safe-area-inset-bottom)) !important;
            width: auto !important;
            max-height: min(75vh, 640px);
            overflow-y: auto;
            -webkit-overflow-scrolling: touch;
          }
        }
        .reminder-status {
          position: relative;
          overflow: hidden;
        }
        .reminder-status::before {
          content: '';
          position: absolute;
          inset: 0;
          opacity: 0;
          pointer-events: none;
        }
        .reminder-status-dot {
          width: 0.55rem;
          height: 0.55rem;
          border-radius: 9999px;
          box-shadow: 0 0 14px currentColor;
        }
        .reminder-status-granted {
          color: rgb(187, 247, 208);
          border-color: rgba(52, 211, 153, 0.58);
          background: linear-gradient(135deg, rgba(16, 185, 129, 0.22), rgba(20, 184, 166, 0.11));
          box-shadow: 0 0 0 1px rgba(52, 211, 153, 0.16), 0 12px 26px rgba(16, 185, 129, 0.12);
        }
        .reminder-status-granted .reminder-status-dot {
          background: rgb(52, 211, 153);
          color: rgb(52, 211, 153);
        }
        .reminder-status-granted .reminder-status-badge {
          background: rgba(16, 185, 129, 0.22);
          color: rgb(220, 252, 231);
        }
        .reminder-status-pending {
          color: rgb(254, 240, 138);
          border-color: rgba(250, 204, 21, 0.55);
          background: linear-gradient(135deg, rgba(234, 179, 8, 0.22), rgba(20, 184, 166, 0.08));
          box-shadow: 0 0 0 1px rgba(250, 204, 21, 0.13), 0 12px 26px rgba(234, 179, 8, 0.1);
        }
        .reminder-status-pending .reminder-status-dot {
          background: rgb(250, 204, 21);
          color: rgb(250, 204, 21);
        }
        .reminder-status-pending .reminder-status-badge {
          background: rgba(234, 179, 8, 0.22);
          color: rgb(254, 249, 195);
        }
        .reminder-status-denied {
          color: rgb(254, 202, 202);
          border-color: rgba(248, 113, 113, 0.68);
          background: linear-gradient(135deg, rgba(239, 68, 68, 0.24), rgba(245, 158, 11, 0.1));
          box-shadow: 0 0 0 1px rgba(248, 113, 113, 0.2), 0 12px 26px rgba(239, 68, 68, 0.14);
        }
        .reminder-status-denied .reminder-status-dot {
          background: rgb(248, 113, 113);
          color: rgb(248, 113, 113);
        }
        .reminder-status-denied .reminder-status-badge {
          background: rgba(239, 68, 68, 0.24);
          color: rgb(254, 226, 226);
        }
        .reminder-status-pulse {
          animation: reminder-status-pulse 1.05s ease-out both;
        }
        .reminder-alert-toast {
          animation: reminder-alert-toast 0.34s cubic-bezier(0.16, 1, 0.3, 1) both;
        }
        @keyframes reminder-status-pulse {
          0%, 100% {
            transform: translateZ(0) scale(1);
          }
          12%, 44%, 76% {
            transform: translateZ(0) scale(1.022);
            filter: brightness(1.7) saturate(1.35);
            box-shadow: 0 0 0 2px currentColor, 0 0 34px currentColor;
          }
          24%, 60% {
            transform: translateZ(0) scale(1);
            filter: brightness(1.05) saturate(1.05);
          }
        }
        @keyframes reminder-alert-toast {
          0% {
            opacity: 0;
            transform: translateY(-10px) scale(0.97);
            filter: blur(2px);
          }
          100% {
            opacity: 1;
            transform: translateY(0) scale(1);
            filter: blur(0);
          }
        }
        @keyframes reminder-panel-enter {
          0% {
            opacity: 0;
            transform: translateY(10px) scale(0.96);
            filter: blur(2px);
          }
          100% {
            opacity: 1;
            transform: translateY(0) scale(1);
            filter: blur(0);
          }
        }
        @keyframes reminder-panel-exit {
          0% {
            opacity: 1;
            transform: translateY(0) scale(1);
            filter: blur(0);
          }
          100% {
            opacity: 0;
            transform: translateY(6px) scale(0.97);
            filter: blur(1px);
          }
        }
      `}</style>
      <div className="space-y-6" onClick={closeReminderPanel}>
        {renderReminderPanel()}
        {hoverHint && (
          <div
            className="pointer-events-none absolute z-50 rounded-md border border-slate-600 bg-slate-950/95 px-2.5 py-1.5 text-[12px] text-slate-200 shadow-xl shadow-black/30"
            style={{ top: hoverHint.top, left: hoverHint.left }}
          >
            {hoverHint.text}
          </div>
        )}
        {alertMessage && (
          <div className="fixed inset-x-3 top-[max(0.75rem,env(safe-area-inset-top))] z-[80] flex max-w-lg items-start justify-between gap-3 rounded-xl border border-amber-400/60 bg-slate-950/95 px-3 py-3 text-sm text-amber-50 shadow-2xl shadow-amber-950/40 backdrop-blur reminder-alert-toast sm:inset-x-auto sm:right-5 sm:top-5 sm:max-w-md sm:gap-4 sm:px-4">
            <div className="flex min-w-0 gap-2">
              <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-amber-300 shadow-[0_0_16px_rgba(252,211,77,0.9)]" />
              <span className="break-words leading-6">{alertMessage.message}</span>
            </div>
            <button type="button" onClick={() => setAlertMessage(null)} className="shrink-0 rounded-md px-2 py-1 text-xs text-amber-200 transition hover:bg-amber-400/10 hover:text-white">关闭</button>
          </div>
        )}
        <div className="relative grid grid-cols-1 gap-4 sm:gap-6 xl:grid-cols-2">
          {/* 左侧：实时浇水时间计算 */}
          <div className="rounded-2xl border border-slate-700 bg-slate-900/70 p-4 sm:p-5">
            <h2 className="mb-1 text-2xl font-black text-blue-400 sm:text-3xl">⏱️ 实时浇水时间计算</h2>
            <p className="text-xs text-slate-400 mb-4">基于当前作物状态精确计算，想知道什么时候能收获就看这里吧~</p>
            <div className="space-y-3">
              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="w-full sm:w-[30%]">
                  <label className="text-sm text-slate-400 mb-1 block">作物类型(基础时间)</label>
                  <CustomSelect value={realCropKey} onChange={setRealCropKey} options={ruleOptions} className="w-full" />
                </div>
                <div className="w-full sm:w-[20%]">
                  <label className="text-sm text-slate-400 mb-1 block">还能协助浇水</label>
                  <input type="number" inputMode="numeric" value={realFriendCount} onChange={(e) => setRealFriendCount(Math.min(4, Math.max(0, Number(e.target.value))))} className="w-full rounded-xl border border-slate-700 bg-slate-950 p-2" />
                </div>
                <div className="w-full sm:w-[50%]">
                  <label className="text-sm text-slate-400 mb-1 block">每次等待时间(请选择浇水计划)</label>
                  <div className="flex gap-1">
                    <div className="flex-1">
                      <CustomSelect value={realWaitMode} onChange={(val: string) => setRealWaitMode(val as RealWaitMode)} options={waitOptions} className="w-full" />
                    </div>
                    {realWaitMode === 'manual' && (
                      <div className="flex items-center gap-1 w-20">
                        <input type="number" step="1" min="6" max="24" value={realManualPercent} onChange={(e) => setRealManualPercent(Math.min(24, Math.max(6, Number(e.target.value))))} className="w-full rounded-xl border border-slate-700 bg-slate-950 p-2 text-center" />
                        <span className="text-slate-400 text-xs">%</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <div>
                  <label className="text-sm py-0.5 text-slate-400 mb-1 block">当前时间(时/分)</label>
                  <div className="flex gap-1">
                    <div className="input-tooltip-wrapper w-1/2">
                      <input
                        type="number"
                        value={currentHour}
                        onChange={(e) => setCurrentHour(Math.min(23, Math.max(0, Number(e.target.value))))}
                        placeholder="时"
                        className="rounded-xl border border-slate-700 bg-slate-950 p-2 text-center"
                      />
                      <span className="tooltip-text">时</span>
                    </div>
                    <span className="self-center text-slate-500">:</span>
                    <div className="input-tooltip-wrapper w-1/2">
                      <input
                        type="number"
                        value={currentMinute}
                        onChange={(e) => setCurrentMinute(Math.min(59, Math.max(0, Number(e.target.value))))}
                        placeholder="分"
                        className="rounded-xl border border-slate-700 bg-slate-950 p-2 text-center"
                      />
                      <span className="tooltip-text">分</span>
                    </div>
                  </div>
                </div>
                <div>
                  <label className="text-sm py-0.5 text-slate-400 mb-1 block">距离作物成熟剩余(时/分)</label>
                  <div className="flex gap-1">
                    <div className="input-tooltip-wrapper w-1/2">
                      <input
                        type="number"
                        value={remainingHours}
                        onChange={(e) => setRemainingHours(Math.max(0, Math.min(Number(e.target.value), Math.floor(maxRemainingMinutes / 60))))}
                        placeholder="时"
                        className="rounded-xl border border-slate-700 bg-slate-950 p-2 text-center"
                      />
                      <span className="tooltip-text">时</span>
                    </div>
                    <span className="self-center text-slate-500">:</span>
                    <div className="input-tooltip-wrapper w-1/2">
                      <input
                        type="number"
                        value={remainingMins}
                        onChange={(e) => setRemainingMins(Math.min(59, Math.max(0, Number(e.target.value))))}
                        placeholder="分"
                        className="rounded-xl border border-slate-700 bg-slate-950 p-2 text-center"
                      />
                      <span className="tooltip-text">分</span>
                    </div>
                  </div>
                </div>
                <div>
                  <div className="flex gap-2 mb-1">
                    <button
                      onClick={() => setRealMode('nextWater')}
                      className={`flex-1 text-xs py-1 px-1 rounded ${realMode === 'nextWater' ? 'bg-emerald-600 text-white' : 'bg-slate-700 text-slate-300'}`}
                    >
                      下次浇水剩余
                    </button>
                    <button
                      onClick={() => setRealMode('nextReduce')}
                      className={`flex-1 text-xs py-1 px-1 rounded ${realMode === 'nextReduce' ? 'bg-emerald-600 text-white' : 'bg-slate-700 text-slate-300'}`}
                    >
                      当前浇水减少
                    </button>
                  </div>
                  {realMode === 'nextWater' ? (
                    <div className="flex gap-1">
                      <div className="input-tooltip-wrapper w-1/2">
                        <input
                          type="number"
                          value={nextWaterHours}
                          onChange={(e) => setNextWaterHours(Math.max(0, Number(e.target.value)))}
                          placeholder="时"
                          className="rounded-xl border border-slate-700 bg-slate-950 p-2 text-center"
                        />
                        <span className="tooltip-text">时</span>
                      </div>
                      <span className="self-center text-slate-500">:</span>
                      <div className="input-tooltip-wrapper w-1/2">
                        <input
                          type="number"
                          value={nextWaterMins}
                          onChange={(e) => setNextWaterMins(Math.min(59, Math.max(0, Number(e.target.value))))}
                          placeholder="分"
                          className="rounded-xl border border-slate-700 bg-slate-950 p-2 text-center"
                        />
                        <span className="tooltip-text">分</span>
                      </div>
                    </div>
                  ) : (
                    <div className="flex gap-1">
                      <div className="input-tooltip-wrapper w-1/2">
                        <input
                          type="number"
                          value={reduceHours}
                          onChange={(e) => setReduceHours(Math.max(0, Number(e.target.value)))}
                          placeholder="时"
                          className="rounded-xl border border-slate-700 bg-slate-950 p-2 text-center"
                        />
                        <span className="tooltip-text">时</span>
                      </div>
                      <span className="self-center text-slate-500">:</span>
                      <div className="input-tooltip-wrapper w-1/2">
                        <input
                          type="number"
                          value={reduceMins}
                          onChange={(e) => setReduceMins(Math.min(59, Math.max(0, Number(e.target.value))))}
                          placeholder="分"
                          className="rounded-xl border border-slate-700 bg-slate-950 p-2 text-center"
                        />
                        <span className="tooltip-text">分</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>
              <div className="flex items-start gap-2">
                <button onClick={() => { const now = new Date(); setCurrentHour(now.getHours()); setCurrentMinute(now.getMinutes()); }} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm text-white hover:bg-emerald-500 transition">获取当前时间</button>
                <div className="text-xs text-slate-400 space-y-0.5">
                  <div>* 该模块计算默认不包含首次浇水7%  需要计算完整周期请使用右侧种植日程表</div>
                  <div>* 已自动获取当前时间  左侧按钮点击可重新获取(如不准确请手动调整)</div>
                </div>
              </div>
              {realTimeSimulation && (
                <div className="grid grid-cols-2 gap-2 mt-2">
                  <div className="rounded-xl bg-slate-950 p-2 text-center"><div className="text-xs text-slate-400">预计收获</div><div className="text-sm font-bold text-emerald-400">{formatAbsoluteTime(realTimeSimulation.harvestTimeOffsetMinutes, currentHour, currentMinute)}</div></div>
                  <div className="rounded-xl bg-slate-950 p-2 text-center"><div className="text-xs text-slate-400">剩余浇水次数</div><div className="text-sm font-bold text-yellow-400">{realTimeSimulation.totalWaterings} 次</div></div>
                </div>
              )}
              {renderRealTimeline()}
              <LiveTimer remainingMinutes={realTimeSimulation ? realTimeSimulation.harvestTimeOffsetMinutes : 0} />
            </div>
          </div>

          {/* 右侧：种植日程表 */}
          <div className="rounded-2xl border border-slate-700 bg-slate-900/70 p-4 sm:p-5">
            <h2 className="mb-1 text-2xl font-black text-emerald-400 sm:text-3xl">🌱 种植日程表</h2>
            <p className="text-xs text-slate-400 mb-4">作物从零开始种植，完整周期计算并展示，规划不同作物类型(基础时间)时间对应的种植路径。</p>
            <div className="space-y-3">
              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="w-full sm:w-[30%]">
                  <label className="text-sm text-slate-400 mb-1 block">作物类型(基础时间)</label>
                  <CustomSelect value={plantCropKey} onChange={setPlantCropKey} options={ruleOptions} className="w-full" />
                </div>
                <div className="w-full sm:w-[20%]">
                  <label className="text-sm text-slate-400 mb-1 block">共协助浇水次数</label>
                  <input type="number" inputMode="numeric" value={plantFriendCount} onChange={(e) => setPlantFriendCount(Math.min(4, Math.max(0, Number(e.target.value))))} className="w-full rounded-xl border border-slate-700 bg-slate-950 p-2" />
                </div>
                <div className="w-full sm:w-[50%]">
                  <label className="text-sm text-slate-400 mb-1 block">每次等待时间(请选择浇水计划)</label>
                  <div className="flex gap-1">
                    <div className="flex-1">
                      <CustomSelect value={plantWaitMode} onChange={(val: string) => setPlantWaitMode(val as PlantWaitMode)} options={plantWaitOptions} className="w-full" />
                    </div>
                    {plantWaitMode === 'manual' && (
                      <div className="flex items-center gap-1 w-20">
                        <input type="number" step="1" min="6" max="24" value={plantManualPercent} onChange={(e) => setPlantManualPercent(Math.min(24, Math.max(6, Number(e.target.value))))} className="w-full rounded-xl border border-slate-700 bg-slate-950 p-2 text-center" />
                        <span className="text-slate-400 text-xs">%</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 mt-2">
                <div className="rounded-xl bg-slate-950 p-2 text-center"><div className="text-xs text-slate-400">收获时间</div><div className="text-md font-bold text-emerald-400">{formatDurationShort(plantSchedule.harvestTimeHours)}</div></div>
                <div className="rounded-xl bg-slate-950 p-2 text-center"><div className="text-xs text-slate-400">浇水次数</div><div className="text-md font-bold text-yellow-400">{plantSchedule.totalWaterings} 次</div></div>
              </div>
              {renderPlantTimeline()}
            </div>
          </div>
        </div>

        {/* 底部两列布局 */}
        <div className="grid grid-cols-1 gap-4 sm:gap-6 xl:grid-cols-[30%_70%]">
          <div id="profit" className="scroll-mt-24 rounded-2xl border border-slate-700 bg-slate-900/70 p-4 sm:p-5 sm:scroll-mt-28">
            <h2 className="mb-3 text-2xl font-black text-yellow-400 sm:mb-4 sm:text-3xl">💰 商人收益计算</h2>
            <div className="space-y-4">
              <CustomSelect value={selectedCropId} onChange={setSelectedCropId} options={cropOptions} className="w-full" />
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-sm text-slate-400">蔬菜摊等级</label>
                  <input type="number" value={stallLevel} onChange={(e) => setStallLevel(Math.min(100, Math.max(1, Number(e.target.value))))} className="w-full rounded-xl border border-slate-700 bg-slate-950 p-2" />
                </div>
                <div>
                  <label className="mb-1 block text-sm text-slate-400">商人收购倍率</label>
                  <input type="number" step="0.1" value={merchantMultiplier} onChange={(e) => setMerchantMultiplier(Math.max(0, Number(e.target.value)))} className="w-full rounded-xl border border-slate-700 bg-slate-950 p-2" />
                </div>
                <div>
                  <label className="mb-1 block text-sm text-slate-400">作物数量</label>
                  <input type="number" value={amount} onChange={(e) => setAmount(Math.min(999999, Math.max(0, Number(e.target.value))))} className="w-full rounded-xl border border-slate-700 bg-slate-950 p-2" />
                </div>
              </div>
              <div>
                <CustomRange min={1} max={10} step={1} value={proficiencyLevel} onChange={setProficiencyLevel} label="熟练度等级（1-10级）" unit="级" className="mt-1" />
              </div>
              <div className="flex justify-start">
                <div className="flex items-center gap-2">
                  <span className="text-sm">百家满级加成</span>
                  <input type="checkbox" checked={baijiaBonus} onChange={e => setBaijiaBonus(e.target.checked)} />
                </div>
              </div>
              <div className="rounded-xl bg-slate-950 p-3">
                <div className="text-xs text-slate-400">商人最终报价</div>
                <div className="text-lg font-black text-yellow-400">{Math.floor(profit).toLocaleString()}</div>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-700 bg-slate-900/70 p-4 sm:p-5">
            <h2 className="text-3xl font-black text-purple-400 mb-4">📋 居所浇水收益细则</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-600">
                    <th className="text-left py-2 px-1">作物</th>
                    <th className="text-left py-2 px-1">首次/最大浇水减少</th>
                    <th className="text-left py-2 px-1">他人浇水(次)</th>
                    <th className="text-left py-2 px-1">他人浇水上限</th>
                    <th className="text-left py-2 px-1">浇水间隔</th>
                    <th className="text-left py-2 px-1">最大浇水间隔</th>
                    <th className="text-left py-2 px-1">最少浇水减少</th>
                  </tr>
                </thead>
                <tbody>
                  {wateringRules.map((rule, idx) => (
                    <tr key={idx} className="border-b border-slate-700">
                      <td className="py-1.5 px-1 font-medium text-emerald-300">{rule.crop}</td>
                      <td className="py-1.5 px-1">{rule.firstReduce}</td>
                      <td className="py-1.5 px-1">{rule.friendWater}</td>
                      <td className="py-1.5 px-1">{rule.friendMax}</td>
                      <td className="py-1.5 px-1">{rule.waterInterval}</td>
                      <td className="py-1.5 px-1">{rule.maxInterval}</td>
                      <td className="py-1.5 px-1">{rule.minReduce}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-xl text-slate-200 mt-5">* Tips</p>
            <p className="text-xs text-slate-400 mt-3">* 每日可偷取的次数有上限，请优先选择高价值作物偷取，祈福成功可以补满收获数量并重置已偷取状态。</p>
            <p className="text-xs text-slate-400 mt-3">* 作物经验是固定的，作物收获多少（祈福、被偷取、周末双倍加成）等并不影响种菜经验。</p>
            <p className="text-xs text-slate-400 mt-3">* 极限卡浇水间隔浇水与最大浇水间隔前浇水收益一致，卡时间浇水反而会更繁琐。</p>
            <p className="text-xs text-slate-400 mt-3">* 初始居所低等级作物(低于5小时)不适用此规则。</p>
            <p className="text-xs text-slate-400 mt-3">* 数据来源于网络，仅供参考。</p>
          </div>
        </div>
      </div>
    </>
  )
}
