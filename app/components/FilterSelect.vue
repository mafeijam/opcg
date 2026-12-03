<template>
  <QSelect
    ref="selectRef"
    v-model="model"
    :options="filteredOptions"
    :popup-content-style="menuStyle"
    color="orange-8"
    label-color="grey-7"
    behavior="menu"
    hide-bottom-space
    @filter="filterFn"
  />
</template>

<script setup>
const props = defineProps({
  options: Array,
})

const model = defineModel({ type: [String, Array] })

const selectRef = ref(null)
const menuWidth = ref(0)
const filteredOptions = ref(props.options)

let resizeObserver = null

onMounted(() => {
  const el = selectRef.value?.$el
  if (!el) return

  menuWidth.value = el.offsetWidth
  resizeObserver = new ResizeObserver(() => {
    menuWidth.value = el.offsetWidth
  })
  resizeObserver.observe(el)
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
})

// Lock QMenu width to the select box so virtual-scrolled options don't resize it mid-scroll
const menuStyle = computed(() => (menuWidth.value ? { width: `${menuWidth.value}px` } : undefined))

watch(
  () => props.options,
  val => {
    filteredOptions.value = val
  },
)

function filterFn(val, update) {
  update(() => {
    const needle = val.toLowerCase()
    filteredOptions.value = (props.options || []).filter(v => {
      const text = typeof v === 'string' ? v : String(v?.label ?? '')
      return text.toLowerCase().indexOf(needle) > -1
    })
  })
}
</script>
