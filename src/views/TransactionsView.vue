<script setup lang="ts">
import { ref, computed, onMounted, nextTick, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { listTransactions, createTransaction, updateTransaction, deleteTransaction } from '@/api/transactions'
import { createTransfer, updateTransfer, deleteTransfer } from '@/api/transfers'
import { listAccounts } from '@/api/accounts'
import { NetworkError } from '@/api/client'
import { listCategories } from '@/api/categories'
import { listBills } from '@/api/bills'
import type { TransferRequest, TxnRequest, TxnResponse, TxnStatus } from '@/types/api'
import type { AccountResponse, BillResponse, CategoryResponse } from '@/types/api'
import SignedAmount from '@/components/SignedAmount.vue'
import AmountInput from '@/components/AmountInput.vue'
import DateInput from '@/components/DateInput.vue'
import AccountSummaryCard from '@/components/AccountSummaryCard.vue'
import {
  accountOptionLabel,
  typeLabel,
  formatBalanceAbs,
  formatDayHeader,
  formatMoney,
  sortAccountsForPicker,
} from '@/composables/useAccountTableFormatters'
import { BButton, BForm, BFormGroup, BFormInput, BModal } from 'bootstrap-vue-next'
import ErrorAlert from '@/components/ErrorAlert.vue'

/** TRANSFER moves money between two of the user's accounts (ZEN-054); it has no category or merchant. */
type TxnKind = 'EXPENSE' | 'INCOME' | 'TRANSFER'

/** Today's date in the user's local timezone, as `YYYY-MM-DD` (`toISOString()` would give the UTC date). */
function localToday(): string {
  const d = new Date()
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mm}-${dd}`
}

/** The local date `days` days before today, as `YYYY-MM-DD`. */
function localDaysAgo(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() - days)
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mm}-${dd}`
}

/** How far back the From date is prefilled when an account is selected (ZEN-012). */
const ACCOUNT_DEFAULT_DAYS = 30

function newTxnForm() {
  const today = localToday()
  return {
    /** The account; for a transfer, the account the money leaves ("From"). */
    accountId: '',
    /** Transfer only: the account the money goes to. */
    toAccountId: '',
    categoryId: '',
    transactionDate: today,
    /** Only used (and sent) when `status` is POSTED. */
    postDate: today,
    kind: 'EXPENSE' as TxnKind,
    /** Entered as a positive number; the sign comes from `kind`. */
    amount: 0 as number | undefined,
    description: '',
    status: 'POSTED' as TxnStatus,
    merchant: '',
    /** Expense only: whether it pays a bill (#38); shows the Bill select. Unchecked = no bill. */
    paysBill: false,
    /** The bill it pays when `paysBill`; '' = none chosen yet. */
    billId: '',
    /** The linked bill's currency when the bill list doesn't have it (the edited row's, checked by the API). */
    billCurrency: '',
  }
}

function txnToForm(t: TxnResponse): ReturnType<typeof newTxnForm> {
  if (t.transferId) {
    // One side of a transfer: the outgoing side (negative) is on the From account. A deleted other account is ''.
    const other = t.counterpartAccountId ?? ''
    return {
      ...newTxnForm(),
      accountId: t.amount < 0 ? t.accountId : other,
      toAccountId: t.amount < 0 ? other : t.accountId,
      transactionDate: t.transactionDate,
      postDate: t.postDate ?? (t.status === 'POSTED' ? t.transactionDate : ''),
      kind: 'TRANSFER',
      amount: Math.abs(t.amount),
      description: t.description ?? '',
      status: t.status,
    }
  }
  return {
    accountId: t.accountId,
    toAccountId: '',
    categoryId: t.categoryId ?? '',
    transactionDate: t.transactionDate,
    // Rows posted before ZEN-025 have no post date; prefill the transaction date so the form can be saved.
    postDate: t.postDate ?? (t.status === 'POSTED' ? t.transactionDate : ''),
    kind: t.amount < 0 ? 'EXPENSE' : 'INCOME',
    amount: Math.abs(t.amount),
    description: t.description ?? '',
    status: t.status,
    merchant: t.merchant ?? '',
    paysBill: !!t.billId,
    billId: t.billId ?? '',
    billCurrency: t.billId ? t.currency : '',
  }
}

const accounts = ref<AccountResponse[]>([])
/** Accounts for the dropdowns: Credit, Checking, Cash, Savings, Loan, then by name (ZEN-040). */
const pickerAccounts = computed(() => sortAccountsForPicker(accounts.value))
/**
 * Accounts a transaction or transfer can use: not loans, whose money moves only through their payments (the API
 * returns 400; #21).
 */
const formAccounts = computed(() => pickerAccounts.value.filter((a) => a.type !== 'LOAN'))
const accountById = computed(() => new Map(accounts.value.map((a) => [a.id, a])))
/** Account label with its type, e.g. "Credit - AmEx"; "Unknown account" if it isn't in the loaded list. */
function accountLabel(accountId: string): string {
  const a = accountById.value.get(accountId)
  return a ? accountOptionLabel(a) : 'Unknown account'
}
/** Account column: the name only (the type has its own column); "Unknown account" if it isn't in the loaded list. */
function accountName(accountId: string): string {
  return accountById.value.get(accountId)?.name ?? 'Unknown account'
}
/** Account type column, e.g. "Credit"; '—' if the account isn't in the loaded list. */
function accountType(accountId: string): string {
  const a = accountById.value.get(accountId)
  return a ? typeLabel(a.type) : '—'
}
const categories = ref<CategoryResponse[]>([])
/** For the Bill select and the bill tag on linked rows (#38); empty when they could not be loaded. */
const bills = ref<BillResponse[]>([])
const billById = computed(() => new Map(bills.value.map((b) => [b.id, b])))
const page = ref<{ content: TxnResponse[]; totalElements: number; number: number; totalPages: number } | null>(null)
const loading = ref(true)
const error = ref('')
/** Errors from the add/edit form (validation, Save) — shown in the form card next to the buttons, where the user is. */
const formError = ref('')
/** Delete errors — shown inside the delete modal only (not also in the form card behind it). */
const deleteError = ref('')
/** Set when accounts/categories fail to load; shown as a warning that survives transaction reloads. */
const lookupError = ref('')
const route = useRoute()
const router = useRouter()

function queryAccountId(): string {
  const id = route.query.accountId
  return typeof id === 'string' ? id : ''
}

// `/transactions?accountId=…` selects an account (links from other pages, reload). Set before the first load, so
// the initial request already uses it.
const initialAccountId = queryAccountId()
const filters = ref({
  accountId: initialAccountId,
  fromDate: initialAccountId ? localDaysAgo(ACCOUNT_DEFAULT_DAYS) : '',
  toDate: '',
})
/** The selected account, once accounts are loaded; drives the summary card. */
const selectedAccount = computed(() => accounts.value.find((a) => a.id === filters.value.accountId) ?? null)
const currentPage = ref(0)
const pageSize = 20
const showForm = ref(false)
const form = ref(newTxnForm())
const editingTxnId = ref<string | null>(null)
/** Type of the last transaction added; a new form starts with it, so several transfers can be entered in a row. */
const lastAddedKind = ref<TxnKind>('EXPENSE')
/** Set while editing one side of a transfer: the form then edits (and Delete deletes) the whole transfer. */
const editingTransferId = ref<string | null>(null)
/** Editing a transfer whose other account was deleted: it can only be deleted. */
const editingIncompleteTransfer = computed(
  () => !!editingTransferId.value && (!form.value.accountId || !form.value.toAccountId),
)
const submitting = ref(false)
const deleting = ref(false)
const showDeleteModal = ref(false)
const pendingDeleteId = ref<string | null>(null)
/** Set when the pending delete is a transfer: both sides are deleted. */
const pendingDeleteTransferId = ref<string | null>(null)

/** Transactions always use the selected account's currency (the API rejects a mismatch). */
const formCurrency = computed(() => accounts.value.find((a) => a.id === form.value.accountId)?.currency ?? '')

const isTransfer = computed(() => form.value.kind === 'TRANSFER')

/**
 * Bills an expense can pay: those in the account's currency (the API rejects another one; all of them while no
 * account is chosen), plus the one it already pays.
 */
const billChoices = computed(() =>
  bills.value.filter(
    (b) =>
      b.id === form.value.billId ||
      !formCurrency.value ||
      b.currency.toUpperCase() === formCurrency.value.toUpperCase(),
  ),
)

/**
 * Picking a bill fills in what is still empty: the amount with its expected amount and the account with its paying
 * account (when that one can take a transaction). Only reacts to the user changing the bill in the open form.
 */
watch(
  () => [form.value, form.value.billId] as const,
  ([f, billId], [oldF]) => {
    if (f !== oldF || !billId) return
    const bill = billById.value.get(billId)
    if (!bill) return
    if (!f.amount) f.amount = bill.expectedAmount
    if (!f.accountId && bill.accountId && formAccounts.value.some((a) => a.id === bill.accountId && !a.archived)) {
      f.accountId = bill.accountId
    }
  },
)

/** Unchecking "Bill" unlinks the bill. */
watch(
  () => [form.value, form.value.paysBill] as const,
  ([f, paysBill], [oldF]) => {
    if (f === oldF && !paysBill) f.billId = ''
  },
)

/**
 * Only an expense in the bill's currency pays a bill (400 otherwise): another type unlinks it and unchecks "Bill",
 * another currency unlinks it (the user may pick a bill in the new currency).
 */
watch(
  () => [form.value, form.value.kind, formCurrency.value] as const,
  ([f, kind, currency], [oldF]) => {
    if (f !== oldF) return
    const billCurrency = billById.value.get(f.billId)?.currency ?? f.billCurrency
    if (kind !== 'EXPENSE') {
      f.paysBill = false
      f.billId = ''
    } else if (f.billId && billCurrency && currency && billCurrency.toUpperCase() !== currency.toUpperCase()) {
      f.billId = ''
    }
  },
)

/** Transfer "From" choices: archived accounts are left out, unless the edited transfer already uses them. */
const transferFromAccounts = computed(() =>
  formAccounts.value.filter((a) => !a.archived || a.id === form.value.accountId),
)

/** Transfer "To" choices: another, non-archived account in the From account's currency (same-currency only). */
const transferToAccounts = computed(() =>
  formAccounts.value.filter(
    (a) =>
      a.id !== form.value.accountId &&
      (!formCurrency.value || a.currency === formCurrency.value) &&
      (!a.archived || a.id === form.value.toAccountId),
  ),
)

/**
 * When the user picks another From account, a To account that no longer fits (the same account, or another
 * currency) is cleared. Only reacts to the user changing From in the open form — not to opening a form or to the
 * account list (re)loading — so a saved transfer's To account is never cleared while accounts are missing or loading.
 */
watch(
  () => [form.value, form.value.accountId] as const,
  ([f, fromId], [oldF]) => {
    if (f !== oldF || !f.toAccountId) return
    if (f.toAccountId === fromId) {
      f.toAccountId = ''
      return
    }
    const from = accounts.value.find((a) => a.id === fromId)
    const to = accounts.value.find((a) => a.id === f.toAccountId)
    if (from && to && from.currency !== to.currency) f.toAccountId = ''
  },
)

/**
 * Rows to show. With "All accounts", both sides of a transfer are on the page: they are merged into one row (the
 * outgoing side, so the Account column is the From account). Filtered by account, only that account's side is listed.
 * A side whose other side is not on this page (page boundary, deleted account) is shown on its own.
 */
const displayRows = computed<{ txn: TxnResponse; merged: boolean }[]>(() => {
  const content = page.value?.content ?? []
  if (filters.value.accountId) return content.map((txn) => ({ txn, merged: false }))
  const sidesOnPage = new Map<string, number>()
  for (const t of content) {
    if (t.transferId) sidesOnPage.set(t.transferId, (sidesOnPage.get(t.transferId) ?? 0) + 1)
  }
  return content
    .filter((t) => !t.transferId || sidesOnPage.get(t.transferId) === 1 || t.amount < 0)
    .map((txn) => ({ txn, merged: !!txn.transferId && sidesOnPage.get(txn.transferId) === 2 }))
})

/**
 * The rows split by transaction date (#19): the server sorts newest first, so each run of one date is a day. Built
 * per page, so a page whose first day continues from the previous page still starts with that day's header.
 */
const dayGroups = computed(() => {
  const groups: { date: string; rows: typeof displayRows.value }[] = []
  for (const row of displayRows.value) {
    const last = groups[groups.length - 1]
    if (last && last.date === row.txn.transactionDate) last.rows.push(row)
    else groups.push({ date: row.txn.transactionDate, rows: [row] })
  }
  return groups
})

/**
 * Hover text of the Status badge (the table has no date columns; the day header shows the transaction date). Rows
 * posted before ZEN-025 have no post date; they fall back to the row's "Click to edit".
 */
function postDateHint(t: TxnResponse): string | undefined {
  if (t.postDate) return `Posted ${t.postDate}`
  return t.status === 'PENDING' ? 'Not posted yet' : undefined
}

/** Description prefix of a transfer side, e.g. "To Credit - AmEx" / "From Checking - Checking". */
function transferLabel(t: TxnResponse): string {
  const other = t.counterpartAccountId ? accountLabel(t.counterpartAccountId) : 'deleted account'
  return t.amount < 0 ? `To ${other}` : `From ${other}`
}

/** Bills are optional on this page: without them there is no Bill select and no bill tag. */
async function loadBills() {
  try {
    bills.value = await listBills()
  } catch (e) {
    console.error('Could not load bills', e)
  }
}

async function loadAccountsAndCategories() {
  try {
    const [a, c] = await Promise.all([listAccounts(), listCategories()])
    accounts.value = a
    categories.value = c
    // Unknown account in the URL (deleted, or not the user's): show all transactions instead.
    if (filters.value.accountId && !a.some((acc) => acc.id === filters.value.accountId)) {
      filters.value.accountId = ''
    }
  } catch (e) {
    // Own ref, not `error`: loadTxns() clears `error` on every filter/page change.
    // A NetworkError's message is a full sentence for the user; the reload hint below already covers it.
    const detail = e instanceof Error && e.message && !(e instanceof NetworkError) ? ` (${e.message})` : ''
    lookupError.value =
      'Could not load accounts and categories' +
      detail +
      '. Account names and the account and category lists are unavailable; reload the page to try again.'
  }
}

/**
 * Reloads the accounts after a transaction was saved or deleted: a POSTED one changes the balance, a PENDING one
 * the pending total. Failures are only logged; the table and the rest of the page still work.
 */
async function refreshAccounts() {
  try {
    accounts.value = await listAccounts()
  } catch (e) {
    console.error('Could not refresh accounts', e)
  }
}

async function loadTxns() {
  loading.value = true
  error.value = ''
  try {
    page.value = await listTransactions({
      accountId: filters.value.accountId || undefined,
      fromDate: filters.value.fromDate || undefined,
      toDate: filters.value.toDate || undefined,
      page: currentPage.value,
      size: pageSize,
    })
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Failed to load'
  } finally {
    loading.value = false
  }
}

onMounted(() => {
  loadAccountsAndCategories()
  loadBills()
  loadTxns()
})

watch([filters, currentPage], () => loadTxns(), { deep: true })

/** Keep the URL in step with the account filter; picking an account prefills the last 30 days if From is empty. */
watch(
  () => filters.value.accountId,
  (id) => {
    if (id && !filters.value.fromDate) filters.value.fromDate = localDaysAgo(ACCOUNT_DEFAULT_DAYS)
    if (id === queryAccountId()) return
    const query = { ...route.query }
    if (id) query.accountId = id
    else delete query.accountId
    router.replace({ query })
  },
  // Sync: set From before the `filters` watcher above runs, so one change makes one request, not two that race.
  { flush: 'sync' },
)

/** A link to this page with another `accountId` while it is open (same component, so no remount). */
watch(
  () => route.query.accountId,
  () => {
    const id = queryAccountId()
    if (id !== filters.value.accountId) filters.value.accountId = id
  },
)

// The watchers below react to the user editing the open form; they skip the change caused by swapping in a new
// form object (open add/edit), so a loaded transaction's dates are never overwritten.

/** The open form's last complete transaction date: the field is '' while a date is being typed. */
let lastTransactionDate = form.value.transactionDate

/**
 * Keep the posted date following the transaction date while the user hasn't set it to something else. Skips the ''
 * of a half-typed date: it would match a pending transaction's empty posted date and fill it in.
 */
watch(
  () => [form.value, form.value.transactionDate] as const,
  ([f, newDate], [oldF]) => {
    if (f === oldF) {
      if (!newDate) return
      if (f.postDate === lastTransactionDate) f.postDate = newDate
    }
    lastTransactionDate = newDate
  },
)

/** Switching to Posted with no posted date: a new transaction defaults to its date, an edited one to today. */
watch(
  () => [form.value, form.value.status] as const,
  ([f, status], [oldF]) => {
    if (f === oldF && status === 'POSTED' && !f.postDate) {
      f.postDate = editingTxnId.value ? localToday() : f.transactionDate || lastTransactionDate
    }
  },
)

async function scrollToForm() {
  await nextTick()
  document.getElementById('transaction-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

// Ignored while a save/delete is in flight: when it finishes, submitTxn/confirmDelete reset the form and
// editingTxnId, which would throw away the form the user just opened.
async function openAddForm() {
  if (submitting.value || deleting.value) return
  formError.value = ''
  editingTxnId.value = null
  editingTransferId.value = null
  form.value = newTxnForm()
  form.value.kind = lastAddedKind.value
  // Viewing one account: a new transaction is most likely for it (not a loan: it takes no plain transactions).
  if (formAccounts.value.some((a) => a.id === filters.value.accountId)) form.value.accountId = filters.value.accountId
  showForm.value = true
  await scrollToForm()
}

/**
 * A loan payment to open in the loan's payments panel (#22): set when a row that is part of one is clicked; a new
 * object each time, so clicking the same row again reopens it.
 */
const loanEditRequest = ref<{ paymentId: string; loanId: string } | null>(null)

/**
 * The loan a loan payment row belongs to: the row's own account, or for the paying account's outgoing leg (a
 * transfer side with a negative amount) the other side's account.
 */
function loanOfRow(t: TxnResponse): string | null {
  if (t.transferId && t.amount < 0) return t.counterpartAccountId ?? null
  return t.accountId
}

/** Shows the loan of a loan payment row with that payment's edit form (its parts can't be edited as transactions). */
function openLoanPayment(t: TxnResponse) {
  const loanId = loanOfRow(t)
  if (!loanId || !t.loanPaymentId) return
  closeTxnForm()
  loanEditRequest.value = { paymentId: t.loanPaymentId, loanId }
  filters.value.accountId = loanId
}

// Another account selected: drop a request for a loan that isn't shown, so it doesn't reopen when the loan is shown
// again later.
watch(
  () => filters.value.accountId,
  (id) => {
    if (loanEditRequest.value && loanEditRequest.value.loanId !== id) loanEditRequest.value = null
  },
)

/** A statement or loan payment was saved or deleted in the summary card: a payment also adds or changes rows. */
async function onSummaryChanged() {
  await Promise.all([loadTxns(), refreshAccounts()])
}

async function openEditForm(t: TxnResponse) {
  // Also for a loan payment row: opening it closes the transaction form, which would hide a failed save's error.
  if (submitting.value || deleting.value) return
  if (t.loanPaymentId) {
    openLoanPayment(t)
    return
  }
  formError.value = ''
  editingTxnId.value = t.id
  editingTransferId.value = t.transferId ?? null
  form.value = txnToForm(t)
  showForm.value = true
  await scrollToForm()
}

function closeTxnForm() {
  showForm.value = false
  formError.value = ''
  editingTxnId.value = null
  editingTransferId.value = null
}

async function submitTxn() {
  if (!form.value.accountId) {
    formError.value = isTransfer.value ? 'Select the account to transfer from' : 'Select an account'
    return
  }
  if (isTransfer.value && !form.value.toAccountId) {
    formError.value = 'Select the account to transfer to'
    return
  }
  if (Number.isNaN(form.value.amount)) {
    formError.value = 'Amount is not valid'
    return
  }
  // Entered positive (the sign comes from the type); a negative amount is rejected, not flipped with Math.abs.
  const magnitude = Number(form.value.amount) || 0
  if (magnitude <= 0) {
    formError.value = 'Amount must be greater than 0'
    return
  }
  const posted = form.value.status === 'POSTED'
  if (posted && !form.value.postDate) {
    formError.value = 'Posted date is required for a posted transaction'
    return
  }
  if (form.value.kind === 'EXPENSE' && form.value.paysBill && !form.value.billId) {
    formError.value = 'Select the bill this expense pays, or uncheck Bill'
    return
  }
  submitting.value = true
  formError.value = ''
  if (isTransfer.value) {
    await submitTransfer(magnitude, posted)
    return
  }
  const body: TxnRequest = {
    accountId: form.value.accountId,
    categoryId: form.value.categoryId || undefined,
    transactionDate: form.value.transactionDate,
    postDate: posted ? form.value.postDate : null,
    amount: form.value.kind === 'EXPENSE' ? -magnitude : magnitude,
    currency: formCurrency.value,
    description: form.value.description.trim() || undefined,
    status: form.value.status,
    merchant: form.value.merchant || undefined,
    // Full replace: null unlinks the bill.
    billId: form.value.kind === 'EXPENSE' && form.value.paysBill && form.value.billId ? form.value.billId : null,
  }
  try {
    if (editingTxnId.value) {
      await updateTransaction(editingTxnId.value, body)
      editingTxnId.value = null
      editingTransferId.value = null
      form.value = newTxnForm()
    } else {
      await createTransaction(body)
      lastAddedKind.value = form.value.kind
      const keepAccountId = form.value.accountId
      form.value = newTxnForm()
      form.value.accountId = keepAccountId
    }
    showForm.value = false
    await Promise.all([loadTxns(), refreshAccounts()])
  } catch (e) {
    formError.value = e instanceof Error ? e.message : 'Failed to save'
  } finally {
    submitting.value = false
  }
}

/** Save branch of submitTxn() for a transfer (create, or update the transfer the edited row belongs to). */
async function submitTransfer(amount: number, posted: boolean) {
  const body: TransferRequest = {
    fromAccountId: form.value.accountId,
    toAccountId: form.value.toAccountId,
    amount,
    transactionDate: form.value.transactionDate,
    postDate: posted ? form.value.postDate : null,
    description: form.value.description.trim() || undefined,
    status: form.value.status,
  }
  try {
    if (editingTransferId.value) {
      await updateTransfer(editingTransferId.value, body)
      form.value = newTxnForm()
    } else {
      await createTransfer(body)
      lastAddedKind.value = 'TRANSFER'
      const keepAccountId = form.value.accountId
      form.value = newTxnForm()
      form.value.accountId = keepAccountId
    }
    editingTxnId.value = null
    editingTransferId.value = null
    showForm.value = false
    await Promise.all([loadTxns(), refreshAccounts()])
  } catch (e) {
    formError.value = e instanceof Error ? e.message : 'Failed to save'
  } finally {
    submitting.value = false
  }
}

function openDeleteModal() {
  if (!editingTxnId.value) return
  pendingDeleteId.value = editingTxnId.value
  pendingDeleteTransferId.value = editingTransferId.value
  deleteError.value = ''
  showDeleteModal.value = true
}

async function confirmDelete(hide: (trigger?: string) => void) {
  const id = pendingDeleteId.value
  if (!id) {
    hide('cancel')
    return
  }
  deleting.value = true
  deleteError.value = ''
  try {
    if (pendingDeleteTransferId.value) await deleteTransfer(pendingDeleteTransferId.value)
    else await deleteTransaction(id)
    hide('ok')
    pendingDeleteId.value = null
    pendingDeleteTransferId.value = null
    closeTxnForm()
    await Promise.all([loadTxns(), refreshAccounts()])
  } catch (e) {
    deleteError.value = e instanceof Error ? e.message : 'Failed to delete'
  } finally {
    deleting.value = false
  }
}
</script>

<template>
  <div class="transactions-page">
    <div
      class="d-flex justify-content-between flex-wrap flex-md-nowrap align-items-center pb-2 mb-3 border-bottom gap-2"
    >
      <h1 class="h2 mb-0">Transactions</h1>
      <BButton variant="primary" @click="openAddForm">Add transaction</BButton>
    </div>

    <ErrorAlert v-model="error" class="mb-3" />
    <ErrorAlert v-model="lookupError" variant="warning" class="mb-3" />

    <AccountSummaryCard
      v-if="selectedAccount"
      :account="selectedAccount"
      :accounts="accounts"
      :categories="categories"
      :loan-edit-request="loanEditRequest"
      @changed="onSummaryChanged"
    />

    <div class="d-flex justify-content-between flex-wrap align-items-center gap-2 mb-3 transactions-toolbar">
      <div class="d-flex flex-wrap align-items-center gap-2">
        <label class="col-form-label fw-semibold mb-0 me-1">Filter:</label>
        <select v-model="filters.accountId" class="form-select form-select-sm w-auto" aria-label="Filter by account">
          <option value="">All accounts</option>
          <option v-for="a in pickerAccounts" :key="a.id" :value="a.id">{{ accountOptionLabel(a) }}</option>
        </select>
        <DateInput v-model="filters.fromDate" label="From date" size="sm" class="w-auto" />
        <DateInput v-model="filters.toDate" label="To date" size="sm" class="w-auto" />
      </div>
    </div>

    <template v-if="loading && !page">
      <p class="text-muted">Loading…</p>
    </template>
    <template v-else>
      <section class="mb-4">
        <div v-if="page && page.content.length" class="table-responsive">
          <!-- Not striped (#19): the day headers break up the list, and each day's header row would shift the stripes. -->
          <table class="table table-sm table-hover align-middle">
            <thead>
              <tr>
                <th scope="col">Account</th>
                <th scope="col">Type</th>
                <th scope="col" class="text-end">Amount</th>
                <th scope="col">Status</th>
                <th scope="col">Merchant</th>
                <th scope="col">Description</th>
              </tr>
            </thead>
            <tbody v-for="g in dayGroups" :key="g.date">
              <tr class="txn-day-header">
                <th scope="rowgroup" colspan="6">{{ formatDayHeader(g.date) }}</th>
              </tr>
              <tr
                v-for="{ txn: t, merged } in g.rows"
                :key="t.id"
                class="txn-table-row"
                :class="{ 'table-active': editingTxnId === t.id }"
                :title="t.loanPaymentId ? 'Part of a loan payment: click to edit the payment' : 'Click to edit'"
                @click="openEditForm(t)"
              >
                <td>{{ accountName(t.accountId) }}</td>
                <td>{{ accountType(t.accountId) }}</td>
                <td class="text-end">
                  <!-- A merged transfer doesn't change the total: show the amount without sign or color. -->
                  <span v-if="merged" title="Transfer between your accounts">
                    {{ formatBalanceAbs(t.amount, t.currency) }}
                  </span>
                  <SignedAmount
                    v-else
                    :value="t.amount"
                    :currency="t.currency"
                    :negative-label="t.transferId ? 'transfer out' : 'expense'"
                  />
                </td>
                <td>
                  <span
                    class="badge"
                    :class="t.status === 'POSTED' ? 'text-bg-success' : 'text-bg-warning'"
                    :title="postDateHint(t)"
                  >
                    {{ t.status }}
                  </span>
                </td>
                <td>{{ t.merchant || '—' }}</td>
                <td v-if="t.transferId">
                  <span class="text-body-secondary" title="Transfer between your accounts">
                    <span aria-hidden="true">⇄ </span>{{ transferLabel(t) }}</span
                  ><template v-if="t.description"> · {{ t.description }}</template>
                </td>
                <td v-else>
                  <span
                    v-if="t.billId"
                    class="badge text-bg-light border me-1 txn-bill-tag"
                    :title="`Pays the bill ${billById.get(t.billId)?.name ?? ''}`.trim()"
                    >{{ billById.get(t.billId)?.name ?? 'Bill' }}</span>{{ t.description || (t.billId ? '' : '—') }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-else class="text-muted">No transactions.</p>

        <nav
          v-if="page && page.totalPages > 1"
          class="d-flex align-items-center justify-content-between mt-3"
          aria-label="Transactions pagination"
        >
          <BButton
            type="button"
            size="sm"
            variant="outline-secondary"
            :disabled="currentPage === 0"
            @click="currentPage--"
          >
            Previous
          </BButton>
          <span class="text-muted small">Page {{ currentPage + 1 }} of {{ page.totalPages }}</span>
          <BButton
            type="button"
            size="sm"
            variant="outline-secondary"
            :disabled="currentPage >= page.totalPages - 1"
            @click="currentPage++"
          >
            Next
          </BButton>
        </nav>
      </section>

      <section v-if="showForm" id="transaction-form" class="card border mb-4">
        <div class="card-body">
          <h2 class="h5 card-title">
            {{ editingTransferId ? 'Edit transfer' : editingTxnId ? 'Edit transaction' : 'New transaction' }}
          </h2>
          <BForm class="transaction-form" @submit.prevent="submitTxn">
            <BFormGroup label="Type" class="mb-3">
              <div class="btn-group w-100" role="group" aria-label="Transaction type">
                <input
                  id="txn-kind-expense"
                  v-model="form.kind"
                  type="radio"
                  class="btn-check"
                  value="EXPENSE"
                  autocomplete="off"
                  :disabled="!!editingTransferId"
                />
                <label class="btn btn-outline-danger" for="txn-kind-expense">Expense</label>
                <input
                  id="txn-kind-income"
                  v-model="form.kind"
                  type="radio"
                  class="btn-check"
                  value="INCOME"
                  autocomplete="off"
                  :disabled="!!editingTransferId"
                />
                <label class="btn btn-outline-success" for="txn-kind-income">Income / refund</label>
                <input
                  id="txn-kind-transfer"
                  v-model="form.kind"
                  type="radio"
                  class="btn-check"
                  value="TRANSFER"
                  autocomplete="off"
                  :disabled="!!editingTxnId && !editingTransferId"
                />
                <label class="btn btn-outline-primary" for="txn-kind-transfer">Transfer</label>
              </div>
              <div v-if="isTransfer" class="form-text">
                Moves money between your accounts, e.g. paying a credit card from checking. Not counted as an expense or
                income.
              </div>
            </BFormGroup>
            <template v-if="isTransfer">
              <p v-if="editingIncompleteTransfer" class="text-warning-emphasis small">
                The other account of this transfer was deleted. The transfer can only be deleted.
              </p>
              <BFormGroup label="From account *" label-for="txn-from-account" class="mb-3">
                <select
                  id="txn-from-account"
                  v-model="form.accountId"
                  class="form-select"
                  required
                  :disabled="editingIncompleteTransfer"
                >
                  <option value="">Select</option>
                  <option v-for="a in transferFromAccounts" :key="a.id" :value="a.id">
                    {{ accountOptionLabel(a) }}
                  </option>
                </select>
              </BFormGroup>
              <BFormGroup
                label="To account *"
                label-for="txn-to-account"
                class="mb-3"
                description="Only accounts in the same currency."
              >
                <select
                  id="txn-to-account"
                  v-model="form.toAccountId"
                  class="form-select"
                  required
                  :disabled="editingIncompleteTransfer"
                >
                  <option value="">Select</option>
                  <option v-for="a in transferToAccounts" :key="a.id" :value="a.id">
                    {{ accountOptionLabel(a) }}
                  </option>
                </select>
              </BFormGroup>
            </template>
            <BFormGroup v-else label="Account *" label-for="txn-account" class="mb-3">
              <select id="txn-account" v-model="form.accountId" class="form-select" required>
                <option value="">Select</option>
                <option v-for="a in formAccounts" :key="a.id" :value="a.id">{{ accountOptionLabel(a) }}</option>
              </select>
            </BFormGroup>
            <BFormGroup v-if="!isTransfer" label="Category" label-for="txn-category" class="mb-3">
              <select id="txn-category" v-model="form.categoryId" class="form-select">
                <option value="">None</option>
                <option v-for="c in categories" :key="c.id" :value="c.id">{{ c.name }}</option>
              </select>
            </BFormGroup>
            <BFormGroup label="Transaction date *" label-for="txn-date" class="mb-3">
              <DateInput id="txn-date" v-model="form.transactionDate" label="Transaction date" required />
            </BFormGroup>
            <div
              v-if="form.kind === 'EXPENSE' && (bills.length || form.billId || form.paysBill)"
              class="mb-3 txn-bill-group"
            >
              <div class="form-check">
                <input id="txn-pays-bill" v-model="form.paysBill" type="checkbox" class="form-check-input" />
                <label class="form-check-label" for="txn-pays-bill">Bill</label>
              </div>
              <template v-if="form.paysBill">
                <select id="txn-bill" v-model="form.billId" class="form-select mt-2" aria-label="Bill">
                  <option value="">Select</option>
                  <option v-for="b in billChoices" :key="b.id" :value="b.id">
                    {{ b.name }} · {{ formatMoney(b.expectedAmount, b.currency) }}
                  </option>
                  <option v-if="form.billId && !billById.has(form.billId)" :value="form.billId">Unknown bill</option>
                </select>
                <div class="form-text">Marks the bill paid for its current cycle.</div>
              </template>
            </div>
            <BFormGroup
              label="Amount *"
              label-for="txn-amount"
              class="mb-3"
              :description="
                form.kind === 'TRANSFER'
                  ? 'Leaves the From account and is added to the To account when posted.'
                  : form.kind === 'EXPENSE'
                    ? 'Decreases the account balance when posted.'
                    : 'Increases the account balance when posted.'
              "
            >
              <AmountInput
                id="txn-amount"
                v-model="form.amount"
                :currency="formCurrency"
                show-currency
                required
                class="form-control"
              />
            </BFormGroup>
            <BFormGroup label="Status" class="mb-3">
              <div class="btn-group w-100" role="group" aria-label="Transaction status">
                <input
                  id="txn-status-posted"
                  v-model="form.status"
                  type="radio"
                  class="btn-check"
                  value="POSTED"
                  autocomplete="off"
                />
                <label class="btn btn-outline-success" for="txn-status-posted">Posted</label>
                <input
                  id="txn-status-pending"
                  v-model="form.status"
                  type="radio"
                  class="btn-check"
                  value="PENDING"
                  autocomplete="off"
                />
                <label class="btn btn-outline-warning" for="txn-status-pending">Pending</label>
              </div>
              <div class="form-text">Only posted transactions change the account balance.</div>
            </BFormGroup>
            <BFormGroup v-if="form.status === 'POSTED'" label="Posted date *" label-for="txn-post-date" class="mb-3">
              <DateInput
                id="txn-post-date"
                v-model="form.postDate"
                label="Posted date"
                :min="form.transactionDate"
                required
              />
            </BFormGroup>
            <BFormGroup v-if="!isTransfer" label="Merchant" label-for="txn-merchant" class="mb-3">
              <BFormInput id="txn-merchant" v-model="form.merchant" />
            </BFormGroup>
            <BFormGroup label="Description" label-for="txn-description" class="mb-3">
              <BFormInput id="txn-description" v-model="form.description" />
            </BFormGroup>
            <ErrorAlert v-model="formError" class="mb-3" />
            <div class="d-flex justify-content-between align-items-center gap-2 transaction-form-actions">
              <div class="d-flex gap-2">
                <BButton
                  type="submit"
                  variant="primary"
                  :disabled="submitting || deleting || editingIncompleteTransfer"
                >
                  {{ submitting ? 'Saving…' : 'Save' }}
                </BButton>
                <BButton
                  type="button"
                  variant="outline-secondary"
                  :disabled="submitting || deleting"
                  @click="closeTxnForm"
                >
                  Cancel
                </BButton>
              </div>
              <BButton
                v-if="editingTxnId"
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
      id="transaction-delete-modal"
      v-model="showDeleteModal"
      title="Confirm Deletion"
      centered
      header-bg-variant="danger"
      header-text-variant="white"
      header-close-class="btn-close-white"
    >
      <p class="mb-0">
        <template v-if="pendingDeleteTransferId">
          Are you sure you want to delete this transfer? Both sides (on both accounts) are deleted. This action cannot
          be undone.
        </template>
        <template v-else> Are you sure you want to delete this transaction? This action cannot be undone. </template>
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
.transactions-page {
  width: 100%;
}
.transaction-form {
  max-width: 28rem;
}
.txn-table-row {
  cursor: pointer;
}
/*
 * Day header (#19): its own background, never highlighted on hover. The selector must outweigh Bootstrap's
 * `.table-hover > tbody > tr:hover > *`.
 */
.table > tbody > tr.txn-day-header > th {
  --bs-table-bg-type: var(--bs-secondary-bg);
  --bs-table-bg-state: initial;
  --bs-table-color-state: initial;
  font-size: 0.875rem;
  font-weight: 600;
}
</style>
