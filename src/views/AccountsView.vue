<script setup lang="ts">
import { ref, computed, onMounted, nextTick } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { listAccounts, getAccount, createAccount, updateAccount, deleteAccount } from '@/api/accounts'
import { loadLoanLastPaymentDates } from '@/composables/loanLastPaymentDates'
import { listBills } from '@/api/bills'
import type { AccountPatchRequest, AccountRequest, AccountResponse, AccountType, BillResponse } from '@/types/api'
import {
  closingCell,
  closingDaysLeft,
  closingUrgencyClass,
  creditUtilization,
  creditUtilizationByCurrency,
  formatUtilizationLines,
  daysUntilClosingDay,
  daysUntilPaymentDue,
  dueCell,
  dueDaysLeft,
  formatMoney,
  formatPercent,
  loanNextPayment,
  loanNextPaymentCell,
  loanNextPaymentDaysLeft,
  loanNextPaymentUrgencyClass,
  loanPaidPercent,
  loanRemaining,
  paymentDueUrgencyClass,
  pendingAmount,
  remainingCell,
  remainingUrgencyClass,
  sortByNeedsAttention,
  statementHint,
  statementRemaining,
  utilizationCell,
  utilizationClass,
  withPendingHint,
} from '@/composables/useAccountTableFormatters'
import { useNarrowViewport } from '@/composables/useNarrowViewport'
import SignedAmount from '@/components/SignedAmount.vue'
import AmountInput from '@/components/AmountInput.vue'
import DateInput from '@/components/DateInput.vue'
import StatementStatusBadges from '@/components/StatementStatusBadges.vue'
import AccountCalendarCard from '@/components/AccountCalendarCard.vue'
import { BAlert, BButton, BForm, BFormGroup, BFormInput, BModal, BSpinner } from 'bootstrap-vue-next'
import ErrorAlert from '@/components/ErrorAlert.vue'

const isNarrowViewport = useNarrowViewport()
const route = useRoute()
const router = useRouter()

function newAccountForm() {
  return {
    name: '',
    type: 'CREDIT' as AccountType,
    currency: 'USD',
    creditLimit: undefined as number | undefined,
    paymentDueDay: undefined as number | undefined,
    closingDay: undefined as number | undefined,
    currentBalance: 0 as number | undefined,
    loanAmount: undefined as number | undefined,
    loanStartDate: '',
    monthlyPayment: undefined as number | undefined,
  }
}

type AccountForm = ReturnType<typeof newAccountForm>

function accountToForm(a: AccountResponse): AccountForm {
  const row = {
    name: a.name,
    type: a.type,
    currency: a.currency,
    closingDay: a.closingDay as number | undefined,
    currentBalance: (a.currentBalance ?? 0) as number | undefined,
    creditLimit: undefined as number | undefined,
    paymentDueDay: undefined as number | undefined,
    loanAmount: undefined as number | undefined,
    loanStartDate: '',
    monthlyPayment: undefined as number | undefined,
  }
  if (a.type === 'CREDIT') {
    row.creditLimit = a.creditLimit
    row.paymentDueDay = a.paymentDueDay
  }
  if (a.type === 'LOAN') {
    row.paymentDueDay = a.paymentDueDay
    row.loanAmount = a.loanAmount ?? undefined
    row.loanStartDate = a.loanStartDate ?? ''
    row.monthlyPayment = a.monthlyPayment ?? undefined
  }
  return row
}

type SortDir = 'asc' | 'desc'
type CreditSortKey =
  | 'needsAttention'
  | 'name'
  | 'currentBalance'
  | 'pending'
  | 'utilization'
  | 'remaining'
  | 'paymentDueDay'
  | 'closingDay'
type SimpleSortKey = 'name' | 'currentBalance' | 'pending'
type LoanSortKey = 'name' | 'remaining' | 'paidPercent' | 'principalPaid' | 'interestPaid' | 'paymentDueDay'

function compareNullableNum(a: number | undefined | null, b: number | undefined | null, dir: SortDir): number {
  const na = a == null || Number.isNaN(Number(a)) ? null : Number(a)
  const nb = b == null || Number.isNaN(Number(b)) ? null : Number(b)
  if (na === null && nb === null) return 0
  if (na === null) return 1
  if (nb === null) return -1
  const cmp = na - nb
  return dir === 'asc' ? cmp : -cmp
}

/** Name order (A→Z, ignoring case) used to break ties. */
function compareNames(a: AccountResponse, b: AccountResponse): number {
  return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
}

function sortCreditRows(list: AccountResponse[], key: CreditSortKey, dir: SortDir): AccountResponse[] {
  // Default only (no header selects it), so it has no direction.
  if (key === 'needsAttention') return sortByNeedsAttention(list)
  return [...list].sort((a, b) => {
    switch (key) {
      case 'name': {
        const c = a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
        return dir === 'asc' ? c : -c
      }
      case 'currentBalance':
        return compareNullableNum(a.currentBalance, b.currentBalance, dir)
      case 'pending':
        // Most accounts have nothing pending; ties go by name so the table doesn't look half sorted.
        return compareNullableNum(pendingAmount(a), pendingAmount(b), dir) || compareNames(a, b)
      case 'utilization':
        return compareNullableNum(creditUtilization(a), creditUtilization(b), dir)
      case 'remaining':
        // Cards without a statement go last; ties (e.g. all paid) go by name.
        return compareNullableNum(statementRemaining(a), statementRemaining(b), dir) || compareNames(a, b)
      case 'paymentDueDay':
        return compareNullableNum(daysUntilPaymentDue(a), daysUntilPaymentDue(b), dir)
      case 'closingDay':
        return compareNullableNum(daysUntilClosingDay(a), daysUntilClosingDay(b), dir)
      default:
        return 0
    }
  })
}

function sortSimpleRows(list: AccountResponse[], key: SimpleSortKey, dir: SortDir): AccountResponse[] {
  return [...list].sort((a, b) => {
    if (key === 'name') {
      const c = a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
      return dir === 'asc' ? c : -c
    }
    if (key === 'pending') return compareNullableNum(pendingAmount(a), pendingAmount(b), dir) || compareNames(a, b)
    return compareNullableNum(a.currentBalance, b.currentBalance, dir)
  })
}

function sortLoanRows(
  list: AccountResponse[],
  key: LoanSortKey,
  dir: SortDir,
  nextDays: (a: AccountResponse) => number | null,
): AccountResponse[] {
  return [...list].sort((a, b) => {
    switch (key) {
      case 'name': {
        const c = compareNames(a, b)
        return dir === 'asc' ? c : -c
      }
      case 'remaining':
        return compareNullableNum(loanRemaining(a), loanRemaining(b), dir) || compareNames(a, b)
      case 'paidPercent':
        return compareNullableNum(loanPaidPercent(a), loanPaidPercent(b), dir) || compareNames(a, b)
      case 'principalPaid':
        return compareNullableNum(a.loanPrincipalPaid, b.loanPrincipalPaid, dir) || compareNames(a, b)
      case 'interestPaid':
        return compareNullableNum(a.loanInterestPaid, b.loanInterestPaid, dir) || compareNames(a, b)
      case 'paymentDueDay':
        return compareNullableNum(nextDays(a), nextDays(b), dir) || compareNames(a, b)
    }
  })
}

function ariaSortFor(activeKey: string, key: string, dir: SortDir): 'ascending' | 'descending' | undefined {
  if (activeKey !== key) return undefined
  return dir === 'asc' ? 'ascending' : 'descending'
}

const accounts = ref<AccountResponse[]>([])
const creditAccounts = computed(() => accounts.value.filter((a) => a.type === 'CREDIT'))
const checkingAndCashAccounts = computed(() => accounts.value.filter((a) => a.type === 'CHECKING' || a.type === 'CASH'))
const savingsAccounts = computed(() => accounts.value.filter((a) => a.type === 'SAVINGS'))
const loanAccounts = computed(() => accounts.value.filter((a) => a.type === 'LOAN'))
/** Accounts for the calendar: archived cards are left out, so a closed card's due date doesn't look current. */
const activeAccounts = computed(() => accounts.value.filter((a) => !a.archived))

/** Default: cards with a coloured Payment / Closing date first (#20), then the nearest date. */
const creditSort = ref<{ key: CreditSortKey; dir: SortDir }>({ key: 'needsAttention', dir: 'asc' })
const checkingSort = ref<{ key: SimpleSortKey; dir: SortDir }>({ key: 'name', dir: 'asc' })
const savingsSort = ref<{ key: SimpleSortKey; dir: SortDir }>({ key: 'name', dir: 'asc' })
const loanSort = ref<{ key: LoanSortKey; dir: SortDir }>({ key: 'name', dir: 'asc' })

const sortedCreditAccounts = computed(() =>
  sortCreditRows(creditAccounts.value, creditSort.value.key, creditSort.value.dir),
)
const sortedCheckingAndCashAccounts = computed(() =>
  sortSimpleRows(checkingAndCashAccounts.value, checkingSort.value.key, checkingSort.value.dir),
)
const sortedSavingsAccounts = computed(() =>
  sortSimpleRows(savingsAccounts.value, savingsSort.value.key, savingsSort.value.dir),
)
const creditTotalCurrency = computed(() => creditAccounts.value[0]?.currency ?? 'USD')
const creditCurrentBalanceTotal = computed(() =>
  creditAccounts.value.reduce((sum, a) => sum + (Number(a.currentBalance) || 0), 0),
)
const creditPendingTotal = computed(() => creditAccounts.value.reduce((sum, a) => sum + pendingAmount(a), 0))
/** Total utilization per currency, computed like the Dashboard tile (#7): cards without a limit are left out. */
const creditUtilizationTotal = computed(() => creditUtilizationByCurrency(creditAccounts.value))
/** One currency: its value alone, as in the rows; several: one "12.5% (USD)" line each. */
const creditUtilizationTotalLines = computed(() => formatUtilizationLines(creditUtilizationTotal.value))
const creditUtilizationTotalSingle = computed(() =>
  creditUtilizationTotal.value.size === 1 ? [...creditUtilizationTotal.value.values()][0] : null,
)
/** Left to pay on the latest statements of all cards (ZEN-063). */
const creditRemainingTotal = computed(() =>
  creditAccounts.value.reduce((sum, a) => sum + (statementRemaining(a) ?? 0), 0),
)
const checkingTotalCurrency = computed(() => checkingAndCashAccounts.value[0]?.currency ?? 'USD')
const checkingCurrentBalanceTotal = computed(() =>
  checkingAndCashAccounts.value.reduce((sum, a) => sum + (Number(a.currentBalance) || 0), 0),
)
const checkingPendingTotal = computed(() => checkingAndCashAccounts.value.reduce((sum, a) => sum + pendingAmount(a), 0))
const savingsTotalCurrency = computed(() => savingsAccounts.value[0]?.currency ?? 'USD')
const savingsCurrentBalanceTotal = computed(() =>
  savingsAccounts.value.reduce((sum, a) => sum + (Number(a.currentBalance) || 0), 0),
)
const savingsPendingTotal = computed(() => savingsAccounts.value.reduce((sum, a) => sum + pendingAmount(a), 0))
/** Date of each loan's newest payment (see `loadLoanLastPaymentDates`). */
const loanLastPaymentDates = ref(new Map<string, string | null>())
/** The user's bills, for the calendar (#41); empty when they could not be loaded. */
const bills = ref<BillResponse[]>([])

/** Next payment of a loan in the table, or null (no due day, paid off). */
function nextLoanPayment(a: AccountResponse) {
  return loanNextPayment(a, loanLastPaymentDates.value.get(a.id))
}

const sortedLoanAccounts = computed(() =>
  sortLoanRows(loanAccounts.value, loanSort.value.key, loanSort.value.dir, (a) => nextLoanPayment(a)?.days ?? null),
)
/** Loans in one currency (amounts can't be added up otherwise): totals of the Loans table, null when mixed. */
const loanTotals = computed(() => {
  const list = loanAccounts.value
  if (list.length < 2 || list.some((a) => a.currency !== list[0]!.currency)) return null
  const sum = (f: (a: AccountResponse) => number | null | undefined) =>
    list.reduce((total, a) => total + (Number(f(a)) || 0), 0)
  const amount = sum((a) => a.loanAmount)
  const principal = sum((a) => a.loanPrincipalPaid)
  return {
    currency: list[0]!.currency,
    remaining: sum(loanRemaining),
    paidPercent: amount > 0 ? (principal / amount) * 100 : undefined,
    principal,
    interest: sum((a) => a.loanInterestPaid),
  }
})

function toggleLoanSort(key: LoanSortKey) {
  if (loanSort.value.key === key) {
    loanSort.value = { key, dir: loanSort.value.dir === 'asc' ? 'desc' : 'asc' }
  } else {
    loanSort.value = { key, dir: 'asc' }
  }
}

function toggleCreditSort(key: CreditSortKey) {
  if (creditSort.value.key === key) {
    creditSort.value = { key, dir: creditSort.value.dir === 'asc' ? 'desc' : 'asc' }
  } else {
    creditSort.value = { key, dir: 'asc' }
  }
}

function toggleCheckingSort(key: SimpleSortKey) {
  if (checkingSort.value.key === key) {
    checkingSort.value = { key, dir: checkingSort.value.dir === 'asc' ? 'desc' : 'asc' }
  } else {
    checkingSort.value = { key, dir: 'asc' }
  }
}

function toggleSavingsSort(key: SimpleSortKey) {
  if (savingsSort.value.key === key) {
    savingsSort.value = { key, dir: savingsSort.value.dir === 'asc' ? 'desc' : 'asc' }
  } else {
    savingsSort.value = { key, dir: 'asc' }
  }
}
const loading = ref(true)
const error = ref('')
/** Validation and Save errors, shown in the form card next to the buttons (not at the page top, out of view). */
const formError = ref('')
const deleteError = ref('')
/** Bills paid from the account in the delete modal; they keep existing without a paying account (null: unknown). */
const deleteBillCount = ref<number | null>(null)
const showForm = ref(false)
const editingAccountId = ref<string | null>(null)
const selectedAccountId = ref<string | null>(null)
const form = ref(newAccountForm())
/** The edit form as it opened (null while adding); {@link submitAccount} sends only the fields that differ from it. */
const originalForm = ref<AccountForm | null>(null)

/** Empty number input: null/undefined/NaN, or '' from a cleared `v-model.number` input. */
function isEmptyNumber(n: number | undefined): boolean {
  return n == null || (n as unknown) === '' || Number.isNaN(Number(n))
}

/** True if a number input differs from its original value; all empty values count as one value. */
function numberChanged(value: number | undefined, original: number | undefined): boolean {
  if (isEmptyNumber(value) || isEmptyNumber(original)) return isEmptyNumber(value) !== isEmptyNumber(original)
  return Number(value) !== Number(original)
}

/**
 * ZEN-047: the PATCH body for an edit, with only the fields the user changed. A field left out keeps its stored value
 * on the server, so e.g. a transaction posted while the form is open isn't overwritten by the balance the form loaded.
 * Credit fields are only sent for a credit account; leaving CREDIT makes the server clear them. Loan fields only for a
 * loan, whose type can't change.
 */
function buildPatch(f: AccountForm, orig: AccountForm): AccountPatchRequest {
  const patch: AccountPatchRequest = {}
  if (f.name.trim() !== orig.name.trim()) patch.name = f.name
  if (f.type !== orig.type) patch.type = f.type
  if (f.currency !== orig.currency) patch.currency = f.currency
  if (numberChanged(f.currentBalance, orig.currentBalance)) patch.currentBalance = f.currentBalance
  if (f.type === 'CREDIT') {
    if (numberChanged(f.creditLimit, orig.creditLimit)) patch.creditLimit = f.creditLimit
    if (numberChanged(f.paymentDueDay, orig.paymentDueDay)) patch.paymentDueDay = f.paymentDueDay
    if (numberChanged(f.closingDay, orig.closingDay)) patch.closingDay = f.closingDay
  }
  if (f.type === 'LOAN') {
    if (numberChanged(f.paymentDueDay, orig.paymentDueDay)) patch.paymentDueDay = f.paymentDueDay
    if (numberChanged(f.loanAmount, orig.loanAmount)) patch.loanAmount = f.loanAmount
    if (f.loanStartDate !== orig.loanStartDate) patch.loanStartDate = f.loanStartDate
    if (numberChanged(f.monthlyPayment, orig.monthlyPayment)) patch.monthlyPayment = f.monthlyPayment
  }
  return patch
}
const submitting = ref(false)
/** The edit form is waiting for the account reload (see {@link openEditForm}). */
const refreshing = ref(false)
const refreshWarning = ref('')
const deleting = ref(false)
const showDeleteModal = ref(false)

async function load() {
  loading.value = true
  error.value = ''
  try {
    // Started first: the bills don't depend on the accounts, and loadBills never rejects (no unhandled rejection
    // when listAccounts fails).
    const billsLoad = loadBills()
    accounts.value = await listAccounts()
    const [dates, loadedBills] = await Promise.all([loadLoanLastPaymentDates(accounts.value), billsLoad])
    loanLastPaymentDates.value = dates
    bills.value = loadedBills
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Failed to load'
  } finally {
    loading.value = false
  }
}

/** The bills for the calendar; a failure only leaves them out of it (logged), like the loan payment dates. */
async function loadBills(): Promise<BillResponse[]> {
  try {
    return await listBills()
  } catch (e) {
    console.error('Could not load the bills for the calendar', e)
    return []
  }
}

/** `/accounts?edit=<id>` (the "Edit account" link on the Transactions page) opens that account's edit form. */
async function openEditFromQuery() {
  const id = route.query.edit
  if (typeof id !== 'string' || !id) return
  // Drop the parameter so a reload or Back doesn't reopen the form.
  const query = { ...route.query }
  delete query.edit
  await router.replace({ query })
  const account = accounts.value.find((a) => a.id === id)
  if (account) await openEditForm(account)
}

onMounted(async () => {
  await load()
  await openEditFromQuery()
})

async function openAddForm() {
  editingAccountId.value = null
  selectedAccountId.value = null
  showDeleteModal.value = false
  form.value = newAccountForm()
  originalForm.value = null
  refreshing.value = false
  refreshWarning.value = ''
  formError.value = ''
  showForm.value = true
  await nextTick()
  document.getElementById('account-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

/**
 * Opens the edit form at once with the list values, then reloads the account: the list may be out of date, and the
 * opening values decide what {@link submitAccount} sends. While it loads the inputs and Save are disabled (so nothing
 * typed is replaced); if the reload fails, the form keeps the list values and shows a warning.
 */
async function openEditForm(a: AccountResponse) {
  editingAccountId.value = a.id
  selectedAccountId.value = a.id
  form.value = accountToForm(a)
  originalForm.value = accountToForm(a)
  formError.value = ''
  refreshWarning.value = ''
  refreshing.value = true
  showForm.value = true
  await nextTick()
  document.getElementById('account-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  let fresh: AccountResponse | null = null
  try {
    fresh = await getAccount(a.id)
  } catch (e) {
    console.error('Failed to reload account before editing; using the list values', e)
  }
  // Another account (or Add/close) was picked while loading: leave the newer form alone.
  if (editingAccountId.value !== a.id || !refreshing.value) return
  refreshing.value = false
  if (!fresh) {
    refreshWarning.value =
      "Couldn't load the latest values for this account. The form shows the values from the list, which may be out of date."
    return
  }
  const i = accounts.value.findIndex((x) => x.id === fresh.id)
  if (i >= 0) accounts.value[i] = fresh
  form.value = accountToForm(fresh)
  originalForm.value = accountToForm(fresh)
}

/** A row opens the account's transactions with its summary card; editing is the card's "Edit account" button. */
function showTransactions(a: AccountResponse) {
  router.push({ name: 'Transactions', query: { accountId: a.id } })
}

function closeAccountForm() {
  showForm.value = false
  editingAccountId.value = null
  selectedAccountId.value = null
  originalForm.value = null
  refreshing.value = false
  refreshWarning.value = ''
  showDeleteModal.value = false
  formError.value = ''
}

/** The POST body for a new account. */
function createPayload(f: AccountForm): AccountRequest {
  if (f.type === 'LOAN') {
    // The server starts a loan's balance at −loanAmount.
    return {
      name: f.name,
      type: f.type,
      currency: f.currency,
      loanAmount: f.loanAmount,
      loanStartDate: f.loanStartDate,
      monthlyPayment: isEmptyNumber(f.monthlyPayment) ? undefined : f.monthlyPayment,
      paymentDueDay: isEmptyNumber(f.paymentDueDay) ? undefined : f.paymentDueDay,
    }
  }
  const credit = f.type === 'CREDIT'
  return {
    name: f.name,
    type: f.type,
    currency: f.currency,
    creditLimit: credit ? f.creditLimit : undefined,
    paymentDueDay: credit ? f.paymentDueDay : undefined,
    closingDay: credit ? f.closingDay : undefined,
    // Credit balances are stored negative (owed); on create the user enters the owed amount as a positive number.
    currentBalance: credit ? -(f.currentBalance ?? 0) : f.currentBalance,
  }
}

/** A day of the month, 1–31: a whole number (the input accepts decimals like 15.5, which the server rejects). */
function isDayOfMonth(n: number | undefined): boolean {
  return Number.isInteger(n) && n! >= 1 && n! <= 31
}

/** Validation of a loan's fields; '' when they are fine. A loan's balance is not entered (it follows its payments). */
function loanFormError(f: AccountForm, orig: AccountForm | null): string {
  if (f.loanAmount == null) return 'Loan amount is required'
  if (Number.isNaN(f.loanAmount)) return 'Loan amount is not a valid amount'
  if (f.loanAmount <= 0) return 'Loan amount must be more than 0'
  if (!f.loanStartDate) return 'Start date is required'
  // AmountInput gives NaN for text that doesn't parse: an error, not an empty field (isEmptyNumber counts NaN as empty).
  if (Number.isNaN(f.monthlyPayment)) return 'Monthly payment is not a valid amount'
  if (isEmptyNumber(f.monthlyPayment)) {
    // The server keeps the stored value for a missing one (PATCH null = keep), so clearing would silently do nothing.
    if (orig && !isEmptyNumber(orig.monthlyPayment)) return 'Monthly payment can be changed but not removed'
  } else if (Number(f.monthlyPayment) <= 0) {
    return 'Monthly payment must be more than 0'
  }
  const due = f.paymentDueDay
  if (isEmptyNumber(due)) {
    if (orig && !isEmptyNumber(orig.paymentDueDay)) return 'Payment due day can be changed but not removed'
  } else if (!isDayOfMonth(due)) {
    return 'Payment due day must be a whole number between 1 and 31'
  }
  return ''
}

async function submitAccount() {
  if (form.value.type === 'LOAN') {
    formError.value = loanFormError(form.value, editingAccountId.value ? originalForm.value : null)
    if (formError.value) return
  }
  const bal = form.value.currentBalance
  if (form.value.type !== 'LOAN' && bal == null) {
    formError.value = 'Current balance is required'
    return
  }
  if (form.value.type !== 'LOAN' && Number.isNaN(bal)) {
    formError.value = 'Current balance is not a valid amount'
    return
  }
  if (form.value.type === 'CREDIT') {
    const lim = form.value.creditLimit
    if (lim == null) {
      formError.value = 'Credit limit is required'
      return
    }
    if (Number.isNaN(lim)) {
      formError.value = 'Credit limit is not a valid amount'
      return
    }
    const due = form.value.paymentDueDay
    if (!isDayOfMonth(due)) {
      formError.value = 'Payment due day must be a whole number between 1 and 31'
      return
    }
    const d = form.value.closingDay
    if (!isDayOfMonth(d)) {
      formError.value = 'Closing day must be a whole number between 1 and 31'
      return
    }
  }
  submitting.value = true
  formError.value = ''
  try {
    const id = editingAccountId.value
    const orig = originalForm.value
    if (id && orig) {
      const patch = buildPatch(form.value, orig)
      if (Object.keys(patch).length > 0) await updateAccount(id, patch)
    } else {
      await createAccount(createPayload(form.value))
    }
    form.value = newAccountForm()
    editingAccountId.value = null
    selectedAccountId.value = null
    originalForm.value = null
    refreshWarning.value = ''
    showForm.value = false
    await load()
  } catch (e) {
    formError.value = e instanceof Error ? e.message : 'Failed to save'
  } finally {
    submitting.value = false
  }
}

function openDeleteAccountModal() {
  const id = editingAccountId.value
  if (!id) return
  deleteError.value = ''
  deleteBillCount.value = null
  showDeleteModal.value = true
  countBillsPaidFrom(id)
}

/** Counts the bills paid from the account for the delete warning; a failure only leaves the warning out (logged). */
async function countBillsPaidFrom(accountId: string) {
  try {
    const bills = await listBills()
    // The modal may have moved on to another account meanwhile.
    if (editingAccountId.value === accountId) {
      deleteBillCount.value = bills.filter((b) => b.accountId === accountId).length
    }
  } catch (e) {
    console.error('Could not load the bills for the delete warning', e)
  }
}

async function confirmDeleteAccount(hide: (trigger?: string) => void) {
  const id = editingAccountId.value
  if (!id) {
    hide('cancel')
    return
  }
  deleting.value = true
  deleteError.value = ''
  try {
    await deleteAccount(id)
    hide('ok')
    form.value = newAccountForm()
    closeAccountForm()
    await load()
  } catch (e) {
    deleteError.value = e instanceof Error ? e.message : 'Failed to delete'
  } finally {
    deleting.value = false
  }
}
</script>

<template>
  <div class="accounts-page">
    <div
      class="d-flex justify-content-between flex-wrap flex-md-nowrap align-items-center pb-2 mb-3 border-bottom gap-2"
    >
      <h1 class="h2 mb-0">Accounts</h1>
      <BButton variant="primary" @click="openAddForm">Add account</BButton>
    </div>

    <ErrorAlert v-model="error" class="mb-3" />

    <template v-if="loading">
      <p class="text-muted">Loading…</p>
    </template>
    <template v-else>
      <template v-if="!accounts.length">
        <p class="text-muted">No accounts.</p>
      </template>
      <template v-else>
        <section class="mb-4">
          <h2 class="h4" :class="{ 'mb-0': creditSort.key === 'needsAttention' && creditAccounts.length }">
            Credit accounts
          </h2>
          <p v-if="creditSort.key === 'needsAttention' && creditAccounts.length" class="text-muted small mb-2">
            Sorted by urgency, then nearest payment / closing date
          </p>
          <div v-if="creditAccounts.length" class="table-responsive">
            <table class="table table-striped table-sm table-hover align-middle text-center">
              <thead>
                <tr>
                  <th scope="col" :aria-sort="ariaSortFor(creditSort.key, 'name', creditSort.dir)">
                    <button type="button" class="sortable-th" @click="toggleCreditSort('name')">
                      Name
                      <span v-if="creditSort.key === 'name'" class="sort-indicator" aria-hidden="true">
                        {{ creditSort.dir === 'asc' ? '▲' : '▼' }}
                      </span>
                    </button>
                  </th>
                  <th scope="col" :aria-sort="ariaSortFor(creditSort.key, 'currentBalance', creditSort.dir)">
                    <button type="button" class="sortable-th" @click="toggleCreditSort('currentBalance')">
                      Current
                      <span v-if="creditSort.key === 'currentBalance'" class="sort-indicator" aria-hidden="true">
                        {{ creditSort.dir === 'asc' ? '▲' : '▼' }}
                      </span>
                    </button>
                  </th>
                  <th scope="col" :aria-sort="ariaSortFor(creditSort.key, 'pending', creditSort.dir)">
                    <button type="button" class="sortable-th" @click="toggleCreditSort('pending')">
                      Pending
                      <span v-if="creditSort.key === 'pending'" class="sort-indicator" aria-hidden="true">
                        {{ creditSort.dir === 'asc' ? '▲' : '▼' }}
                      </span>
                    </button>
                  </th>
                  <th scope="col" :aria-sort="ariaSortFor(creditSort.key, 'utilization', creditSort.dir)">
                    <button type="button" class="sortable-th" @click="toggleCreditSort('utilization')">
                      Utilization
                      <span v-if="creditSort.key === 'utilization'" class="sort-indicator" aria-hidden="true">
                        {{ creditSort.dir === 'asc' ? '▲' : '▼' }}
                      </span>
                    </button>
                  </th>
                  <th
                    scope="col"
                    colspan="2"
                    :aria-sort="ariaSortFor(creditSort.key, 'remaining', creditSort.dir)"
                    title="Left to pay on the latest statement"
                  >
                    <button type="button" class="sortable-th" @click="toggleCreditSort('remaining')">
                      Remaining
                      <span v-if="creditSort.key === 'remaining'" class="sort-indicator" aria-hidden="true">
                        {{ creditSort.dir === 'asc' ? '▲' : '▼' }}
                      </span>
                    </button>
                  </th>
                  <th scope="col" :aria-sort="ariaSortFor(creditSort.key, 'paymentDueDay', creditSort.dir)">
                    <button type="button" class="sortable-th" @click="toggleCreditSort('paymentDueDay')">
                      Payment
                      <span v-if="creditSort.key === 'paymentDueDay'" class="sort-indicator" aria-hidden="true">
                        {{ creditSort.dir === 'asc' ? '▲' : '▼' }}
                      </span>
                    </button>
                  </th>
                  <th scope="col" :aria-sort="ariaSortFor(creditSort.key, 'closingDay', creditSort.dir)">
                    <button type="button" class="sortable-th" @click="toggleCreditSort('closingDay')">
                      Closing
                      <span v-if="creditSort.key === 'closingDay'" class="sort-indicator" aria-hidden="true">
                        {{ creditSort.dir === 'asc' ? '▲' : '▼' }}
                      </span>
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="a in sortedCreditAccounts"
                  :key="a.id"
                  class="account-table-row"
                  :class="{ 'table-active': selectedAccountId === a.id }"
                  title="Show transactions"
                  @click="showTransactions(a)"
                >
                  <td>{{ a.name }}</td>
                  <td><SignedAmount :value="a.currentBalance" :currency="a.currency" /></td>
                  <td>
                    <SignedAmount
                      :value="pendingAmount(a)"
                      :currency="a.currency"
                      negative-label="expense"
                      positive-label="income / refund"
                      :hint="withPendingHint(a.currentBalance, a.pendingTotal, a.currency)"
                    />
                  </td>
                  <td :class="utilizationClass(creditUtilization(a))">{{ utilizationCell(creditUtilization(a)) }}</td>
                  <td class="text-end" :class="remainingUrgencyClass(a)" :title="statementHint(a)">
                    {{ remainingCell(a) }}
                  </td>
                  <td class="text-start" :title="statementHint(a)"><StatementStatusBadges :account="a" /></td>
                  <td :class="paymentDueUrgencyClass(a)" :title="dueDaysLeft(a)">{{ dueCell(a, isNarrowViewport) }}</td>
                  <td :class="closingUrgencyClass(a)" :title="closingDaysLeft(a)">
                    {{ closingCell(a, isNarrowViewport) }}
                  </td>
                </tr>
                <tr class="fw-semibold table-group-divider">
                  <th scope="row">Total</th>
                  <td><SignedAmount :value="creditCurrentBalanceTotal" :currency="creditTotalCurrency" /></td>
                  <td>
                    <SignedAmount
                      :value="creditPendingTotal"
                      :currency="creditTotalCurrency"
                      negative-label="expense"
                      positive-label="income / refund"
                      :hint="withPendingHint(creditCurrentBalanceTotal, creditPendingTotal, creditTotalCurrency)"
                    />
                  </td>
                  <td v-if="creditUtilizationTotal.size > 1">
                    <div v-for="line in creditUtilizationTotalLines" :key="line.text" :class="line.cls">
                      {{ line.text }}
                    </div>
                  </td>
                  <td v-else :class="utilizationClass(creditUtilizationTotalSingle)">
                    {{ utilizationCell(creditUtilizationTotalSingle) }}
                  </td>
                  <td class="text-end">{{ formatMoney(creditRemainingTotal, creditTotalCurrency) }}</td>
                  <td></td>
                  <td></td>
                  <td></td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-else class="text-muted">No credit accounts.</p>
        </section>

        <section v-if="loanAccounts.length" class="mb-4">
          <h2 class="h4">Loans</h2>
          <div class="table-responsive">
            <table class="table table-striped table-sm table-hover align-middle text-center loans-table">
              <thead>
                <tr>
                  <th scope="col" :aria-sort="ariaSortFor(loanSort.key, 'name', loanSort.dir)">
                    <button type="button" class="sortable-th" @click="toggleLoanSort('name')">
                      Name
                      <span v-if="loanSort.key === 'name'" class="sort-indicator" aria-hidden="true">
                        {{ loanSort.dir === 'asc' ? '▲' : '▼' }}
                      </span>
                    </button>
                  </th>
                  <th scope="col" :aria-sort="ariaSortFor(loanSort.key, 'remaining', loanSort.dir)">
                    <button type="button" class="sortable-th" @click="toggleLoanSort('remaining')">
                      Remaining
                      <span v-if="loanSort.key === 'remaining'" class="sort-indicator" aria-hidden="true">
                        {{ loanSort.dir === 'asc' ? '▲' : '▼' }}
                      </span>
                    </button>
                  </th>
                  <th scope="col" :aria-sort="ariaSortFor(loanSort.key, 'paidPercent', loanSort.dir)">
                    <button type="button" class="sortable-th" @click="toggleLoanSort('paidPercent')">
                      Paid
                      <span v-if="loanSort.key === 'paidPercent'" class="sort-indicator" aria-hidden="true">
                        {{ loanSort.dir === 'asc' ? '▲' : '▼' }}
                      </span>
                    </button>
                  </th>
                  <th scope="col" :aria-sort="ariaSortFor(loanSort.key, 'principalPaid', loanSort.dir)">
                    <button type="button" class="sortable-th" @click="toggleLoanSort('principalPaid')">
                      Principal paid
                      <span v-if="loanSort.key === 'principalPaid'" class="sort-indicator" aria-hidden="true">
                        {{ loanSort.dir === 'asc' ? '▲' : '▼' }}
                      </span>
                    </button>
                  </th>
                  <th scope="col" :aria-sort="ariaSortFor(loanSort.key, 'interestPaid', loanSort.dir)">
                    <button type="button" class="sortable-th" @click="toggleLoanSort('interestPaid')">
                      Interest paid
                      <span v-if="loanSort.key === 'interestPaid'" class="sort-indicator" aria-hidden="true">
                        {{ loanSort.dir === 'asc' ? '▲' : '▼' }}
                      </span>
                    </button>
                  </th>
                  <th scope="col" :aria-sort="ariaSortFor(loanSort.key, 'paymentDueDay', loanSort.dir)">
                    <button type="button" class="sortable-th" @click="toggleLoanSort('paymentDueDay')">
                      Next payment
                      <span v-if="loanSort.key === 'paymentDueDay'" class="sort-indicator" aria-hidden="true">
                        {{ loanSort.dir === 'asc' ? '▲' : '▼' }}
                      </span>
                    </button>
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="a in sortedLoanAccounts"
                  :key="a.id"
                  class="account-table-row"
                  :class="{ 'table-active': selectedAccountId === a.id }"
                  title="Show payments"
                  @click="showTransactions(a)"
                >
                  <td>{{ a.name }}</td>
                  <td class="text-end">{{ formatMoney(loanRemaining(a), a.currency) }}</td>
                  <td>
                    <div class="d-flex align-items-center gap-2">
                      <div
                        class="progress flex-grow-1 loan-progress"
                        role="progressbar"
                        :aria-label="`${a.name} paid off`"
                        :aria-valuenow="loanPaidPercent(a) ?? 0"
                        aria-valuemin="0"
                        aria-valuemax="100"
                      >
                        <div class="progress-bar bg-success" :style="{ width: `${loanPaidPercent(a) ?? 0}%` }"></div>
                      </div>
                      <span class="text-nowrap">{{ formatPercent(loanPaidPercent(a)) }}</span>
                    </div>
                  </td>
                  <td class="text-end">{{ formatMoney(a.loanPrincipalPaid ?? undefined, a.currency) }}</td>
                  <td class="text-end">{{ formatMoney(a.loanInterestPaid ?? undefined, a.currency) }}</td>
                  <td
                    :class="loanNextPaymentUrgencyClass(nextLoanPayment(a))"
                    :title="loanNextPaymentDaysLeft(nextLoanPayment(a))"
                  >
                    {{ loanNextPaymentCell(nextLoanPayment(a), isNarrowViewport) }}
                  </td>
                </tr>
                <tr v-if="loanTotals" class="fw-semibold table-group-divider">
                  <th scope="row">Total</th>
                  <td class="text-end">{{ formatMoney(loanTotals.remaining, loanTotals.currency) }}</td>
                  <td>{{ formatPercent(loanTotals.paidPercent) }}</td>
                  <td class="text-end">{{ formatMoney(loanTotals.principal, loanTotals.currency) }}</td>
                  <td class="text-end">{{ formatMoney(loanTotals.interest, loanTotals.currency) }}</td>
                  <td></td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <div class="cash-savings-layout mb-4">
          <section class="cash-checking">
            <h2 class="h4">Checking &amp; cash</h2>
            <div v-if="checkingAndCashAccounts.length" class="table-responsive account-compact-table-wrap">
              <table class="table table-striped table-sm table-hover align-middle text-center">
                <thead>
                  <tr>
                    <th scope="col" :aria-sort="ariaSortFor(checkingSort.key, 'name', checkingSort.dir)">
                      <button type="button" class="sortable-th" @click="toggleCheckingSort('name')">
                        Name
                        <span v-if="checkingSort.key === 'name'" class="sort-indicator" aria-hidden="true">
                          {{ checkingSort.dir === 'asc' ? '▲' : '▼' }}
                        </span>
                      </button>
                    </th>
                    <th scope="col" :aria-sort="ariaSortFor(checkingSort.key, 'currentBalance', checkingSort.dir)">
                      <button type="button" class="sortable-th" @click="toggleCheckingSort('currentBalance')">
                        Current
                        <span v-if="checkingSort.key === 'currentBalance'" class="sort-indicator" aria-hidden="true">
                          {{ checkingSort.dir === 'asc' ? '▲' : '▼' }}
                        </span>
                      </button>
                    </th>
                    <th scope="col" :aria-sort="ariaSortFor(checkingSort.key, 'pending', checkingSort.dir)">
                      <button type="button" class="sortable-th" @click="toggleCheckingSort('pending')">
                        Pending
                        <span v-if="checkingSort.key === 'pending'" class="sort-indicator" aria-hidden="true">
                          {{ checkingSort.dir === 'asc' ? '▲' : '▼' }}
                        </span>
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="a in sortedCheckingAndCashAccounts"
                    :key="a.id"
                    class="account-table-row"
                    :class="{ 'table-active': selectedAccountId === a.id }"
                    title="Show transactions"
                    @click="showTransactions(a)"
                  >
                    <td>{{ a.name }}</td>
                    <td><SignedAmount :value="a.currentBalance" :currency="a.currency" /></td>
                    <td>
                      <SignedAmount
                        :value="pendingAmount(a)"
                        :currency="a.currency"
                        negative-label="expense"
                        positive-label="income / refund"
                        :hint="withPendingHint(a.currentBalance, a.pendingTotal, a.currency)"
                      />
                    </td>
                  </tr>
                  <tr class="fw-semibold table-group-divider">
                    <th scope="row">Total</th>
                    <td><SignedAmount :value="checkingCurrentBalanceTotal" :currency="checkingTotalCurrency" /></td>
                    <td>
                      <SignedAmount
                        :value="checkingPendingTotal"
                        :currency="checkingTotalCurrency"
                        negative-label="expense"
                        positive-label="income / refund"
                        :hint="
                          withPendingHint(checkingCurrentBalanceTotal, checkingPendingTotal, checkingTotalCurrency)
                        "
                      />
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p v-else class="text-muted">No checking or cash accounts.</p>
          </section>
          <div class="cash-calendar">
            <AccountCalendarCard
              :accounts="activeAccounts"
              :loan-last-payment-dates="loanLastPaymentDates"
              :bills="bills"
            />
          </div>
          <section class="cash-savings">
            <h2 class="h4">Savings</h2>
            <div v-if="savingsAccounts.length" class="table-responsive account-compact-table-wrap">
              <table class="table table-striped table-sm table-hover align-middle text-center">
                <thead>
                  <tr>
                    <th scope="col" :aria-sort="ariaSortFor(savingsSort.key, 'name', savingsSort.dir)">
                      <button type="button" class="sortable-th" @click="toggleSavingsSort('name')">
                        Name
                        <span v-if="savingsSort.key === 'name'" class="sort-indicator" aria-hidden="true">
                          {{ savingsSort.dir === 'asc' ? '▲' : '▼' }}
                        </span>
                      </button>
                    </th>
                    <th scope="col" :aria-sort="ariaSortFor(savingsSort.key, 'currentBalance', savingsSort.dir)">
                      <button type="button" class="sortable-th" @click="toggleSavingsSort('currentBalance')">
                        Current
                        <span v-if="savingsSort.key === 'currentBalance'" class="sort-indicator" aria-hidden="true">
                          {{ savingsSort.dir === 'asc' ? '▲' : '▼' }}
                        </span>
                      </button>
                    </th>
                    <th scope="col" :aria-sort="ariaSortFor(savingsSort.key, 'pending', savingsSort.dir)">
                      <button type="button" class="sortable-th" @click="toggleSavingsSort('pending')">
                        Pending
                        <span v-if="savingsSort.key === 'pending'" class="sort-indicator" aria-hidden="true">
                          {{ savingsSort.dir === 'asc' ? '▲' : '▼' }}
                        </span>
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="a in sortedSavingsAccounts"
                    :key="a.id"
                    class="account-table-row"
                    :class="{ 'table-active': selectedAccountId === a.id }"
                    title="Show transactions"
                    @click="showTransactions(a)"
                  >
                    <td>{{ a.name }}</td>
                    <td><SignedAmount :value="a.currentBalance" :currency="a.currency" /></td>
                    <td>
                      <SignedAmount
                        :value="pendingAmount(a)"
                        :currency="a.currency"
                        negative-label="expense"
                        positive-label="income / refund"
                        :hint="withPendingHint(a.currentBalance, a.pendingTotal, a.currency)"
                      />
                    </td>
                  </tr>
                  <tr class="fw-semibold table-group-divider">
                    <th scope="row">Total</th>
                    <td><SignedAmount :value="savingsCurrentBalanceTotal" :currency="savingsTotalCurrency" /></td>
                    <td>
                      <SignedAmount
                        :value="savingsPendingTotal"
                        :currency="savingsTotalCurrency"
                        negative-label="expense"
                        positive-label="income / refund"
                        :hint="withPendingHint(savingsCurrentBalanceTotal, savingsPendingTotal, savingsTotalCurrency)"
                      />
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p v-else class="text-muted">No savings accounts.</p>
          </section>
        </div>
      </template>

      <section v-if="showForm" id="account-form" class="card border mb-4">
        <div class="card-body">
          <h2 class="h5 card-title">{{ editingAccountId ? 'Edit account' : 'New account' }}</h2>
          <BForm class="account-form" @submit.prevent="submitAccount">
            <p v-if="refreshing" class="text-muted small mb-3" role="status">
              <BSpinner small class="me-1" /> Loading latest values…
            </p>
            <BAlert :model-value="!!refreshWarning" variant="warning" class="mb-3">{{ refreshWarning }}</BAlert>
            <fieldset :disabled="refreshing">
              <BFormGroup label="Type" label-for="acc-type" class="mb-3">
                <select id="acc-type" v-model="form.type" class="form-select" :disabled="!!editingAccountId" required>
                  <option value="CREDIT">Credit</option>
                  <option value="CHECKING">Checking</option>
                  <option value="CASH">Cash</option>
                  <option value="SAVINGS">Savings</option>
                  <option value="LOAN">Loan</option>
                </select>
                <div v-if="editingAccountId && form.type === 'LOAN'" class="form-text">
                  A loan stays a loan: its balance follows its payments.
                </div>
              </BFormGroup>
              <BFormGroup label="Name" label-for="acc-name" class="mb-3">
                <BFormInput id="acc-name" v-model="form.name" required />
              </BFormGroup>
              <BFormGroup label="Currency (3 letters)" label-for="acc-currency" class="mb-3">
                <BFormInput id="acc-currency" v-model="form.currency" maxlength="3" required />
              </BFormGroup>
              <template v-if="form.type === 'LOAN'">
                <BFormGroup label="Loan amount *" label-for="acc-loan-amount" class="mb-3">
                  <AmountInput
                    id="acc-loan-amount"
                    v-model="form.loanAmount"
                    :currency="form.currency"
                    required
                    class="form-control"
                  />
                  <div class="form-text">
                    {{
                      editingAccountId
                        ? 'Changing it moves what is left to pay by the difference.'
                        : 'The amount borrowed; what is left to pay starts at this amount.'
                    }}
                  </div>
                </BFormGroup>
                <BFormGroup label="Start date *" label-for="acc-loan-start" class="mb-3">
                  <DateInput
                    id="acc-loan-start"
                    v-model="form.loanStartDate"
                    label="Start date"
                    required
                    :disabled="refreshing"
                  />
                </BFormGroup>
                <BFormGroup label="Monthly payment" label-for="acc-loan-monthly" class="mb-3">
                  <AmountInput
                    id="acc-loan-monthly"
                    v-model="form.monthlyPayment"
                    :currency="form.currency"
                    class="form-control"
                  />
                  <div class="form-text">Prefills new payments.</div>
                </BFormGroup>
                <BFormGroup label="Payment due date (day 1–31)" label-for="acc-loan-due" class="mb-3">
                  <input
                    id="acc-loan-due"
                    v-model.number="form.paymentDueDay"
                    type="number"
                    min="1"
                    max="31"
                    placeholder="e.g. 16"
                    class="form-control"
                  />
                </BFormGroup>
              </template>
              <BFormGroup v-else label="Current balance *" label-for="acc-balance" class="mb-3">
                <AmountInput
                  id="acc-balance"
                  v-model="form.currentBalance"
                  :currency="form.currency"
                  required
                  class="form-control"
                />
                <div v-if="form.type === 'CREDIT' && !editingAccountId" class="form-text">
                  Enter the amount you owe (e.g. 200 = you owe 200).
                </div>
                <div v-else-if="form.type === 'CREDIT'" class="form-text">
                  Owed amounts are negative (e.g. -200 = you owe 200).
                </div>
              </BFormGroup>
              <BFormGroup v-if="form.type === 'CREDIT'" label="Credit limit *" label-for="acc-limit" class="mb-3">
                <AmountInput
                  id="acc-limit"
                  v-model="form.creditLimit"
                  :currency="form.currency"
                  required
                  class="form-control"
                />
              </BFormGroup>
              <BFormGroup
                v-if="form.type === 'CREDIT'"
                label="Payment due date (day 1–31) *"
                label-for="acc-due"
                class="mb-3"
              >
                <input
                  id="acc-due"
                  v-model.number="form.paymentDueDay"
                  type="number"
                  min="1"
                  max="31"
                  required
                  placeholder="e.g. 15"
                  class="form-control"
                />
              </BFormGroup>
              <BFormGroup
                v-if="form.type === 'CREDIT'"
                label="Closing day (1–31) *"
                label-for="acc-closing"
                class="mb-3"
              >
                <input
                  id="acc-closing"
                  v-model.number="form.closingDay"
                  type="number"
                  min="1"
                  max="31"
                  required
                  placeholder="e.g. 15"
                  class="form-control"
                />
              </BFormGroup>
            </fieldset>
            <ErrorAlert v-model="formError" class="mb-3" />
            <div class="d-flex justify-content-between align-items-center gap-2 account-form-actions">
              <div class="d-flex gap-2">
                <BButton type="submit" variant="primary" :disabled="submitting || deleting || refreshing">
                  {{ submitting ? 'Saving…' : 'Save' }}
                </BButton>
                <BButton
                  type="button"
                  variant="outline-secondary"
                  :disabled="submitting || deleting"
                  @click="closeAccountForm"
                >
                  Cancel
                </BButton>
              </div>
              <BButton
                v-if="editingAccountId"
                type="button"
                variant="outline-danger"
                :disabled="submitting || deleting"
                @click="openDeleteAccountModal"
              >
                Delete
              </BButton>
            </div>
          </BForm>
        </div>
      </section>
    </template>

    <BModal
      id="account-delete-modal"
      v-model="showDeleteModal"
      title="Confirm Deletion"
      centered
      header-bg-variant="danger"
      header-text-variant="white"
      header-close-class="btn-close-white"
    >
      <p class="mb-0">Are you sure you want to delete this account? This action cannot be undone.</p>
      <BAlert v-if="deleteBillCount" :model-value="true" variant="warning" class="mt-3 mb-0 delete-bills-warning">
        {{ deleteBillCount }} {{ deleteBillCount === 1 ? 'bill' : 'bills' }} will lose
        {{ deleteBillCount === 1 ? 'its' : 'their' }}
        paying account.
      </BAlert>
      <ErrorAlert v-model="deleteError" class="mt-3 mb-0" />
      <template #footer="{ hide }">
        <BButton variant="secondary" :disabled="deleting" @click="hide('cancel')"> Cancel </BButton>
        <BButton variant="danger" :disabled="deleting" @click="confirmDeleteAccount(hide)">
          {{ deleting ? 'Deleting…' : 'Delete' }}
        </BButton>
      </template>
    </BModal>
  </div>
</template>

<style scoped>
.accounts-page {
  width: 100%;
}
.account-form {
  max-width: 28rem;
}
.sortable-th {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.25rem;
  width: 100%;
  padding: 0;
  border: none;
  background: none;
  font: inherit;
  text-align: center;
  color: inherit;
  cursor: pointer;
  user-select: none;
}
.sortable-th:hover {
  text-decoration: underline;
}
.sort-indicator {
  font-size: 0.65em;
  opacity: 0.85;
}
.account-table-row {
  cursor: pointer;
}
.loan-progress {
  min-width: 4rem;
  height: 0.5rem;
}
.account-compact-table-wrap {
  max-width: min(28rem, 100%);
}
/* Checking & cash, calendar, savings: stacked on narrow screens; on wide ones the calendar sits right of both tables
   (spanning their rows), so it never pushes Savings down and stays next to the 28rem-wide tables. */
.cash-savings-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  row-gap: 1.5rem;
}
.cash-calendar {
  justify-self: start;
  max-width: 100%;
}
@media (min-width: 992px) {
  .cash-savings-layout {
    grid-template-columns: minmax(0, 28rem) auto;
    grid-template-rows: auto 1fr;
    column-gap: 2rem;
    align-items: start;
  }
  .cash-checking {
    grid-area: 1 / 1;
  }
  .cash-savings {
    grid-area: 2 / 1;
  }
  .cash-calendar {
    grid-area: 1 / 2 / 3 / 3;
  }
}
</style>
