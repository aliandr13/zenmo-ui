<script setup lang="ts">
/**
 * Shown when a page reload could not restore the session because the API is unreachable or failed. The session may
 * still be valid, so the user is not logged out: Retry navigates to the original page again, which re-runs the
 * router guard (back here if the API is still down).
 */
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { BButton, BSpinner } from 'bootstrap-vue-next'
import AuthLayout from '@/components/AuthLayout.vue'
import { NetworkError } from '@/api/client'

const route = useRoute()
const router = useRouter()

/** Only same-app paths: a crafted `?redirect=https://…` must not send the user to another site. */
const redirect = computed(() => {
  const r = route.query.redirect
  return typeof r === 'string' && r.startsWith('/') && !r.startsWith('//') ? r : '/'
})

const message = computed(() => {
  const r = route.query.reason
  return typeof r === 'string' && r ? r : new NetworkError().message
})

const retrying = ref(false)

async function retry() {
  retrying.value = true
  try {
    await router.replace(redirect.value)
  } finally {
    retrying.value = false
  }
}
</script>

<template>
  <AuthLayout title="Can't connect">
    <p class="text-center text-body-secondary" data-test="message">{{ message }}</p>
    <BButton variant="primary" class="w-100" :disabled="retrying" data-test="retry" @click="retry">
      <BSpinner v-if="retrying" small class="me-1" />
      {{ retrying ? 'Retrying…' : 'Retry' }}
    </BButton>
    <template #footer>
      <router-link :to="{ name: 'Login', query: { redirect } }" class="link-secondary" data-test="login">
        Log in again
      </router-link>
    </template>
  </AuthLayout>
</template>
