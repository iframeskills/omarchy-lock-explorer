import QtQuick

Loader {
  id: lazy
  required property var root
  required property url page
  required property bool shown
  property bool expected: false

  visible: shown
  onShownChanged: if (shown) build(false)
  onExpectedChanged: if (expected) build(true)

  function build(inBackground) {
    if (status === Loader.Ready || (inBackground && status === Loader.Loading)) return
    active = false
    asynchronous = inBackground
    setSource(page, { root: lazy.root })
    active = true
  }
}
