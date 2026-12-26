"""Run only through the disposable Xvfb gateway harness."""
import json
from pathlib import Path
import sys
import subprocess
import shutil
import time
from widget_editor import Editor, Gdk, Gtk
from gi.repository import GLib

root, port = sys.argv[1:]
editor = Editor(root, int(port), "test-native", session="fixture")
editor.show_all()
editor.confirm = lambda _: True
doc = {"title": "Final", "behavior": {"type": "reveal", "rankingId": "season",
       "competitionId": "final"}, "template": "<template><strong>{{ winner }}</strong></template>"}
editor.buffer.set_text(json.dumps(doc))
editor.buttons["Save and publish"].clicked()
first = editor.versions.get_active_id()
assert first, editor.status.get_text()
other = Path(root) / "other"
shutil.copytree(Path(root) / "tiktools.event-gateway", other / "tiktools.event-gateway")
other_manifest = other / "tiktools.event-gateway/documents/test-native.json"
with other_manifest.open("ab") as stream:
    stream.write(b"\n")
editor.root = other
try:
    editor.copy_url()
except subprocess.CalledProcessError:
    pass
else:
    raise AssertionError("Unexpected clipboard success on mismatched publication")
editor.root = Path(root)
editor.copy_url()
assert Gtk.Clipboard.get(Gdk.SELECTION_CLIPBOARD).wait_for_text() == (
    f"http://127.0.0.1:{port}/widgets/cloud-overlay/#doc=test-native")
doc["title"] = "Revised"
editor.buffer.set_text(json.dumps(doc))
editor.confirm = lambda _: False
editor.save()
assert editor.versions.get_active_id() == first
editor.confirm = lambda _: True
editor.save()
assert editor.versions.get_active_id() != first
editor.open_source()
assert "Revised" in editor.buffer.get_text(*editor.buffer.get_bounds(), True)
manifest = Path(root) / "tiktools.event-gateway/documents/test-native.json"
manifest.unlink()
editor.versions.set_active_id(first)
editor.load_revision()
assert not manifest.exists()
editor.confirm = lambda _: False
editor.repair()
assert not manifest.exists()
editor.confirm = lambda _: True
editor.buttons["Repair output"].clicked()
assert not editor.buffer.get_modified()
editor.setup_url("reveal", "season", "final")
assert Gtk.Clipboard.get(Gdk.SELECTION_CLIPBOARD).wait_for_text() == editor.url
editor.setup_url("ranking", "season", "")
ranking_url = Gtk.Clipboard.get(Gdk.SELECTION_CLIPBOARD).wait_for_text()
assert ranking_url.startswith(f"http://127.0.0.1:{port}/widgets/cloud-overlay/#doc=setup-")
editor.confirm = lambda _: False
editor.setup_url("ranking", "season", "")
assert editor.status.get_text() == "Copied " + ranking_url
editor.confirm = lambda _: True
assert json.loads(manifest.read_bytes())["sourceRevision"] == first
remote = "12345678-1234-1234-1234-123456789abc"
calls = []


def cloud(action, *args):
    calls.append(action)
    if action == "list":
        return [{"id": remote, "revision": 2, "current": True}]
    if action == "download":
        assert args[:2] == (remote, "2")
        args[2].write_text(json.dumps(dict(doc, title="Cloud restore")), encoding="utf8")
        return {}
    if action == "backup":
        assert args == (Path(root), "test-native", remote, "2", "--confirm")
        return {"id": remote, "revision": 3}
    assert action == "delete-all" and args == (remote, "--confirm")
    return {"deleted": remote}


def finish(action):
    action()
    deadline = time.monotonic() + 4
    while editor.busy and time.monotonic() < deadline:
        GLib.MainContext.default().iteration(False)
        time.sleep(0.01)
    assert not editor.busy and editor.get_child().get_sensitive()


editor.cloud_request = cloud
finish(editor.list_cloud)
assert editor.remote.set_active_id(remote)
finish(editor.list_cloud_revisions)
editor.confirm = lambda _: False
finish(editor.backup)
finish(editor.remove_cloud)
assert calls == ["list", "list"]
finish(editor.review_cloud)
assert editor.buffer.get_modified()
editor.save()
assert json.loads(manifest.read_bytes())["sourceRevision"] == first
editor.confirm = lambda _: True
editor.save()
assert json.loads(manifest.read_bytes())["sourceRevision"] != first
editor.open_source()
assert "Cloud restore" in editor.buffer.get_text(*editor.buffer.get_bounds(), True)
assert editor.url.endswith("#doc=test-native")
finish(editor.backup)
finish(editor.remove_cloud)
assert calls[-2:] == ["backup", "delete-all"]
assert manifest.is_file()


def failed(*args):
    calls.append(args[0])
    raise subprocess.CalledProcessError(1, "helper")


editor.cloud_request = failed
editor.backup()
assert editor.busy
assert not editor.get_child().get_sensitive()
finish(editor.list_cloud)
assert editor.reconcile and "unknown" in editor.status.get_text()
finish(editor.backup)
assert calls[-2:] == ["delete-all", "backup"]
finish(editor.list_cloud)
assert "Cloud list failed" in editor.status.get_text()
assert editor.reconcile
editor.cloud_request = cloud
finish(editor.list_cloud)
assert not editor.reconcile
browser = editor.preview()
observed = []


def result(view, task):
    value = view.evaluate_javascript_finish(task).to_string()
    if "Ana" in value:
        observed.append(True)
        Gtk.main_quit()


def inspect():
    browser.evaluate_javascript("document.body.innerText", -1, None, None, None, result)
    return True


GLib.timeout_add(300, inspect)
GLib.timeout_add_seconds(20, Gtk.main_quit)
Gtk.main()
assert observed, "Expected the demo winner in WebKit"
print("GTK save, cancel, reopen, clipboard, repair and WebKit preview passed")
