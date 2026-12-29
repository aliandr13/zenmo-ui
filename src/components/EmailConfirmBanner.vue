<script setup lang="ts">
/**
 * Asks the user to confirm their email address, with a button that emails a (new) link. Hidden once confirmed, while
 * the API doesn't send email, and when the status can't be loaded. The link usually opens in another tab or on another
 * device, so the status is loaded again whenever the user comes back to this one.
 */
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { BButton } from 'bootstrap-vue-next'
import { emailSettings, sendVerificationEmail } from '@/api/email'
import type { EmailSettings } from '@/types/api'

const settings = ref<EmailSettings | null>(null)
const visible = computed(() => !!settings.value?.emailEnabled && !settings.value.emailVerified)

const sending = ref(false)
const sent = ref(false)
const error = ref('')

let loading = false

async function load() {
  if (loading) return
  loading = true
  try {
    settings.value = await emailSettings()
  } catch (e) {
    // Not worth an error on every page; the next return to the tab tries again
    console.error('Loading the email status failed', e)
  } finally {
    loading = false
  }
}

function reloadOnReturn() {
  if (document.visibilityState === 'visible' && (visible.value || !settings.value)) void load()
}

onMounted(() => {
  void load()
  // Both: switching tabs on a phone may not fire focus, and side-by-side windows never change visibility
  document.addEventListener('visibilitychange', reloadOnReturn)
  window.addEventListener('focus', reloadOnReturn)
})

onUnmounted(() => {
  document.removeEventListener('visibilitychange', reloadOnReturn)
  window.removeEventListener('focus', reloadOnReturn)
})

async function send() {
  error.value = ''
  sending.value = true
  try {
    await sendVerificationEmail()
    // The API sends nothing if the address was confirmed meanwhile; loading the status then hides the banner
    await load()
    sent.value = true
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Could not send the email'
  } finally {
    sending.value = false
  }
}
</script>

<template>
  <!-- Not BAlert: that is an assertive, focusable alert, too loud for a reminder on every page -->
  <div v-if="visible" class="alert alert-warning" role="status" data-test="email-banner">
    <div class="d-flex flex-wrap align-items-center justify-content-between gap-2">
      <span v-if="sent" class="text-break" data-test="sent">
        We sent a confirmation link to {{ settings?.email }}. Check your inbox and spam folder.
      </span>
      <span v-else class="text-break">Please confirm your email address ({{ settings?.email }}).</span>
      <!-- Stays after sending: the email may get lost, or its link expire while this tab is open -->
      <BButton variant="warning" size="sm" :disabled="sending" data-test="send" @click="send">
        {{ sending ? 'Sending…' : sent ? 'Send again' : 'Send confirmation email' }}
      </BButton>
    </div>
    <div v-if="error" class="text-danger-emphasis small mt-2" data-test="send-error">{{ error }}</div>
  </div>
</template>
