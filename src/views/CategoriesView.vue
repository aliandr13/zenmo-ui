<script setup lang="ts">
import { ref, computed, onMounted, nextTick } from 'vue'
import { listCategories, createCategory, updateCategory, deleteCategory } from '@/api/categories'
import type { CategoryResponse } from '@/types/api'
import {
  BAlert,
  BButton,
  BForm,
  BFormGroup,
  BFormInput,
  BFormInvalidFeedback,
  BModal,
} from 'bootstrap-vue-next'

/** Same rule as the backend (`CategoryRequest.COLOR_PATTERN`): `#rgb` or `#rrggbb`. */
const COLOR_PATTERN = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/

/** Random hue at fixed saturation/lightness, so generated colors are vivid and readable in both themes. */
function randomColor(): string {
  const h = Math.floor(Math.random() * 360)
  const s = 0.65
  const l = 0.55
  const f = (n: number) => {
    const k = (n + h / 30) % 12
    const c = l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))
    return Math.round(c * 255).toString(16).padStart(2, '0')
  }
  return `#${f(0)}${f(8)}${f(4)}`
}

function newCategoryForm() {
  return {
    name: '',
    color: randomColor(),
    /** Not editable in the UI yet, but sent back on update so PUT does not clear it. */
    parentId: undefined as string | undefined,
  }
}

const categories = ref<CategoryResponse[]>([])
const loading = ref(true)
/** Page-level error (loading the list). Form and modal errors are shown where the user is looking. */
const error = ref('')
/** Add/edit form: validation and save failures, shown inside the form card. */
const formError = ref('')
/** Delete modal: delete failures, shown inside the modal (the page alert is under its backdrop). */
const deleteError = ref('')
const showForm = ref(false)
const editingCategoryId = ref<string | null>(null)
const form = ref(newCategoryForm())
const submitting = ref(false)
const deleting = ref(false)
const showDeleteModal = ref(false)

/** `null` while empty (color is optional), so Bootstrap shows no state styling. */
const colorState = computed<boolean | null>(() => {
  const color = form.value.color.trim()
  return color ? COLOR_PATTERN.test(color) : null
})

/** Value for the native picker, which only accepts `#rrggbb`: expands `#rgb`; black if empty/invalid. */
const pickerColor = computed(() => {
  const color = form.value.color.trim()
  if (!COLOR_PATTERN.test(color)) return '#000000'
  if (color.length === 4) return `#${[...color.slice(1)].map((ch) => ch + ch).join('')}`.toLowerCase()
  return color.toLowerCase()
})

function onPickColor(e: Event) {
  form.value.color = (e.target as HTMLInputElement).value
}

/** Max subcategory names listed in the delete warning; the rest are summarised as "and N more". */
const DELETE_WARNING_MAX_NAMES = 5

/**
 * Subcategories (at any depth) of the category being edited. The backend deletes them with it
 * (`ON DELETE CASCADE`). `visited` guards against parent cycles created through the API.
 */
const deleteDescendants = computed<CategoryResponse[]>(() => {
  const rootId = editingCategoryId.value
  if (!rootId) return []
  const byParent = new Map<string, CategoryResponse[]>()
  for (const c of categories.value) {
    if (!c.parentId) continue
    const siblings = byParent.get(c.parentId) ?? []
    siblings.push(c)
    byParent.set(c.parentId, siblings)
  }
  const result: CategoryResponse[] = []
  const visited = new Set([rootId])
  const stack = [rootId]
  while (stack.length) {
    const id = stack.pop()!
    for (const child of byParent.get(id) ?? []) {
      if (visited.has(child.id)) continue
      visited.add(child.id)
      result.push(child)
      stack.push(child.id)
    }
  }
  return result
})

const deleteWarningNames = computed(() => {
  const names = deleteDescendants.value.map((c) => c.name)
  const shown = names.slice(0, DELETE_WARNING_MAX_NAMES).join(', ')
  const rest = names.length - DELETE_WARNING_MAX_NAMES
  return rest > 0 ? `${shown} and ${rest} more` : shown
})

async function load() {
  loading.value = true
  error.value = ''
  try {
    categories.value = await listCategories()
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'Failed to load'
  } finally {
    loading.value = false
  }
}

onMounted(load)

async function scrollToForm() {
  await nextTick()
  document.getElementById('category-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function openAddForm() {
  // Ignore while a save/delete runs: its success handler would close and reset the newly opened form.
  if (submitting.value || deleting.value) return
  formError.value = ''
  editingCategoryId.value = null
  form.value = newCategoryForm()
  showForm.value = true
  scrollToForm()
}

function openEditForm(c: CategoryResponse) {
  if (submitting.value || deleting.value) return
  formError.value = ''
  editingCategoryId.value = c.id
  form.value = { name: c.name, color: c.color ?? '', parentId: c.parentId }
  showForm.value = true
  scrollToForm()
}

function closeCategoryForm() {
  formError.value = ''
  showForm.value = false
  editingCategoryId.value = null
}

async function submitCategory() {
  const name = form.value.name.trim()
  if (!name) {
    formError.value = 'Name is required'
    return
  }
  if (colorState.value === false) {
    formError.value = 'Color must be a hex value like #fff or #ffffff'
    return
  }
  submitting.value = true
  formError.value = ''
  try {
    const payload = {
      name,
      color: form.value.color.trim() || undefined,
      parentId: form.value.parentId,
    }
    const id = editingCategoryId.value
    if (id) {
      await updateCategory(id, payload)
    } else {
      await createCategory(payload)
    }
    form.value = newCategoryForm()
    closeCategoryForm()
    await load()
  } catch (e) {
    formError.value = e instanceof Error ? e.message : 'Failed to save'
  } finally {
    submitting.value = false
  }
}

function openDeleteModal() {
  if (!editingCategoryId.value) return
  deleteError.value = ''
  showDeleteModal.value = true
}

async function confirmDelete(hide: (trigger?: string) => void) {
  const id = editingCategoryId.value
  if (!id) {
    hide('cancel')
    return
  }
  deleting.value = true
  deleteError.value = ''
  try {
    await deleteCategory(id)
    hide('ok')
    form.value = newCategoryForm()
    closeCategoryForm()
    await load()
  } catch (e) {
    deleteError.value = e instanceof Error ? e.message : 'Failed to delete'
  } finally {
    deleting.value = false
  }
}
</script>

<template>
  <div class="categories-page">
    <div class="d-flex justify-content-between flex-wrap flex-md-nowrap align-items-center pb-2 mb-3 border-bottom gap-2">
      <h1 class="h2 mb-0">Categories</h1>
      <BButton variant="primary" @click="openAddForm">Add category</BButton>
    </div>

    <BAlert v-if="error" :model-value="true" variant="danger" class="mb-3">{{ error }}</BAlert>

    <template v-if="loading && !categories.length">
      <p class="text-muted">Loading…</p>
    </template>
    <template v-else>
      <section class="mb-4">
        <div v-if="categories.length" class="table-responsive category-table-wrap">
          <table class="table table-striped table-sm table-hover align-middle">
            <thead>
              <tr>
                <th scope="col" class="color-col"></th>
                <th scope="col">Name</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="c in categories"
                :key="c.id"
                class="category-table-row"
                :class="{ 'table-active': editingCategoryId === c.id }"
                title="Click to edit"
                tabindex="0"
                :aria-label="`Edit ${c.name}`"
                @click="openEditForm(c)"
                @keydown.enter="openEditForm(c)"
                @keydown.space.prevent="openEditForm(c)"
              >
                <td class="color-col">
                  <span
                    v-if="c.color"
                    class="color-swatch"
                    :style="{ background: c.color }"
                    :title="c.color"
                  />
                </td>
                <td>{{ c.name }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-else class="text-muted">No categories.</p>
      </section>

      <section v-if="showForm" id="category-form" class="card border mb-4">
        <div class="card-body">
          <h2 class="h5 card-title">{{ editingCategoryId ? 'Edit category' : 'New category' }}</h2>
          <BForm @submit.prevent="submitCategory" class="category-form">
            <BFormGroup label="Name *" label-for="category-name" class="mb-3">
              <BFormInput id="category-name" v-model="form.name" required />
            </BFormGroup>
            <BFormGroup label="Color" label-for="category-color" class="mb-3">
              <div class="input-group">
                <BFormInput
                  id="category-color"
                  v-model="form.color"
                  placeholder="e.g. #ff0000"
                  :state="colorState === false ? false : null"
                  aria-describedby="category-color-feedback"
                />
                <input
                  type="color"
                  class="form-control form-control-color color-picker"
                  :class="{ 'color-picker-unset': colorState !== true }"
                  :value="pickerColor"
                  title="Pick a color"
                  aria-label="Pick a color"
                  @input="onPickColor"
                />
              </div>
              <BFormInvalidFeedback id="category-color-feedback" :class="{ 'd-block': colorState === false }" :state="colorState === false ? false : null">
                Use a hex color: #rgb or #rrggbb (e.g. #f00 or #ff0000).
              </BFormInvalidFeedback>
            </BFormGroup>
            <BAlert v-if="formError" :model-value="true" variant="danger" class="mb-3">{{ formError }}</BAlert>
            <div class="d-flex justify-content-between align-items-center gap-2">
              <div class="d-flex gap-2">
                <BButton
                  type="submit"
                  variant="primary"
                  :disabled="submitting || deleting || colorState === false"
                >
                  {{ submitting ? 'Saving…' : 'Save' }}
                </BButton>
                <BButton
                  type="button"
                  variant="outline-secondary"
                  :disabled="submitting || deleting"
                  @click="closeCategoryForm"
                >
                  Cancel
                </BButton>
              </div>
              <BButton
                v-if="editingCategoryId"
                type="button"
                variant="outline-danger"
                :disabled="submitting || deleting"
                @click="openDeleteModal"
              >
                Delete
              </BButton>
            </div>
          </BForm>
        </div>
      </section>
    </template>

    <BModal
      id="category-delete-modal"
      v-model="showDeleteModal"
      title="Confirm Deletion"
      centered
      header-bg-variant="danger"
      header-text-variant="white"
      header-close-class="btn-close-white"
    >
      <p class="mb-0">
        Are you sure you want to delete this category? This action cannot be undone.
      </p>
      <BAlert
        v-if="deleteDescendants.length"
        :model-value="true"
        variant="warning"
        class="mt-3 mb-0"
      >
        This will also delete {{ deleteDescendants.length }}
        {{ deleteDescendants.length === 1 ? 'subcategory' : 'subcategories' }}:
        <strong>{{ deleteWarningNames }}</strong>. Their transactions will become uncategorized.
      </BAlert>
      <BAlert v-if="deleteError" :model-value="true" variant="danger" class="mt-3 mb-0">{{ deleteError }}</BAlert>
      <template #footer="{ hide }">
        <BButton variant="secondary" :disabled="deleting" @click="hide('cancel')">
          Cancel
        </BButton>
        <BButton variant="danger" :disabled="deleting" @click="confirmDelete(hide)">
          {{ deleting ? 'Deleting…' : 'Delete' }}
        </BButton>
      </template>
    </BModal>
  </div>
</template>

<style scoped>
.categories-page {
  width: 100%;
}
.category-form {
  max-width: 28rem;
}
.category-table-wrap {
  max-width: min(28rem, 100%);
}
.category-table-row {
  cursor: pointer;
}
.color-picker {
  flex: 0 0 3rem;
}
/* No (valid) color: hide the black fallback swatch and show a striped "unset" look instead. */
.color-picker-unset {
  background: repeating-linear-gradient(
    45deg,
    var(--bs-secondary-bg),
    var(--bs-secondary-bg) 4px,
    var(--bs-body-bg) 4px,
    var(--bs-body-bg) 8px
  );
}
.color-picker-unset::-webkit-color-swatch {
  opacity: 0;
}
.color-picker-unset::-moz-color-swatch {
  opacity: 0;
}
.color-col {
  width: 2.5rem;
}
.color-swatch {
  display: inline-block;
  width: 1rem;
  height: 1rem;
  border-radius: 0.25rem;
  border: 1px solid var(--bs-border-color);
  vertical-align: middle;
}
</style>
