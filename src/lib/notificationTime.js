export function getZonedScheduleParts(date, timezone) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  const days = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    day: days[values.weekday],
    date: `${values.year}-${values.month}-${values.day}`,
    minute: Number(values.hour) * 60 + Number(values.minute)
  };
}

export function isReminderDueAt(reminder, date, toleranceMinutes = 5) {
  try {
    const local = getZonedScheduleParts(date, reminder.timezone);
    const [hours, minutes] = String(reminder.local_time).slice(0, 5).split(':').map(Number);
    const delta = local.minute - (hours * 60 + minutes);
    return local.day === Number(reminder.day_of_week) && delta >= 0 && delta <= toleranceMinutes
      ? local.date
      : null;
  } catch {
    return null;
  }
}

export function isQuietHoursAt(date, timezone, start, end) {
  try {
    const current = getZonedScheduleParts(date, timezone).minute;
    const [startHour, startMinute] = String(start).slice(0, 5).split(':').map(Number);
    const [endHour, endMinute] = String(end).slice(0, 5).split(':').map(Number);
    const from = startHour * 60 + startMinute;
    const until = endHour * 60 + endMinute;
    return from === until || (from < until ? current >= from && current < until : current >= from || current < until);
  } catch {
    return false;
  }
}
