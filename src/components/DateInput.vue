<script setup lang="ts">
/**
 * Date field (#103): the same calendar in every browser, since Safari's native one is tiny, has no icon and can't be
 * styled. `v-model` is `YYYY-MM-DD`, or `''` while the date is empty or only partly typed, like
 * `<input type="date">`. Wraps bootstrap-vue-next's `BDatePicker`, with our own calendar slot for the Today and Clear
 * buttons. Touch devices get the native input: their pickers are made for fingers.
 *
 * `BDatePicker` keeps a visually hidden native date input with the `id`, `required`, `min` and `max`, so
 * `<label for>` and the browser's form validation work. The typed parts are not form controls: a disabled `<fieldset>`
 * doesn't disable them, so pass `disabled` as well.
 */
import { computed, nextTick, ref, shallowRef, watch } from 'vue'
import { BDatePicker } from 'bootstrap-vue-next'
import {
  DatePickerCell,
  DatePickerCellTrigger,
  DatePickerGrid,
  DatePickerGridBody,
  DatePickerGridHead,
  DatePickerGridRow,
  DatePickerHeadCell,
  DatePickerHeader,
  DatePickerHeading,
  DatePickerNext,
  DatePickerPrev,
} from 'reka-ui'
import { CalendarDate, getLocalTimeZone, parseDate, today, type DateValue } from '@internationalized/date'
import { useNarrowViewport } from '@/composables/useNarrowViewport'

const props = defineProps<{
  id?: string
  /** Accessible name of the field (the visible label's text). */
  label: string
  /** `YYYY-MM-DD`; empty means no limit. */
  min?: string
  max?: string
  required?: boolean
  disabled?: boolean
  size?: 'sm' | 'lg'
}>()

const model = defineModel<string>({ required: true })

/** A year being typed passes through 2, 20, 202: valid dates, but not what the user means. */
const MIN_YEAR = 1000
const EARLIEST = new CalendarDate(MIN_YEAR, 1, 1)

const native = useNarrowViewport('(pointer: coarse)')
const locale = navigator.language

function toDate(iso: string | undefined): DateValue | undefined {
  if (!iso) return undefined
  try {
    return parseDate(iso)
  } catch {
    return undefined
  }
}

function toIso(date: DateValue | null | undefined): string {
  return date && date.year >= MIN_YEAR ? date.toString() : ''
}

/** What the picker holds. Kept apart from the model, so a half-typed year isn't wiped by the model's `''`. */
const date = shallowRef<DateValue | undefined>(toDate(model.value))
const open = ref(false)

watch(model, (iso) => {
  if (iso !== toIso(date.value)) date.value = toDate(iso)
})

const minDate = computed(() => toDate(props.min) ?? EARLIEST)
const maxDate = computed(() => toDate(props.max))

function select(value: DateValue | null | undefined) {
  date.value = value ?? undefined
  const iso = toIso(date.value)
  if (iso !== model.value) model.value = iso
  open.value = false
}

/** Picking the selected day again changes nothing, so the picker would leave the calendar open. */
function closeIfSelected(day: DateValue) {
  if (date.value?.compare(day) === 0) open.value = false
}

/**
 * Empties the field. The picker drops half-typed parts only when a complete date is removed, so without one it is
 * given a date first (never shown, and not sent to the model).
 */
async function clear() {
  if (!date.value) {
    date.value = now.value
    await nextTick()
  }
  select(undefined)
}

/** Read when the calendar opens, so a page left open overnight has the right day. */
const now = shallowRef(today(getLocalTimeZone()))
/** The day that decides which month the calendar shows; the picker moves it while the user browses or types. */
const visibleDay = shallowRef<DateValue>(startDay())

/** The field's date, else today moved inside the limits. A half-typed year doesn't count: it would open at year 2. */
function startDay(): DateValue {
  if (date.value && toIso(date.value)) return date.value
  if (now.value.compare(minDate.value) < 0) return minDate.value
  if (maxDate.value && now.value.compare(maxDate.value) > 0) return maxDate.value
  return now.value
}

watch(open, (isOpen) => {
  if (!isOpen) return
  now.value = today(getLocalTimeZone())
  visibleDay.value = startDay()
})
const todayAllowed = computed(
  () => now.value.compare(minDate.value) >= 0 && (!maxDate.value || now.value.compare(maxDate.value) <= 0),
)
</script>

<template>
  <input
    v-if="native"
    :id="id"
    v-model="model"
    type="date"
    class="form-control"
    :class="size && `form-control-${size}`"
    :aria-label="label"
    :min="min || undefined"
    :max="max || undefined"
    :required="required"
    :disabled="disabled"
  />
  <div v-else class="date-input" role="group" :aria-label="label">
    <BDatePicker
      :id="id"
      v-model:open="open"
      v-model:placeholder="visibleDay"
      :model-value="date"
      :min-value="minDate"
      :max-value="maxDate"
      :required="required"
      :disabled="disabled"
      :size="size"
      :locale="locale"
      :week-starts-on="1"
      weekday-format="short"
      granularity="day"
      prevent-deselect
      @update:model-value="select"
    >
      <!-- The text names the button, and the calendar popup, which takes its name from the button. -->
      <template #trigger-icon>
        <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true">
          <path
            d="M3.5 0a.5.5 0 0 1 .5.5V1h8V.5a.5.5 0 0 1 1 0V1h1a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2V3a2 2 0 0 1 2-2h1V.5a.5.5 0 0 1 .5-.5M1 4v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V4z"
          />
        </svg>
        <span class="visually-hidden">Choose date</span>
      </template>
      <template #calendar="{ weekDays, grid }">
        <DatePickerHeader class="d-flex align-items-center justify-content-between mb-2">
          <DatePickerPrev class="date-input-nav" aria-label="Previous month">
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
          </DatePickerPrev>
          <DatePickerHeading class="fw-semibold" />
          <DatePickerNext class="date-input-nav" aria-label="Next month">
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
          </DatePickerNext>
        </DatePickerHeader>
        <DatePickerGrid v-for="month in grid" :key="month.value.toString()">
          <DatePickerGridHead>
            <DatePickerGridRow>
              <DatePickerHeadCell v-for="day in weekDays" :key="day" class="date-input-weekday">
                {{ day }}
              </DatePickerHeadCell>
            </DatePickerGridRow>
          </DatePickerGridHead>
          <DatePickerGridBody>
            <DatePickerGridRow v-for="(week, i) in month.rows" :key="i">
              <DatePickerCell v-for="day in week" :key="day.toString()" :date="day" class="b-date-picker-cell">
                <DatePickerCellTrigger
                  :day="day"
                  :month="month.value"
                  class="b-date-picker-cell-trigger"
                  @click="closeIfSelected(day)"
                  @keydown.enter.exact="closeIfSelected(day)"
                  @keydown.space.exact="closeIfSelected(day)"
                />
              </DatePickerCell>
            </DatePickerGridRow>
          </DatePickerGridBody>
        </DatePickerGrid>
        <div class="d-flex justify-content-between mt-2">
          <button
            type="button"
            class="btn btn-sm btn-link text-decoration-none"
            :disabled="!todayAllowed"
            @click="select(now)"
          >
            Today
          </button>
          <button v-if="!required" type="button" class="btn btn-sm btn-link text-decoration-none" @click="clear">
            Clear
          </button>
        </div>
      </template>
    </BDatePicker>
  </div>
</template>

<!-- Not scoped: the field and the calendar are rendered by BDatePicker, the calendar at the end of <body>. -->
<style>
.date-input {
  min-width: 9rem;
}
.date-input .b-date-picker-field {
  position: relative;
  display: flex !important;
  width: 100%;
}
/* The focus ring of .form-control: the focus is on a part inside the field, not on the field itself. */
.date-input .b-date-picker-field:focus-within {
  border-color: #86b7fe;
  box-shadow: 0 0 0 0.25rem rgba(var(--bs-primary-rgb), 0.25);
}
/* Same height as the other fields. */
.date-input .b-date-picker-segment {
  padding-block: 0;
}
.date-input .b-date-picker-trigger {
  margin-block: -0.125rem;
}
.b-date-picker-content.dropdown-menu {
  position: static;
  font-size: 0.875rem;
  border-radius: var(--bs-border-radius-xl);
  box-shadow: var(--bs-box-shadow);
}
.date-input-nav {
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
.date-input-nav:hover {
  color: var(--bs-emphasis-color);
  background-color: var(--bs-tertiary-bg);
}
.date-input-weekday {
  padding-bottom: 0.25rem;
  font-size: 0.75rem;
  font-weight: 400;
  text-align: center;
  color: var(--bs-secondary-color);
}
.b-date-picker-content .b-date-picker-cell-trigger[data-today]:not([data-selected]) {
  background-color: var(--bs-secondary-bg);
}
/* Days of the neighbouring months: reka-ui marks them with data-outside-view, which the library's CSS doesn't style. */
.b-date-picker-content .b-date-picker-cell-trigger[data-outside-view]:not([data-selected]) {
  color: var(--bs-secondary-color);
  opacity: 0.5;
}
</style>
