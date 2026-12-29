<script setup lang="ts">
/** Requests a password reset link (#65). The API doesn't tell whether the address is registered; neither does this. */
import { ref } from 'vue'
import { RouterLink } from 'vue-router'
import { BButton, BForm, BFormGroup, BFormInput } from 'bootstrap-vue-next'
import AuthLayout from '@/components/AuthLayout.vue'
import ErrorAlert from '@/components/ErrorAlert.vue'
import { forgotPassword } from '@/api/auth'

const email = ref('')
const error = ref('')
const loading = ref(false)
const sent = ref(false)

async function submit() {
  error.value = ''
  loading.value = true
  try {
    await forgotPassword(email.value)
    sent.value = true
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Could not send the link'
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <AuthLayout title="Reset your password">
    <div aria-live="polite">
      <template v-if="sent">
        <p data-test="sent" class="text-break">
          If {{ email }} has a Zenmo account, a link to set a new password is on its way. It works for 30 minutes.
        </p>
        <p class="text-muted small">
          Nothing after a few minutes? Check the spam folder, or
          <BButton variant="link" size="sm" class="p-0 align-baseline" data-test="again" @click="sent = false">
            request another link</BButton
          >.
        </p>
      </template>
    </div>
    <BForm v-if="!sent" @submit.prevent="submit">
      <BFormGroup label="Email address" label-for="forgot-email" class="mb-3">
        <BFormInput id="forgot-email" v-model="email" type="email" required autocomplete="email" />
      </BFormGroup>
      <ErrorAlert v-model="error" class="mb-3" />
      <BButton type="submit" variant="primary" class="w-100" :disabled="loading">
        {{ loading ? 'Sending…' : 'Email me a link' }}
      </BButton>
    </BForm>
    <template #footer>
      <RouterLink :to="{ name: 'Login' }">Back to login</RouterLink>
    </template>
  </AuthLayout>
</template>
