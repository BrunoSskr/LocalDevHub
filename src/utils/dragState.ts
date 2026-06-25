export const currentDrag: { resourceId: string; typeId: string } | null = null

const state = {
  resourceId: '',
  typeId: '',
  active: false,
}

export function startDrag(resourceId: string, typeId: string) {
  state.resourceId = resourceId
  state.typeId = typeId
  state.active = true
}

export function endDrag() {
  state.active = false
  state.resourceId = ''
  state.typeId = ''
}

export function getDragState() {
  return state.active ? { resourceId: state.resourceId, typeId: state.typeId } : null
}
