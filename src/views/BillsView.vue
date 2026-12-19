<script setup lang="ts">
import { ref, computed, onMounted, nextTick, watch } from 'vue'
import { BButton, BForm, BFormGroup, BFormInput, BModal } from 'bootstrap-vue-next'
import { listAccounts } from '@/api/accounts'
import { listBills, createBill, updateBill, deleteBill } from '@/api/bills'
import type { AccountResponse, BillRequest, BillResponse, BillStatus } from '@/types/api'
import {
  accountOptionLabel,
  formatMoney,
  sortAccountsForPicker,
  upcomingDateCell,
  upcomingDaysLeft,
  upcomingFromIso,
  upcomingUrgencyClass,
} from '@/composables/useAccountTableFormatters'
import { useNarrowViewport } from '@/composables/useNarrowViewport'
import AmountInput from '@/components/AmountInput.vue'
import ErrorAlert from '@/components/ErrorAlert.vue'

/** Same limit as the backend (`BillRequest.name`). */
const NAME_MAX_LENGTH = 200
const CURRENCY_PATTERN = /^[A-Za-z]{3}$/
/** Currency of the last saved bill, the default for the next one without a paying account. */
const LAST_CURRENCY_KEY = 'zenmo.bills.lastCurrency'

interface BillForm {
  name: string
  dueDay: number | undefined
  /** `undefined` when empty, `NaN` while the expression is invalid (`AmountInput`). */
  expectedAmount: number | undefined
  currency: string
  /** '' = no paying account. */
  accountId: string
}

const isNarrowViewport = useNarrowViewport()
const bills = ref<BillResponse[]>([])
const accounts = ref<AccountResponse[]>([])
const loading = ref(true)
/** Page-level error (loading the list). Form and modal errors are shown where the user is looking. */
const error = ref('')
const formError = ref('')
const deleteError = ref('')
const showForm = ref(false)
/** The bill being edited (null: a new bill). */
const editingBill = ref<BillResponse | null>(null)
const form = ref<BillForm>(newBillForm())
const submitting = ref(false)
const deleting = ref(false)
const showDeleteModal = ref(false)

const accountsById = computed(() => new Map(accounts.value.map((a) => [a.id, a])))

/** Unpaid first (overdue ones are the soonest), then soonest (the API returns name order), then by name. */
const sortedBills = computed(() =>
  [...bills.value].sort(
    (a, b) =>
      Number(a.status === 'PAID') - Number(b.status === 'PAID') ||
      a.nextDueDate.localeCompare(b.nextDueDate) ||
      a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
  ),
)

/** Badge of each paid state (#38). */
const STATUS_BADGES: Record<BillStatus, { label: string; variant: string }> = {
  PAID: { label: 'Paid', variant: 'text-bg-success' },
  DUE: { label: 'Due', variant: 'text-bg-secondary' },
  OVERDUE: { label: 'Overdue', variant: 'text-bg-danger' },
}

/**
 * Accounts that can pay a bill: not a loan and not archived (the API rejects both with 400), plus the edited bill's
 * own account even when archived since, so editing such a bill keeps working.
 */
const accountChoices = computed(() =>
  sortAccountsForPicker(
    accounts.value.filter(
      (a) => a.type !== 'LOAN' && (!a.archived || (editingBill.value != null && a.id === editingBill.value.accountId)),
    ),
  ),
)

const selectedAccount = computed(() => accountsById.value.get(form.value.accountId) ?? null)

// A bill is paid in its account's currency (400 otherwise): choosing an account sets it.
watch(selectedAccount, (a) => {
  if (a) form.value.currency = a.currency.toUpperCase()
})

/** Bills paying from an account; shown as "—" when there is none or it was deleted. */
function accountCell(b: BillResponse): string {
  if (!b.accountId) return '—'
  const a = accountsById.value.get(b.accountId)
  if (!a) return '—'
  return a.archived ? `${a.name} (archived)` : a.name
}

function dueOf(b: BillResponse) {
  return upcomingFromIso(b.nextDueDate)
}

/** Tooltip of the Due cell: days left and the monthly day ("In 3 days · day 31 of each month"). */
function dueTitle(b: BillResponse): string {
  return `${upcomingDaysLeft(dueOf(b)) ?? ''} · day ${b.dueDay} of each month`
}

/** Urgency colours only while a payment is owed: a paid bill's date is next month's. */
function dueClass(b: BillResponse): string {
  return b.status === 'PAID' ? '' : upcomingUrgencyClass(dueOf(b))
}

/** Tooltip of the Status cell: when the newest linked expense was. */
function statusTitle(b: BillResponse): string {
  return b.lastPaidDate ? `Last paid ${upcomingDateCell(upcomingFromIso(b.lastPaidDate))}` : 'No payment linked yet'
}

function readLastCurrency(): string | null {
  try {
    return localStorage.getItem(LAST_CURRENCY_KEY)
  } catch {
    return null
  }
}

function saveLastCurrency(currency: string) {
  try {
    localStorage.setItem(LAST_CURRENCY_KEY, currency)
  } catch {
    // Only a convenience: without storage the next bill defaults to the accounts' currency.
  }
}

/** Default currency of a new bill: the last one saved, else the most common among the accounts, else USD. */
function defaultCurrency(): string {
  const last = readLastCurrency()
  if (last && CURRENCY_PATTERN.test(last)) return last.toUpperCase()
  const counts = new Map<string, number>()
  for (const a of accounts.value) {
    if (a.archived || a.type === 'LOAN') continue
    const c = a.currency.toUpperCase()
    counts.set(c, (counts.get(c) ?? 0) + 1)
  }
  let best = 'USD'
  let bestCount = 0
  for (const [c, n] of counts) {
    if (n > bestCount) {
      best = c
      bestCount = n
    }
  }
  return best
}

function newBillForm(): BillForm {
  return { name: '', dueDay: undefined, expectedAmount: undefined, currency: 'USD', accountId: '' }
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    const [b, a] = await Promise.all([listBills(), listAccounts()])
    bills.value = b
    accounts.value = a
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Failed to load'
  } finally {
    loading.value = false
  }
}

onMounted(load)

async function scrollToForm() {
  await nextTick()
  document.getElementById('bill-form')?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
}

function openAddForm() {
  // Ignore while a save/delete runs: its success handler would close and reset the newly opened form.
  if (submitting.value || deleting.value) return
  formError.value = ''
  editingBill.value = null
  form.value = { ...newBillForm(), currency: defaultCurrency() }
  showForm.value = true
  scrollToForm()
}

function openEditForm(b: BillResponse) {
  if (submitting.value || deleting.value) return
  formError.value = ''
  editingBill.value = b
  form.value = {
    name: b.name,
    dueDay: b.dueDay,
    expectedAmount: b.expectedAmount,
    currency: b.currency,
    // A deleted account is gone from the choices: the bill then has none (the API already cleared it).
    accountId: b.accountId && accountsById.value.has(b.accountId) ? b.accountId : '',
  }
  showForm.value = true
  scrollToForm()
}

function closeForm() {
  formError.value = ''
  showForm.value = false
  editingBill.value = null
}

/** The request for the form, or an error message for the first invalid field. */
function buildRequest(f: BillForm): BillRequest | string {
  const name = f.name.trim()
  if (!name) return 'Name is required'
  if (name.length > NAME_MAX_LENGTH) return `Name must be at most ${NAME_MAX_LENGTH} characters`
  if (f.dueDay == null || !Number.isInteger(f.dueDay) || f.dueDay < 1 || f.dueDay > 31) {
    return 'Due day must be a whole number from 1 to 31'
  }
  if (f.expectedAmount == null) return 'Expected amount is required'
  if (Number.isNaN(f.expectedAmount)) return 'Expected amount is not a valid number'
  if (f.expectedAmount <= 0) return 'Expected amount must be greater than 0'
  const currency = f.currency.trim().toUpperCase()
  if (!CURRENCY_PATTERN.test(currency)) return 'Currency must be 3 letters, e.g. USD'
  return {
    name,
    dueDay: f.dueDay,
    expectedAmount: f.expectedAmount,
    currency,
    // PUT is a full replace: null clears the paying account.
    accountId: f.accountId || null,
  }
}

async function submitBill() {
  const request = buildRequest(form.value)
  if (typeof request === 'string') {
    formError.value = request
    return
  }
  submitting.value = true
  formError.value = ''
  try {
    const id = editingBill.value?.id
    if (id) {
      await updateBill(id, request)
    } else {
      await createBill(request)
    }
    saveLastCurrency(request.currency)
    closeForm()
    await load()
  } catch (e) {
    // 409 duplicate name, 400 paying account rules, 404 bill deleted meanwhile: the server's message as is.
    formError.value = e instanceof Error ? e.message : 'Failed to save'
  } finally {
    submitting.value = false
  }
}

function openDeleteModal() {
  if (!editingBill.value) return
  deleteError.value = ''
  showDeleteModal.value = true
}

async function confirmDelete(hide: (trigger?: string) => void) {
  const id = editingBill.value?.id
  if (!id) {
    hide('cancel')
    return
  }
  deleting.value = true
  deleteError.value = ''
  try {
    await deleteBill(id)
    hide('ok')
    closeForm()
    await load()
  } catch (e) {
    deleteError.value = e instanceof Error ? e.message : 'Failed to delete'
  } finally {
    deleting.value = false
  }
}
</script>

<template>
  <div class="bills-page">
    <div
      class="d-flex justify-content-between flex-wrap flex-md-nowrap align-items-center pb-2 mb-3 border-bottom gap-2"
    >
      <h1 class="h2 mb-0">Bills</h1>
      <BButton variant="primary" @click="openAddForm">Add bill</BButton>
    </div>

    <ErrorAlert v-model="error" class="mb-3" />

    <template v-if="loading && !bills.length">
      <p class="text-muted">Loading…</p>
    </template>
    <template v-else>
      <section class="mb-4">
        <div v-if="bills.length" class="table-responsive">
          <table class="table table-striped table-sm table-hover align-middle bill-table">
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Due</th>
                <th scope="col">Status</th>
                <th scope="col" class="text-end">{{ isNarrowViewport ? 'Amount' : 'Expected amount' }}</th>
                <th scope="col">{{ isNarrowViewport ? 'Account' : 'Paying account' }}</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="b in sortedBills"
                :key="b.id"
                class="bill-table-row"
                :class="{ 'table-active': editingBill?.id === b.id }"
                tabindex="0"
                :aria-label="`Edit ${b.name}`"
                @click="openEditForm(b)"
                @keydown.enter="openEditForm(b)"
                @keydown.space.prevent="openEditForm(b)"
              >
                <td>{{ b.name }}</td>
                <td :class="dueClass(b)" :title="dueTitle(b)">
                  {{ upcomingDateCell(dueOf(b), isNarrowViewport) }}
                </td>
                <td class="bill-status" :title="statusTitle(b)">
                  <span class="badge" :class="STATUS_BADGES[b.status].variant">{{
                    STATUS_BADGES[b.status].label
                  }}</span>
                  <span v-if="b.status === 'PAID'" class="small text-muted ms-1 bill-paid">{{
                    formatMoney(b.paidThisCycle, b.currency)
                  }}</span>
                </td>
                <td class="text-end">{{ formatMoney(b.expectedAmount, b.currency) }}</td>
                <td :class="{ 'text-muted': !b.accountId }">{{ accountCell(b) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-else class="text-center text-muted py-4 bills-empty">
          <p class="mb-3">No bills yet. Add the ones you pay every month (rent, phone, subscriptions).</p>
          <BButton variant="outline-primary" @click="openAddForm">Add bill</BButton>
        </div>
      </section>

      <section v-if="showForm" id="bill-form" class="card border mb-4">
        <div class="card-body">
          <h2 class="h5 card-title">{{ editingBill ? 'Edit bill' : 'New bill' }}</h2>
          <BForm class="bill-form" novalidate @submit.prevent="submitBill">
            <BFormGroup label="Name *" label-for="bill-name" class="mb-3">
              <BFormInput id="bill-name" v-model="form.name" :maxlength="NAME_MAX_LENGTH" required />
            </BFormGroup>
            <BFormGroup label="Due day (1–31) *" label-for="bill-due-day" class="mb-3">
              <input
                id="bill-due-day"
                v-model.number="form.dueDay"
                type="number"
                min="1"
                max="31"
                placeholder="e.g. 5"
                required
                class="form-control"
              />
              <div class="form-text">A day past the month's end falls on its last day (31 → Feb 28).</div>
            </BFormGroup>
            <BFormGroup label="Expected amount *" label-for="bill-amount" class="mb-3">
              <AmountInput
                id="bill-amount"
                v-model="form.expectedAmount"
                :currency="form.currency"
                required
                class="form-control"
              />
            </BFormGroup>
            <BFormGroup label="Paying account" label-for="bill-account" class="mb-3">
              <select id="bill-account" v-model="form.accountId" class="form-select">
                <option value="">None</option>
                <option v-for="a in accountChoices" :key="a.id" :value="a.id">
                  {{ accountOptionLabel(a) }}{{ a.archived ? ' (archived)' : '' }}
                </option>
              </select>
            </BFormGroup>
            <BFormGroup label="Currency (3 letters) *" label-for="bill-currency" class="mb-3">
              <BFormInput
                id="bill-currency"
                v-model="form.currency"
                maxlength="3"
                required
                :disabled="!!selectedAccount"
                class="text-uppercase"
              />
              <div v-if="selectedAccount" class="form-text">The paying account's currency.</div>
            </BFormGroup>
            <ErrorAlert v-model="formError" class="mb-3" />
            <div class="d-flex justify-content-between align-items-center gap-2">
              <div class="d-flex gap-2">
                <BButton type="submit" variant="primary" :disabled="submitting || deleting">
                  {{ submitting ? 'Saving…' : 'Save' }}
                </BButton>
                <BButton
                  type="button"
                  variant="outline-secondary"
                  :disabled="submitting || deleting"
                  @click="closeForm"
                >
                  Cancel
                </BButton>
              </div>
              <BButton
                v-if="editingBill"
                type="button"
                variant="outline-danger"
                :disabled="submitting || deleting"
                @click="openDeleteModal"
              >
                Delete
              </BButton>
            </div>
          </BForm>
        </div>
      </section>
    </template>

    <BModal
      id="bill-delete-modal"
      v-model="showDeleteModal"
      title="Confirm Deletion"
      centered
      header-bg-variant="danger"
      header-text-variant="white"
      header-close-class="btn-close-white"
    >
      <p class="mb-0">
        Are you sure you want to delete the bill <strong>{{ editingBill?.name }}</strong>? This action cannot be undone.
      </p>
      <ErrorAlert v-model="deleteError" class="mt-3 mb-0" />
      <template #footer="{ hide }">
        <BButton variant="secondary" :disabled="deleting" @click="hide('cancel')"> Cancel </BButton>
        <BButton variant="danger" :disabled="deleting" @click="confirmDelete(hide)">
          {{ deleting ? 'Deleting…' : 'Delete' }}
        </BButton>
      </template>
    </BModal>
  </div>
</template>

<style scoped>
.bills-page {
  width: 100%;
}
.bill-form {
  max-width: 28rem;
}
.bill-table {
  max-width: 56rem;
}
.bill-status {
  white-space: nowrap;
}
.bill-table-row {
  cursor: pointer;
}
</style>
