import QtQuick

Designer {
  required property var root
  service: root.service
  design: root.designing ? root.designingDesign : null
  pluginId: root.pluginId
  background: root.background
  foreground: root.foreground
  accent: root.accent
  fontFamily: root.fontFamily
  screenWidth: root.panel.width
  screenHeight: root.panel.height
  Component.onCompleted: if (visible) Qt.callLater(focusCanvas)
  onCloseRequested: root.closeDesigner()
  onUseRequested: if (root.designingDesign) root.useDesign(root.designingDesign.id, false)
  onPickFileRequested: root.pickDesignerImage()
  onOpenCodeRequested: function(path) {
    // Straight from the canvas into the code, on the same file.
    root.designing = false
    root.openEditor(root.designingDesign)
  }
}
