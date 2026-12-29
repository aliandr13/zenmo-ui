<script setup lang="ts">
/** Opened from the password reset email (`/reset-password#token=…`, #65). Needs no session and doesn't start one. */
import { ref } from 'vue'
import { RouterLink } from 'vue-router'
import { BButton, BForm, BFormGroup, BFormInput } from 'bootstrap-vue-next'
import AuthLayout from '@/components/AuthLayout.vue'
import ErrorAlert from '@/components/ErrorAlert.vue'
import { resetPassword } from '@/api/auth'
import { ApiError } from '@/api/client'
import { newPasswordError } from '@/composables/passwordRules'
import { useLinkToken } from '@/composables/useLinkToken'

const state = ref<'noToken' | 'ready' | 'done' | 'invalid'>('noToken')
const password = ref('')
const repeated = ref('')
const loading = ref(false)
const error = ref('')

const token = useLinkToken(() => {
  state.value = 'ready'
  loading.value = false
  error.value = ''
})

async function submit() {
  error.value =
    newPasswordError(password.value) || (password.value === repeated.value ? '' : "The two passwords don't match")
  if (error.value) return
  const sent = token.value
  loading.value = true
  try {
    await resetPassword(sent, password.value)
    if (sent !== token.value) return // another link was opened meanwhile
    state.value = 'done'
    password.value = ''
    repeated.value = ''
  } catch (e) {
    if (sent !== token.value) return
    // The password was checked above, so a 400 is about the link
    if (e instanceof ApiError && e.status === 400) state.value = 'invalid'
    else error.value = e instanceof Error ? e.message : 'Could not change the password'
  } finally {
    if (sent === token.value) loading.value = false
  }
}
</script>

<template>
  <AuthLayout title="Set a new password">
    <div aria-live="polite" class="text-center">
      <p v-if="state === 'done'" data-test="done">
        Your password is changed. Log in with the new one, also on your other devices.
      </p>
      <p v-else-if="state === 'invalid'" data-test="invalid">This link is invalid, expired or already used.</p>
      <p v-else-if="state === 'noToken'" data-test="no-token">Open the link from your email again, or get a new one.</p>
    </div>
    <BForm v-if="state === 'ready'" @submit.prevent="submit">
      <BFormGroup label="New password (min 8)" label-for="reset-password" class="mb-3">
        <BFormInput
          id="reset-password"
          v-model="password"
          type="password"
          required
          autocomplete="new-password"
          minlength="8"
        />
      </BFormGroup>
      <BFormGroup label="Repeat the new password" label-for="reset-repeated" class="mb-3">
        <BFormInput id="reset-repeated" v-model="repeated" type="password" required autocomplete="new-password" />
      </BFormGroup>
      <ErrorAlert v-model="error" class="mb-3" />
      <BButton type="submit" variant="primary" class="w-100" :disabled="loading">
        {{ loading ? 'Saving…' : 'Change password' }}
      </BButton>
    </BForm>
    <RouterLink v-else-if="state === 'done'" :to="{ name: 'Login' }" class="btn btn-primary w-100" data-test="continue">
      Log in
    </RouterLink>
    <RouterLink v-else :to="{ name: 'ForgotPassword' }" class="btn btn-primary w-100" data-test="continue">
      Get a new link
    </RouterLink>
  </AuthLayout>
</template>
