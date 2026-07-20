import assert from 'node:assert/strict'
import test from 'node:test'
import {
  clampReminderLead,
  clampEarlyReminderLead,
  isOffsetPast,
  createReminderFromCandidate,
  applyLeadToReminders,
  restoreReminders,
  sortRemindersByFireTime,
  formatReminderTitle,
} from './schedule'
import {
  buildIcsCalendar,
  escapeIcsText,
  formatIcsUtc,
  foldIcsLine,
  isLikelyMobileBrowser,
  isLikelyAndroid,
  canShareIcsFile,
} from './ics'
import type { TimelineReminder } from './types'
import {
  buildRemindersExport,
  parseRemindersExport,
} from './sync'

test('clampReminderLead bounds', () => {
  assert.equal(clampReminderLead(Number.NaN), 0)
  assert.equal(clampReminderLead(-3), 0)
  assert.equal(clampReminderLead(3.9), 3)
  assert.equal(clampReminderLead(99), 10)
})

test('clampEarlyReminderLead min is 1', () => {
  assert.equal(clampEarlyReminderLead(0), 1)
  assert.equal(clampEarlyReminderLead(4), 4)
  assert.equal(clampEarlyReminderLead(20), 10)
})

test('isOffsetPast and createReminderFromCandidate timing', () => {
  const now = Date.parse('2026-07-20T12:00:00.000Z')
  assert.equal(isOffsetPast(5, 0, now), false)
  assert.equal(isOffsetPast(5, 5, now), true)
  assert.equal(isOffsetPast(0, 0, now), true)

  const reminder = createReminderFromCandidate(
    {
      id: 'r1',
      timelineId: 'real',
      eventId: 'e1',
      cropName: '炎霞辣椒',
      action: '浇水',
      targetTime: 30,
    },
    5,
    now,
  )
  assert.equal(reminder.targetTime, now + 30 * 60 * 1000)
  assert.equal(reminder.remindAt, now + 25 * 60 * 1000)
  assert.equal(reminder.leadMinutes, 5)
  assert.equal(formatReminderTitle(reminder), '当前炎霞辣椒作物需要浇水')
})

test('restoreReminders converts missed lead and drops expired', () => {
  const now = Date.parse('2026-07-20T12:00:00.000Z')
  const items: TimelineReminder[] = [
    {
      id: 'future',
      timelineId: 'plant',
      eventId: 'a',
      cropName: 'A',
      action: '浇水',
      targetTime: now + 60 * 60 * 1000,
      leadMinutes: 5,
      remindAt: now + 55 * 60 * 1000,
    },
    {
      id: 'missed-lead',
      timelineId: 'plant',
      eventId: 'b',
      cropName: 'B',
      action: '收获',
      targetTime: now + 10 * 60 * 1000,
      leadMinutes: 5,
      remindAt: now - 1000,
    },
    {
      id: 'expired',
      timelineId: 'real',
      eventId: 'c',
      cropName: 'C',
      action: '浇水',
      targetTime: now - 1000,
      leadMinutes: 0,
      remindAt: now - 2000,
    },
  ]
  const result = restoreReminders(items, now)
  assert.equal(result.missedLeadCount, 1)
  assert.equal(result.expiredCount, 1)
  assert.equal(result.restored.length, 2)
  const missed = result.restored.find(item => item.id === 'missed-lead')
  assert.ok(missed)
  assert.equal(missed.leadMinutes, 0)
  assert.equal(missed.remindAt, missed.targetTime)
})

test('applyLeadToReminders filters past remindAt', () => {
  const now = Date.parse('2026-07-20T12:00:00.000Z')
  const items: TimelineReminder[] = [
    {
      id: 'keep',
      timelineId: 'real',
      eventId: 'a',
      cropName: 'A',
      action: '浇水',
      targetTime: now + 20 * 60 * 1000,
      leadMinutes: 0,
      remindAt: now + 20 * 60 * 1000,
    },
    {
      id: 'drop',
      timelineId: 'real',
      eventId: 'b',
      cropName: 'B',
      action: '浇水',
      targetTime: now + 3 * 60 * 1000,
      leadMinutes: 0,
      remindAt: now + 3 * 60 * 1000,
    },
  ]
  const next = applyLeadToReminders(items, 5, now)
  assert.equal(next.length, 1)
  assert.equal(next[0].id, 'keep')
  assert.equal(next[0].leadMinutes, 5)
  assert.equal(next[0].remindAt, now + 15 * 60 * 1000)
})

test('sortRemindersByFireTime orders by remindAt', () => {
  const sorted = sortRemindersByFireTime([
    { id: 'b', timelineId: 'real', eventId: 'b', cropName: 'B', action: 'x', targetTime: 3, leadMinutes: 0, remindAt: 300 },
    { id: 'a', timelineId: 'real', eventId: 'a', cropName: 'A', action: 'x', targetTime: 1, leadMinutes: 0, remindAt: 100 },
  ])
  assert.deepEqual(sorted.map(item => item.id), ['a', 'b'])
})

test('ICS helpers escape, fold and format UTC', () => {
  assert.equal(escapeIcsText('hello;world,yes'), 'hello\\;world\\,yes')
  assert.equal(escapeIcsText('line1\nline2'), 'line1\\nline2')
  assert.equal(formatIcsUtc(new Date('2026-07-20T12:34:56.000Z')), '20260720T123456Z')
  const long = 'X'.repeat(80)
  const folded = foldIcsLine(long)
  assert.ok(folded.includes('\r\n '))
  assert.ok(folded.split('\r\n')[0].length <= 75)
})

test('buildIcsCalendar includes events and VALARM lead', () => {
  const now = new Date('2026-07-20T12:00:00.000Z')
  const reminders: TimelineReminder[] = [
    {
      id: 'real-water-1',
      timelineId: 'real',
      eventId: 'e1',
      cropName: '炎霞辣椒',
      action: '浇水',
      targetTime: Date.parse('2026-07-20T14:00:00.000Z'),
      leadMinutes: 5,
      remindAt: Date.parse('2026-07-20T13:55:00.000Z'),
    },
    {
      id: 'plant-harvest-1',
      timelineId: 'plant',
      eventId: 'e2',
      cropName: '旭日辣椒',
      action: '收获',
      targetTime: Date.parse('2026-07-21T08:00:00.000Z'),
      leadMinutes: 0,
      remindAt: Date.parse('2026-07-21T08:00:00.000Z'),
    },
  ]
  const ics = buildIcsCalendar(reminders, { now, calendarName: '种植提醒' })
  assert.ok(ics.startsWith('BEGIN:VCALENDAR'))
  assert.ok(ics.includes('END:VCALENDAR'))
  assert.ok(ics.includes('SUMMARY:炎霞辣椒 · 浇水'))
  assert.ok(ics.includes('SUMMARY:旭日辣椒 · 收获'))
  assert.ok(ics.includes('DTSTART:20260720T140000Z'))
  assert.ok(ics.includes('TRIGGER:-PT5M'))
  assert.ok(ics.includes('TRIGGER:PT0S'))
  assert.ok(ics.includes('UID:real-water-1@farm-calculator.local'))
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 2)
})

test('reminders JSON export/import roundtrip', () => {
  const now = Date.parse('2026-07-20T12:00:00.000Z')
  const reminders = [
    {
      id: 'a',
      timelineId: 'real' as const,
      eventId: 'e1',
      cropName: '炎霞辣椒',
      action: '浇水',
      targetTime: now + 60 * 60 * 1000,
      leadMinutes: 5,
      remindAt: now + 55 * 60 * 1000,
    },
  ]
  const payload = buildRemindersExport(reminders, new Date(now))
  assert.equal(payload.version, 1)
  assert.equal(payload.reminders.length, 1)
  const parsed = parseRemindersExport(payload, now)
  assert.equal(parsed.length, 1)
  assert.equal(parsed[0].id, 'a')
  assert.throws(() => parseRemindersExport({ foo: 1 }))
})

test('isLikelyMobileBrowser detects common mobile UAs', () => {
  assert.equal(isLikelyMobileBrowser('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)'), true)
  assert.equal(isLikelyMobileBrowser('Mozilla/5.0 (Linux; Android 14)'), true)
  assert.equal(isLikelyMobileBrowser('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), false)
})

test('canShareIcsFile is false in Node test environment', () => {
  assert.equal(canShareIcsFile(), false)
})
test('isLikelyAndroid detects Android UA only', () => {
  assert.equal(isLikelyAndroid('Mozilla/5.0 (Linux; Android 14)'), true)
  assert.equal(isLikelyAndroid('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)'), false)
})
