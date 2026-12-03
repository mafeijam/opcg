<template>
  <div class="q-px-sm">
    <div class="q-mb-xl text-grey-7 text-subtitle1">{{ label }}</div>
    <QRange
      v-model="localModel"
      v-bind="bounds"
      :marker-labels="markerLabels"
      :step
      label
      label-always
      track-size="8px"
      label-color="grey-4"
      label-text-color="grey-10"
      markers
      color="grey-9"
      class="q-px-sm"
      thumb-size="28px"
      @update:model-value="onInput"
      @change="onChange"
    />
  </div>
</template>

<script setup>
const props = defineProps({
  numbers: Array,
  label: {
    type: String,
    default: 'title',
  },
  step: {
    type: Number,
    default: 1,
  },
})

const model = defineModel({ type: Object })
const localModel = ref(model.value)

let debounceTimer = null

watch(
  model,
  val => {
    localModel.value = val
  },
  { deep: true },
)

onBeforeUnmount(() => {
  if (debounceTimer) {
    clearTimeout(debounceTimer)
  }
})

function onInput(val) {
  if (debounceTimer) {
    clearTimeout(debounceTimer)
  }
  // Debounce cookie + filter updates during drag so slider movement stays 60fps
  debounceTimer = setTimeout(() => {
    model.value = val
    debounceTimer = null
  }, 80)
}

function onChange(val) {
  if (debounceTimer) {
    clearTimeout(debounceTimer)
    debounceTimer = null
  }
  model.value = val
}

const bounds = computed(() => minMax(props.numbers))

const markerLabels = computed(() => {
  const { min, max } = bounds.value
  return [
    { value: min, label: min },
    { value: max, label: max },
  ]
})
</script>

<style>
.q-slider__markers {
  color: white;
}
</style>
