import QtQuick

LockHost {
  id: host
  required property string selectedId

  function follow() { designId = selectedId }

  onSelectedIdChanged: {
    if (visible) follow()
    else rest.restart()
  }
  onVisibleChanged: if (visible) follow()
  Component.onCompleted: follow()

  Timer {
    id: rest
    interval: 250
    onTriggered: host.follow()
  }
}
