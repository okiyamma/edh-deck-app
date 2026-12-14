export function openDeck(id: string) {
  location.hash = `#/deck/${id}`
}

export function goHome() {
  location.hash = ''
}
