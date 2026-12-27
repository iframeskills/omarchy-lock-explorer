const assert = require("node:assert/strict");
const { describe, test } = require("node:test");
const { offscreenWindow, quickshellSkip, runProbe, stepLimitMs } = require("./quickshell-probe.cjs");

const preview = "ServicePreview.qml";
const countedPreview = [
  ...offscreenWindow(preview),
  [preview, "LockHost {", "LockHost {\n          Component.onCompleted: root.hosts.push(this)"],
];

function probe(openAtStart) {
  return `import QtQuick
Item {
  id: top
  property var hosts: []
  property alias previewVisible: view.previewVisible
  property alias previewDesignId: view.previewDesignId
  property alias previewTyped: view.previewTyped
  property alias previewFailure: view.previewFailure
  property alias previewUnlocking: view.previewUnlocking
  property alias previewClipPlaying: view.previewClipPlaying
  property string designId: "classic"
  property string unlockAnimation: "fade"
  property int unlockDuration: 400
  property var userDesigns: []
  property int atStart: -1
  property int atOpen: -1
  ServicePreview { id: view; root: top }
  function focused() {
    var item = hosts.length && hosts[0].item ? hosts[0].item.inputItem : null
    return item ? item.activeFocus : false
  }
  function open() {
    previewVisible = true
    atOpen = hosts.filter(function(host) { return host.ready }).length
    opened.start()
  }
  function report() {
    previewTyped = "secret"
    console.warn("RESULT " + JSON.stringify({ atStart: atStart, atOpen: atOpen, hosts: hosts.length, focused: focused(),
      typed: hosts[0].item.passwordText, design: String(hosts[0].item).split(/_QMLTYPE_|\\(/)[0] }))
  }
  Timer { id: opened; interval: 10; repeat: true; property double since: 0; onRunningChanged: if (running) since = Date.now()
    onTriggered: {
      if (top.focused()) { stop(); top.report() }
      else if (Date.now() - since > ${stepLimitMs}) { stop(); console.warn("RESULT " + JSON.stringify({ stuck: "the input never took focus", hosts: top.hosts.length })) }
    } }
  Timer { id: idle; interval: 10; repeat: true; property double since: 0; onRunningChanged: if (running) since = Date.now()
    onTriggered: {
      if (top.hosts.length) { stop(); top.open() }
      else if (Date.now() - since > ${stepLimitMs}) { stop(); console.warn("RESULT " + JSON.stringify({ stuck: "the background host never appeared" })) }
    } }
  Component.onCompleted: {
    atStart = hosts.length
    if (${openAtStart}) open()
    else idle.start()
  }
}
`;
}

describe("the hidden preview at service start", { concurrency: true, skip: quickshellSkip }, () => {
  test("the service starts without waiting for the preview design, which then loads in the background", async () => {
    assert.deepEqual(await runProbe(probe(false), countedPreview),
      { atStart: 0, atOpen: 1, hosts: 1, focused: true, typed: "secret", design: "Classic" });
  });

  test("a preview that opens before the background load is done shows its design at once", async () => {
    assert.deepEqual(await runProbe(probe(true), countedPreview),
      { atStart: 0, atOpen: 1, hosts: 1, focused: true, typed: "secret", design: "Classic" });
  });
});
