<script setup lang="ts">
import { computed, ref } from 'vue'
import type { AccountResponse } from '@/types/api'
import { buildCalendarMonth, monthTitle, weekdayLabels, type CalendarDay } from '@/composables/useAccountCalendar'

/**
 * Month calendar of credit-card payment due and closing days (ZEN-018). Dates are red/yellow exactly as in the
 * account tables; other dates get a neutral dot, past ones are muted. Hover a day for its accounts; click or tap
 * it to list them under the grid (title tooltips don't show on touch screens).
 */
const props = defineProps<{ accounts: AccountResponse[] }>()

const today = new Date()
const year = ref(today.getFullYear())
const month = ref(today.getMonth())
const selectedKey = ref<string | null>(null)

const weekdays = weekdayLabels()
const title = computed(() => monthTitle(year.value, month.value))
const weeks = computed(() => buildCalendarMonth(props.accounts, year.value, month.value))
const isCurrentMonth = computed(() => year.value === today.getFullYear() && month.value === today.getMonth())

function dayKey(d: CalendarDay): string {
  return `${d.date.getFullYear()}-${d.date.getMonth()}-${d.day}`
}

const selectedDay = computed(() => {
  if (!selectedKey.value) return null
  for (const week of weeks.value) {
    for (const d of week) if (d.inMonth && dayKey(d) === selectedKey.value) return d
  }
  return null
})

const selectedDayTitle = computed(() =>
  selectedDay.value
    ? new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' }).format(
        selectedDay.value.date,
      )
    : '',
)

function shiftMonth(delta: number) {
  const d = new Date(year.value, month.value + delta, 1)
  year.value = d.getFullYear()
  month.value = d.getMonth()
  selectedKey.value = null
}

function goToToday() {
  year.value = today.getFullYear()
  month.value = today.getMonth()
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

function dayClasses(d: CalendarDay) {
  return {
    'cal-day--outside': !d.inMonth,
    'cal-day--today': d.isToday,
    'cal-day--past': d.isPast && d.inMonth,
    'cal-day--has-events': d.events.length > 0,
    'cal-day--danger': d.urgency === 'danger',
    'cal-day--warning': d.urgency === 'warning',
    'cal-day--selected': d.inMonth && dayKey(d) === selectedKey.value,
  }
}

function eventClass(urgency: string | null): string {
  return urgency ? `text-${urgency} fw-semibold` : ''
}
</script>

<template>
  <section class="card border account-calendar" aria-labelledby="account-calendar-title">
    <div class="card-body p-2">
      <div class="d-flex align-items-center justify-content-between gap-1 mb-2">
        <button
          type="button"
          class="btn btn-sm btn-link text-body px-2"
          aria-label="Previous month"
          @click="shiftMonth(-1)"
        >
          ‹
        </button>
        <h3 id="account-calendar-title" class="h6 mb-0 text-center flex-grow-1" aria-live="polite">{{ title }}</h3>
        <button
          v-if="!isCurrentMonth"
          type="button"
          class="btn btn-sm btn-outline-secondary py-0"
          @click="goToToday"
        >
          Today
        </button>
        <button type="button" class="btn btn-sm btn-link text-body px-2" aria-label="Next month" @click="shiftMonth(1)">
          ›
        </button>
      </div>

      <div class="cal-grid" role="grid" :aria-labelledby="'account-calendar-title'">
        <div v-for="w in weekdays" :key="w" class="cal-weekday" role="columnheader">{{ w }}</div>
        <template v-for="(week, wi) in weeks" :key="wi">
          <button
            v-for="d in week"
            :key="dayKey(d)"
            type="button"
            class="cal-day"
            :class="dayClasses(d)"
            role="gridcell"
            :title="dayTooltip(d)"
            :aria-label="dayTooltip(d) ? `${d.day}: ${dayTooltip(d)}` : undefined"
            :aria-current="d.isToday ? 'date' : undefined"
            :disabled="!d.events.length"
            @click="toggleDay(d)"
          >
            <span class="cal-day-num">{{ d.day }}</span>
            <span v-if="d.events.length" class="cal-dot" aria-hidden="true"></span>
          </button>
        </template>
      </div>

      <div v-if="selectedDay" class="small mt-2 border-top pt-2">
        <div class="fw-semibold mb-1">{{ selectedDayTitle }}</div>
        <ul class="list-unstyled mb-0">
          <li v-for="e in selectedDay.events" :key="`${e.accountId}-${e.kind}`" :class="eventClass(e.urgency)">
            {{ e.label }}
          </li>
        </ul>
      </div>
    </div>
  </section>
</template>

<style scoped>
.account-calendar {
  min-width: 16rem;
}
.cal-grid {
  display: grid;
  grid-template-columns: repeat(7, minmax(2rem, 1fr));
  gap: 2px;
  text-align: center;
}
.cal-weekday {
  font-size: 0.7rem;
  color: var(--bs-secondary-color);
  padding-bottom: 0.15rem;
}
.cal-day {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  aspect-ratio: 1;
  min-height: 2rem;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 50%;
  background: none;
  color: inherit;
  font: inherit;
  font-size: 0.85rem;
  line-height: 1;
}
.cal-day:disabled {
  cursor: default;
  opacity: 1;
}
.cal-day--has-events {
  cursor: pointer;
}
.cal-day--has-events:hover,
.cal-day--selected {
  background-color: var(--bs-tertiary-bg);
}
.cal-day--outside {
  color: var(--bs-secondary-color);
  opacity: 0.45;
}
.cal-day--past {
  color: var(--bs-secondary-color);
}
.cal-day--today {
  border-color: var(--bs-primary);
  font-weight: 600;
}
.cal-dot {
  position: absolute;
  bottom: 12%;
  width: 0.3rem;
  height: 0.3rem;
  border-radius: 50%;
  background-color: var(--bs-secondary-color);
}
.cal-day--danger {
  background-color: var(--bs-danger-bg-subtle);
  color: var(--bs-danger-text-emphasis);
  font-weight: 600;
}
.cal-day--danger .cal-dot {
  background-color: var(--bs-danger);
}
.cal-day--warning {
  background-color: var(--bs-warning-bg-subtle);
  color: var(--bs-warning-text-emphasis);
  font-weight: 600;
}
.cal-day--warning .cal-dot {
  background-color: var(--bs-warning);
}
.cal-day--danger:hover,
.cal-day--danger.cal-day--selected {
  background-color: var(--bs-danger-border-subtle);
}
.cal-day--warning:hover,
.cal-day--warning.cal-day--selected {
  background-color: var(--bs-warning-border-subtle);
}
</style>
