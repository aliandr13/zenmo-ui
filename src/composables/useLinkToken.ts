import { ref, watch, type Ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'

/**
 * The one-time token of an emailed link (`/page#token=…`), empty without one. It is taken out of the address bar and the
 * browser history. `onLink` runs for each link, the first time during setup: opening another link in the same tab
 * changes only the fragment and doesn't reload the page, so reset the page's state there.
 */
export function useLinkToken(onLink: () => void): Ref<string> {
  const route = useRoute()
  const router = useRouter()
  const token = ref('')
  watch(
    () => route.hash,
    (hash) => {
      const linkToken = new URLSearchParams(hash.slice(1)).get('token')
      if (!linkToken) return
      token.value = linkToken
      onLink()
      void router.replace({ path: route.path })
    },
    { immediate: true },
  )
  return token
}
