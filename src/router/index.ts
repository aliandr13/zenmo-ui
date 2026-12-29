import { createRouter, createWebHistory } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { AuthExpiredError, NetworkError, getAccessToken, setAuthFailureHandler } from '@/api/client'
import { authOptions } from '@/composables/authOptions'
import type { UnavailableReason } from '@/composables/unavailableReason'

declare module 'vue-router' {
  interface RouteMeta {
    /** Reachable without a session (login, register, links from emails). */
    public?: boolean
    /** Needs a session; the guard restores it from the refresh cookie or redirects to login. */
    requiresAuth?: boolean
  }
}

const router = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/login',
      name: 'Login',
      component: () => import('@/views/LoginView.vue'),
      meta: { public: true },
    },
    {
      path: '/register',
      name: 'Register',
      component: () => import('@/views/RegisterView.vue'),
      meta: { public: true },
      beforeEnter: async () => (await authOptions()).registrationEnabled || { name: 'Login' },
    },
    {
      // From the confirmation email, `#token=…`. Public: the link may be opened on another device.
      path: '/confirm-email',
      name: 'ConfirmEmail',
      component: () => import('@/views/ConfirmEmailView.vue'),
      meta: { public: true },
    },
    {
      path: '/forgot-password',
      name: 'ForgotPassword',
      component: () => import('@/views/ForgotPasswordView.vue'),
      meta: { public: true },
    },
    {
      // From the password reset email, `#token=…`
      path: '/reset-password',
      name: 'ResetPassword',
      component: () => import('@/views/ResetPasswordView.vue'),
      meta: { public: true },
    },
    {
      // A page reload could not restore the session because the API is unreachable or failed (not logged out).
      path: '/unavailable',
      name: 'Unavailable',
      component: () => import('@/views/ServerUnavailableView.vue'),
      meta: { public: true },
    },
    {
      path: '/',
      component: () => import('@/components/AppLayout.vue'),
      meta: { requiresAuth: true },
      children: [
        { path: '', name: 'Dashboard', component: () => import('@/views/DashboardView.vue') },
        { path: 'accounts', name: 'Accounts', component: () => import('@/views/AccountsView.vue') },
        { path: 'transactions', name: 'Transactions', component: () => import('@/views/TransactionsView.vue') },
        { path: 'bills', name: 'Bills', component: () => import('@/views/BillsView.vue') },
        { path: 'categories', name: 'Categories', component: () => import('@/views/CategoriesView.vue') },
      ],
    },
    // Unknown URL: go to the dashboard (the guard sends logged-out users on to login).
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})

/**
 * True while the guard below awaits the API; it then handles a failed session itself. Both flags are global: any
 * request that hits an expired session while the guard is pending sets the next one, not only the guard's own. That
 * is still right, since the session (one refresh cookie) really ended.
 */
let guardPending = false
/** Set by the auth-failure handler while the guard is pending: a request ended the session, so go to login. */
let sessionEndedInGuard = false

router.beforeEach(async (to) => {
  if (to.meta.public || !to.meta.requiresAuth) return true

  const auth = useAuthStore()
  const toLogin = { name: 'Login', query: { redirect: to.fullPath } }
  guardPending = true
  sessionEndedInGuard = false
  try {
    // No access token in memory (first load / page reload): try the HttpOnly refresh cookie.
    if (!getAccessToken()) {
      return (await auth.restoreSession()) ? true : toLogin
    }
    if (!auth.user) await auth.fetchUser()
    return true
  } catch (e) {
    // Only a rejected refresh token ends the session. Anything else (API down, proxy 502, a 500) may leave it
    // valid: show Retry, which re-runs this guard for the same page.
    // A request that hit an expired session (e.g. fetchUser, or another request meanwhile) fails with a plain error
    // after the handler ran.
    if (e instanceof AuthExpiredError || sessionEndedInGuard) return toLogin
    // Only a fixed code goes into the URL: the page shows a fixed text for it, never a server response or a message
    // from a crafted link. The detail stays in the console.
    const reason: UnavailableReason = e instanceof NetworkError ? 'network' : 'server'
    if (reason === 'server') console.error('Session restore failed', e)
    return { name: 'Unavailable', query: { redirect: to.fullPath, reason } }
  } finally {
    guardPending = false
  }
})

// A request failed because the session could not be refreshed: drop local state and go to login.
setAuthFailureHandler(() => {
  useAuthStore().sessionExpired()
  // The session ended while the guard is pending (its own request or any other): the guard redirects to login with
  // the target page. Pushing here would cancel that navigation and replace the redirect with the previous route
  // (on reload: "/").
  if (guardPending) {
    sessionEndedInGuard = true
    return
  }
  const current = router.currentRoute.value
  if (!current.meta.public) {
    router.push({ name: 'Login', query: { redirect: current.fullPath } })
  }
})

export default router
