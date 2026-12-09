import { afterEach } from 'vitest'
import { enableAutoUnmount } from '@vue/test-utils'

// Unmount every wrapper after its test, so its watchers and pending promises can't touch the next test.
enableAutoUnmount(afterEach)
