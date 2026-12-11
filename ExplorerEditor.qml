import QtQuick

Editor {
  required property var root
  service: root.service
  design: root.editing ? root.editingDesign : null
  background: root.background
  foreground: root.foreground
  accent: root.accent
  fontFamily: root.fontFamily
  screenWidth: root.panel.width
  screenHeight: root.panel.height
  Component.onCompleted: if (visible) Qt.callLater(focusCode)
  onCloseRequested: root.closeEditor()
  onOpenExternalRequested: function(path) { root.openExternal(path) }
}
