<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { AccountResponse, BillResponse } from '@/types/api'
import { buildCalendarMonth, monthTitle, weekdayLabels, type CalendarDay } from '@/composables/useAccountCalendar'

/**
 * Month calendar of credit-card payment due and closing days (ZEN-018), loan payment days (#22, with
 * `loanLastPaymentDates`: each loan's newest payment date, so a paid month isn't flagged) and bills on their next due
 * date (#41). Dates are red/yellow exactly as in the account and bill tables; other dates get a neutral dot, past ones
 * are muted. Hover a day for its accounts and bills; click or tap it to list them under the grid (title tooltips don't
 * show on touch screens). Styled after the Bootstrap 6 inline datepicker; the project is on Bootstrap 5.3, so this is
 * our own markup, not that component.
 */
const props = defineProps<{
  accounts: AccountResponse[]
  loanLastPaymentDates?: ReadonlyMap<string, string | null>
  bills?: readonly BillResponse[]
}>()

function startOfToday(): Date {
  const now = new Date()
  return new Date(now.getFullYear(), now.getMonth(), now.getDate())
}

/**
 * Today's date, kept current while the page stays open: updated at local midnight and when the tab becomes visible
 * again (timers may not fire on time while the computer sleeps). Replaced only when the date changes, so the grid is
 * not rebuilt for nothing.
 */
const today = ref(startOfToday())
let midnightTimer: ReturnType<typeof setTimeout> | undefined

function refreshToday() {
  const fresh = startOfToday()
  if (fresh.getTime() !== today.value.getTime()) today.value = fresh
  clearTimeout(midnightTimer)
  const nextMidnight = new Date(fresh.getFullYear(), fresh.getMonth(), fresh.getDate() + 1)
  midnightTimer = setTimeout(refreshToday, nextMidnight.getTime() - Date.now() + 1000)
}

function onVisibilityChange() {
  if (document.visibilityState === 'visible') refreshToday()
}

onMounted(() => {
  refreshToday()
  document.addEventListener('visibilitychange', onVisibilityChange)
})

onBeforeUnmount(() => {
  clearTimeout(midnightTimer)
  document.removeEventListener('visibilitychange', onVisibilityChange)
})

const year = ref(today.value.getFullYear())
const month = ref(today.value.getMonth())
const selectedKey = ref<string | null>(null)

const weekdays = weekdayLabels()
const title = computed(() => monthTitle(year.value, month.value))
const weeks = computed(() => {
  // buildCalendarMonth reads the clock itself (today highlight, past days, red/yellow); reading `today` here makes
  // the grid rebuild when the date changes, not only when the accounts or the shown month do.
  void today.value
  return buildCalendarMonth(props.accounts, year.value, month.value, props.loanLastPaymentDates, props.bills)
})
const isCurrentMonth = computed(
  () => year.value === today.value.getFullYear() && month.value === today.value.getMonth(),
)

function dayKey(d: CalendarDay): string {
  return `${d.date.getFullYear()}-${d.date.getMonth()}-${d.day}`
}

const selectedDay = computed(() => {
  if (!selectedKey.value) return null
  for (const week of weeks.value) {
    // A day can lose its events after the selection (account edited or deleted): then show no details box.
    for (const d of week) if (d.inMonth && d.events.length && dayKey(d) === selectedKey.value) return d
  }
  return null
})

/** Full date, e.g. "Friday, December 25": the details heading and the start of each day button's aria-label. */
const fullDateFormat = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' })

const selectedDayTitle = computed(() => (selectedDay.value ? fullDateFormat.format(selectedDay.value.date) : ''))

function shiftMonth(delta: number) {
  const d = new Date(year.value, month.value + delta, 1)
  year.value = d.getFullYear()
  month.value = d.getMonth()
  selectedKey.value = null
}

function goToToday() {
  refreshToday()
  year.value = today.value.getFullYear()
  month.value = today.value.getMonth()
  selectedKey.value = null
}

function toggleDay(d: CalendarDay) {
  if (!d.events.length) return
  const key = dayKey(d)
  selectedKey.value = selectedKey.value === key ? null : key
}

function dayTooltip(d: CalendarDay): string | undefined {
  return d.events.length ? d.events.map((e) => e.label).join('\n') : undefined
}

/** Screen-reader name of a day button: the full date, then its events ("Friday, December 25: Costco — closing"). */
function dayAriaLabel(d: CalendarDay): string {
  const date = fullDateFormat.format(d.date)
  return d.events.length ? `${date}: ${d.events.map((e) => e.label).join('; ')}` : date
}

function dayClasses(d: CalendarDay) {
  return {
    'cal-day--outside': !d.inMonth,
    'cal-day--today': d.isToday,
    'cal-day--past': d.isPast && d.inMonth,
    'cal-day--has-events': d.events.length > 0,
    'cal-day--danger': d.urgency === 'danger',
    'cal-day--warning': d.urgency === 'warning',
    'cal-day--selected': d === selectedDay.value,
  }
}

function eventClass(urgency: string | null): string {
  return urgency ? `text-${urgency} fw-semibold` : ''
}
</script>

<template>
  <section class="account-calendar" aria-labelledby="account-calendar-title">
    <div class="cal-header">
      <button type="button" class="cal-nav" aria-label="Previous month" @click="shiftMonth(-1)">
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
          <path
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
            stroke-linejoin="round"
            d="M10 3 5 8l5 5"
          />
        </svg>
      </button>
      <h3 id="account-calendar-title" class="cal-title" aria-live="polite">{{ title }}</h3>
      <button type="button" class="cal-nav" aria-label="Next month" @click="shiftMonth(1)">
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
          <path
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
            stroke-linejoin="round"
            d="m6 3 5 5-5 5"
          />
        </svg>
      </button>
    </div>

    <!-- Plain buttons, no grid roles: each button's aria-label carries the full date (weekday included). -->
    <div class="cal-grid">
      <div v-for="w in weekdays" :key="w" class="cal-weekday" aria-hidden="true">{{ w }}</div>
      <template v-for="(week, wi) in weeks" :key="wi">
        <button
          v-for="d in week"
          :key="dayKey(d)"
          type="button"
          class="cal-day"
          :class="dayClasses(d)"
          :title="dayTooltip(d)"
          :aria-label="dayAriaLabel(d)"
          :aria-current="d.isToday ? 'date' : undefined"
          :disabled="!d.events.length"
          @click="toggleDay(d)"
        >
          {{ d.day }}
          <span v-if="d.events.length" class="cal-dot" aria-hidden="true"></span>
        </button>
      </template>
    </div>

    <div v-if="selectedDay" class="cal-details">
      <div class="fw-semibold mb-1">{{ selectedDayTitle }}</div>
      <ul class="list-unstyled mb-0">
        <li v-for="e in selectedDay.events" :key="`${e.id}-${e.kind}`" :class="eventClass(e.urgency)">
          {{ e.label }}
        </li>
      </ul>
    </div>

    <div class="cal-actions">
      <button
        type="button"
        class="btn btn-sm btn-link text-decoration-none"
        :disabled="isCurrentMonth"
        @click="goToToday"
      >
        Today
      </button>
    </div>
  </section>
</template>

<style scoped>
/* Look of the Bootstrap 6 datepicker (inline), with its --datepicker-* tokens mapped to Bootstrap 5.3 variables. */
.account-calendar {
  --cal-padding: 1rem;
  --cal-bg: var(--bs-body-bg);
  --cal-color: var(--bs-body-color);
  --cal-border-color: var(--bs-border-color-translucent);
  --cal-border-radius: var(--bs-border-radius-xl);
  --cal-box-shadow: var(--bs-box-shadow);
  --cal-font-size: 0.875rem;
  --cal-weekday-color: var(--bs-secondary-color);
  --cal-day-hover-bg: var(--bs-tertiary-bg);
  --cal-day-selected-bg: var(--bs-primary);
  --cal-day-selected-color: #fff;
  --cal-day-today-bg: var(--bs-secondary-bg);
  --cal-day-today-color: var(--bs-emphasis-color);
  --cal-day-today-ring: var(--bs-emphasis-color);
  --cal-day-muted-color: var(--bs-secondary-color);

  min-width: 280px;
  padding: var(--cal-padding);
  font-size: var(--cal-font-size);
  color: var(--cal-color);
  background-color: var(--cal-bg);
  border: var(--bs-border-width) solid var(--cal-border-color);
  border-radius: var(--cal-border-radius);
  box-shadow: var(--cal-box-shadow);
}
.cal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 0.75rem;
}
.cal-title {
  margin: 0;
  font-size: inherit;
  font-weight: 600;
}
.cal-nav {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 2rem;
  height: 2rem;
  padding: 0;
  color: var(--bs-secondary-color);
  background: none;
  border: 0;
  border-radius: var(--bs-border-radius);
}
.cal-nav:hover {
  color: var(--bs-emphasis-color);
  background-color: var(--cal-day-hover-bg);
}
.cal-grid {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 0.125rem;
  text-align: center;
}
.cal-weekday {
  padding-bottom: 0.25rem;
  font-size: 0.75rem;
  color: var(--cal-weekday-color);
}
.cal-day {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  height: 2.25rem;
  padding: 0;
  font: inherit;
  color: inherit;
  background: none;
  border: 0;
  border-radius: var(--bs-border-radius);
}
.cal-day:disabled {
  cursor: default;
  opacity: 1;
}
.cal-day--has-events {
  cursor: pointer;
}
.cal-day--has-events:hover {
  background-color: var(--cal-day-hover-bg);
}
.cal-day--outside,
.cal-day--past {
  color: var(--cal-day-muted-color);
}
.cal-day--outside {
  opacity: 0.5;
}
/* Today: a solid ring (black in light mode, white in dark) drawn inset, so it stays visible on top of the red/yellow
   and selected fills and doesn't change the cell size. */
.cal-day--today {
  font-weight: 600;
  color: var(--cal-day-today-color);
  background-color: var(--cal-day-today-bg);
  box-shadow: inset 0 0 0 2px var(--cal-day-today-ring);
}
.cal-dot {
  position: absolute;
  bottom: 0.25rem;
  left: 50%;
  width: 0.25rem;
  height: 0.25rem;
  background-color: currentColor;
  border-radius: 50%;
  transform: translateX(-50%);
  opacity: 0.6;
}
.cal-day--danger {
  font-weight: 600;
  color: var(--bs-danger-text-emphasis);
  background-color: var(--bs-danger-bg-subtle);
}
.cal-day--warning {
  font-weight: 600;
  color: var(--bs-warning-text-emphasis);
  background-color: var(--bs-warning-bg-subtle);
}
.cal-day--danger .cal-dot,
.cal-day--warning .cal-dot {
  opacity: 1;
}
.cal-day--danger:hover {
  background-color: var(--bs-danger-border-subtle);
}
.cal-day--warning:hover {
  background-color: var(--bs-warning-border-subtle);
}
.cal-day--selected,
.cal-day--selected:hover {
  color: var(--cal-day-selected-color);
  background-color: var(--cal-day-selected-bg);
}
.cal-details {
  margin-top: 0.75rem;
  padding-top: 0.75rem;
  border-top: var(--bs-border-width) solid var(--cal-border-color);
}
.cal-actions {
  display: flex;
  justify-content: flex-end;
  margin-top: 0.5rem;
}
.cal-actions .btn {
  padding: 0.125rem 0.5rem;
}
</style>
