<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { BButton, BSpinner } from 'bootstrap-vue-next'
import type { AccountResponse, CategoryResponse, LoanPaymentRequest, LoanPaymentResponse, TxnStatus } from '@/types/api'
import { createLoanPayment, deleteLoanPayment, listLoanPayments, updateLoanPayment } from '@/api/loanPayments'
import {
  accountOptionLabel,
  currencyFractionDigits,
  formatIsoDate,
  formatMoney,
  formatPercent,
  sortAccountsForPicker,
} from '@/composables/useAccountTableFormatters'
import { roundMoney } from '@/composables/useAmountExpression'
import ErrorAlert from '@/components/ErrorAlert.vue'
import AmountInput from '@/components/AmountInput.vue'
import DateInput from '@/components/DateInput.vue'

/**
 * Payments of a loan (#22), inside the account summary card: the history (newest first, with the running remaining
 * and paid %), and add / edit / delete. `accounts` and `categories` are the page's lists (paying account and interest
 * category choices). A new `editRequest` object opens that payment's edit form (a loan payment row clicked in the
 * transactions list). Emits `changed` after a save or delete, so the page reloads the account and the transactions,
 * and `last-payment-date` (the newest payment's date, null without payments) whenever the history has loaded.
 */
const props = defineProps<{
  account: AccountResponse
  accounts: AccountResponse[]
  categories: CategoryResponse[]
  editRequest?: { paymentId: string } | null
}>()
const emit = defineEmits<{ changed: []; 'last-payment-date': [date: string | null] }>()

const history = ref<LoanPaymentResponse[]>([])
const historyLoading = ref(false)
/** True once the history of the current account has loaded (also when it is empty). */
const historyLoaded = ref(false)
const error = ref('')

const formOpen = ref(false)
/** The payment being edited; null while adding. */
const editingId = ref<string | null>(null)
const form = ref(emptyForm())
const formError = ref('')
const saving = ref(false)
const confirmDeleteId = ref<string | null>(null)
/** A payment to open once the history has loaded (see `editRequest`). */
let pendingEditId: string | null = null

function emptyForm() {
  return {
    paymentDate: todayIso(),
    status: 'PENDING' as TxnStatus,
    postDate: '',
    total: undefined as number | undefined,
    interest: undefined as number | undefined,
    fromAccountId: '',
    interestCategoryId: '',
  }
}

/** Today as `YYYY-MM-DD` in local time. */
function todayIso(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

const accountById = computed(() => new Map(props.accounts.map((a) => [a.id, a])))

/**
 * Paying account choices: another account in the loan's currency that isn't a loan and isn't archived (an archived
 * one only if the edited payment already uses it).
 */
const fromAccountChoices = computed(() =>
  sortAccountsForPicker(
    props.accounts.filter(
      (a) =>
        a.type !== 'LOAN' &&
        a.currency === props.account.currency &&
        (!a.archived || a.id === form.value.fromAccountId),
    ),
  ),
)

const sortedCategories = computed(() =>
  [...props.categories].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })),
)

const fractionDigits = computed(() => currencyFractionDigits(props.account.currency))

/** Principal of the form (total − interest), shown live; undefined until both are valid. */
const formPrincipal = computed(() => {
  const { total, interest } = form.value
  if (total == null || Number.isNaN(total)) return undefined
  const i = interest == null || Number.isNaN(interest) ? 0 : interest
  return roundMoney(total - i, fractionDigits.value)
})

const editingIncomplete = computed(
  () => !!editingId.value && !!history.value.find((p) => p.id === editingId.value)?.incomplete,
)

function paidFromLabel(p: LoanPaymentResponse): string {
  if (p.incomplete) return 'Deleted account'
  if (!p.fromAccountId) return '—'
  const a = accountById.value.get(p.fromAccountId)
  return a ? a.name : 'Unknown account'
}

/** Bumped by every loadHistory(), so only the newest request's response is shown (calls can overlap after a save). */
let historyRequest = 0

async function loadHistory() {
  const request = ++historyRequest
  historyLoading.value = true
  try {
    const list = await listLoanPayments(props.account.id)
    if (request !== historyRequest) return
    history.value = list
    historyLoaded.value = true
    // Newest first.
    emit('last-payment-date', list[0]?.paymentDate ?? null)
    openPendingEdit()
  } catch (e) {
    if (request !== historyRequest) return
    error.value = e instanceof Error ? e.message : 'Could not load the payments'
    // The payment asked for can't be opened now: drop it, or a later reload (e.g. after a save) would open it.
    pendingEditId = null
  } finally {
    if (request === historyRequest) historyLoading.value = false
  }
}

// Another loan selected: start over. The same loan reloaded (e.g. after a save): refresh the history.
watch(
  () => props.account,
  (now, before) => {
    if (!before || now.id !== before.id) {
      historyRequest++
      historyLoading.value = false
      historyLoaded.value = false
      history.value = []
      pendingEditId = null
      closeForm()
      error.value = ''
    }
    loadHistory()
  },
  { immediate: true },
)

// Declared after the account watcher, so on a loan switch the reset runs first and keeps this request.
watch(
  () => props.editRequest,
  (req) => {
    if (!req) return
    pendingEditId = req.paymentId
    if (historyLoaded.value) openPendingEdit()
  },
  { immediate: true },
)

function openPendingEdit() {
  const id = pendingEditId
  if (!id) return
  pendingEditId = null
  const p = history.value.find((x) => x.id === id)
  if (p) openEditForm(p)
  else error.value = 'This loan payment no longer exists.'
}

/** The paying account and interest category of the newest payment that has one: most payments repeat them. */
function lastUsed<K extends 'fromAccountId' | 'interestCategoryId'>(key: K): string {
  return history.value.find((p) => p[key])?.[key] ?? ''
}

function openAddForm() {
  editingId.value = null
  formError.value = ''
  confirmDeleteId.value = null
  const f = emptyForm()
  f.total = props.account.monthlyPayment ?? undefined
  const from = lastUsed('fromAccountId')
  // Only a still valid choice (not archived or deleted since); else the first checking account in the currency.
  f.fromAccountId = fromAccountChoices.value.some((a) => a.id === from && !a.archived)
    ? from
    : (fromAccountChoices.value.find((a) => a.type === 'CHECKING' && !a.archived)?.id ?? '')
  const category = lastUsed('interestCategoryId')
  f.interestCategoryId = props.categories.some((c) => c.id === category) ? category : ''
  form.value = f
  formOpen.value = true
  scrollToForm()
}

function openEditForm(p: LoanPaymentResponse) {
  editingId.value = p.id
  form.value = {
    paymentDate: p.paymentDate,
    status: p.status,
    postDate: p.postDate ?? '',
    total: Number(p.total),
    interest: Number(p.interest),
    fromAccountId: p.fromAccountId ?? '',
    interestCategoryId: p.interestCategoryId ?? '',
  }
  formError.value = ''
  confirmDeleteId.value = null
  formOpen.value = true
  scrollToForm()
}

async function scrollToForm() {
  await nextTick()
  document.getElementById('loan-payment-form')?.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' })
}

function closeForm() {
  formOpen.value = false
  editingId.value = null
  formError.value = ''
}

/** Switching to Posted with no post date: today, or the payment date when that is later. */
watch(
  () => form.value.status,
  (status) => {
    if (status === 'POSTED' && !form.value.postDate) {
      const today = todayIso()
      form.value.postDate = form.value.paymentDate > today ? form.value.paymentDate : today
    }
  },
)

function validate(): string {
  const f = form.value
  if (!f.paymentDate) return 'Payment date is required'
  const start = props.account.loanStartDate
  if (start && f.paymentDate < start) return `Payment date must not be before the loan start (${formatIsoDate(start)})`
  if (f.status === 'POSTED') {
    if (!f.postDate) return 'Posted date is required for a posted payment'
    if (f.postDate < f.paymentDate) return 'Posted date must not be before the payment date'
  }
  if (f.total == null) return 'Total is required'
  if (Number.isNaN(f.total)) return 'Total is not a valid amount'
  if (f.total <= 0) return 'Total must be more than 0'
  if (f.interest == null) return 'Interest is required (0 for a principal-only payment)'
  if (Number.isNaN(f.interest)) return 'Interest is not a valid amount'
  if (f.interest < 0) return 'Interest must not be negative'
  if (f.interest > f.total) return 'Interest must not be more than the total'
  return ''
}

async function save() {
  formError.value = validate()
  if (formError.value) return
  const f = form.value
  const body: LoanPaymentRequest = {
    paymentDate: f.paymentDate,
    postDate: f.status === 'POSTED' ? f.postDate : null,
    status: f.status,
    total: Number(f.total),
    interest: Number(f.interest),
    fromAccountId: f.fromAccountId || undefined,
    interestCategoryId: f.interestCategoryId || undefined,
  }
  saving.value = true
  try {
    if (editingId.value) await updateLoanPayment(props.account.id, editingId.value, body)
    else await createLoanPayment(props.account.id, body)
    closeForm()
    await loadHistory()
    emit('changed')
  } catch (e) {
    formError.value = e instanceof Error ? e.message : 'Could not save the payment'
  } finally {
    saving.value = false
  }
}

async function remove(p: LoanPaymentResponse) {
  confirmDeleteId.value = null
  try {
    await deleteLoanPayment(props.account.id, p.id)
    if (editingId.value === p.id) closeForm()
    await loadHistory()
    emit('changed')
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Could not delete the payment'
  }
}
</script>

<template>
  <div class="loan-payments-panel border-top pt-3 mt-3">
    <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-2">
      <h3 class="h6 mb-0">Payments</h3>
      <BButton v-if="!formOpen" size="sm" variant="outline-primary" @click="openAddForm">Add payment</BButton>
    </div>

    <ErrorAlert v-model="error" class="mb-3" />

    <form v-if="formOpen" id="loan-payment-form" class="mb-3" novalidate @submit.prevent="save">
      <h4 class="h6">{{ editingId ? 'Edit payment' : 'New payment' }}</h4>
      <p v-if="editingIncomplete" class="text-warning-emphasis small">
        The account this payment was paid from was deleted. The payment can only be deleted.
      </p>
      <fieldset :disabled="editingIncomplete">
        <div class="row g-2 align-items-end">
          <div class="col-6 col-md-3">
            <label for="loan-pay-date" class="form-label small mb-1">Payment date *</label>
            <DateInput
              id="loan-pay-date"
              v-model="form.paymentDate"
              label="Payment date"
              size="sm"
              :min="account.loanStartDate ?? undefined"
              required
              :disabled="editingIncomplete"
            />
          </div>
          <div class="col-6 col-md-3">
            <span class="form-label small mb-1 d-block">Status</span>
            <div class="btn-group btn-group-sm w-100" role="group" aria-label="Payment status">
              <input
                id="loan-pay-pending"
                v-model="form.status"
                type="radio"
                class="btn-check"
                value="PENDING"
                autocomplete="off"
              />
              <label class="btn btn-outline-warning" for="loan-pay-pending">Pending</label>
              <input
                id="loan-pay-posted"
                v-model="form.status"
                type="radio"
                class="btn-check"
                value="POSTED"
                autocomplete="off"
              />
              <label class="btn btn-outline-success" for="loan-pay-posted">Posted</label>
            </div>
          </div>
          <div v-if="form.status === 'POSTED'" class="col-6 col-md-3">
            <label for="loan-pay-post-date" class="form-label small mb-1">Posted date *</label>
            <DateInput
              id="loan-pay-post-date"
              v-model="form.postDate"
              label="Posted date"
              size="sm"
              :min="form.paymentDate"
              required
              :disabled="editingIncomplete"
            />
          </div>
        </div>
        <div class="row g-2 align-items-end mt-0">
          <div class="col-6 col-md-3">
            <label for="loan-pay-total" class="form-label small mb-1">Total *</label>
            <AmountInput
              id="loan-pay-total"
              v-model="form.total"
              :currency="account.currency"
              class="form-control form-control-sm"
              required
            />
          </div>
          <div class="col-6 col-md-3">
            <label for="loan-pay-interest" class="form-label small mb-1">Interest *</label>
            <AmountInput
              id="loan-pay-interest"
              v-model="form.interest"
              :currency="account.currency"
              class="form-control form-control-sm"
              required
            />
          </div>
          <div class="col-12 col-md-3">
            <span class="form-label small mb-1 d-block">Principal</span>
            <output class="d-block py-1" for="loan-pay-total loan-pay-interest" data-testid="loan-pay-principal">
              {{ formatMoney(formPrincipal, account.currency) }}
            </output>
          </div>
        </div>
        <div class="form-text">
          Interest from the lender's statement; principal = total − interest. An extra principal-only payment has
          interest 0.
        </div>
        <div class="row g-2 align-items-end mt-0">
          <div class="col-12 col-md-6">
            <label for="loan-pay-from" class="form-label small mb-1">Paid from</label>
            <select id="loan-pay-from" v-model="form.fromAccountId" class="form-select form-select-sm">
              <option value="">None (already in the paying account)</option>
              <option v-for="a in fromAccountChoices" :key="a.id" :value="a.id">{{ accountOptionLabel(a) }}</option>
            </select>
          </div>
          <div class="col-12 col-md-6">
            <label for="loan-pay-category" class="form-label small mb-1">Interest category</label>
            <select id="loan-pay-category" v-model="form.interestCategoryId" class="form-select form-select-sm">
              <option value="">None</option>
              <option v-for="c in sortedCategories" :key="c.id" :value="c.id">{{ c.name }}</option>
            </select>
          </div>
        </div>
        <div class="form-text">
          With a paying account the total is moved from it to the loan. Leave it empty for a past payment that is
          already in that account's transactions.
        </div>
      </fieldset>
      <div class="d-flex flex-wrap align-items-center gap-2 mt-2">
        <BButton v-if="!editingIncomplete" type="submit" size="sm" variant="primary" :disabled="saving">
          <BSpinner v-if="saving" small class="me-1" />Save
        </BButton>
        <BButton size="sm" variant="outline-secondary" :disabled="saving" @click="closeForm">Cancel</BButton>
        <span v-if="formError" class="small text-danger" role="alert">{{ formError }}</span>
      </div>
    </form>

    <p v-if="historyLoading && !history.length" class="text-muted small mb-0">Loading…</p>
    <p v-else-if="!history.length" class="text-muted small mb-0">No payments yet.</p>
    <div v-else class="table-responsive loan-history">
      <table class="table table-sm align-middle mb-0 loan-payment-table">
        <thead>
          <tr>
            <th scope="col">Date</th>
            <th scope="col" class="text-end">Total</th>
            <th scope="col" class="text-end">Interest</th>
            <th scope="col" class="text-end">Principal</th>
            <th scope="col" class="text-end">Remaining</th>
            <th scope="col" class="text-end">Paid</th>
            <th scope="col">Paid from</th>
            <th scope="col"><span class="visually-hidden">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="p in history" :key="p.id" :class="{ 'table-active': editingId === p.id }">
            <td class="text-nowrap">
              {{ formatIsoDate(p.paymentDate) }}
              <span v-if="p.status === 'PENDING'" class="badge text-bg-warning ms-1" title="Not posted yet">
                PENDING
              </span>
            </td>
            <td class="text-end">{{ formatMoney(p.total, account.currency) }}</td>
            <td class="text-end">{{ formatMoney(p.interest, account.currency) }}</td>
            <td class="text-end">{{ formatMoney(p.principal, account.currency) }}</td>
            <td class="text-end">{{ formatMoney(p.remaining, account.currency) }}</td>
            <td class="text-end">{{ formatPercent(p.paidPercent) }}</td>
            <td :class="{ 'text-warning-emphasis': p.incomplete }">{{ paidFromLabel(p) }}</td>
            <td class="text-end text-nowrap">
              <template v-if="confirmDeleteId === p.id">
                <span class="small me-1">Delete?</span>
                <BButton size="sm" variant="danger" class="me-1" @click="remove(p)">Yes</BButton>
                <BButton size="sm" variant="outline-secondary" @click="confirmDeleteId = null">No</BButton>
              </template>
              <template v-else>
                <BButton
                  v-if="!p.incomplete"
                  size="sm"
                  variant="outline-secondary"
                  class="me-1"
                  @click="openEditForm(p)"
                >
                  Edit
                </BButton>
                <BButton size="sm" variant="outline-danger" @click="confirmDeleteId = p.id">Delete</BButton>
              </template>
            </td>
          </tr>
        </tbody>
        <tfoot>
          <tr class="fw-semibold">
            <th scope="row">Posted total</th>
            <td></td>
            <td class="text-end">{{ formatMoney(account.loanInterestPaid ?? undefined, account.currency) }}</td>
            <td class="text-end">{{ formatMoney(account.loanPrincipalPaid ?? undefined, account.currency) }}</td>
            <td colspan="4"></td>
          </tr>
        </tfoot>
      </table>
    </div>
  </div>
</template>

<style scoped>
.loan-payment-table {
  font-size: 0.875rem;
}
/* ~15 rows, then the table scrolls: the history of a long loan shouldn't push the transactions far down. */
.loan-history {
  max-height: 28rem;
  overflow-y: auto;
}
.loan-history thead th {
  position: sticky;
  top: 0;
  background: var(--bs-body-bg);
}
</style>
