import test from 'node:test';
import assert from 'node:assert/strict';
import { getZonedScheduleParts, isQuietHoursAt, isReminderDueAt } from './notificationTime.js';

test('weekly reminders follow the selected timezone and tolerate a short scheduler delay', () => {
  const reminder = { day_of_week: 1, local_time: '06:00:00', timezone: 'Africa/Lagos' };
  assert.equal(isReminderDueAt(reminder, new Date('2026-12-21T05:04:00Z')), '2026-12-21');
  assert.equal(isReminderDueAt(reminder, new Date('2026-12-21T05:06:00Z')), null);
  assert.equal(isReminderDueAt(reminder, new Date('2026-12-22T05:00:00Z')), null);
});

test('IANA time zones resolve local date and weekday without fixed UTC offsets', () => {
  const parts = getZonedScheduleParts(new Date('2026-12-25T06:00:00Z'), 'Africa/Lagos');
  assert.deepEqual(parts, { day: 5, date: '2026-12-25', minute: 420 });
});

test('quiet hours handle daytime and overnight windows', () => {
  assert.equal(isQuietHoursAt(new Date('2026-12-25T22:30:00Z'), 'Africa/Lagos', '22:00', '07:00'), true);
  assert.equal(isQuietHoursAt(new Date('2026-12-25T09:00:00Z'), 'Africa/Lagos', '22:00', '07:00'), false);
  assert.equal(isQuietHoursAt(new Date('2026-12-25T07:00:00Z'), 'Africa/Lagos', '07:00', '19:00'), true);
});
