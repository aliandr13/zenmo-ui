
export type AccountType = 'CHECKING' | 'CASH' | 'SAVINGS' | 'CREDIT'
export type TxnStatus = 'PENDING' | 'POSTED'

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

export interface AccountRequest {
  name: string
  type: AccountType
  currency: string
  creditLimit?: number
  statementBalance?: number
  paymentDueDay?: number
  closingDay?: number
  currentBalance?: number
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
  statementBalance?: number
  paymentDueDay?: number
  closingDay?: number
  archived: boolean
  createdAt: string
  /** Sum of the account's PENDING transactions (0 when none); not included in `currentBalance`. */
  pendingTotal?: number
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
