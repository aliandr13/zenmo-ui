export type AccountType = 'CHECKING' | 'CASH' | 'SAVINGS' | 'CREDIT' | 'LOAN'
export type TxnStatus = 'PENDING' | 'POSTED'

export interface AuthConfig {
  registrationEnabled: boolean
  /** The API sends email, so it can send reset links. */
  passwordResetEnabled: boolean
}

export interface RegisterRequest {
  email: string
  password: string
}

export interface LoginRequest {
  email: string
  password: string
}

export interface TokensResponse {
  accessToken: string
  refreshToken: string
}

export interface RefreshRequest {
  refreshToken: string
}

export interface CurrentUser {
  userId: string
  email: string
}

export interface EmailSettings {
  email: string
  /** The user confirmed the address with the link sent to it. */
  emailVerified: boolean
  /** The API sends email; if false, a confirmation link can't be requested (409). */
  emailEnabled: boolean
}

export interface AccountRequest {
  name: string
  type: AccountType
  currency: string
  creditLimit?: number
  paymentDueDay?: number
  closingDay?: number
  /** Ignored on create for a LOAN (its balance starts at −loanAmount); on PATCH a manual correction. */
  currentBalance?: number
  /** LOAN only (#21): required on create, > 0. A PATCH moves the balance by the difference. */
  loanAmount?: number
  /** LOAN only: `YYYY-MM-DD`, required on create; can't move past the first payment's date. */
  loanStartDate?: string
  /** LOAN only, optional, > 0: prefills the payment form. Can be changed but not cleared. */
  monthlyPayment?: number
}

/**
 * Body of `PATCH /api/accounts/{id}`: only the fields that change. A missing field keeps the stored value; present
 * fields are validated like on create.
 */
export type AccountPatchRequest = Partial<AccountRequest>

export interface AccountResponse {
  id: string
  name: string
  type: AccountType
  currency: string
  creditLimit?: number
  currentBalance?: number
  /** Balance of `lastStatement` (0 when none). Kept for older clients; the web UI reads `lastStatement`. */
  statementBalance?: number
  paymentDueDay?: number
  closingDay?: number
  archived: boolean
  createdAt: string
  /** Sum of the account's PENDING transactions (0 when none); not included in `currentBalance`. */
  pendingTotal?: number
  /** Credit card's latest statement with what is left to pay (ZEN-063); null for other types and cards without one. */
  lastStatement?: StatementResponse | null
  /** Credit card whose latest closed period (closing date before today) has no statement yet. */
  statementMissing?: boolean
  /** LOAN only (#21; null for other types). */
  loanAmount?: number | null
  loanStartDate?: string | null
  monthlyPayment?: number | null
  /** Principal of the loan's POSTED payments. */
  loanPrincipalPaid?: number | null
  /** Interest of the loan's POSTED payments. */
  loanInterestPaid?: number | null
}

/** Body of `POST` / `PUT /api/accounts/{accountId}/loan-payments[/{id}]` (#21). Dates are `YYYY-MM-DD`. */
export interface LoanPaymentRequest {
  /** Not before the loan's start date. */
  paymentDate: string
  /** Required when `status` is POSTED (not before `paymentDate`); `null` for PENDING. */
  postDate: string | null
  status: TxnStatus
  /** > 0. */
  total: number
  /** 0 ≤ interest ≤ total; principal = total − interest. */
  interest: number
  /** The paying account (same currency, not archived, not a loan); omit for past payments already in that account. */
  fromAccountId?: string
  interestCategoryId?: string
}

/** A loan payment, with the running totals of the history (pending payments included). */
export interface LoanPaymentResponse {
  id: string
  accountId: string
  paymentDate: string
  postDate?: string | null
  status: TxnStatus
  total: number
  interest: number
  /** total − interest. */
  principal: number
  /** Loan amount − principal of this and all earlier payments. */
  remaining: number
  /** That principal / loan amount × 100. */
  paidPercent: number
  /** null: no paying account, or it was deleted (see `incomplete`). */
  fromAccountId: string | null
  transferId: string | null
  interestCategoryId: string | null
  /** Paid from an account that was deleted since: can only be deleted (PUT → 409). */
  incomplete: boolean
  createdAt: string
}

/**
 * Payment status of a statement: PAID (nothing left), PARTIAL (something paid, not due yet), DUE (nothing paid, not
 * due yet), OVERDUE (due date passed, something left).
 */
export type StatementStatus = 'PAID' | 'PARTIAL' | 'DUE' | 'OVERDUE'

/** Body of `POST` / `PUT /api/accounts/{accountId}/statements[/{id}]`. Dates are `YYYY-MM-DD`. */
export interface StatementRequest {
  closingDate: string
  dueDate: string
  /** Amount billed at closing, positive when owed. */
  balance: number
}

/**
 * A closed statement period of a credit card. `paid` is the POSTED credits on the card (payments and refunds) after
 * the closing date and up to the next statement's closing date; `remaining` = balance − paid, never below 0.
 */
export interface StatementResponse {
  id: string
  accountId: string
  closingDate: string
  dueDate: string
  balance: number
  paid: number
  remaining: number
  status: StatementStatus
}

/** Prefill for a new statement: the card's balance at the end of `closingDate` (positive when owed). */
export interface StatementSuggestion {
  closingDate: string
  dueDate: string
  balance: number
}

export interface CategoryRequest {
  name: string
  parentId?: string
  color?: string
}

export interface CategoryResponse {
  id: string
  name: string
  parentId?: string
  color?: string
  createdAt: string
}

export interface TxnRequest {
  accountId: string
  categoryId?: string
  transactionDate: string
  /** Required when `status` is POSTED; send `null` for PENDING. */
  postDate: string | null
  amount: number
  currency: string
  description?: string
  merchant?: string
  status: TxnStatus
  /**
   * The bill this expense pays (#38): only with a negative amount, in the bill's currency (400 otherwise). PUT is a
   * full replace: a missing or `null` `billId` unlinks the bill.
   */
  billId?: string | null
}

export interface TxnResponse {
  id: string
  accountId: string
  categoryId?: string
  transactionDate: string
  postDate?: string
  amount: number
  currency: string
  description?: string
  merchant?: string
  status: TxnStatus
  createdAt: string
  /** Set when this row is one side of a transfer between two accounts (ZEN-054); edit it via `/api/transfers`. */
  transferId?: string | null
  /** For a transfer side: the other side's account (`null` if that account was deleted, or not a transfer). */
  counterpartAccountId?: string | null
  /**
   * Set when this row is a part of a loan payment (#21): edit it via `/api/accounts/{loan}/loan-payments`. The loan
   * is `accountId`, or `counterpartAccountId` for the paying account's outgoing leg.
   */
  loanPaymentId?: string | null
  /** The bill this expense pays (#38), or `null`. */
  billId?: string | null
}

/** Move `amount` (positive) from one account to another of the same currency (ZEN-054). */
export interface TransferRequest {
  fromAccountId: string
  toAccountId: string
  amount: number
  transactionDate: string
  /** Required when `status` is POSTED; send `null` for PENDING. */
  postDate: string | null
  description?: string
  status: TxnStatus
}

export interface TransferResponse {
  id: string
  /** `null` if that account (and so that side of the transfer) was deleted. */
  fromAccountId: string | null
  toAccountId: string | null
  outTransactionId: string | null
  inTransactionId: string | null
  amount: number
  currency: string
  transactionDate: string
  postDate?: string | null
  description?: string | null
  status: TxnStatus
  createdAt: string
}

export interface Pageable {
  page?: number
  size?: number
  sort?: string[]
}

export interface PageTxnResponse {
  content: TxnResponse[]
  totalElements: number
  totalPages: number
  size: number
  number: number
  first: boolean
  last: boolean
  empty: boolean
}

export interface TransactionsQuery {
  accountId?: string
  fromDate?: string
  toDate?: string
  page?: number
  size?: number
  sort?: string[]
}

/** Body of `POST /api/bills` and `PUT /api/bills/{id}` (#24). PUT is a full replace: send every field. */
export interface BillRequest {
  /** Required, at most 200 characters; trimmed by the server. Unique per user, ignoring case (409). */
  name: string
  /** 1–31; a day past the month's end falls on its last day. */
  dueDay: number
  /** > 0, at most 2 decimals. */
  expectedAmount: number
  /** 3 letters, stored upper-case. Must match the paying account's currency. */
  currency: string
  /** Optional paying account: not a loan, not archived (unless the bill already uses it). `null` clears it. */
  accountId?: string | null
}

/**
 * Paid state of a bill in its current cycle (#38). The cycle of a due date runs from the day after the previous due
 * date through the due date. `OVERDUE`: nothing is linked in the cycle that just ended nor since (the next payment,
 * whatever its date, settles it, late; a missed cycle is dropped once the next one ends).
 */
export type BillStatus = 'PAID' | 'DUE' | 'OVERDUE'

/** A recurring monthly bill, with its paid state computed from the linked expenses (#38). */
export interface BillResponse {
  id: string
  name: string
  dueDay: number
  expectedAmount: number
  /** Always upper-case, e.g. "USD". */
  currency: string
  /** null: no paying account, or it was deleted. */
  accountId: string | null
  /**
   * `YYYY-MM-DD` in the browser's zone; use it, don't recompute. `DUE`: today or later (due today = still upcoming);
   * `PAID`: next month's due date; `OVERDUE`: the missed due date (before today).
   */
  nextDueDate: string
  status: BillStatus
  /**
   * Sum of the linked expenses (posted and pending) dated in the current cycle, positive; a late payment for the
   * missed cycle before is not included. Non-zero only when `PAID`.
   */
  paidThisCycle: number
  /** `YYYY-MM-DD` of the newest linked expense, or `null`. */
  lastPaidDate: string | null
  createdAt: string
}
