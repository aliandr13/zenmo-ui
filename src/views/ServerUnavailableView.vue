<script setup lang="ts">
/**
 * Shown when a page reload could not restore the session because the API is unreachable or failed. The session may
 * still be valid, so the user is not logged out: Retry navigates to the original page again, which re-runs the
 * router guard (back here if the API is still down). Log out revokes the session (best effort, like iOS) and opens
 * Login.
 */
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { BButton, BSpinner } from 'bootstrap-vue-next'
import AuthLayout from '@/components/AuthLayout.vue'
import { useAuthStore } from '@/stores/auth'
import { unavailableMessage } from '@/composables/unavailableReason'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()

/** Only same-app paths: a crafted `?redirect=https://…` must not send the user to another site. */
const redirect = computed(() => {
  const r = route.query.redirect
  return typeof r === 'string' && r.startsWith('/') && !r.startsWith('//') ? r : '/'
})

const message = computed(() => unavailableMessage(route.query.reason))

const retrying = ref(false)
/** When the last Retry ended back on this page (shown, so a failed Retry visibly did something). */
const failedRetryAt = ref<Date | null>(null)
const failedRetryTime = computed(() =>
  failedRetryAt.value?.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
)

async function retry() {
  retrying.value = true
  try {
    // Still down: the guard sends us back to this same URL, a duplicate navigation that resolves quietly. Succeeded:
    // this page is gone, so setting the time is harmless.
    await router.replace(redirect.value)
    failedRetryAt.value = new Date()
  } finally {
    retrying.value = false
  }
}

const loggingOut = ref(false)

/**
 * Awaited, not fired and forgotten: a late logout response clears the refresh cookie, which would drop the session of
 * a login made in the meantime. With the API down it fails fast, and `logout()` ignores that.
 */
async function logOut() {
  loggingOut.value = true
  try {
    await auth.logout()
  } catch {
    /* best effort: the local session is cleared either way; the cookie expires on its own */
  } finally {
    loggingOut.value = false
  }
  await router.push({ name: 'Login', query: { redirect: redirect.value } })
}
</script>

<template>
  <AuthLayout title="Can't connect">
    <p class="text-center text-body-secondary" data-test="message">{{ message }}</p>
    <p class="text-center small text-body-secondary" aria-live="polite" data-test="retry-status">
      <template v-if="failedRetryTime">Still can't connect (tried at {{ failedRetryTime }}).</template>
    </p>
    <BButton variant="primary" class="w-100" :disabled="retrying || loggingOut" data-test="retry" @click="retry">
      <BSpinner v-if="retrying" small class="me-1" />
      {{ retrying ? 'Retrying…' : 'Retry' }}
    </BButton>
    <template #footer>
      <BButton
        variant="link"
        size="sm"
        class="link-secondary"
        :disabled="retrying || loggingOut"
        data-test="logout"
        @click="logOut"
      >
        {{ loggingOut ? 'Logging out…' : 'Log out' }}
      </BButton>
    </template>
  </AuthLayout>
</template>
