import QtQuick
import qs.Commons

Item {
  readonly property alias customDelayInput: settingsPage.customDelayInput
  readonly property alias settingsColumn: settingsColumn
  readonly property alias settingsFlick: settingsFlick
  required property var root
  id: settingsPane

  Flickable {
    id: settingsFlick
    anchors.fill: parent
    clip: true
    contentWidth: width
    contentHeight: settingsColumn.implicitHeight + Style.space(20)
    boundsBehavior: Flickable.StopAtBounds
    flickDeceleration: 4000

  Column {
    id: settingsColumn
    width: settingsPane.width
    spacing: Style.space(14)

    ExplorerSettingsPage { id: settingsPage; root: settingsPane.root }

    ExplorerBootPage { id: bootPage; root: settingsPane.root }
  }
  }
}
