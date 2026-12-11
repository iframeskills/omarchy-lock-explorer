import QtQuick

LockHost {
  id: host
  required property string selectedId
  required property bool explorerUsed
  readonly property bool shown: visible && explorerUsed

  dormant: true

  function follow() {
    designId = selectedId
    dormant = false
  }
  function followSoon() { if (explorerUsed) rest.restart() }

  onSelectedIdChanged: {
    if (shown) follow()
    else followSoon()
  }
  onShownChanged: if (shown) follow()
  onExplorerUsedChanged: if (!shown) followSoon()
  Component.onCompleted: if (explorerUsed) follow()

  Timer {
    id: rest
    interval: 250
    onTriggered: host.follow()
  }
}
