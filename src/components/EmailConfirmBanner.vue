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

/** Pause after a send: an email takes a while to arrive, and the API allows only a few per hour. */
const RESEND_WAIT_MS = 60_000
const secondsLeft = ref(0)
let countdown: ReturnType<typeof setInterval> | undefined

const buttonText = computed(() => {
  if (sending.value) return 'Sending…'
  if (secondsLeft.value > 0) return `Send again in ${secondsLeft.value} s`
  return sent.value ? 'Send again' : 'Send confirmation email'
})

function startCountdown() {
  // From the clock, not by counting ticks: browsers slow timers down in background tabs
  const end = Date.now() + RESEND_WAIT_MS
  const tick = () => {
    secondsLeft.value = Math.max(0, Math.ceil((end - Date.now()) / 1000))
    if (secondsLeft.value === 0) clearInterval(countdown)
  }
  clearInterval(countdown)
  countdown = setInterval(tick, 1000)
  tick()
}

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
  clearInterval(countdown)
  document.removeEventListener('visibilitychange', reloadOnReturn)
  window.removeEventListener('focus', reloadOnReturn)
})

async function send() {
  error.value = ''
  sending.value = true
  try {
    await sendVerificationEmail()
    startCountdown()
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
  <div v-if="visible" class="alert alert-warning" data-test="email-banner">
    <div class="d-flex flex-wrap align-items-center justify-content-between gap-2">
      <!-- Only the text is announced to screen readers, not every second of the button's countdown -->
      <span class="text-break" role="status">
        <span v-if="sent" data-test="sent">
          We sent a confirmation link to {{ settings?.email }}. Check your inbox and spam folder.
        </span>
        <template v-else>Please confirm your email address ({{ settings?.email }}).</template>
      </span>
      <!-- Stays after sending: the email may get lost, or its link expire while this tab is open -->
      <BButton variant="warning" size="sm" :disabled="sending || secondsLeft > 0" data-test="send" @click="send">
        {{ buttonText }}
      </BButton>
    </div>
    <div v-if="error" role="alert" class="text-danger-emphasis small mt-2" data-test="send-error">{{ error }}</div>
  </div>
</template>
