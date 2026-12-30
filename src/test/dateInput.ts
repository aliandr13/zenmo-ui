import type { VueWrapper } from '@vue/test-utils'
import DateInput from '@/components/DateInput.vue'

/**
 * Sets the `DateInput` with this id (without `#`), as if the user picked the date. Its hidden native input can be read
 * (`get('#id').element.value`), but `setValue` on it does nothing.
 */
export async function setDate(wrapper: VueWrapper, id: string, iso: string) {
  const input = wrapper.findAllComponents(DateInput).find((c) => c.props('id') === id)
  if (!input) throw new Error(`No DateInput with id "${id}"`)
  await input.setValue(iso)
}
