<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import { isRegistrationOpen } from '@/composables/registrationOpen'
import AuthLayout from '@/components/AuthLayout.vue'
import { BForm, BFormGroup, BFormInput, BButton } from 'bootstrap-vue-next'
import ErrorAlert from '@/components/ErrorAlert.vue'

const router = useRouter()
const route = useRoute()
const auth = useAuthStore()

const email = ref('')
const password = ref('')
const error = ref('')
const loading = ref(false)
/** Hidden until the API answers, so the link doesn't flash when registration is closed. */
const showRegister = ref(false)

onMounted(async () => {
  showRegister.value = await isRegistrationOpen()
})

async function submit() {
  error.value = ''
  loading.value = true
  try {
    await auth.login(email.value, password.value)
    const redirect = (route.query.redirect as string) || '/'
    router.push(redirect)
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Login failed'
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <AuthLayout title="Please sign in">
    <BForm @submit.prevent="submit">
      <BFormGroup label="Email address" label-for="login-email" class="mb-3">
        <BFormInput id="login-email" v-model="email" type="email" required autocomplete="email" />
      </BFormGroup>
      <BFormGroup label="Password" label-for="login-password" class="mb-3">
        <BFormInput id="login-password" v-model="password" type="password" required autocomplete="current-password" />
      </BFormGroup>
      <ErrorAlert v-model="error" class="mb-3" />
      <BButton type="submit" variant="primary" class="w-100" :disabled="loading">
        {{ loading ? 'Signing in…' : 'Sign in' }}
      </BButton>
    </BForm>
    <template v-if="showRegister" #footer>
      Don't have an account?
      <router-link to="/register" class="link-secondary">Register</router-link>
    </template>
  </AuthLayout>
</template>
