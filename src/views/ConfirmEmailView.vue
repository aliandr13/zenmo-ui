<script setup lang="ts">
/**
 * Opened from the confirmation email (`/confirm-email#token=…`). Confirms only on a click: mail scanners open links, so
 * confirming on load would use the link up without the user. "Get a new link" goes to the dashboard, whose banner
 * sends one (logged-out users pass through login).
 */
import { ref } from 'vue'
import { RouterLink } from 'vue-router'
import { BButton, BSpinner } from 'bootstrap-vue-next'
import AuthLayout from '@/components/AuthLayout.vue'
import ErrorAlert from '@/components/ErrorAlert.vue'
import { ApiError } from '@/api/client'
import { verifyEmail } from '@/api/email'
import { useLinkToken } from '@/composables/useLinkToken'

const state = ref<'noToken' | 'ready' | 'confirmed' | 'invalid'>('noToken')
const loading = ref(false)
const error = ref('')

const token = useLinkToken(() => {
  state.value = 'ready'
  loading.value = false
  error.value = ''
})

async function confirm() {
  const sent = token.value
  error.value = ''
  loading.value = true
  try {
    await verifyEmail(sent)
    if (sent === token.value) state.value = 'confirmed'
  } catch (e) {
    if (sent !== token.value) return // another link was opened meanwhile
    if (e instanceof ApiError && e.status === 400) state.value = 'invalid'
    else error.value = e instanceof Error ? e.message : 'Could not confirm the address'
  } finally {
    if (sent === token.value) loading.value = false
  }
}
</script>

<template>
  <AuthLayout title="Confirm your email">
    <div aria-live="polite" class="text-center">
      <p v-if="state === 'ready'" data-test="ready">Confirm this email address for your Zenmo account.</p>
      <p v-else-if="state === 'confirmed'" data-test="confirmed">Thank you, your email address is confirmed.</p>
      <p v-else-if="state === 'invalid'" data-test="invalid">
        This link is invalid, expired or already used. If you have confirmed your address before, there is nothing more
        to do.
      </p>
      <p v-else data-test="no-token">Open the link from your email again, or get a new one.</p>
    </div>
    <template v-if="state === 'ready'">
      <ErrorAlert v-model="error" class="mb-3" />
      <BButton variant="primary" class="w-100" :disabled="loading" data-test="confirm" @click="confirm">
        <BSpinner v-if="loading" small class="me-1" />
        {{ loading ? 'Confirming…' : 'Confirm email' }}
      </BButton>
    </template>
    <RouterLink v-else :to="{ name: 'Dashboard' }" class="btn btn-primary w-100" data-test="continue">
      {{ state === 'confirmed' ? 'Continue to Zenmo' : 'Get a new link' }}
    </RouterLink>
  </AuthLayout>
</template>
