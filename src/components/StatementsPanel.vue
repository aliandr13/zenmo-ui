<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { BButton, BSpinner } from 'bootstrap-vue-next'
import type { AccountResponse, StatementResponse, StatementSuggestion } from '@/types/api'
import {
  createStatement,
  deleteStatement,
  getStatementSuggestion,
  listStatements,
  updateStatement,
} from '@/api/statements'
import {
  formatIsoDate,
  formatMoney,
  statementStatusLabel,
  statementStatusVariant,
} from '@/composables/useAccountTableFormatters'
import ErrorAlert from '@/components/ErrorAlert.vue'
import AmountInput from '@/components/AmountInput.vue'

/**
 * Statements of a credit card (ZEN-063), inside the account summary card: a prompt when the latest closed period has
 * no statement yet (with the balance at closing prefilled), the statement history, and add / edit / delete.
 * Emits `changed` after a save or delete, so the page reloads the account (remaining balance, status).
 */
const props = defineProps<{ account: AccountResponse }>()
const emit = defineEmits<{ changed: [] }>()

const suggestion = ref<StatementSuggestion | null>(null)
const showHistory = ref(false)
const history = ref<StatementResponse[]>([])
const historyLoading = ref(false)
const error = ref('')

const formOpen = ref(false)
/** The statement being edited; null while adding. */
const editingId = ref<string | null>(null)
const form = ref({ closingDate: '', dueDate: '', balance: undefined as number | undefined })
const formError = ref('')
const saving = ref(false)
const prefilling = ref(false)
const confirmDeleteId = ref<string | null>(null)

/** Today as `YYYY-MM-DD` in local time (the max of the closing date input). */
function todayIso(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

const historyToggleLabel = computed(() => (showHistory.value ? 'Hide statement history' : 'Statement history'))

async function loadSuggestion() {
  suggestion.value = null
  if (!props.account.statementMissing) return
  const id = props.account.id
  try {
    const s = await getStatementSuggestion(id)
    if (props.account.id === id) suggestion.value = s
  } catch (e) {
    // The prompt still works without the date; the form then starts empty.
    console.error('Could not load the statement suggestion', e)
  }
}

/** Bumped by every loadHistory(), so only the newest request's response is shown (calls can overlap after a save). */
let historyRequest = 0

async function loadHistory() {
  const request = ++historyRequest
  historyLoading.value = true
  try {
    const list = await listStatements(props.account.id)
    if (request === historyRequest) history.value = list
  } catch (e) {
    if (request === historyRequest) error.value = e instanceof Error ? e.message : 'Could not load statements'
  } finally {
    if (request === historyRequest) historyLoading.value = false
  }
}

function toggleHistory() {
  showHistory.value = !showHistory.value
  if (showHistory.value) loadHistory()
}

// Another account selected: start over. The same account reloaded (e.g. after a transaction was saved, which changes
// what is paid): refresh the suggestion and, when shown, the history.
watch(
  () => props.account,
  (now, before) => {
    if (!before || now.id !== before.id) {
      historyRequest++
      historyLoading.value = false
      showHistory.value = false
      history.value = []
      closeForm()
      error.value = ''
    } else if (showHistory.value) {
      loadHistory()
    }
    loadSuggestion()
  },
  { immediate: true },
)

async function openAddForm() {
  editingId.value = null
  formError.value = ''
  confirmDeleteId.value = null
  formOpen.value = true
  const s = suggestion.value
  if (s) {
    form.value = { closingDate: s.closingDate, dueDate: s.dueDate, balance: s.balance }
    return
  }
  form.value = { closingDate: '', dueDate: '', balance: undefined }
  // The latest closed period already has a statement: the default suggestion would be that same closing date (409 on
  // save). Start empty; picking a closing date prefills the rest (onClosingDateChange).
  if (!props.account.statementMissing) return
  prefilling.value = true
  try {
    const fresh = await getStatementSuggestion(props.account.id)
    // Only fill what the user hasn't typed meanwhile.
    if (formOpen.value && !editingId.value && !form.value.closingDate) {
      form.value = { closingDate: fresh.closingDate, dueDate: fresh.dueDate, balance: fresh.balance }
    }
  } catch (e) {
    console.error('Could not prefill the statement', e)
  } finally {
    prefilling.value = false
  }
}

/** Adding: a new closing date recalculates the due date and the balance at closing for that date. */
async function onClosingDateChange() {
  // A future date is rejected by the API too; save() shows the message.
  if (editingId.value || !form.value.closingDate || form.value.closingDate > todayIso()) return
  const closing = form.value.closingDate
  prefilling.value = true
  try {
    const s = await getStatementSuggestion(props.account.id, closing)
    if (formOpen.value && !editingId.value && form.value.closingDate === closing) {
      form.value.dueDate = s.dueDate
      form.value.balance = s.balance
    }
  } catch (e) {
    console.error('Could not prefill the statement', e)
  } finally {
    prefilling.value = false
  }
}

function openEditForm(s: StatementResponse) {
  editingId.value = s.id
  form.value = { closingDate: s.closingDate, dueDate: s.dueDate, balance: s.balance }
  formError.value = ''
  confirmDeleteId.value = null
  formOpen.value = true
}

function closeForm() {
  formOpen.value = false
  editingId.value = null
  formError.value = ''
}

function validate(): string {
  const f = form.value
  if (!f.closingDate) return 'Closing date is required'
  if (!f.dueDate) return 'Due date is required'
  if (f.closingDate > todayIso()) return 'Closing date must not be in the future'
  if (f.dueDate < f.closingDate) return 'Due date must not be before the closing date'
  if (f.balance == null) return 'Statement balance is required'
  if (Number.isNaN(f.balance)) return 'Statement balance is not a valid amount'
  return ''
}

async function save() {
  formError.value = validate()
  if (formError.value) return
  const body = {
    closingDate: form.value.closingDate,
    dueDate: form.value.dueDate,
    balance: Number(form.value.balance),
  }
  saving.value = true
  try {
    if (editingId.value) await updateStatement(props.account.id, editingId.value, body)
    else await createStatement(props.account.id, body)
    closeForm()
    if (showHistory.value) await loadHistory()
    emit('changed')
  } catch (e) {
    formError.value = e instanceof Error ? e.message : 'Could not save the statement'
  } finally {
    saving.value = false
  }
}

async function remove(s: StatementResponse) {
  confirmDeleteId.value = null
  try {
    await deleteStatement(props.account.id, s.id)
    if (editingId.value === s.id) closeForm()
    await loadHistory()
    emit('changed')
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Could not delete the statement'
  }
}
</script>

<template>
  <div class="statements-panel border-top pt-3 mt-3">
    <div
      v-if="account.statementMissing && !formOpen"
      class="alert alert-warning d-flex flex-wrap align-items-center justify-content-between gap-2 py-2 mb-3"
      role="status"
    >
      <span>
        <template v-if="suggestion">
          Statement closed {{ formatIsoDate(suggestion.closingDate) }} is not entered yet.
        </template>
        <template v-else>The latest statement is not entered yet.</template>
      </span>
      <BButton size="sm" variant="warning" @click="openAddForm">Add statement</BButton>
    </div>

    <ErrorAlert v-model="error" class="mb-3" />

    <form v-if="formOpen" class="statement-form mb-3" novalidate @submit.prevent="save">
      <h3 class="h6">{{ editingId ? 'Edit statement' : 'New statement' }}</h3>
      <p v-if="!editingId" class="form-text mt-0">
        {{ account.statementMissing ? 'Prefilled' : 'Pick the closing date; the rest is prefilled' }} from your
        transactions: the card's balance at the end of the closing date. Check it against the statement from your bank.
        Use the bank's closing date; if it's later than usual (e.g. after a weekend), add the statement once that day
        has passed.
      </p>
      <div class="row g-2 align-items-end">
        <div class="col-12 col-sm-4">
          <label for="stmt-closing" class="form-label small mb-1">Closing date *</label>
          <input
            id="stmt-closing"
            v-model="form.closingDate"
            type="date"
            class="form-control form-control-sm"
            :max="todayIso()"
            required
            @change="onClosingDateChange"
          />
        </div>
        <div class="col-12 col-sm-4">
          <label for="stmt-due" class="form-label small mb-1">Due date *</label>
          <input
            id="stmt-due"
            v-model="form.dueDate"
            type="date"
            class="form-control form-control-sm"
            :min="form.closingDate || undefined"
            required
          />
        </div>
        <div class="col-12 col-sm-4">
          <label for="stmt-balance" class="form-label small mb-1">Statement balance *</label>
          <AmountInput
            id="stmt-balance"
            v-model="form.balance"
            :currency="account.currency"
            class="form-control form-control-sm"
            required
          />
        </div>
      </div>
      <div class="form-text">Positive = what you owe.</div>
      <div class="d-flex flex-wrap align-items-center gap-2 mt-2">
        <BButton type="submit" size="sm" variant="primary" :disabled="saving || prefilling">
          <BSpinner v-if="saving" small class="me-1" />Save
        </BButton>
        <BButton size="sm" variant="outline-secondary" :disabled="saving" @click="closeForm">Cancel</BButton>
        <span v-if="prefilling" class="small text-body-secondary"><BSpinner small class="me-1" />Calculating…</span>
        <span v-if="formError" class="small text-danger" role="alert">{{ formError }}</span>
      </div>
    </form>

    <div class="d-flex flex-wrap gap-2">
      <BButton size="sm" variant="link" class="px-0" :aria-expanded="showHistory" @click="toggleHistory">
        {{ historyToggleLabel }}
      </BButton>
      <BButton
        v-if="!formOpen && !account.statementMissing"
        size="sm"
        variant="link"
        class="px-0 ms-2"
        @click="openAddForm"
      >
        Add statement
      </BButton>
    </div>

    <div v-if="showHistory" class="mt-2">
      <p v-if="historyLoading && !history.length" class="text-muted small mb-0">Loading…</p>
      <p v-else-if="!history.length" class="text-muted small mb-0">No statements yet.</p>
      <div v-else class="table-responsive">
        <table class="table table-sm align-middle mb-0 statement-table">
          <thead>
            <tr>
              <th scope="col">Closed</th>
              <th scope="col">Due</th>
              <th scope="col" class="text-end">Statement</th>
              <th scope="col" class="text-end">Paid</th>
              <th scope="col" class="text-end">Remaining</th>
              <th scope="col">Status</th>
              <th scope="col"><span class="visually-hidden">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="s in history" :key="s.id" :class="{ 'table-active': editingId === s.id }">
              <td>{{ formatIsoDate(s.closingDate) }}</td>
              <td>{{ formatIsoDate(s.dueDate) }}</td>
              <td class="text-end">{{ formatMoney(s.balance, account.currency) }}</td>
              <td class="text-end">{{ formatMoney(s.paid, account.currency) }}</td>
              <td class="text-end">{{ formatMoney(s.remaining, account.currency) }}</td>
              <td>
                <span class="badge" :class="`text-bg-${statementStatusVariant(s.status)}`">
                  {{ statementStatusLabel(s.status) }}
                </span>
              </td>
              <td class="text-end text-nowrap">
                <template v-if="confirmDeleteId === s.id">
                  <span class="small me-1">Delete?</span>
                  <BButton size="sm" variant="danger" class="me-1" @click="remove(s)">Yes</BButton>
                  <BButton size="sm" variant="outline-secondary" @click="confirmDeleteId = null">No</BButton>
                </template>
                <template v-else>
                  <BButton size="sm" variant="outline-secondary" class="me-1" @click="openEditForm(s)">Edit</BButton>
                  <BButton size="sm" variant="outline-danger" @click="confirmDeleteId = s.id">Delete</BButton>
                </template>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </div>
</template>

<style scoped>
.statement-table {
  font-size: 0.875rem;
}
</style>
